# EventSphere – TODO

Work top to bottom. Phases 1–6 finish the application; phases 7–12 build the delivery pipeline
(GitHub → GitHub Actions → Docker + Amazon ECR → Argo CD + Helm → AWS EKS via Terraform → Prometheus + Grafana).
The AWS cluster is brought up for demos and torn down afterwards.

---

## Phase 1 – Repo cleanup (done)
- [x] Remove hardcoded Stripe secret key from payments tests (use Stripe mock)
- [x] Stop tracking `node_modules`
- [x] Fix GitHub Actions trigger syntax so test workflows run
- [x] Untrack `.env` on `migration/kafka`
- [x] Roll the Stripe test secret key in the Stripe dashboard (old key is in git history)

## Phase 2 – Finish the Kafka migration
- [x] Merge `main` into `migration/kafka` (keep `node_modules` deleted)
- [x] Remove NATS from services: wrappers, old listeners/publishers, `nats-test/`, NATS server, NATS env vars
- [x] Publish events with a partition key (ticket id, or order id for expiration/payment events)
- [x] Use `fromBeginning: true` so events published before a consumer group exists aren't lost
- [x] Add Kafka to the Kubernetes manifests (`infra/k8s/kafka-depl.yaml`)
- [ ] Remove NATS from `common`: delete `base-listener.ts`, `base-publisher.ts`, their exports, and the `node-nats-streaming` dependency
- [ ] Publish a new `@dulinatickets/common` version and bump it in every service
- [ ] Optional: drop the `Kafka` suffix from listener/publisher class and file names
- [ ] Update the comment in `common/src/events/subjects.ts` (no more NATS)
- [ ] Merge into `main`

## Phase 3 – Payment & order bug fixes
- [ ] Error handler in `common`: return 500 (not 400) for unexpected errors
- [x] Payments: reject paying for an order that already has a `Payment` (unique `orderId` index blocks concurrent duplicates)
- [x] Payments: make charge creation idempotent (Stripe idempotency key = order id + token; refund the extra charge if two cards race)
- [ ] Orders: block cancelling a `complete` order (or route it to the refund flow in Phase 4)
- [ ] Orders: publish an `order-updated` event when an order completes so other services' versions stay in sync
- [ ] Payments: listen for `order-updated` and update its local order copy
- [ ] Tickets listeners: don't ack (commit the offset of) messages whose handler threw
- [ ] Expiration: `start()` swallows startup errors – exit with a non-zero code so the pod restarts
- [ ] Add tests for each fix

## Phase 4 – Domain features (from the README)

### 4.1 Roles & RBAC (auth + common)
- [ ] Add `role` to the User model: `ADMIN`, `SELLER`, `BUYER`, `SUPPORT` (default `BUYER`)
- [ ] Include `role` in the JWT payload and `currentUser`
- [ ] `requireRole(...roles)` middleware in `common`
- [ ] Admin-only route to change a user's role; seed script for the first admin
- [ ] Only `SELLER`/`ADMIN` can create tickets; only `BUYER` can order
- [ ] Tests for role checks

### 4.2 Ticket lifecycle (tickets)
- [ ] Add `status`: `DRAFT → PUBLISHED → RESERVED → SOLD → CANCELLED`
- [ ] Routes: publish a draft, cancel a ticket
- [ ] Only `PUBLISHED` tickets are listed and orderable
- [ ] Keep price immutable once `RESERVED`/`SOLD` (already blocked while reserved – extend to sold)
- [ ] Set `RESERVED` on `order-created`, `PUBLISHED` on `order-cancelled`, `SOLD` on `order-completed`
- [ ] Include `status` in ticket events; update the orders service's ticket copy
- [ ] Add event fields for event date/venue/description (optional)

### 4.3 Order lifecycle (orders + expiration)
- [ ] Add `EXPIRED` to `OrderStatus`; expiration-complete sets `EXPIRED` instead of `CANCELLED`
- [ ] Publish `order-expired` (or reuse `order-cancelled` with a reason field)
- [ ] Map README states to code: `CREATED → AWAITING_PAYMENT → COMPLETED / CANCELLED / EXPIRED`

### 4.4 Payment lifecycle & refunds (payments)
- [ ] Add `status` to Payment: `PENDING → PAID → FAILED → REFUNDED`
- [ ] Record failed charges as `FAILED`
- [ ] Refund route (`ADMIN`/`SUPPORT`): Stripe refund → `REFUNDED` → publish `payment-refunded`
- [ ] Orders and tickets react to `payment-refunded` (order cancelled, ticket back to `PUBLISHED`)

### 4.5 Kafka reliability
- [ ] Idempotent handlers: store processed event ids (or rely on versions) so replays are harmless
- [ ] Retry topic + dead-letter topic (`<topic>-retry`, `<topic>-dlq`) in the common Kafka listener
- [ ] Add every new subject to `common/src/events/subjects.ts` with its event interface

### 4.6 New services (each: Express/TS, own Mongo, Kafka consumer, Dockerfile, k8s manifest, tests, Skaffold + Compose entry)
- [ ] **Notifications** – consumes order/payment/refund/expiry events, logs mock emails, stores them; `GET /api/notifications` for the current user
- [ ] **Audit log** – consumes all topics, stores immutable records (who, what, when, correlation id); `GET /api/audit` for `ADMIN`/`SUPPORT` with filters
- [ ] **Analytics** – consumes ticket/order/payment events and aggregates tickets sold vs available, revenue per event, orders per day; `GET /api/analytics/*` for `ADMIN`/`SELLER`
- [ ] Add ingress routes for the three services

