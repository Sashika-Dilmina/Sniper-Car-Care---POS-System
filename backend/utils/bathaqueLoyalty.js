const defaultPool = require('../config/database');

function resolveDbAndId(connOrPool, possibleId) {
  if (typeof connOrPool === 'string') {
    return { connection: defaultPool, cleanId: connOrPool.toString().trim() };
  }
  const cleanId = (possibleId || '').toString().trim();
  return { connection: connOrPool || defaultPool, cleanId };
}

async function ensureBathaqueLoyalty(connOrPool, bathaqueId) {
  const { connection, cleanId } = resolveDbAndId(connOrPool, bathaqueId);
  if (!cleanId) return null;

  const [rows] = await connection.query(
    'SELECT * FROM bathaque_loyalty WHERE bathaque_id = ?',
    [cleanId]
  );

  if (rows.length > 0) {
    return rows[0];
  }

  try {
    await connection.query(
      'INSERT INTO bathaque_loyalty (bathaque_id, wash_stamps, total_washes, free_washes_earned, free_washes_redeemed) VALUES (?, 0, 0, 0, 0)',
      [cleanId]
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_ENTRY') {
      throw err;
    }
  }

  const [createdRows] = await connection.query(
    'SELECT * FROM bathaque_loyalty WHERE bathaque_id = ?',
    [cleanId]
  );

  return createdRows[0] || { bathaque_id: cleanId, wash_stamps: 0, total_washes: 0, free_washes_earned: 0, free_washes_redeemed: 0 };
}

async function getBathaqueLoyalty(connOrPool, bathaqueId) {
  const { connection: db, cleanId } = resolveDbAndId(connOrPool, bathaqueId);
  if (!cleanId) return null;

  const [rows] = await db.query(
    'SELECT * FROM bathaque_loyalty WHERE bathaque_id = ?',
    [cleanId]
  );

  if (rows.length === 0) {
    return {
      bathaque_id: cleanId,
      wash_stamps: 0,
      current_stamps: 0,
      total_washes: 0,
      free_washes_earned: 0,
      free_washes_redeemed: 0,
      pending_free_washes: 0,
      available_free_washes: 0,
      is_free_eligible: false,
      is_eligible_for_free: false,
      stamps_needed: 5
    };
  }

  const row = rows[0];
  const stamps = Number(row.wash_stamps) || 0;
  const pendingFreeWashes = Math.floor(stamps / 5);
  const currentStamps = stamps % 5;
  return {
    ...row,
    wash_stamps: stamps,
    current_stamps: currentStamps,
    pending_free_washes: pendingFreeWashes,
    available_free_washes: pendingFreeWashes,
    is_free_eligible: pendingFreeWashes > 0,
    is_eligible_for_free: pendingFreeWashes > 0,
    stamps_needed: 5 - currentStamps
  };
}

async function incrementBathaqueStamp(connOrPool, bathaqueId) {
  const { connection, cleanId } = resolveDbAndId(connOrPool, bathaqueId);
  if (!cleanId) return null;

  await ensureBathaqueLoyalty(connection, cleanId);

  const [rows] = await connection.query(
    'SELECT wash_stamps, total_washes, free_washes_earned, free_washes_redeemed FROM bathaque_loyalty WHERE bathaque_id = ? FOR UPDATE',
    [cleanId]
  );

  if (rows.length === 0) return null;

  let stamps = Number(rows[0].wash_stamps) || 0;
  let totalWashes = Number(rows[0].total_washes) || 0;
  let freeEarned = Number(rows[0].free_washes_earned) || 0;
  const freeRedeemed = Number(rows[0].free_washes_redeemed) || 0;
  let freeWashEarnedThisTime = false;
  const stampIncremented = true;

  totalWashes += 1;
  stamps += 1;
  if (stamps % 5 === 0) {
    freeEarned += 1;
    freeWashEarnedThisTime = true;
  }

  await connection.query(
    'UPDATE bathaque_loyalty SET wash_stamps = ?, total_washes = ?, free_washes_earned = ?, last_wash_at = CURRENT_TIMESTAMP WHERE bathaque_id = ?',
    [stamps, totalWashes, freeEarned, cleanId]
  );

  const pendingFreeWashes = Math.floor(stamps / 5);
  const currentStamps = stamps % 5;

  return {
    bathaque_id: cleanId,
    wash_stamps: stamps,
    current_stamps: currentStamps,
    total_washes: totalWashes,
    free_washes_earned: freeEarned,
    free_washes_redeemed: freeRedeemed,
    pending_free_washes: pendingFreeWashes,
    available_free_washes: pendingFreeWashes,
    free_wash_earned_now: freeWashEarnedThisTime,
    stamp_incremented: stampIncremented,
    is_free_eligible: pendingFreeWashes > 0,
    is_eligible_for_free: pendingFreeWashes > 0,
    stamps_needed: 5 - currentStamps
  };
}

