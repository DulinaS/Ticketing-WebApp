# EventSphere – TODO

## 1. Repo cleanup
- [x] Remove hardcoded Stripe secret key from payments tests (use Stripe mock)
- [x] Stop tracking `node_modules`
- [x] Fix GitHub Actions trigger syntax so test workflows run
- [ ] Roll the Stripe test secret key in the Stripe dashboard (old key is in git history)
- [x] Untrack `.env` on `migration/kafka`

## 2. Finish the Kafka migration
- [x] Merge `main` into `migration/kafka` (keep `node_modules` deleted)
- [x] Remove NATS from services: wrappers, old listeners/publishers, `nats-test/`, NATS server, NATS env vars
- [x] Publish events with a partition key (ticket id, or order id for expiration/payment events)
- [x] Use `fromBeginning: true` so events published before a consumer group exists aren't lost
- [x] Add Kafka to the Kubernetes manifests (`infra/k8s/kafka-depl.yaml`)
- [ ] Remove NATS from `common` (`base-listener`, `base-publisher`, `node-nats-streaming`) and publish a new version
- [ ] Optional: drop the `Kafka` suffix from listener/publisher class and file names
- [ ] Merge into `main`

## 3. Payment & order bugs
- [ ] Prevent paying for the same order twice
- [ ] Block cancelling a completed (paid) order, or refund it
- [ ] Publish an order-updated event when an order completes so versions stay in sync
- [ ] Stop tickets listeners from acking messages that failed
- [ ] Return 500 (not 400) for unexpected errors in the common error handler

## 4. Go live on eventssphere.work
The app currently assumes the dev hostname `ticketing.dev`.
- [ ] Choose hosting (VM with docker-compose, or a managed Kubernetes cluster)
- [ ] DNS: point `eventssphere.work` (and `www`) at the server / load balancer IP
- [ ] Replace `ticketing.dev` with the domain:
  - `infra/k8s/ingress-srv.yaml` (`host:`)
  - `client/api/build-client.js` (`Host` header for server-side requests)
  - `client/next.config.mjs` (`allowedDevOrigins`)
  - `nginx.conf` on `migration/kafka` (`server_name`)
- [ ] HTTPS: cert-manager + Let's Encrypt (Kubernetes) or certbot (nginx); cookies are `secure`, so login only works over HTTPS
- [ ] Production builds: run the client with `next build && next start` instead of `next dev`
- [ ] Store secrets (JWT key, Stripe keys) as Kubernetes Secrets / server env vars, not in files
- [ ] Add the domain to Stripe account settings
- [ ] Update the README with the live URL

## 5. Features from the README
- [ ] Roles: `ADMIN`, `SELLER`, `BUYER`, `SUPPORT`
- [ ] Ticket states (DRAFT → PUBLISHED → RESERVED → SOLD → CANCELLED)
- [ ] Order `EXPIRED` state; payment states and refunds
- [ ] Notification, Audit Log and Analytics services
- [ ] Health endpoints, structured logging, correlation IDs
- [ ] Role-based dashboards, admin views, analytics UI

## 6. DevOps pipeline (demo setup on AWS)
Flow: GitHub → GitHub Actions → Docker + Amazon ECR → Argo CD + Helm → AWS EKS (Terraform) → Prometheus + Grafana.
The cluster is brought up for demos and torn down afterwards (`terraform apply` / `terraform destroy`).

### 6.1 Make services production-ready
- [ ] Multi-stage production Dockerfiles: compile TypeScript, run `node build/index.js` (not `ts-node-dev`)
- [ ] Client: `next build && next start` in the image
- [ ] Add `/api/<service>/health` endpoints to every service
- [ ] Expose Prometheus metrics (`prom-client`) at `/metrics` on every service (HTTP latency/count, Kafka consume errors)
- [ ] Read the domain from an env var instead of hardcoding `ticketing.dev` (ingress, `build-client.js`, `next.config.mjs`)

### 6.2 CI – GitHub Actions
- [ ] Add test workflows for `expiration` and `client`
- [ ] Security scans: `npm audit`, Trivy image scan, and CodeQL or Semgrep for the code
- [ ] On push to `main`: build each changed service's image, tag it with the commit SHA, push it to ECR
- [ ] Authenticate to AWS from Actions with OIDC (no long-lived AWS keys in GitHub secrets)
- [ ] After pushing, update the image tag in the Helm values so Argo CD deploys it (GitOps)

### 6.3 Amazon ECR
- [ ] One ECR repository per service (auth, tickets, orders, payments, expiration, client), created by Terraform
- [ ] Lifecycle policy to keep only the last N images
- [ ] Enable scan-on-push
- [ ] Rename images from `dulina786/*` to the ECR registry in Skaffold, Compose and Helm

### 6.4 Helm + Argo CD
- [ ] Create a Helm chart for the app (`infra/helm/eventsphere`) to replace the raw manifests in `infra/k8s/`
- [ ] Values files: `values-dev.yaml` (local / Skaffold) and `values-aws.yaml` (EKS)
- [ ] Install Mongo, Redis and Kafka from community charts (Bitnami) inside the cluster
- [ ] Install Argo CD on the cluster and add an `Application` that points at the Helm chart in this repo
- [ ] Turn on auto-sync and self-heal
- [ ] Secrets (JWT key, Stripe keys): AWS Secrets Manager + External Secrets Operator (or Sealed Secrets)

### 6.5 AWS EKS with Terraform
- [ ] Terraform in `infra/terraform/`: VPC, EKS cluster, managed node group, ECR repos, IAM (OIDC role for GitHub Actions)
- [ ] Remote state in S3 with DynamoDB locking
- [ ] Keep costs low for demos: small node group (e.g. 2 × t3.medium, or Spot), a single NAT gateway
- [ ] Install the ingress-nginx controller (or the AWS Load Balancer Controller) and cert-manager + Let's Encrypt for HTTPS
- [ ] DNS: point `eventssphere.work` at the load balancer
- [ ] Bootstrap script: `terraform apply` → install Argo CD → app deploys itself; `terraform destroy` to tear down
- [ ] Document the demo bring-up and teardown steps in the README

### 6.6 Monitoring – Prometheus + Grafana
- [ ] Install `kube-prometheus-stack` with Helm (through Argo CD)
- [ ] `ServiceMonitor` for each service's `/metrics`
- [ ] Grafana dashboards: request rate, error rate and latency per service; pod CPU/memory; Kafka consumer lag
- [ ] Alerts: pod crash-looping, high 5xx rate, Kafka consumer lag
- [ ] Commit dashboards as JSON so they're recreated after every teardown

### Suggested order
1. 6.1 production-ready services → 2. 6.2 CI (tests + scans) → 3. 6.5 Terraform (EKS + ECR) → 4. 6.3 push images to ECR → 5. 6.4 Helm + Argo CD → 6. 6.6 monitoring → 7. demo runbook in the README