## Phase 5 – Frontend (client)
- [ ] Show role in the header; hide links the user can't use
- [ ] Seller dashboard: my tickets, drafts, publish/cancel, sales
- [ ] Buyer: my orders with status, my notifications
- [ ] Admin views: users & roles, ticket moderation, refunds, audit log
- [ ] Analytics page with charts (tickets sold, revenue, orders per day)
- [ ] Handle the new ticket/order/payment states in existing pages

## Phase 6 – Service hardening (needed before the pipeline)
- [ ] `GET /api/<service>/health` on every service (checks Mongo/Kafka/Redis connection)
- [ ] Structured JSON logging (e.g. `pino`) instead of `console.log`
- [ ] Correlation id middleware: read/create `x-correlation-id`, put it in logs and Kafka event headers
- [ ] Prometheus metrics with `prom-client` at `/metrics` (HTTP request count/latency, Kafka messages processed/failed)
- [ ] Graceful shutdown for HTTP + Mongo + Kafka in every service
- [ ] Multi-stage production Dockerfiles: compile TypeScript, run `node build/index.js`, non-root user, `node:<version>-alpine` pinned
- [ ] Client: `next build && next start` in the production image
- [ ] Read the domain from an env var instead of hardcoding `ticketing.dev` (`client/api/build-client.js`, `client/next.config.mjs`, ingress, `nginx.conf`)
- [ ] Liveness/readiness probes and CPU/memory requests & limits in the k8s manifests
- [ ] Update the README: features actually implemented, architecture, local setup

---

# Delivery pipeline

## Phase 7 – CI with GitHub Actions
- [ ] Test workflows for `expiration`, `client` and the three new services
- [ ] Lint + type-check (`tsc --noEmit`) in every workflow
- [ ] Security scans: `npm audit --audit-level=high`, CodeQL (or Semgrep), Gitleaks for secrets
- [ ] Build each changed service's image and scan it with Trivy (fail on HIGH/CRITICAL)
- [ ] On push to `main`: tag images with the commit SHA and push to ECR
- [ ] Authenticate to AWS with OIDC (no long-lived AWS keys in GitHub secrets)
- [ ] After pushing, update the image tag in the Helm values file and commit it (GitOps – Argo CD picks it up)
- [ ] Branch protection on `main`: PR + passing checks required

## Phase 8 – AWS infrastructure with Terraform (`infra/terraform/`)
- [ ] Remote state: S3 bucket + DynamoDB lock table (bootstrap stack)
- [ ] VPC: public + private subnets in 2 AZs, single NAT gateway (cost)
- [ ] EKS cluster + managed node group (e.g. 2 × t3.medium or Spot)
- [ ] EBS CSI driver add-on (for Mongo/Kafka/Redis volumes)
- [ ] ECR repositories for every service (scan-on-push, keep last N images)
- [ ] IAM: GitHub Actions OIDC role (push to ECR, read cluster), IRSA roles for External Secrets / load balancer
- [ ] AWS Secrets Manager entries for the JWT key and Stripe keys
- [ ] Budget alarm on the AWS account
- [ ] Outputs: cluster name, ECR URLs, role ARNs

## Phase 9 – Docker images in Amazon ECR
- [ ] Rename images from `dulina786/*` to the ECR registry (Skaffold, Compose, Helm values)
- [ ] First manual push to verify, then hand over to CI

## Phase 10 – Helm chart + Argo CD
- [ ] Helm chart `infra/helm/eventsphere`: one template set per service (Deployment, Service, probes, resources), ingress, config
- [ ] `values-dev.yaml` (local / Skaffold) and `values-aws.yaml` (EKS); switch Skaffold to the Helm chart
- [ ] Mongo, Redis and Kafka from community charts (Bitnami) with persistent volumes
- [ ] ingress-nginx controller + cert-manager with a Let's Encrypt `ClusterIssuer`
- [ ] External Secrets Operator syncing Secrets Manager → Kubernetes Secrets
- [ ] Install Argo CD; app-of-apps `Application` pointing at the chart and platform add-ons in this repo
- [ ] Auto-sync + self-heal + prune
- [ ] Remove the old raw manifests in `infra/k8s/` once Helm works

## Phase 11 – Go live on eventssphere.work
- [ ] DNS: point `eventssphere.work` and `www` at the load balancer (Route 53 or the registrar)
- [ ] HTTPS certificate issued by cert-manager (cookies are `secure`, so login only works over HTTPS)
- [ ] Add the domain to Stripe account settings
- [ ] Smoke test: sign up, create ticket, order, pay, expiry

## Phase 12 – Monitoring with Prometheus + Grafana
- [ ] Install `kube-prometheus-stack` through Argo CD
- [ ] `ServiceMonitor` for every service's `/metrics`; Kafka exporter for consumer lag
- [ ] Grafana dashboards: request rate / errors / latency per service, pod CPU/memory, Kafka consumer lag, business metrics (orders, revenue)
- [ ] Alerts: pod crash-looping, high 5xx rate, high latency, Kafka lag
- [ ] Commit dashboards as JSON so they come back after every teardown
- [ ] Expose Grafana and Argo CD behind the ingress with HTTPS and login

## Phase 13 – Demo runbook & docs
- [ ] `scripts/demo-up.sh`: `terraform apply` → install Argo CD → wait for sync → print URLs
- [ ] `scripts/demo-down.sh`: `terraform destroy` (and delete load balancers/volumes first)
- [ ] README: architecture diagram of the pipeline, live URL, demo steps, cost notes
- [ ] Record screenshots / a short video of the pipeline and dashboards for the portfolio
