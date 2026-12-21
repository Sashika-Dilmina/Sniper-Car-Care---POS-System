const pool = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const { sendReson8Message } = require('../services/reson8Service');
const { formatPhoneNumber, buildFeedbackUrl, buildPaymentUrl } = require('../utils/customerLinkUtils');
const { ensureBathaqueLoyalty, getBathaqueLoyalty, incrementBathaqueStamp, redeemBathaqueFreeWash } = require('../utils/bathaqueLoyalty');
const { notifyOrderCreated, notifyOrderCompleted } = require('../services/appleWalletService');

// @desc    Get all orders
// @route   GET /api/orders
// @access  Private
const getOrders = asyncHandler(async (req, res) => {
  const { status, payment_status, customer_id, date, service_time, limit } = req.query;
  let query = `
    SELECT o.*, 
           COALESCE(o.bathaque_id, c.bathaque_id) as bathaque_id,
           COALESCE(c.name, vc.name) as customer_name, 
           COALESCE(c.phone, vc.phone) as customer_phone,
           COALESCE(c.vehicle_plate, vc.vehicle_model) as vehicle_plate,
           COALESCE(c.vehicle_type, vc.vehicle_type) as vehicle_type,
           cc.status as credit_status,
           cc.remaining_amount as credit_remaining,
           cc.amount as credit_amount,
           (
             SELECT GROUP_CONCAT(DISTINCT 
               CASE 
                 WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'TAP'
                 WHEN p.method IN ('mastercard', 'master_card', 'master') THEN 'card'
                 ELSE p.method
               END
             )
             FROM payments p 
             WHERE p.order_id = o.id AND p.status = 'completed'
           ) as payment_methods,
           (
             SELECT GROUP_CONCAT(DISTINCT 
               CASE 
                 WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'TAP'
                 WHEN p.method IN ('mastercard', 'master_card', 'master') THEN 'card'
                 ELSE p.method
               END
             )
             FROM payments p 
             WHERE p.order_id = o.id AND p.status = 'completed'
           ) as payment_method,
           -- Service time: Duration from service start to service completion
           -- Start: o.service_started_at (fallback: o.created_at)
           -- End: o.service_completed_at (if completed) or CURRENT_TIMESTAMP (if in progress)
             CASE 
                -- Bypasses service time calculation for product-only orders
                WHEN NOT EXISTS (
                  SELECT 1 FROM order_items oi 
                  JOIN products p ON oi.product_id = p.id 
                  WHERE oi.order_id = o.id AND (p.category LIKE '%Service%' OR p.category = 'VIP' OR p.name LIKE '%Service%' OR p.name LIKE '%Wash%')
                ) AND EXISTS (
                  SELECT 1 FROM order_items oi2 WHERE oi2.order_id = o.id
                ) THEN NULL
               WHEN o.service_started_at IS NOT NULL AND o.service_completed_at IS NOT NULL THEN
                 GREATEST(0, TIMESTAMPDIFF(MINUTE, o.service_started_at, o.service_completed_at))
               WHEN o.status = 'completed' AND o.service_completed_at IS NOT NULL THEN
                 GREATEST(0, TIMESTAMPDIFF(MINUTE, COALESCE(o.service_started_at, o.created_at), o.service_completed_at))
               WHEN o.status = 'completed' THEN
                 GREATEST(0, TIMESTAMPDIFF(MINUTE, COALESCE(o.service_started_at, o.created_at), CURRENT_TIMESTAMP))
               WHEN o.status IN ('pending', 'processing') THEN
                 GREATEST(0, TIMESTAMPDIFF(MINUTE, COALESCE(o.service_started_at, o.created_at), CURRENT_TIMESTAMP))
               ELSE NULL
             END as service_time_minutes
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
    LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
    LEFT JOIN customer_credits cc ON o.id = cc.order_id
    WHERE 1=1
  `;
  const params = [];

  if (status) {
    if (status === 'pending') {
      query += " AND o.status IN ('pending', 'processing')";
    } else {
      query += ' AND o.status = ?';
      params.push(status);
    }
  }

  if (payment_status) {
    query += ' AND o.payment_status = ?';
    params.push(payment_status);
  }

  if (customer_id) {
    query += ' AND o.customer_id = ?';
    params.push(customer_id);
  }

  if (date) {
    query += ' AND DATE(o.created_at) = ?';
    params.push(date);
  } else if (req.user && req.user.role === 'staff') {
    const [active] = await pool.query("SELECT DATE_FORMAT(opened_at, '%Y-%m-%d %H:%i:%s') as opened_at FROM cash_registers WHERE status = 'open' LIMIT 1");
    if (active.length > 0) {
      query += ' AND o.created_at >= ?';
      params.push(active[0].opened_at);
    } else {
      query += ' AND o.created_at >= CURDATE() AND o.created_at < CURDATE() + INTERVAL 1 DAY';
    }
  }



  // Filter by service time at SQL level
  if (service_time === 'fast') {
    query += ` AND o.status = 'completed' 
               AND TIMESTAMPDIFF(MINUTE, COALESCE(o.service_started_at, o.created_at), COALESCE(o.service_completed_at, o.updated_at)) < 30`;
  } else if (service_time === 'slow') {
    query += ` AND o.status = 'completed' 
               AND TIMESTAMPDIFF(MINUTE, COALESCE(o.service_started_at, o.created_at), COALESCE(o.service_completed_at, o.updated_at)) >= 30`;
  }

  query += ' ORDER BY o.created_at DESC';

  if (limit && !isNaN(limit)) {
    query += ` LIMIT ${parseInt(limit)}`;
  }

  const [orders] = await pool.query(query, params);

  // Batch fetch order items and payments in parallel for ultra-fast response
  if (orders.length > 0) {
    const orderIds = orders.map(o => o.id);
    const [itemsResult, paymentsResult] = await Promise.all([
      pool.query(`
        SELECT oi.*, p.name as product_name, p.category, p.price as unit_price
        FROM order_items oi
        LEFT JOIN products p ON oi.product_id = p.id
        WHERE oi.order_id IN (?)
      `, [orderIds]),
      pool.query(`
        SELECT order_id, amount, method, status
        FROM payments
        WHERE order_id IN (?) AND status = 'completed'
        ORDER BY id ASC
      `, [orderIds])
    ]);

    const allItems = itemsResult[0];
    const allPayments = paymentsResult[0];

    const itemsByOrderId = {};
    for (const item of allItems) {
      if (!itemsByOrderId[item.order_id]) {
        itemsByOrderId[item.order_id] = [];
      }
      itemsByOrderId[item.order_id].push(item);
    }

    const paymentsByOrderId = {};
    for (const p of allPayments) {
      if (!paymentsByOrderId[p.order_id]) {
        paymentsByOrderId[p.order_id] = [];
      }
      paymentsByOrderId[p.order_id].push({
        method: p.method,
        amount: parseFloat(p.amount || 0)
      });
    }

    for (let order of orders) {
      order.items = itemsByOrderId[order.id] || [];
      order.payments = paymentsByOrderId[order.id] || [];
    }
  }

  res.json({ orders });
});

