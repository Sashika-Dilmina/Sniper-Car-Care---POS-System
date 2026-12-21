const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const pool = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const { sendReson8Message } = require('../services/reson8Service');
const { formatPhoneNumber, buildFeedbackUrl } = require('../utils/customerLinkUtils');
const { getBathaqueLoyalty, redeemBathaqueFreeWash, revokeLoyaltyStampsForOrder } = require('../utils/bathaqueLoyalty');
const { notifyOrderPaid } = require('../services/appleWalletService');

// @desc    Create payment intent
// @route   POST /api/payments/create-intent
// @access  Private
const createPaymentIntent = asyncHandler(async (req, res) => {
  const { order_id, amount, payment_method } = req.body;

  if (!order_id || !amount) {
    return res.status(400).json({ message: 'Order ID and amount are required' });
  }

  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100), // Convert to cents
      currency: 'aed',
      payment_method_types: payment_method ? [payment_method] : ['card'],
      metadata: {
        order_id: order_id.toString()
      }
    });

    res.json({
      client_secret: paymentIntent.client_secret,
      payment_intent_id: paymentIntent.id
    });
  } catch (error) {
    res.status(400).json({ message: 'Payment intent creation failed', error: error.message });
  }
});

// @desc    Confirm payment
// @route   POST /api/payments/confirm
// @access  Private
const confirmPayment = asyncHandler(async (req, res) => {
  const { order_id, payment_intent_id, amount, method } = req.body;

  if (!order_id || !payment_intent_id || !amount) {
    return res.status(400).json({ message: 'Order ID, payment intent ID, and amount are required' });
  }

  try {
    // Confirm payment with Stripe
    const paymentIntent = await stripe.paymentIntents.confirm(payment_intent_id);

    if (paymentIntent.status === 'succeeded') {
      const connection = await pool.getConnection();
      await connection.beginTransaction();

      try {
        // Record payment
        await connection.query(
          'INSERT INTO payments (order_id, amount, method, status, stripe_payment_id) VALUES (?, ?, ?, ?, ?)',
          [order_id, amount, method || 'card', 'completed', payment_intent_id]
        );

        // Update order payment status
        const [orders] = await connection.query(
          'SELECT total, status, vip_booking_id FROM orders WHERE id = ?',
          [order_id]
        );

        if (orders.length > 0) {
          const orderTotal = parseFloat(orders[0].total);
          const [payments] = await connection.query(
            'SELECT SUM(amount) as total_paid FROM payments WHERE order_id = ? AND status = "completed"',
            [order_id]
          );

          const totalPaid = parseFloat(payments[0].total_paid || 0) + parseFloat(amount);

          const newPaymentStatus = totalPaid >= orderTotal ? 'paid' : 'partial';
          await connection.query(
            'UPDATE orders SET payment_status = ? WHERE id = ?',
            [newPaymentStatus, order_id]
          );

          // If payment status becomes "paid", automatically start VIP service if it's a VIP booking (only if order is not completed)
          if (newPaymentStatus === 'paid' && orders[0].vip_booking_id !== null && orders[0].vip_booking_id !== undefined && orders[0].status !== 'completed') {
            await connection.query(
              `UPDATE orders 
               SET status = 'processing', 
                   service_started_at = COALESCE(service_started_at, CURRENT_TIMESTAMP) 
               WHERE id = ?`,
              [order_id]
            );
            await connection.query(
              `UPDATE vip_bookings SET status = 'in_progress' WHERE id = ?`,
              [orders[0].vip_booking_id]
            );
            console.log(`[VIP] Auto-started service for VIP booking ${orders[0].vip_booking_id} after Stripe payment`);
          }

        }

        await connection.commit();
        connection.release();

        res.json({
          message: 'Payment confirmed successfully',
          payment_intent: paymentIntent
        });
      } catch (error) {
        await connection.rollback();
        connection.release();
        if (error.code === 'ER_DUP_ENTRY') {
          return res.json({
            message: 'Payment confirmed successfully',
            payment_intent: paymentIntent
          });
        }
        throw error;
      }
    } else {
      res.status(400).json({ message: 'Payment not succeeded', status: paymentIntent.status });
    }
  } catch (error) {
    res.status(400).json({ message: 'Payment confirmation failed', error: error.message });
  }
});

// @desc    Get payments for order
// @route   GET /api/payments/order/:order_id
// @access  Private
const getOrderPayments = asyncHandler(async (req, res) => {
  const { order_id } = req.params;

  const [payments] = await pool.query(
    'SELECT * FROM payments WHERE order_id = ? ORDER BY created_at DESC',
    [order_id]
  );

  res.json({ payments });
});