async function decrementBathaqueStamp(connOrPool, bathaqueId, options = {}) {
  const { connection, cleanId } = resolveDbAndId(connOrPool, bathaqueId);
  if (!cleanId) return null;

  const [rows] = await connection.query(
    'SELECT wash_stamps, total_washes, free_washes_earned, free_washes_redeemed FROM bathaque_loyalty WHERE bathaque_id = ? FOR UPDATE',
    [cleanId]
  );

  if (rows.length === 0) return null;

  let stamps = Number(rows[0].wash_stamps) || 0;
  let totalWashes = Number(rows[0].total_washes) || 0;
  let freeEarned = Number(rows[0].free_washes_earned) || 0;
  const freeRedeemed = Number(rows[0].free_washes_redeemed) || 0;

  totalWashes = Math.max(0, totalWashes - 1);

  if (options.decrementStamp !== false && stamps > 0) {
    const wasMultipleOfFive = stamps % 5 === 0;
    stamps = Math.max(0, stamps - 1);
    if ((options.decrementFreeEarned || (options.stampCode === 1 && wasMultipleOfFive)) && freeEarned > 0) {
      freeEarned = Math.max(0, freeEarned - 1);
    }
  }

  await connection.query(
    'UPDATE bathaque_loyalty SET wash_stamps = ?, total_washes = ?, free_washes_earned = ? WHERE bathaque_id = ?',
    [stamps, totalWashes, freeEarned, cleanId]
  );

  const pendingFreeWashes = Math.floor(stamps / 5);
  const currentStamps = stamps % 5;

  return {
    bathaque_id: cleanId,
    wash_stamps: stamps,
    current_stamps: currentStamps,
    total_washes: totalWashes,
    free_washes_earned: freeEarned,
    free_washes_redeemed: freeRedeemed,
    pending_free_washes: pendingFreeWashes,
    available_free_washes: pendingFreeWashes,
    is_free_eligible: pendingFreeWashes > 0,
    is_eligible_for_free: pendingFreeWashes > 0,
    stamps_needed: 5 - currentStamps
  };
}

async function redeemBathaqueFreeWash(connOrPool, bathaqueId) {
  const { connection, cleanId } = resolveDbAndId(connOrPool, bathaqueId);
  if (!cleanId) return null;

  await ensureBathaqueLoyalty(connection, cleanId);

  const [rows] = await connection.query(
    'SELECT wash_stamps, total_washes, free_washes_earned, free_washes_redeemed FROM bathaque_loyalty WHERE bathaque_id = ? FOR UPDATE',
    [cleanId]
  );

  if (rows.length === 0) return null;

  let stamps = Number(rows[0].wash_stamps) || 0;
  let totalWashes = Number(rows[0].total_washes) || 0;
  const freeEarned = Number(rows[0].free_washes_earned) || 0;
  let redeemed = Number(rows[0].free_washes_redeemed) || 0;

  totalWashes += 1;
  redeemed += 1;
  // Deduct ONLY 5 stamps (1 free wash), preserving any other pending free washes & in-progress stamps
  stamps = stamps >= 5 ? stamps - 5 : 0;

  await connection.query(
    'UPDATE bathaque_loyalty SET wash_stamps = ?, total_washes = ?, free_washes_redeemed = ?, last_wash_at = CURRENT_TIMESTAMP WHERE bathaque_id = ?',
    [stamps, totalWashes, redeemed, cleanId]
  );

  const pendingFreeWashes = Math.floor(stamps / 5);
  const currentStamps = stamps % 5;

  return {
    bathaque_id: cleanId,
    wash_stamps: stamps,
    current_stamps: currentStamps,
    total_washes: totalWashes,
    free_washes_earned: freeEarned,
    free_washes_redeemed: redeemed,
    pending_free_washes: pendingFreeWashes,
    available_free_washes: pendingFreeWashes,
    is_free_eligible: pendingFreeWashes > 0,
    is_eligible_for_free: pendingFreeWashes > 0,
    stamps_needed: 5 - currentStamps
  };
}