// @desc    Get single order
// @route   GET /api/orders/:id
// @access  Private
const getOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const [orders] = await pool.query(`
    SELECT o.*, 
           COALESCE(o.bathaque_id, c.bathaque_id) as bathaque_id,
           COALESCE(c.name, vc.name) as customer_name, 
           COALESCE(c.phone, vc.phone) as customer_phone,
           COALESCE(c.vehicle_plate, vc.vehicle_model) as vehicle_plate,
           COALESCE(c.vehicle_type, vc.vehicle_type) as vehicle_type,
           cc.status as credit_status,
           cc.remaining_amount as credit_remaining,
           (
             SELECT GROUP_CONCAT(DISTINCT 
               CASE 
                 WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'TAP'
                 WHEN p.method IN ('mastercard', 'master_card', 'master') THEN 'card'
                 ELSE p.method
               END
             )
             FROM payments p 
             WHERE p.order_id = o.id AND p.status = 'completed'
           ) as payment_methods,
           (
             SELECT GROUP_CONCAT(DISTINCT 
               CASE 
                 WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'TAP'
                 WHEN p.method IN ('mastercard', 'master_card', 'master') THEN 'card'
                 ELSE p.method
               END
             )
             FROM payments p 
             WHERE p.order_id = o.id AND p.status = 'completed'
           ) as payment_method
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
    LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
    LEFT JOIN customer_credits cc ON o.id = cc.order_id
    WHERE o.id = ?
  `, [id]);

  if (orders.length === 0) {
    return res.status(404).json({ message: 'Order not found' });
  }

  const order = orders[0];

  // Fetch Loyalty info (Bathaque pool if linked, otherwise customer wash_stamps)
  if (order.bathaque_id) {
    try {
      order.bathaque_loyalty = await getBathaqueLoyalty(pool, order.bathaque_id);
    } catch (bErr) {
      console.error('[Order] Error fetching bathaque loyalty:', bErr.message);
    }
  } else if (order.customer_id) {
    try {
      const { getWashStamps } = require('../utils/loyaltyStamps');
      const custStamps = await getWashStamps(pool, order.customer_id);
      const pendingFree = Math.floor(custStamps / 5);
      const currentStamps = custStamps % 5;
      order.customer_loyalty = {
        customer_id: order.customer_id,
        wash_stamps: custStamps,
        current_stamps: currentStamps,
        pending_free_washes: pendingFree,
        available_free_washes: pendingFree,
        is_free_eligible: pendingFree > 0,
        is_eligible_for_free: pendingFree > 0,
        stamps_needed: 5 - currentStamps
      };
    } catch (lErr) {
      console.error('[Order] Error fetching customer loyalty:', lErr.message);
    }
  }

  // Compute how many pending free washes can be redeemed on THIS order
  // (excluding this order's own +1 stamp if it was already marked Completed before payment)
  const activeLoyalty = order.bathaque_loyalty || order.customer_loyalty;
  if (activeLoyalty) {
    const rawStamps = Number(activeLoyalty.wash_stamps) || 0;
    const isUnpaidStampedOrder =
      Number(order.loyalty_stamped) > 0 &&
      Number(order.loyalty_stamped) !== 3 &&
      order.payment_status !== 'paid' &&
      order.payment_status !== 'free';
    const effectiveStampsForThisOrder = isUnpaidStampedOrder ? Math.max(0, rawStamps - 1) : rawStamps;
    const redeemableFreeWashes = Math.floor(effectiveStampsForThisOrder / 5);
    activeLoyalty.redeemable_free_washes = redeemableFreeWashes;
    activeLoyalty.can_redeem_on_order = redeemableFreeWashes > 0;
  }

  // Get order items
  const [items] = await pool.query(`
    SELECT oi.*, p.name as product_name, p.category, p.price as unit_price
    FROM order_items oi
    LEFT JOIN products p ON oi.product_id = p.id
    WHERE oi.order_id = ?
  `, [id]);

  order.items = items;

  // If order items list is empty (e.g. website service bookings), try to populate from services
  if (items.length === 0) {
    const [services] = await pool.query(
      'SELECT id, service_name, price FROM services WHERE order_id = ?',
      [id]
    );
    if (services.length > 0) {
      order.items = services.map(s => ({
        id: `svc_${s.id}`,
        product_id: null,
        product_name: order.payment_status === 'free' ? `${s.service_name} (Free Wash)` : s.service_name,
        quantity: 1,
        price: order.payment_status === 'free' ? 0.00 : s.price,
        category: 'Services',
        unit_price: order.payment_status === 'free' ? 0.00 : s.price
      }));
    }
  }

  // Get payments
  const [payments] = await pool.query('SELECT * FROM payments WHERE order_id = ? ORDER BY created_at ASC', [id]);
  order.payments = payments;

  res.json({ order });
});