// @desc    Process manual payment (cash, etc.)
// @route   POST /api/payments/manual
// @access  Private
const processManualPayment = asyncHandler(async (req, res) => {
  const { order_id, amount, method, status = 'completed', discount = 0, splits } = req.body;

  if (!order_id || amount === undefined || !method) {
    return res.status(400).json({ message: 'Order ID, amount, and method are required' });
  }

  const connection = await pool.getConnection();
  await connection.beginTransaction();

  try {
    // Safety check: If order is already fully paid and total payments cover order total, return early
    const [existingOrder] = await connection.query(
      'SELECT total, payment_status FROM orders WHERE id = ?',
      [order_id]
    );
    if (existingOrder.length > 0 && existingOrder[0].payment_status === 'paid' && method !== 'free') {
      const [existingPayments] = await connection.query(
        'SELECT SUM(amount) as total_paid FROM payments WHERE order_id = ? AND status = "completed"',
        [order_id]
      );
      const totalPaid = parseFloat(existingPayments[0].total_paid || 0);
      const orderTotal = parseFloat(existingOrder[0].total || 0);
      if (totalPaid >= orderTotal && orderTotal > 0) {
        await connection.rollback();
        connection.release();
        return res.json({
          message: 'Order is already fully paid',
          deduplicated: true
        });
      }
    }

    const discountVal = parseFloat(discount || 0);
    if (discountVal > 0) {
      const [orderRows] = await connection.query(
        'SELECT total, discount FROM orders WHERE id = ?',
        [order_id]
      );
      if (orderRows.length > 0) {
        const currentTotal = parseFloat(orderRows[0].total);
        const currentDiscount = parseFloat(orderRows[0].discount || 0);
        
        // Strictly enforce: No full 100% discount. Max discount allowed is currentTotal - 1
        if (discountVal >= currentTotal) {
          await connection.rollback();
          connection.release();
          const maxAllowed = Math.max(0, currentTotal - 1);
          return res.status(400).json({ 
            message: `Full discount is not allowed. Maximum discount allowed is AED ${maxAllowed.toFixed(2)}` 
          });
        }

        const newTotal = Math.max(0, currentTotal - discountVal);
        const newDiscount = currentDiscount + discountVal;
        
        await connection.query(
          'UPDATE orders SET total = ?, discount = ? WHERE id = ?',
          [newTotal, newDiscount, order_id]
        );

        // Orders with a discount must not receive a wash stamp (revoke if already stamped on completion)
        if (method !== 'free') {
          await revokeLoyaltyStampsForOrder(connection, order_id);
        }
      }
    }

    if (method === 'free') {
      const [ordRows] = await connection.query(
        'SELECT o.bathaque_id, o.customer_id, o.loyalty_stamped, o.payment_status, o.total, c.bathaque_id as cust_bathaque_id FROM orders o LEFT JOIN customers c ON o.customer_id = c.id WHERE o.id = ?',
        [order_id]
      );
      if (ordRows.length === 0) {
        await connection.rollback();
        connection.release();
        return res.status(404).json({ message: 'Order not found' });
      }
      const ordRow = ordRows[0];

      // Prevent duplicate redemption if order is already redeemed as free wash
      if (ordRow.payment_status === 'free') {
        await connection.rollback();
        connection.release();
        return res.json({ success: true, message: 'Free wash already redeemed for this order', deduplicated: true });
      }

      const targetBathaque = req.body.bathaque_id
        ? req.body.bathaque_id.toString().trim()
        : (ordRow.bathaque_id || ordRow.cust_bathaque_id || null);
      const targetCustomerId = ordRow.customer_id || null;

      if (!targetBathaque && !targetCustomerId) {
        await connection.rollback();
        connection.release();
        return res.status(400).json({ message: 'Free wash redemption requires a registered customer or eligible Bathaque ID.' });
      }

      // If this unpaid order already added +1 stamp when marked Completed, revoke that stamp first
      // so the order does not count as its own paid wash or award a phantom stamp.
      if (Number(ordRow.loyalty_stamped) > 0 && Number(ordRow.loyalty_stamped) !== 3) {
        await revokeLoyaltyStampsForOrder(connection, order_id);
      }

      let remainingPendingFreeWashes = 0;

      if (targetBathaque) {
        const loyalty = await getBathaqueLoyalty(connection, targetBathaque);
        if (!loyalty || loyalty.wash_stamps < 5) {
          await connection.rollback();
          connection.release();
          return res.status(400).json({
            message: `Bathaque ID ${targetBathaque} has no pending free wash available for this order (${(loyalty?.wash_stamps || 0) % 5}/5 stamps).`
          });
        }

        const redeemResult = await redeemBathaqueFreeWash(connection, targetBathaque);
        remainingPendingFreeWashes = redeemResult?.pending_free_washes || 0;

        if (targetCustomerId) {
          try {
            const { resetWashStamps } = require('../utils/loyaltyStamps');
            await resetWashStamps(connection, targetCustomerId);
          } catch (syncErr) {
            console.warn('[Loyalty] Could not sync customer wash_stamps on Bathaque free redemption:', syncErr.message);
          }
        }
      } else {
        const { getWashStamps, resetWashStamps } = require('../utils/loyaltyStamps');
        const currentStamps = await getWashStamps(connection, targetCustomerId);
        if (currentStamps < 5) {
          await connection.rollback();
          connection.release();
          return res.status(400).json({
            message: `Customer has no pending free wash available for this order (${currentStamps % 5}/5 stamps).`
          });
        }
        const redeemResult = await resetWashStamps(connection, targetCustomerId);
        remainingPendingFreeWashes = Math.floor((redeemResult?.wash_stamps || 0) / 5);
      }

      // Update order total to 0.00 and payment_status to 'free'.
      // Keep the original value in discount (assigned before total is zeroed) so reports show the free-wash value.
      await connection.query(
        `UPDATE orders
         SET bathaque_id = COALESCE(?, bathaque_id),
             discount = COALESCE(discount, 0) + IF(payment_status = 'free', 0, COALESCE(total, 0)),
             total = 0.00,
             payment_status = 'free',
             loyalty_stamped = 1,
             status = IF(status = 'cancelled', status, 'completed'),
             service_completed_at = COALESCE(service_completed_at, CURRENT_TIMESTAMP)
         WHERE id = ?`,
        [targetBathaque, order_id]
      );

      // Remove any prior pending payment rows
      await connection.query('DELETE FROM payments WHERE order_id = ? AND status = "pending"', [order_id]);

      // Record completed free payment entry
      await connection.query(
        'INSERT INTO payments (order_id, amount, method, status) VALUES (?, 0.00, "free", "completed")',
        [order_id]
      );

      await connection.commit();
      connection.release();
      notifyOrderPaid(order_id).catch(() => {});
      return res.json({
        success: true,
        message: remainingPendingFreeWashes > 0
          ? `Free wash redeemed! Customer still has ${remainingPendingFreeWashes} pending free wash(es) remaining.`
          : 'Free wash redeemed successfully!',
        remaining_pending_free_washes: remainingPendingFreeWashes
      });
    }

    if (method === 'credit') {
      const [orderRow] = await connection.query('SELECT customer_id, vip_booking_id FROM orders WHERE id = ?', [order_id]);
      let customerId = orderRow.length > 0 ? orderRow[0].customer_id : null;
      if (!customerId && orderRow.length > 0 && orderRow[0].vip_booking_id) {
        const [vipRow] = await connection.query('SELECT vip_customer_id FROM vip_bookings WHERE id = ?', [orderRow[0].vip_booking_id]);
        if (vipRow.length > 0) customerId = vipRow[0].vip_customer_id;
      }
      if (!customerId) {
        await connection.rollback();
        connection.release();
        return res.status(400).json({ message: 'Credit payment requires a registered customer on this order.' });
      }

      const creditAmount = parseFloat(amount || 0);

      // 1. Insert or update customer_credits
      const [existingCredit] = await connection.query('SELECT id FROM customer_credits WHERE order_id = ?', [order_id]);
      if (existingCredit.length > 0) {
        await connection.query(
          'UPDATE customer_credits SET customer_id = ?, amount = ?, remaining_amount = ?, status = "unpaid" WHERE id = ?',
          [customerId, creditAmount, creditAmount, existingCredit[0].id]
        );
      } else {
        await connection.query(
          'INSERT INTO customer_credits (customer_id, order_id, amount, remaining_amount, status) VALUES (?, ?, ?, ?, "unpaid")',
          [customerId, order_id, creditAmount, creditAmount]
        );
      }

      // 2. Remove any prior pending payment rows for this order
      await connection.query('DELETE FROM payments WHERE order_id = ? AND status = "pending"', [order_id]);

      // 3. Record completed payment entry with method 'credit'
      const [existingCreditPayment] = await connection.query('SELECT id FROM payments WHERE order_id = ? AND method = "credit"', [order_id]);
      if (existingCreditPayment.length > 0) {
        await connection.query('UPDATE payments SET amount = ?, status = "completed" WHERE id = ?', [creditAmount, existingCreditPayment[0].id]);
      } else {
        await connection.query('INSERT INTO payments (order_id, amount, method, status) VALUES (?, ?, "credit", "completed")', [order_id, creditAmount]);
      }

      // 4. Update order payment_status to 'credit' and ensure status is completed
      await connection.query(
        `UPDATE orders 
         SET payment_status = 'credit', 
             status = IF(status = 'cancelled', status, 'completed'),
             service_completed_at = COALESCE(service_completed_at, CURRENT_TIMESTAMP) 
         WHERE id = ?`,
        [order_id]
      );

      await connection.commit();
      connection.release();
      return res.json({ success: true, message: 'Credit payment recorded successfully' });
    }

    if (method === 'multiple' && Array.isArray(splits) && splits.length > 0) {
      // Remove any prior pending payment rows for this order before inserting split payments
      await connection.query('DELETE FROM payments WHERE order_id = ? AND status = "pending"', [order_id]);

      // Process multiple split payments
      for (const split of splits) {
        const splitAmt = parseFloat(split.amount || 0);
        if (splitAmt > 0 && split.method) {
          // Check for duplicate insert in last 10 seconds
          const [recentDup] = await connection.query(
            'SELECT id FROM payments WHERE order_id = ? AND method = ? AND amount = ? AND status = "completed" AND created_at >= TIMESTAMPADD(SECOND, -10, CURRENT_TIMESTAMP) LIMIT 1',
            [order_id, split.method, splitAmt]
          );

          if (recentDup.length === 0) {
            await connection.query(
              'INSERT INTO payments (order_id, amount, method, status) VALUES (?, ?, ?, ?)',
              [order_id, splitAmt, split.method, status]
            );
          }
        }
      }
    } else {
      // Check for duplicate single payment insert in last 10 seconds
      const [recentDup] = await connection.query(
        'SELECT id FROM payments WHERE order_id = ? AND method = ? AND amount = ? AND status = "completed" AND created_at >= TIMESTAMPADD(SECOND, -10, CURRENT_TIMESTAMP) LIMIT 1',
        [order_id, method, amount]
      );

      if (recentDup.length === 0) {
        // Check if there is an existing pending payment record
        const [pendingPayments] = await connection.query(
          'SELECT id FROM payments WHERE order_id = ? AND status = "pending" LIMIT 1',
          [order_id]
        );

        if (pendingPayments.length > 0 && status === 'completed') {
          // Update existing pending payment to completed
          await connection.query(
            'UPDATE payments SET amount = ?, method = ?, status = "completed" WHERE id = ?',
            [amount, method, pendingPayments[0].id]
          );
        } else {
          // Record payment
          await connection.query(
            'INSERT INTO payments (order_id, amount, method, status) VALUES (?, ?, ?, ?)',
            [order_id, amount, method, status]
          );
        }
      }
    }

    // Update order payment status
    const [orders] = await connection.query(
      'SELECT total, status, vip_booking_id FROM orders WHERE id = ?',
      [order_id]
    );

    if (orders.length > 0) {
      const orderTotal = parseFloat(orders[0].total);
      const [payments] = await connection.query(
        'SELECT SUM(amount) as total_paid FROM payments WHERE order_id = ? AND status = "completed"',
        [order_id]
      );

      const totalPaid = parseFloat(payments[0].total_paid || 0);

      const isFreeWash = method === 'free' || orderTotal === 0;
      const newPaymentStatus = isFreeWash ? 'free' : (totalPaid >= orderTotal ? 'paid' : (totalPaid > 0 ? 'partial' : 'pending'));
      await connection.query(
        'UPDATE orders SET payment_status = ? WHERE id = ?',
        [newPaymentStatus, order_id]
      );

      // If payment status becomes "paid", automatically start VIP service if it's a VIP booking (only if order is not completed)
      if (newPaymentStatus === 'paid' && orders[0].vip_booking_id !== null && orders[0].vip_booking_id !== undefined && orders[0].status !== 'completed') {
        await connection.query(
          `UPDATE orders 
           SET status = 'processing', 
               service_started_at = COALESCE(service_started_at, CURRENT_TIMESTAMP) 
           WHERE id = ?`,
          [order_id]
        );
        await connection.query(
          `UPDATE vip_bookings SET status = 'in_progress' WHERE id = ?`,
          [orders[0].vip_booking_id]
        );
        console.log(`[VIP] Auto-started service for VIP booking ${orders[0].vip_booking_id} after manual payment`);
      }

      }

    await connection.commit();
    connection.release();

    notifyOrderPaid(order_id).catch(() => {});

    res.json({ message: 'Manual payment processed successfully' });
  } catch (error) {
    await connection.rollback();
    connection.release();
    throw error;
  }
});

module.exports = {
  createPaymentIntent,
  confirmPayment,
  getOrderPayments,
  processManualPayment
};

