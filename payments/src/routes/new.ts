//Create a new charge record for payments service
import express, { Request, Response } from 'express';
import { body } from 'express-validator';
import {
  requireAuth,
  validateRequest,
  BadRequestError,
  NotAuthorizedError,
  NotFoundError,
  OrderStatus,
} from '@dulinatickets/common';
import { Order } from '../models/order';
import { stripe } from '../stripe';
import { Payment } from '../models/payment';
import { PaymentCreatedPublisherKafka } from '../events/publishers/payment-created-publisher-kafka';
import { kafkaWrapper } from '../kafka-wrapper';

const router = express.Router();

//Create the route handler for creating a new charge
router.post(
  '/api/payments',
  requireAuth,
  [
    body('token').not().isEmpty().withMessage('Token is required'),
    body('orderId').not().isEmpty().withMessage('OrderId is required'),
  ],
  validateRequest,
  async (req: Request, res: Response) => {
    const { token, orderId } = req.body;

    //Find the order in the payments service database
    const order = await Order.findById(orderId);
    if (!order) {
      throw new NotFoundError();
    }

    //Make sure the order belongs to the user
    if (order.userId !== req.currentUser!.id) {
      throw new NotAuthorizedError();
    }
    //Make sure the order is not cancelled
    if (order.status === OrderStatus.Cancelled) {
      throw new BadRequestError('Cannot pay for a cancelled order');
    }
    //Make sure the order has not been paid already
    const existingPayment = await Payment.findOne({ orderId });
    if (existingPayment) {
      throw new BadRequestError('Order has already been paid');
    }

    //Create the charge with Stripe
    //The idempotency key makes Stripe return the same charge (instead of charging again)
    //if the same request (same order + same card token) reaches Stripe twice, e.g. a double click.
    //The token is part of the key so a retry with a new card after a decline still works.
    const charge = await stripe.charges.create(
      {
        currency: 'usd',
        amount: order.price * 100, //Stripe works with cents
        source: token,
      },
      { idempotencyKey: `${orderId}-${token}` }
    );

    //If the charge is successful, we can create a payment record in our database
    const payment = Payment.build({
      orderId,
      stripeId: charge.id,
    });

    try {
      await payment.save();
    } catch (err: any) {
      //Duplicate key: a concurrent request already saved the payment for this order
      if (err?.code === 11000) {
        //If that request used a different charge, refund this one so the customer only pays once
        const saved = await Payment.findOne({ orderId });
        if (saved && saved.stripeId !== charge.id) {
          await stripe.refunds.create({ charge: charge.id });
        }
        throw new BadRequestError('Order has already been paid');
      }
      throw err;
    }

    const eventData = {
      id: payment.id,
      orderId: payment.orderId,
      stripeId: payment.stripeId,
    };

    //Publish to Kafka, keyed by order id
    await new PaymentCreatedPublisherKafka(kafkaWrapper.producer).publish(
      eventData,
      payment.orderId
    );
    console.log('Payment created event published to Kafka');

    res.status(201).send({ id: payment.id });
  }
);

export { router as createChargeRouter };
