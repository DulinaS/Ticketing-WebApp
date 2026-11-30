import mongoose from 'mongoose';
import { Payment } from '../payment';

it('does not allow two payments for the same order', async () => {
  const orderId = new mongoose.Types.ObjectId().toHexString();
  await Payment.init(); //Make sure indexes are built

  await Payment.build({ orderId, stripeId: 'ch_1' }).save();

  await expect(
    Payment.build({ orderId, stripeId: 'ch_2' }).save()
  ).rejects.toThrow();
});