async function awardLoyaltyStampsForOrder(connOrPool, orderId) {
  const { connection } = resolveDbAndId(connOrPool);
  if (!orderId) return;

  try {
    const [orders] = await connection.query(
      `SELECT o.*, c.bathaque_id as cust_bathaque_id, c.province as cust_emirate
       FROM orders o 
       LEFT JOIN customers c ON o.customer_id = c.id 
       WHERE o.id = ?`,
      [orderId]
    );
    if (orders.length === 0) return;
    const order = orders[0];

    // Check if order was already stamped
    if (order.loyalty_stamped) {
      return;
    }

    const targetBathaqueId = order.bathaque_id || order.cust_bathaque_id;
    const targetCustomerId = order.customer_id || order.customer_id_ref;
    const emirate = order.emirate || order.cust_emirate;

    // Auto-link customer to Bathaque ID if customer has no bathaque_id yet
    if (targetBathaqueId && targetCustomerId) {
      try {
        await connection.query(
          'UPDATE customers SET bathaque_id = ? WHERE id = ? AND (bathaque_id IS NULL OR bathaque_id = "")',
          [targetBathaqueId, targetCustomerId]
        );
      } catch (linkErr) {
        console.warn('[Bathaque] Could not auto-link customer bathaque_id:', linkErr.message);
      }
    }

    // 1. If order was marked as free wash, redeem 1 pending free wash (deduct 5 stamps)
    if (order.payment_status === 'free' || parseFloat(order.total) === 0) {
      if (targetBathaqueId) {
        await redeemBathaqueFreeWash(connection, targetBathaqueId);
      }
      if (targetCustomerId) {
        try {
          const { resetWashStamps } = require('./loyaltyStamps');
          await resetWashStamps(connection, targetCustomerId);
        } catch (lErr) {
          console.error('[Loyalty] Error deducting loyalty stamp on free wash:', lErr.message);
        }
      }
      if (targetBathaqueId || targetCustomerId) {
        try {
          await connection.query('UPDATE orders SET loyalty_stamped = 1 WHERE id = ?', [orderId]);
        } catch (stampErr) {
          // column may not exist yet in older schema
        }
      }
      return;
    }

    // 1.5. Do NOT award wash stamp if a discount was applied to this order
    if (parseFloat(order.discount || 0) > 0) {
      console.log(`[Bathaque] Skipping loyalty wash stamp for order ${orderId}: discount (${order.discount}) applied.`);
      return;
    }

    // 2. If order has eligible service and total > 0 (paid wash without discount), increment stamp!
    if (parseFloat(order.total) > 0) {
      const [servicesList] = await connection.query(
        'SELECT service_name FROM services WHERE order_id = ?',
        [orderId]
      );
      const [itemsList] = await connection.query(
        'SELECT p.name, p.category FROM order_items oi JOIN products p ON oi.product_id = p.id WHERE oi.order_id = ?',
        [orderId]
      );

      const eligibleFreeServices = [
        'full body service',
        'full body wash',
        'ceramic wash',
        'double soap',
        'body wash',
        'just water',
        'saloon vip service',
        '4x4 vip service',
        'steam wash',
        'quick wash'
      ];

      let hasEligibleService = false;

      // Check services table records
      for (let s of servicesList) {
        const sName = (s.service_name || '').toLowerCase().trim();
        if (
          eligibleFreeServices.some(e => sName.includes(e)) ||
          sName.includes('wash') ||
          sName.includes('service') ||
          sName.includes('soap') ||
          sName.includes('clean') ||
          sName.includes('steam') ||
          sName.includes('water') ||
          sName.includes('polish') ||
          sName.includes('vip')
        ) {
          hasEligibleService = true;
          break;
        }
      }

      // Check order items table records
      if (!hasEligibleService) {
        for (let item of itemsList) {
          const pName = (item.name || '').toLowerCase().trim();
          const cat = (item.category || '').toLowerCase().trim();
          if (
            eligibleFreeServices.some(e => pName.includes(e)) ||
            cat.includes('service') ||
            cat === 'vip' ||
            pName.includes('wash') ||
            pName.includes('service') ||
            pName.includes('vip') ||
            pName.includes('soap') ||
            pName.includes('water') ||
            pName.includes('clean')
          ) {
            hasEligibleService = true;
            break;
          }
        }
      }

      // If any service exists on this order, it qualifies as a wash service
      if (!hasEligibleService && servicesList.length > 0) {
        hasEligibleService = true;
      }

      if (hasEligibleService) {
        const isExemptEmirate = emirate === 'Garage' || emirate === 'Sniper car care' || emirate === 'APEX Protection Car Care';
        let stampCode = 1;
        if (!isExemptEmirate) {
          if (targetBathaqueId) {
            const bResult = await incrementBathaqueStamp(connection, targetBathaqueId);
            if (bResult && bResult.free_wash_earned_now) {
              stampCode = 2;
            } else if (bResult && !bResult.stamp_incremented) {
              stampCode = 3;
            }
          }
          if (targetCustomerId) {
            try {
              const { ensureLoyaltyRow, incrementWashStamp } = require('./loyaltyStamps');
              await ensureLoyaltyRow(connection, targetCustomerId);
              const lResult = await incrementWashStamp(connection, targetCustomerId);
              if (!targetBathaqueId && lResult) {
                if (lResult.free_wash_earned) {
                  stampCode = 2;
                } else if (!lResult.stamp_incremented) {
                  stampCode = 3;
                }
              }
            } catch (lErr) {
              console.error('[Loyalty] Error incrementing loyalty stamp:', lErr.message);
            }
          }
        }
        try {
          await connection.query('UPDATE orders SET loyalty_stamped = ? WHERE id = ?', [stampCode, orderId]);
        } catch (stampErr) {
          // column may not exist yet in older schema
        }
      }
    }
  } catch (err) {
    console.error('[Bathaque] Error awarding loyalty stamps for order:', err.message);
  }
}