// @desc    Create order
// @route   POST /api/orders
// @access  Private
const createOrder = asyncHandler(async (req, res) => {
  const { customer_id, items, total, discount, bathaque_id, payment_method } = req.body;

  if (!items || items.length === 0) {
    return res.status(400).json({ message: 'Order items are required' });
  }

  if (total === undefined || total === null) {
    return res.status(400).json({ message: 'Total amount is required' });
  }

  const connection = await pool.getConnection();
  await connection.beginTransaction();

  try {
    // Resolve Bathaque ID
    let orderBathaqueId = bathaque_id ? bathaque_id.toString().trim() : null;
    if (!orderBathaqueId && customer_id) {
      const [cRows] = await connection.query('SELECT bathaque_id FROM customers WHERE id = ?', [customer_id]);
      if (cRows.length > 0 && cRows[0].bathaque_id) {
        orderBathaqueId = cRows[0].bathaque_id;
      }
    }

    const isFreeWashCheckout = payment_method === 'free' || parseFloat(total) === 0;
    if (isFreeWashCheckout && payment_method === 'free') {
      if (orderBathaqueId) {
        const loyalty = await getBathaqueLoyalty(connection, orderBathaqueId);
        if (!loyalty || loyalty.wash_stamps < 5) {
          await connection.rollback();
          connection.release();
          return res.status(400).json({ 
            message: `Bathaque ID ${orderBathaqueId} has no pending free wash available (${(loyalty?.wash_stamps || 0) % 5}/5 stamps).` 
          });
        }
      } else if (customer_id) {
        const { getWashStamps } = require('../utils/loyaltyStamps');
        const custStamps = await getWashStamps(connection, customer_id);
        if (custStamps < 5) {
          await connection.rollback();
          connection.release();
          return res.status(400).json({ 
            message: `Customer has no pending free wash available (${custStamps % 5}/5 stamps).` 
          });
        }
      } else {
        await connection.rollback();
        connection.release();
        return res.status(400).json({ message: 'Free wash checkout requires a registered customer or eligible Bathaque ID.' });
      }
    }

    // Verify stock and check if any product is a service
    let hasService = false;
    for (let item of items) {
      const [prodRows] = await connection.query('SELECT name, stock, category FROM products WHERE id = ?', [item.product_id]);
      if (prodRows.length > 0) {
        const prod = prodRows[0];
        const cat = (prod.category || '').toLowerCase();
        const pName = (prod.name || '').toLowerCase();
        const isService = cat.includes('service') || cat === 'vip' || pName.includes('service') || pName.includes('wash');
        if (isService) {
          hasService = true;
        } else {
          // Verify stock limit
          if (prod.stock < item.quantity) {
            await connection.rollback();
            connection.release();
            return res.status(400).json({ message: `Insufficient stock for product ${prod.name}. Available: ${prod.stock}` });
          }
        }
      }
    }

    let finalTotal = isFreeWashCheckout ? 0.00 : parseFloat(total);
    let finalDiscount = isFreeWashCheckout ? 0.00 : parseFloat(discount || 0);

    // Calculate gross subtotal of items
    const grossSubtotal = items.reduce((sum, item) => sum + (parseFloat(item.price || 0) * (parseInt(item.quantity, 10) || 1)), 0);

    // Strictly enforce: No full 100% discount for normal sales. Max discount allowed is grossSubtotal - 1
    if (!isFreeWashCheckout && grossSubtotal > 0 && finalDiscount >= grossSubtotal) {
      await connection.rollback();
      connection.release();
      const maxAllowed = Math.max(0, grossSubtotal - 1);
      return res.status(400).json({ 
        message: `Full discount is not allowed. Maximum discount allowed is AED ${maxAllowed.toFixed(2)}` 
      });
    }

    let hasVip = false;
    let vipServiceName = '';
    
    for (let item of items) {
      const [prodRows] = await connection.query('SELECT name, category FROM products WHERE id = ?', [item.product_id]);
      if (prodRows.length > 0) {
        const prod = prodRows[0];
        if (prod.category === 'VIP' || prod.name.toLowerCase().includes('vip')) {
          hasVip = true;
          vipServiceName = prod.name;
          break;
        }
      }
    }
    
    let vipBookingId = null;
    if (hasVip && customer_id) {
      try {
        const [custRows] = await connection.query('SELECT name, phone, vehicle_plate, vehicle_type FROM customers WHERE id = ?', [customer_id]);
        if (custRows.length > 0) {
          const cust = custRows[0];
          const [existingVip] = await connection.query('SELECT id FROM vip_customers WHERE phone = ?', [cust.phone]);
          let vipCustomerId;
          if (existingVip.length > 0) {
            vipCustomerId = existingVip[0].id;
          } else {
            const [insertVip] = await connection.query(
              'INSERT INTO vip_customers (name, phone, vehicle_model, vehicle_type) VALUES (?, ?, ?, ?)',
              [cust.name, cust.phone, cust.vehicle_plate || 'N/A', cust.vehicle_type || 'Saloon']
            );
            vipCustomerId = insertVip.insertId;
          }
          
          const localToday = new Date();
          const yyyy = localToday.getFullYear();
          const mm = String(localToday.getMonth() + 1).padStart(2, '0');
          const dd = String(localToday.getDate()).padStart(2, '0');
          const todayDate = `${yyyy}-${mm}-${dd}`;
          
          const [bookingResult] = await connection.query(
            'INSERT INTO vip_bookings (vip_customer_id, service_type, appointment_date, appointment_time, status, notes) VALUES (?, ?, ?, ?, ?, ?)',
            [vipCustomerId, vipServiceName, todayDate, '09:00', 'pending', 'Created via POS Sells screen']
          );
          vipBookingId = bookingResult.insertId;
        }
      } catch (err) {
        console.error('Error creating VIP booking from POS checkout:', err);
      }
    }

    const orderStatus = hasService ? 'processing' : 'completed';
    const paymentStatus = (finalTotal === 0 || isFreeWashCheckout) ? 'free' : 'pending';

    // Create order using MySQL CURRENT_TIMESTAMP for exact server time synchronization
    let orderResult;
    if (hasService) {
      [orderResult] = await connection.query(
        'INSERT INTO orders (customer_id, bathaque_id, total, discount, status, payment_status, service_started_at, service_completed_at, vip_booking_id) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, NULL, ?)',
        [customer_id || null, orderBathaqueId, finalTotal, finalDiscount, orderStatus, paymentStatus, vipBookingId]
      );
    } else {
      [orderResult] = await connection.query(
        'INSERT INTO orders (customer_id, bathaque_id, total, discount, status, payment_status, service_started_at, service_completed_at, vip_booking_id) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?)',
        [customer_id || null, orderBathaqueId, finalTotal, finalDiscount, orderStatus, paymentStatus, vipBookingId]
      );
    }

    const orderId = orderResult.insertId;

    if (finalTotal === 0 || paymentStatus === 'free') {
      await connection.query(
        'INSERT INTO payments (order_id, amount, method, status) VALUES (?, 0.00, "free", "completed")',
        [orderId]
      );
      if (orderBathaqueId) {
        await redeemBathaqueFreeWash(connection, orderBathaqueId);
      }
      if (customer_id) {
        try {
          const { resetWashStamps } = require('../utils/loyaltyStamps');
          await resetWashStamps(connection, customer_id);
        } catch (syncErr) {
          console.warn('[Order] Could not sync customer wash_stamps on free order creation:', syncErr.message);
        }
      }
      try {
        await connection.query('UPDATE orders SET loyalty_stamped = 1 WHERE id = ?', [orderId]);
      } catch (stampErr) {
        // column may not exist in older schema
      }
    }

    // Fetch customer vehicle type if customer_id exists
    let vehicleType = 'Saloon';
    if (customer_id) {
      const [custRows] = await connection.query('SELECT vehicle_type FROM customers WHERE id = ?', [customer_id]);
      if (custRows.length > 0 && custRows[0].vehicle_type) {
        const val = custRows[0].vehicle_type.toString().trim();
        if (val === 'Saloon' || val === '4x4') {
          vehicleType = val;
        } else if (val.toLowerCase().includes('4x4') || val.toLowerCase().includes('4-wheel') || val.toLowerCase().includes('4wheel')) {
          vehicleType = '4x4';
        }
      }
    }

    // Create order items and update stock
    for (let item of items) {
      await connection.query(
        'INSERT INTO order_items (order_id, product_id, quantity, price) VALUES (?, ?, ?, ?)',
        [orderId, item.product_id, item.quantity, item.price]
      );

      const [prodRows] = await connection.query('SELECT category, name FROM products WHERE id = ?', [item.product_id]);
      const cat = prodRows.length > 0 ? (prodRows[0].category || '').toLowerCase() : '';
      const isService = cat.includes('service') || cat === 'vip';

      // Update product stock (only for physical products, NEVER for services)
      if (!isService) {
        await connection.query(
          'UPDATE products SET stock = stock - ? WHERE id = ?',
          [item.quantity, item.product_id]
        );
      }

      // Check if item is a service, and create service task
      if (isService) {
        await connection.query(
          'INSERT INTO services (customer_id, service_name, vehicle_type, price, description, status, started_at, order_id) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?)',
          [customer_id || null, prodRows[0].name, vehicleType, item.price, 'Added via POS Order', 'in_progress', orderId]
        );
      }
    }

    // If order was completed immediately upon creation, award stamps now that services/items exist in DB
    if (orderStatus === 'completed') {
      try {
        const { awardLoyaltyStampsForOrder } = require('../utils/bathaqueLoyalty');
        await awardLoyaltyStampsForOrder(connection, orderId);
      } catch (lErr) {
        console.error('[Order] Error awarding stamps on createOrder:', lErr.message);
      }
    }

    await connection.commit();
    connection.release();

    // Non-blocking Apple Wallet check-in notification (updates card status & clears old payment/feedback links)
    notifyOrderCreated(orderId).catch(() => {});

    const [newOrder] = await pool.query('SELECT * FROM orders WHERE id = ?', [orderId]);

    res.status(201).json({ message: 'Order created successfully', order: newOrder[0] });
  } catch (error) {
    await connection.rollback();
    connection.release();
    throw error;
  }
});

