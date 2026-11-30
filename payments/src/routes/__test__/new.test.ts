import request from 'supertest';
import { app } from '../../app';
import mongoose from 'mongoose';
import { Order } from '../../models/order';
import { OrderStatus } from '@dulinatickets/common';
import { stripe } from '../../stripe';
import { Payment } from '../../models/payment';

it('returns a 404 when purchasing an order that does not exist', async () => {
  await request(app)
    .post('/api/payments')
    .set('Cookie', global.signin())
    .send({
      token: 'asdasd',
      orderId: new mongoose.Types.ObjectId().toHexString(),
    })
    .expect(404);
});

it('returns a 401 when purchasing an order that does not belong to the user', async () => {
  const order = Order.build({
    id: new mongoose.Types.ObjectId().toHexString(),
    userId: new mongoose.Types.ObjectId().toHexString(),
    version: 0,
    price: 20,
    status: OrderStatus.Created,
  });
  await order.save();

  await request(app)
    .post('/api/payments')
    .set('Cookie', global.signin()) //This will create a different userId than the one associated with the order
    .send({
      token: 'asdasd',
      orderId: order.id,
    })
    .expect(401);
});
it('returns a 400 when purchasing a cancelled order', async () => {
  const userId = new mongoose.Types.ObjectId().toHexString();
  const order = Order.build({
    id: new mongoose.Types.ObjectId().toHexString(),
    userId: userId,
    version: 0,
    price: 20,
    status: OrderStatus.Cancelled, //Cancelled order
  });
  await order.save();

  await request(app)
    .post('/api/payments')
    .set('Cookie', global.signin(userId)) //This will create a different userId than the one associated with the order
    .send({
      token: 'asdasd',
      orderId: order.id,
    })
    .expect(400);
});

it('returns a 201 with valid inputs', async () => {
  const userId = new mongoose.Types.ObjectId().toHexString();

  const price = Math.floor(Math.random() * 100000); //Random price for the order

  const order = Order.build({
    id: new mongoose.Types.ObjectId().toHexString(),
    userId: userId,
    version: 0,
    price,
    status: OrderStatus.Created,
  });
  await order.save();

  await request(app)
    .post('/api/payments')
    .set('Cookie', global.signin(userId))
    .send({
      token: 'tok_visa',
      orderId: order.id,
    })
    .expect(201);

  //Get the list of charges created during the test
  const charges = await stripe.charges.list({ limit: 50 });
  const stripeCharge = charges.data.find((charge) => {
    return charge.amount === price * 100;
  });

  expect(stripeCharge).toBeDefined();
});

it('returns a 201 and creates a payment record', async () => {
  const userId = new mongoose.Types.ObjectId().toHexString();

  const price = Math.floor(Math.random() * 100000); //Random price for the order

  const order = Order.build({
    id: new mongoose.Types.ObjectId().toHexString(),
    userId: userId,
    version: 0,
    price,
    status: OrderStatus.Created,
  });
  await order.save();

  await request(app)
    .post('/api/payments')
    .set('Cookie', global.signin(userId))
    .send({
      token: 'tok_visa',
      orderId: order.id,
    })
    .expect(201);

  //Get the list of charges created during the test
  const charges = await stripe.charges.list({ limit: 50 });
  const stripeCharge = charges.data.find((charge) => {
    return charge.amount === price * 100;
  });

  expect(stripeCharge).toBeDefined();

  const payment = await Payment.findOne({
    orderId: order.id,
    stripeId: stripeCharge!.id,
  });

  expect(payment).not.toBeNull();
});

const buildOrder = async (userId: string) => {
  const order = Order.build({
    id: new mongoose.Types.ObjectId().toHexString(),
    userId,
    version: 0,
    price: 20,
    status: OrderStatus.Created,
  });
  await order.save();
  return order;
};

it('returns a 400 when paying for an order that has already been paid', async () => {
  const userId = new mongoose.Types.ObjectId().toHexString();
  const order = await buildOrder(userId);

  await request(app)
    .post('/api/payments')
    .set('Cookie', global.signin(userId))
    .send({ token: 'tok_visa', orderId: order.id })
    .expect(201);

  await request(app)
    .post('/api/payments')
    .set('Cookie', global.signin(userId))
    .send({ token: 'tok_visa', orderId: order.id })
    .expect(400);

  //The customer must only be charged once
  expect(stripe.charges.create).toHaveBeenCalledTimes(1);
  expect(await Payment.countDocuments({ orderId: order.id })).toEqual(1);
});

it('passes the order id and token to Stripe as the idempotency key', async () => {
  const userId = new mongoose.Types.ObjectId().toHexString();
  const order = await buildOrder(userId);

  await request(app)
    .post('/api/payments')
    .set('Cookie', global.signin(userId))
    .send({ token: 'tok_visa', orderId: order.id })
    .expect(201);

  expect(stripe.charges.create).toHaveBeenCalledWith(
    expect.any(Object),
    expect.objectContaining({ idempotencyKey: `${order.id}-tok_visa` })
  );
});

it('returns a 400 when two payments for the same order arrive at the same time', async () => {
  const userId = new mongoose.Types.ObjectId().toHexString();
  const order = await buildOrder(userId);
  const cookie = global.signin(userId);

  const responses = await Promise.all([
    request(app)
      .post('/api/payments')
      .set('Cookie', cookie)
      .send({ token: 'tok_visa', orderId: order.id }),
    request(app)
      .post('/api/payments')
      .set('Cookie', cookie)
      .send({ token: 'tok_visa', orderId: order.id }),
  ]);

  const statuses = responses.map((r) => r.status).sort();
  expect(statuses).toEqual([201, 400]);
  expect(await Payment.countDocuments({ orderId: order.id })).toEqual(1);
});

it('refunds the extra charge when two payments with different cards arrive at the same time', async () => {
  const userId = new mongoose.Types.ObjectId().toHexString();
  const order = await buildOrder(userId);
  const cookie = global.signin(userId);

  const responses = await Promise.all([
    request(app)
      .post('/api/payments')
      .set('Cookie', cookie)
      .send({ token: 'tok_visa', orderId: order.id }),
    request(app)
      .post('/api/payments')
      .set('Cookie', cookie)
      .send({ token: 'tok_mastercard', orderId: order.id }),
  ]);

  expect(responses.map((r) => r.status).sort()).toEqual([201, 400]);
  expect(await Payment.countDocuments({ orderId: order.id })).toEqual(1);
  //Two charges reached Stripe, so the one that wasn't saved must be refunded
  expect(stripe.charges.create).toHaveBeenCalledTimes(2);
  expect(stripe.refunds.create).toHaveBeenCalledTimes(1);
});