async function revokeLoyaltyStampsForOrder(connOrPool, orderId) {
  const { connection } = resolveDbAndId(connOrPool);
  if (!orderId) return;

  try {
    const [orders] = await connection.query(
      `SELECT o.*, c.bathaque_id as cust_bathaque_id, c.province as cust_emirate
       FROM orders o
       LEFT JOIN customers c ON o.customer_id = c.id
       WHERE o.id = ?`,
      [orderId]
    );
    if (orders.length === 0) return;
    const order = orders[0];

    const stampCode = Number(order.loyalty_stamped) || 0;
    if (!stampCode) {
      return;
    }

    // Never revoke a free wash redemption
    if (order.payment_status === 'free' || parseFloat(order.total) === 0) {
      return;
    }

    const targetBathaqueId = order.bathaque_id || order.cust_bathaque_id;
    const targetCustomerId = order.customer_id || order.customer_id_ref;
    const emirate = order.emirate || order.cust_emirate;
    const isExemptEmirate = emirate === 'Garage' || emirate === 'Sniper car care' || emirate === 'APEX Protection Car Care';

    if (!isExemptEmirate) {
      const shouldDecrementStamp = stampCode !== 3;
      const shouldDecrementFreeEarned = stampCode === 2;

      if (targetBathaqueId) {
        await decrementBathaqueStamp(connection, targetBathaqueId, {
          decrementStamp: shouldDecrementStamp,
          decrementFreeEarned: shouldDecrementFreeEarned,
          stampCode
        });
      }
      if (targetCustomerId && shouldDecrementStamp) {
        try {
          const { decrementWashStamp } = require('./loyaltyStamps');
          await decrementWashStamp(connection, targetCustomerId);
        } catch (lErr) {
          console.error('[Loyalty] Error decrementing loyalty stamp:', lErr.message);
        }
      }
    }

    try {
      await connection.query('UPDATE orders SET loyalty_stamped = 0 WHERE id = ?', [orderId]);
    } catch (stampErr) {
      // column may not exist yet in older schema
    }
    console.log(`[Bathaque] Revoked loyalty wash stamp for order ${orderId} because discount was applied.`);
  } catch (err) {
    console.error('[Bathaque] Error revoking loyalty stamps for order:', err.message);
  }
}

module.exports = {
  ensureBathaqueLoyalty,
  getBathaqueLoyalty,
  incrementBathaqueStamp,
  decrementBathaqueStamp,
  redeemBathaqueFreeWash,
  awardLoyaltyStampsForOrder,
  revokeLoyaltyStampsForOrder
};