// @desc    Update order status
// @route   PUT /api/orders/:id/status
// @access  Private
const updateOrderStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!status) {
    return res.status(400).json({ message: 'Status is required' });
  }

  if (status === 'completed') {
    const [openRegisters] = await pool.query(
      'SELECT id FROM cash_registers WHERE status = "open" LIMIT 1'
    );
    if (openRegisters.length === 0) {
      return res.status(400).json({ 
        message: 'Cannot complete order. There is no active cash register session open. Please open the register first.' 
      });
    }
  }

  const connection = await pool.getConnection();
  await connection.beginTransaction();

  try {
    // 1. Update order status in database with corresponding timestamps
    let statusUpdateQuery = 'UPDATE orders SET status = ? WHERE id = ?';
    let statusUpdateParams = [status, id];

    if (status === 'processing') {
      statusUpdateQuery = 'UPDATE orders SET status = ?, service_started_at = COALESCE(service_started_at, CURRENT_TIMESTAMP) WHERE id = ?';
    } else if (status === 'completed') {
      statusUpdateQuery = 'UPDATE orders SET status = ?, service_completed_at = COALESCE(service_completed_at, CURRENT_TIMESTAMP), service_started_at = COALESCE(service_started_at, created_at, CURRENT_TIMESTAMP) WHERE id = ?';
    } else if (status === 'cancelled') {
      statusUpdateQuery = 'UPDATE orders SET status = ?, payment_status = "cancelled" WHERE id = ?';
    }

    await connection.query(statusUpdateQuery, statusUpdateParams);

    // 2. Fetch order details to see if payment needs to be completed
    const [orders] = await connection.query(`
      SELECT o.*, c.name as customer_name, c.phone as customer_phone,
             c.vehicle_plate, c.vehicle_type, c.id as customer_id_ref,
             c.province as emirate,
             COALESCE(o.bathaque_id, c.bathaque_id) as bathaque_id
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE o.id = ?
    `, [id]);

    if (orders.length === 0) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({ message: 'Order not found' });
    }

    const order = orders[0];

    // Sync status to VIP bookings if linked
    if (order.vip_booking_id) {
      let vipStatus = 'pending';
      if (status === 'processing') vipStatus = 'in_progress';
      else if (status === 'completed') vipStatus = 'completed';
      else if (status === 'cancelled') vipStatus = 'cancelled';

      await connection.query(
        'UPDATE vip_bookings SET status = ? WHERE id = ?',
        [vipStatus, order.vip_booking_id]
      );
    }

    // Sync status and timestamps to associated services
    let serviceStatus = 'pending';
    let serviceStartedUpdate = '';
    let serviceCompletedUpdate = '';

    if (status === 'processing') {
      serviceStatus = 'in_progress';
      serviceStartedUpdate = ', started_at = COALESCE(started_at, CURRENT_TIMESTAMP)';
    } else if (status === 'completed') {
      serviceStatus = 'completed';
      serviceCompletedUpdate = ', completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP), started_at = COALESCE(started_at, CURRENT_TIMESTAMP)';
    } else if (status === 'cancelled') {
      serviceStatus = 'cancelled';
    }

    // When status changes to completed, award 10 loyalty points for each completed service
    if (status === 'completed') {
      const [pendingServices] = await connection.query(
        'SELECT id, customer_id, service_name FROM services WHERE order_id = ? AND status != "completed"',
        [id]
      );

      if (pendingServices.length > 0 && order.customer_id_ref) {
        const pointsToAdd = pendingServices.length * 10;
        
        const isExemptEmirate = order.emirate === 'Garage' || order.emirate === 'Sniper car care' || order.emirate === 'APEX Protection Car Care';
        if (!isExemptEmirate) {
          const [loyaltyRows] = await connection.query(
            'SELECT id, points FROM loyalty WHERE customer_id = ?',
            [order.customer_id_ref]
          );

          if (loyaltyRows.length > 0) {
            await connection.query(
              'UPDATE loyalty SET points = points + ? WHERE customer_id = ?',
              [pointsToAdd, order.customer_id_ref]
            );
          } else {
            await connection.query(
              'INSERT INTO loyalty (customer_id, points) VALUES (?, ?)',
              [order.customer_id_ref, pointsToAdd]
            );
          }
          console.log(`[Loyalty] Awarded ${pointsToAdd} points to customer ${order.customer_id_ref} for completing ${pendingServices.length} services in order ${id}`);
        }
      }
    }

    await connection.query(
      `UPDATE services SET status = ?${serviceStartedUpdate}${serviceCompletedUpdate} WHERE order_id = ?`,
      [serviceStatus, id]
    );

    if (status === 'cancelled') {
      await connection.query(
        'UPDATE orders SET payment_status = "cancelled" WHERE id = ?',
        [id]
      );
      if (order.vip_booking_id) {
        await connection.query(
          'UPDATE vip_bookings SET status = "cancelled" WHERE id = ?',
          [order.vip_booking_id]
        );
      }
    }

    // Handle Loyalty Stamps for Completed Orders
    if (status === 'completed') {
      try {
        const { awardLoyaltyStampsForOrder } = require('../utils/bathaqueLoyalty');
        await awardLoyaltyStampsForOrder(connection, id);
      } catch (lErr) {
        console.error('[Order] Error awarding loyalty stamps:', lErr.message);
      }
    }

    await connection.commit();
    connection.release();

    // Hybrid notification when service is completed (Done button pressed):
    // 1) If customer has an active Apple Wallet pass, push Lock Screen notification + dynamic Payment & Feedback links
    // 2) Otherwise (Android / non-Wallet / push failed), fall back to Reson8 SMS
    if (status === 'completed') {
      let walletDelivered = false;
      try {
        const walletRes = await notifyOrderCompleted(id);
        walletDelivered = Boolean(walletRes && walletRes.delivered);
        if (walletDelivered) {
          console.log(`[AppleWallet] Completion push delivered to iPhone Wallet for order ${id} — skipping Reson8 SMS.`);
        }
      } catch (wErr) {
        console.error('[AppleWallet] Completion push failed, falling back to Reson8:', wErr.message);
      }

      if (!walletDelivered) {
        const rawPhone = order.customer_phone;
        const formattedPhone = formatPhoneNumber(rawPhone);

        if (formattedPhone) {
          const checkoutUrl = buildPaymentUrl({
            vehicleType: order.vehicle_type || 'Saloon',
            plate: order.vehicle_plate,
            orderId: order.id
          });

          const checkoutMessage = `شكراً لزيارتك لـ APEX Protection Car Care!\nتم إكمال الخدمة لسيارتك 🚗\nالرجاء إختيار طريقة الدفع وإستكمال العملية عبر الرابط:\n${checkoutUrl}`;

          try {
            await sendReson8Message({
              to: formattedPhone,
              message: checkoutMessage,
              campaignName: 'ORDER_COMPLETED_CHECKOUT_LINK',
            });
            console.log(`[SMS] Checkout link SMS sent to ${formattedPhone} for order ${id}`);
          } catch (err) {
            console.error('[SMS] Checkout link SMS failed:', err.message);
          }
        } else {
          console.warn(`[SMS] Skipping checkout SMS for order ${id} – no valid phone number.`);
        }
      }
    }

    // Refetch the fully updated order for response
    const [finalOrderRows] = await pool.query(`
      SELECT o.*, c.name as customer_name, c.phone as customer_phone,
             c.vehicle_plate, c.vehicle_type,
             cc.status as credit_status,
             cc.remaining_amount as credit_remaining
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      LEFT JOIN customer_credits cc ON o.id = cc.order_id
      WHERE o.id = ?
    `, [id]);

    res.json({ message: 'Order status updated successfully', order: finalOrderRows[0] });
  } catch (error) {
    await connection.rollback();
    connection.release();
    throw error;
  }
});

// @desc    Delete order (Soft delete with reason)
// @route   DELETE /api/orders/:id
// @access  Private (Admin only)
const deleteOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  if (req.user && req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Access denied. Only administrators can delete orders.' });
  }

  if (!reason || !reason.trim()) {
    return res.status(400).json({ message: 'A reason is required to delete this order.' });
  }

  const [orders] = await pool.query('SELECT id, status, is_deleted FROM orders WHERE id = ?', [id]);
  if (orders.length === 0) {
    return res.status(404).json({ message: 'Order not found' });
  }

  const connection = await pool.getConnection();
  await connection.beginTransaction();

  try {
    // 1. Restore inventory stock for retail products in this order
    const [items] = await connection.query('SELECT product_id, quantity FROM order_items WHERE order_id = ?', [id]);
    for (let item of items) {
      await connection.query(
        'UPDATE products SET stock = stock + ? WHERE id = ?',
        [item.quantity, item.product_id]
      );
    }

    // 2. Mark order as deleted with reason and cancelled status
    await connection.query(
      'UPDATE orders SET is_deleted = 1, delete_reason = ?, status = "cancelled", payment_status = "cancelled" WHERE id = ?',
      [reason.trim(), id]
    );

    // 3. Mark linked payments as failed/cancelled
    await connection.query(
      'UPDATE payments SET status = "failed" WHERE order_id = ?',
      [id]
    );

    // 4. Mark linked services as cancelled
    await connection.query(
      'UPDATE services SET status = "cancelled" WHERE order_id = ?',
      [id]
    );

    // 5. Mark linked customer credits as cancelled
    await connection.query(
      'UPDATE customer_credits SET status = "cancelled" WHERE order_id = ?',
      [id]
    );

    await connection.commit();
    connection.release();

    res.json({ success: true, message: 'Order deleted successfully' });
  } catch (error) {
    await connection.rollback();
    connection.release();
    throw error;
  }
});

// @desc    Generate Invoice PDF for an order
// @route   GET /api/orders/:id/pdf
// @access  Private
const getOrderInvoicePDF = asyncHandler(async (req, res) => {
  const { id } = req.params;

  // Fetch order details
  const [orders] = await pool.query(`
    SELECT o.*, 
           COALESCE(c.name, vc.name) as customer_name, 
           COALESCE(c.phone, vc.phone) as customer_phone,
           COALESCE(c.vehicle_plate, vc.vehicle_model) as vehicle_plate,
           COALESCE(c.vehicle_type, vc.vehicle_type) as vehicle_type,
           cc.status as credit_status,
           cc.remaining_amount as credit_remaining,
           (
             SELECT GROUP_CONCAT(DISTINCT 
               CASE 
                 WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'TAP'
                 WHEN p.method IN ('mastercard', 'master_card', 'master') THEN 'card'
                 WHEN p.method = 'bank_transfer' THEN 'Bank Transfer'
                 ELSE p.method
               END
             )
             FROM payments p 
             WHERE p.order_id = o.id AND p.status = 'completed'
           ) as payment_methods
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
    LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
    LEFT JOIN customer_credits cc ON o.id = cc.order_id
    WHERE o.id = ?
  `, [id]);

  if (orders.length === 0) {
    return res.status(404).json({ message: 'Order not found' });
  }

  const order = orders[0];

  // Get order items
  const [items] = await pool.query(`
    SELECT oi.*, p.name as product_name, p.category, p.price as unit_price
    FROM order_items oi
    LEFT JOIN products p ON oi.product_id = p.id
    WHERE oi.order_id = ?
  `, [id]);

  order.items = items;

  // Fallback to services if order items list is empty
  if (items.length === 0) {
    const [services] = await pool.query(
      'SELECT id, service_name, price FROM services WHERE order_id = ?',
      [id]
    );
    if (services.length > 0) {
      order.items = services.map(s => ({
        id: `svc_${s.id}`,
        product_id: null,
        product_name: order.payment_status === 'free' ? `${s.service_name} (Free Wash)` : s.service_name,
        quantity: 1,
        price: order.payment_status === 'free' ? 0.00 : s.price,
        category: 'Services',
        unit_price: order.payment_status === 'free' ? 0.00 : s.price
      }));
    }
  }

  // Setup output folder
  const fs = require('fs');
  const path = require('path');
  const invoicesDir = path.join(__dirname, '..', 'uploads', 'invoices');
  if (!fs.existsSync(invoicesDir)) {
    fs.mkdirSync(invoicesDir, { recursive: true });
  }

  const filename = `invoice-${id}-${Date.now()}.pdf`;
  const outputPath = path.join(invoicesDir, filename);

  // Generate PDF
  const { generateInvoicePDF } = require('../utils/pdfReportGenerator');
  await generateInvoicePDF(order, outputPath);

  // Return URL
  res.json({
    success: true,
    pdfUrl: `/uploads/invoices/${filename}`
  });
});

// @desc    Send Tap Payment link via Reson8 SMS/WhatsApp
// @route   POST /api/orders/:id/send-tap-link
// @access  Private
const sendTapPaymentLink = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const tapService = require('../services/tapService');

  const [orders] = await pool.query(`
    SELECT o.*, 
           COALESCE(c.name, vc.name) as customer_name,
           COALESCE(c.phone, vc.phone) as customer_phone
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
    LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
    WHERE o.id = ?
  `, [id]);

  if (orders.length === 0) {
    return res.status(404).json({ message: 'Order not found' });
  }

  const order = orders[0];
  const phone = order.customer_phone;
  if (!phone) {
    return res.status(400).json({ message: 'No phone number linked to this customer.' });
  }

  const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  const redirect_url = `${protocol}://${host}/orders?status=success&order_id=${id}`;

  const charge = await tapService.createCharge({
    amount: parseFloat(order.total),
    currency: 'AED',
    customer_name: order.customer_name || 'Valued Customer',
    customer_phone: phone,
    order_id: id,
    redirect_url: redirect_url
  });

  const tapUrl = charge?.transaction?.url;
  if (!tapUrl) {
    return res.status(400).json({ message: 'Failed to generate Tap Payment link' });
  }

  const formattedPhone = formatPhoneNumber(phone);
  const message = `Hello ${order.customer_name || 'Valued Customer'}! Please use the link below to pay AED ${parseFloat(order.total).toFixed(2)} for your APEX Protection Car Care Order #${id}: ${tapUrl}`;

  await sendReson8Message({
    to: formattedPhone,
    message: message,
    campaignName: `Tap_Payment_Link_${id}`
  });

  res.json({
    success: true,
    message: `Tap Payment link sent to ${formattedPhone} via Reson8 successfully!`,
    payment_url: tapUrl
  });
});

module.exports = {
  getOrders,
  getOrder,
  createOrder,
  updateOrderStatus,
  deleteOrder,
  getOrderInvoicePDF,
  sendTapPaymentLink
};

