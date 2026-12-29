const pool = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const { getBathaqueLoyalty, ensureBathaqueLoyalty, incrementBathaqueStamp, redeemBathaqueFreeWash } = require('../utils/bathaqueLoyalty');

// In-memory queue for live scans pushed to POS Cashier (cleaned up automatically every 15 minutes)
let scanQueue = [];

const cleanExpiredQueue = () => {
  const fifteenMinutesAgo = Date.now() - 15 * 60 * 1000;
  scanQueue = scanQueue.filter(item => item.timestamp > fifteenMinutesAgo);
};

// @desc    Check Bathaque ID / Scanned QR
// @route   GET /api/bathaque/check/:bathaque_id
// @access  Private
const checkBathaque = asyncHandler(async (req, res) => {
  let { bathaque_id } = req.params;
  if (!bathaque_id) {
    return res.status(400).json({ message: 'Bathaque ID is required' });
  }

  // Support scanned raw data or prefixed data like BATHAQUE:BQ12345
  bathaque_id = bathaque_id.replace(/^BATHAQUE:/i, '').trim();

  // Find all customers / vehicles linked to this Bathaque ID
  const [customers] = await pool.query(
    `SELECT id, name, phone, vehicle_plate, vehicle_type, province, created_at 
     FROM customers 
     WHERE bathaque_id = ? AND (is_deleted = 0 OR is_deleted IS NULL)
     ORDER BY id ASC`,
    [bathaque_id]
  );

  // Ensure loyalty row exists
  const loyalty = await getBathaqueLoyalty(pool, bathaque_id);

  res.json({
    success: true,
    bathaque_id,
    wash_stamps: loyalty.wash_stamps,
    current_stamps: loyalty.current_stamps,
    total_washes: loyalty.total_washes,
    free_washes_earned: loyalty.free_washes_earned,
    free_washes_redeemed: loyalty.free_washes_redeemed,
    pending_free_washes: loyalty.pending_free_washes,
    available_free_washes: loyalty.available_free_washes,
    is_free_eligible: loyalty.is_free_eligible,
    stamps_needed: loyalty.stamps_needed,
    customers_count: customers.length,
    customers,
    loyalty
  });
});

// @desc    Search / autocomplete Bathaque IDs
// @route   GET /api/bathaque/search
// @access  Private
const searchBathaque = asyncHandler(async (req, res) => {
  const { query } = req.query;
  if (!query || query.trim() === '') {
    return res.json({ results: [] });
  }

  const cleanQuery = query.trim();

  const [results] = await pool.query(
    `SELECT DISTINCT c.bathaque_id, 
            COALESCE(bl.wash_stamps, 0) as wash_stamps,
            COUNT(c.id) as vehicle_count,
            GROUP_CONCAT(c.vehicle_plate SEPARATOR ', ') as vehicles
     FROM customers c
     LEFT JOIN bathaque_loyalty bl ON c.bathaque_id = bl.bathaque_id
     WHERE c.bathaque_id LIKE ? AND (c.is_deleted = 0 OR c.is_deleted IS NULL)
     GROUP BY c.bathaque_id
     LIMIT 10`,
    [`%${cleanQuery}%`]
  );

  res.json({ results });
});

// @desc    Award +1 wash stamp to a Bathaque ID
// @route   POST /api/bathaque/award-stamp
// @access  Private
const awardStamp = asyncHandler(async (req, res) => {
  let { bathaque_id } = req.body;
  if (!bathaque_id) {
    return res.status(400).json({ message: 'Bathaque ID is required' });
  }

  bathaque_id = bathaque_id.replace(/^BATHAQUE:/i, '').trim();

  const loyalty = await incrementBathaqueStamp(pool, bathaque_id);
  if (!loyalty) {
    return res.status(404).json({ message: 'Failed to find or award stamp to Bathaque ID' });
  }

  res.json({
    success: true,
    message: loyalty.free_wash_earned_now
      ? `🎉 Free Wash Earned! Customer now has ${loyalty.pending_free_washes} pending free wash(es) ready to use anytime.`
      : loyalty.pending_free_washes > 0
        ? `✓ Stamp added! (${loyalty.current_stamps}/5 stamps · ${loyalty.pending_free_washes} pending free wash(es))`
        : `✓ Stamp added successfully! (${loyalty.current_stamps}/5 stamps)`,
    loyalty
  });
});

// @desc    Push scanned customer to POS Cashier queue
// @route   POST /api/bathaque/queue
// @access  Private
const pushToScanQueue = asyncHandler(async (req, res) => {
  const { bathaque_id, customer_id } = req.body;
  if (!bathaque_id && !customer_id) {
    return res.status(400).json({ message: 'Bathaque ID or Customer ID is required' });
  }

  cleanExpiredQueue();

  let targetBathaqueId = bathaque_id ? bathaque_id.replace(/^BATHAQUE:/i, '').trim() : null;
  let targetCustomer = null;

  if (customer_id) {
    const [custRows] = await pool.query(
      'SELECT id, name, phone, vehicle_plate, vehicle_type, province, bathaque_id FROM customers WHERE id = ?',
      [customer_id]
    );
    if (custRows.length > 0) {
      targetCustomer = custRows[0];
      if (!targetBathaqueId) targetBathaqueId = targetCustomer.bathaque_id;
    }
  }

  if (!targetCustomer && targetBathaqueId) {
    const [custRows] = await pool.query(
      'SELECT id, name, phone, vehicle_plate, vehicle_type, province, bathaque_id FROM customers WHERE bathaque_id = ? AND (is_deleted = 0 OR is_deleted IS NULL) LIMIT 1',
      [targetBathaqueId]
    );
    if (custRows.length > 0) {
      targetCustomer = custRows[0];
    }
  }

  const loyalty = targetBathaqueId ? await getBathaqueLoyalty(pool, targetBathaqueId) : null;

  const queueItem = {
    id: `scan_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
    bathaque_id: targetBathaqueId,
    customer: targetCustomer,
    loyalty: loyalty,
    scanned_by: req.user?.name || 'Staff Scanner',
    timestamp: Date.now()
  };

  // Remove any existing pending scan for this same customer or Bathaque ID
  scanQueue = scanQueue.filter(item => 
    (!targetBathaqueId || item.bathaque_id !== targetBathaqueId) &&
    (!targetCustomer || item.customer?.id !== targetCustomer.id)
  );

  scanQueue.unshift(queueItem);

  res.json({
    success: true,
    message: 'Customer sent to Cashier POS queue successfully!',
    item: queueItem
  });
});

// @desc    Get active scans for Cashier POS
// @route   GET /api/bathaque/queue
// @access  Private
const getScanQueue = asyncHandler(async (req, res) => {
  cleanExpiredQueue();
  res.json({
    success: true,
    queue: scanQueue
  });
});

// @desc    Dismiss scan from queue
// @route   DELETE /api/bathaque/queue/:id
// @access  Private
const dismissScanQueueItem = asyncHandler(async (req, res) => {
  const { id } = req.params;
  scanQueue = scanQueue.filter(item => item.id !== id);
  res.json({ success: true, message: 'Queue item dismissed' });
});

// @desc    Get Bathaque Dashboard Customers (Admin only)
// @route   GET /api/bathaque/dashboard/customers
// @access  Private/Admin
const getBathaqueDashboardCustomers = asyncHandler(async (req, res) => {
  const {
    search = '',
    status = 'all',
    card_filter = 'all',
    page = 1,
    limit = 25,
    export: exportAll = 'false'
  } = req.query;

  // Fetch all registered Bathaque members grouped by bathaque_id
  const [rows] = await pool.query(`
    SELECT
      c.bathaque_id,
      MIN(c.id) AS primary_customer_id,
      SUBSTRING_INDEX(GROUP_CONCAT(c.name ORDER BY c.id ASC SEPARATOR '|||'), '|||', 1) AS customer_name,
      SUBSTRING_INDEX(GROUP_CONCAT(c.phone ORDER BY c.id ASC SEPARATOR '|||'), '|||', 1) AS phone,
      COUNT(DISTINCT c.id) AS vehicle_count,
      GROUP_CONCAT(DISTINCT c.vehicle_plate ORDER BY c.id ASC SEPARATOR ', ') AS vehicle_plates,
      GROUP_CONCAT(DISTINCT c.vehicle_type ORDER BY c.id ASC SEPARATOR ', ') AS vehicle_types,
      COALESCE(MAX(bl.wash_stamps), 0) AS wash_stamps,
      COALESCE(MAX(bl.total_washes), 0) AS total_washes,
      COALESCE(MAX(bl.free_washes_earned), 0) AS free_washes_earned,
      COALESCE(MAX(bl.free_washes_redeemed), 0) AS free_washes_redeemed,
      MAX(bl.last_wash_at) AS last_wash_at,
      MAX(c.created_at) AS registered_at
    FROM customers c
    LEFT JOIN bathaque_loyalty bl ON c.bathaque_id = bl.bathaque_id
    WHERE c.bathaque_id IS NOT NULL
      AND TRIM(c.bathaque_id) != ''
      AND (c.is_deleted = 0 OR c.is_deleted IS NULL)
    GROUP BY c.bathaque_id
    ORDER BY COALESCE(MAX(bl.last_wash_at), MAX(c.created_at)) DESC
  `);

  // Fetch latest order date & visit counts per bathaque_id from orders
  const [orderStatsRows] = await pool.query(`
    SELECT
      COALESCE(o.bathaque_id, c.bathaque_id) AS bathaque_id,
      COUNT(DISTINCT o.id) AS order_visits,
      MAX(o.created_at) AS last_order_at,
      COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN o.total ELSE 0 END), 0) AS total_spent
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
      AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
      AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
      AND o.status != 'cancelled'
    GROUP BY COALESCE(o.bathaque_id, c.bathaque_id)
  `);
  const orderStatsMap = new Map();
  for (const r of orderStatsRows) {
    orderStatsMap.set(r.bathaque_id, r);
  }

  // Fetch Apple Wallet registered serial numbers
  let walletSet = new Set();
  try {
    const [walletRows] = await pool.query('SELECT DISTINCT serial_number FROM apple_wallet_registrations');
    walletSet = new Set(walletRows.map(r => r.serial_number));
  } catch (e) {
    // table may not exist yet
  }

  const now = Date.now();
  const normalized = rows.map(row => {
    const oStat = orderStatsMap.get(row.bathaque_id);
    const rawStamps = Number(row.wash_stamps) || 0;
    const pendingFree = Math.floor(rawStamps / 5);
    const cycleStamps = rawStamps % 5;
    const displayStamps = (pendingFree > 0 && cycleStamps === 0) ? 5 : cycleStamps;
    const visits = Math.max(Number(row.total_washes) || 0, Number(oStat?.order_visits) || 0);
    const lastVisitDate = row.last_wash_at || oStat?.last_order_at || row.registered_at;
    const daysSinceLastVisit = lastVisitDate
      ? Math.max(0, Math.floor((now - new Date(lastVisitDate).getTime()) / (1000 * 60 * 60 * 24)))
      : null;

    return {
      bathaque_id: row.bathaque_id,
      primary_customer_id: row.primary_customer_id,
      customer_name: row.customer_name || 'APEX Member',
      phone: row.phone || '',
      card_name: 'APEX Protection Car Care',
      vehicle_count: Number(row.vehicle_count) || 1,
      vehicle_plates: row.vehicle_plates || '',
      vehicle_types: row.vehicle_types || '',
      wash_stamps: rawStamps,
      current_stamps: cycleStamps,
      display_stamps: displayStamps,
      pending_free_washes: pendingFree,
      free_washes_earned: Number(row.free_washes_earned) || 0,
      free_washes_redeemed: Number(row.free_washes_redeemed) || 0,
      visits,
      total_spent: parseFloat(oStat?.total_spent || 0),
      has_apple_wallet: walletSet.has(row.bathaque_id),
      last_visit: lastVisitDate,
      days_since_last_visit: daysSinceLastVisit
    };
  });

  // Global summary before search/filters
  const summary = {
    total_members: normalized.length,
    reward_ready_count: normalized.filter(c => c.pending_free_washes > 0).length,
    one_away_count: normalized.filter(c => c.current_stamps === 4).length,
    apple_wallet_count: normalized.filter(c => c.has_apple_wallet).length
  };

  // Apply search & filters
  let filtered = normalized;
  const q = search.trim().toLowerCase();
  if (q) {
    filtered = filtered.filter(c =>
      (c.bathaque_id || '').toLowerCase().includes(q) ||
      (c.customer_name || '').toLowerCase().includes(q) ||
      (c.phone || '').toLowerCase().includes(q) ||
      (c.vehicle_plates || '').toLowerCase().includes(q)
    );
  }

  if (card_filter === 'saloon') {
    filtered = filtered.filter(c => (c.vehicle_types || '').toLowerCase().includes('saloon'));
  } else if (card_filter === '4x4') {
    filtered = filtered.filter(c => (c.vehicle_types || '').toLowerCase().includes('4x4') || (c.vehicle_types || '').toLowerCase().includes('suv'));
  } else if (card_filter === 'apple_wallet') {
    filtered = filtered.filter(c => c.has_apple_wallet);
  }

  if (status === 'reward_ready') {
    filtered = filtered.filter(c => c.pending_free_washes > 0);
  } else if (status === 'one_away') {
    filtered = filtered.filter(c => c.current_stamps === 4);
  } else if (status === 'active') {
    filtered = filtered.filter(c => c.days_since_last_visit !== null && c.days_since_last_visit <= 30);
  } else if (status === 'inactive') {
    filtered = filtered.filter(c => c.days_since_last_visit === null || c.days_since_last_visit > 30);
  }

  // Sort by last_visit descending
  filtered.sort((a, b) => {
    const ta = a.last_visit ? new Date(a.last_visit).getTime() : 0;
    const tb = b.last_visit ? new Date(b.last_visit).getTime() : 0;
    return tb - ta;
  });

  if (exportAll === 'true') {
    return res.json({
      success: true,
      summary,
      total: filtered.length,
      customers: filtered
    });
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(limit, 10) || 25));
  const offset = (pageNum - 1) * pageSize;
  const paginated = filtered.slice(offset, offset + pageSize);

  res.json({
    success: true,
    summary,
    total: filtered.length,
    page: pageNum,
    totalPages: Math.max(1, Math.ceil(filtered.length / pageSize)),
    customers: paginated
  });
});

// @desc    Get Bathaque Dashboard Reports & Analytics (Admin only)
// @route   GET /api/bathaque/dashboard/reports
// @access  Private/Admin
const getBathaqueDashboardReports = asyncHandler(async (req, res) => {
  const allowedDays = [30, 60, 90];
  const parsedDays = parseInt(req.query.days, 10);
  const days = allowedDays.includes(parsedDays) ? parsedDays : 30;

  // 1. KPI Cards (in parallel)
  const [
    [clientsCountRows],
    [todayStatsRows],
    [rewardsWeekRows],
    [heatmapRows],
    [periodVisitsRows],
    [prevPeriodVisitsRows],
    [oneTimeInactiveRows],
    [oneStampAwayRows],
    [regularHistoryRows],
    [dailySeriesRows],
    [topCustomersRows],
    [funnelRows],
    [topProductsRows],
    [loyaltyRevRows]
  ] = await Promise.all([
    // Total distinct Bathaque clients
    pool.query(`
      SELECT COUNT(DISTINCT bathaque_id) AS total_clients
      FROM customers
      WHERE bathaque_id IS NOT NULL AND TRIM(bathaque_id) != ''
        AND (is_deleted = 0 OR is_deleted IS NULL)
    `),
    // Today's revenue & stamps today for Bathaque members
    pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN o.total ELSE 0 END), 0) AS today_revenue,
        COUNT(DISTINCT CASE WHEN o.payment_status != 'free' AND COALESCE(o.discount, 0) = 0 THEN o.id ELSE NULL END) AS stamps_today,
        COUNT(DISTINCT o.id) AS orders_today
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
        AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
        AND o.status != 'cancelled'
        AND DATE(o.created_at) = CURDATE()
    `),
    // Rewards this week (free washes redeemed or earned in last 7 days)
    pool.query(`
      SELECT COUNT(DISTINCT o.id) AS rewards_this_week
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
        AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
        AND o.status != 'cancelled'
        AND o.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
        AND (o.payment_status = 'free' OR o.loyalty_stamped = 2)
    `),
    // Peak hours heatmap (DAYOFWEEK: 1=Sun..7=Sat, HOUR: 0..23)
    pool.query(`
      SELECT
        DAYOFWEEK(o.created_at) AS dow,
        HOUR(o.created_at) AS hr,
        COUNT(*) AS cnt
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
        AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
        AND o.status != 'cancelled'
        AND o.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
      GROUP BY DAYOFWEEK(o.created_at), HOUR(o.created_at)
    `, [days]),
    // Returning customers in current period (last N days)
    pool.query(`
      SELECT
        p.bathaque_id,
        p.visits_in_period,
        COALESCE(lt.lifetime_visits, p.visits_in_period) AS lifetime_visits
      FROM (
        SELECT
          COALESCE(o.bathaque_id, c.bathaque_id) AS bathaque_id,
          COUNT(DISTINCT o.id) AS visits_in_period
        FROM orders o
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
          AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
          AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
          AND o.status != 'cancelled'
          AND o.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
        GROUP BY COALESCE(o.bathaque_id, c.bathaque_id)
      ) p
      LEFT JOIN (
        SELECT
          COALESCE(o2.bathaque_id, c2.bathaque_id) AS bathaque_id,
          COUNT(DISTINCT o2.id) AS lifetime_visits
        FROM orders o2
        LEFT JOIN customers c2 ON o2.customer_id = c2.id
        WHERE COALESCE(o2.bathaque_id, c2.bathaque_id) IS NOT NULL
          AND TRIM(COALESCE(o2.bathaque_id, c2.bathaque_id)) != ''
          AND (o2.is_deleted = 0 OR o2.is_deleted IS NULL)
          AND o2.status != 'cancelled'
        GROUP BY COALESCE(o2.bathaque_id, c2.bathaque_id)
      ) lt ON lt.bathaque_id = p.bathaque_id
    `, [days]),
    // Returning customers in previous period (N to 2N days ago)
    pool.query(`
      SELECT
        COALESCE(o.bathaque_id, c.bathaque_id) AS bathaque_id,
        COUNT(DISTINCT o.id) AS visits_in_period
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
        AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
        AND o.status != 'cancelled'
        AND o.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
        AND o.created_at < DATE_SUB(NOW(), INTERVAL ? DAY)
      GROUP BY COALESCE(o.bathaque_id, c.bathaque_id)
    `, [days * 2, days]),
    // Customers who visited only once and have not returned for > 14 days
    pool.query(`
      SELECT COUNT(*) AS cnt FROM (
        SELECT
          COALESCE(o.bathaque_id, c.bathaque_id) AS bathaque_id,
          COUNT(DISTINCT o.id) AS total_v,
          MAX(o.created_at) AS last_v
        FROM orders o
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
          AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
          AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
          AND o.status != 'cancelled'
        GROUP BY COALESCE(o.bathaque_id, c.bathaque_id)
        HAVING total_v = 1 AND last_v < DATE_SUB(NOW(), INTERVAL 14 DAY)
      ) t
    `),
    // Customers with 4/5 stamps (1 stamp away from FREE wash)
    pool.query(`
      SELECT
        bl.bathaque_id,
        bl.wash_stamps,
        bl.total_washes,
        bl.last_wash_at,
        MIN(c.id) AS customer_id,
        SUBSTRING_INDEX(GROUP_CONCAT(c.name ORDER BY c.id ASC SEPARATOR '|||'), '|||', 1) AS name,
        SUBSTRING_INDEX(GROUP_CONCAT(c.phone ORDER BY c.id ASC SEPARATOR '|||'), '|||', 1) AS phone,
        SUBSTRING_INDEX(GROUP_CONCAT(c.vehicle_plate ORDER BY c.id ASC SEPARATOR '|||'), '|||', 1) AS vehicle_plate
      FROM bathaque_loyalty bl
      JOIN customers c ON c.bathaque_id = bl.bathaque_id AND (c.is_deleted = 0 OR c.is_deleted IS NULL)
      WHERE MOD(bl.wash_stamps, 5) = 4
      GROUP BY bl.bathaque_id, bl.wash_stamps, bl.total_washes, bl.last_wash_at
      ORDER BY bl.last_wash_at DESC
    `),
    // Regular customers visit frequency (for overdue calculation)
    pool.query(`
      SELECT
        COALESCE(o.bathaque_id, c.bathaque_id) AS bathaque_id,
        MIN(c.id) AS customer_id,
        SUBSTRING_INDEX(GROUP_CONCAT(c.name ORDER BY c.id ASC SEPARATOR '|||'), '|||', 1) AS name,
        SUBSTRING_INDEX(GROUP_CONCAT(c.phone ORDER BY c.id ASC SEPARATOR '|||'), '|||', 1) AS phone,
        SUBSTRING_INDEX(GROUP_CONCAT(c.vehicle_plate ORDER BY c.id ASC SEPARATOR '|||'), '|||', 1) AS vehicle_plate,
        COUNT(DISTINCT o.id) AS total_visits,
        MIN(o.created_at) AS first_visit,
        MAX(o.created_at) AS last_visit,
        DATEDIFF(MAX(o.created_at), MIN(o.created_at)) AS span_days,
        DATEDIFF(NOW(), MAX(o.created_at)) AS days_since_last
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
        AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
        AND o.status != 'cancelled'
      GROUP BY COALESCE(o.bathaque_id, c.bathaque_id)
      HAVING total_visits >= 3 AND days_since_last >= 14
      ORDER BY days_since_last DESC
    `),
    // Daily visits & revenue over the selected days window
    pool.query(`
      SELECT
        DATE_FORMAT(o.created_at, '%Y-%m-%d') AS day_key,
        COUNT(DISTINCT o.id) AS visits,
        COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN o.total ELSE 0 END), 0) AS revenue
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
        AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
        AND o.status != 'cancelled'
        AND o.created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
      GROUP BY DATE_FORMAT(o.created_at, '%Y-%m-%d')
      ORDER BY day_key ASC
    `, [days - 1]),
    // Top Customers Leaderboard (by visits & rewards)
    pool.query(`
      SELECT
        c.bathaque_id,
        MIN(c.id) AS customer_id,
        SUBSTRING_INDEX(GROUP_CONCAT(c.name ORDER BY c.id ASC SEPARATOR '|||'), '|||', 1) AS name,
        GREATEST(
          COALESCE(MAX(bl.total_washes), 0),
          COALESCE(MAX(os.order_visits), 0)
        ) AS visits,
        GREATEST(
          COALESCE(MAX(bl.free_washes_earned), 0),
          FLOOR(COALESCE(MAX(bl.wash_stamps), 0) / 5) + COALESCE(MAX(bl.free_washes_redeemed), 0)
        ) AS rewards
      FROM customers c
      LEFT JOIN bathaque_loyalty bl ON c.bathaque_id = bl.bathaque_id
      LEFT JOIN (
        SELECT
          COALESCE(o.bathaque_id, c2.bathaque_id) AS bathaque_id,
          COUNT(DISTINCT o.id) AS order_visits
        FROM orders o
        LEFT JOIN customers c2 ON o.customer_id = c2.id
        WHERE COALESCE(o.bathaque_id, c2.bathaque_id) IS NOT NULL
          AND TRIM(COALESCE(o.bathaque_id, c2.bathaque_id)) != ''
          AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
          AND o.status != 'cancelled'
        GROUP BY COALESCE(o.bathaque_id, c2.bathaque_id)
      ) os ON os.bathaque_id = c.bathaque_id
      WHERE c.bathaque_id IS NOT NULL
        AND TRIM(c.bathaque_id) != ''
        AND (c.is_deleted = 0 OR c.is_deleted IS NULL)
      GROUP BY c.bathaque_id
      ORDER BY visits DESC, rewards DESC
      LIMIT 6
    `),
    // Customer Conversion Funnel (Signup -> 1+ Stamp -> 50% (3+) -> Reward Earned)
    pool.query(`
      SELECT
        COUNT(*) AS signup,
        SUM(CASE WHEN wash_stamps >= 1 OR total_washes >= 1 THEN 1 ELSE 0 END) AS one_plus_stamp,
        SUM(CASE WHEN wash_stamps >= 3 OR total_washes >= 3 THEN 1 ELSE 0 END) AS halfway,
        SUM(CASE WHEN free_washes_earned >= 1 OR wash_stamps >= 5 THEN 1 ELSE 0 END) AS reward
      FROM (
        SELECT
          c.bathaque_id,
          COALESCE(MAX(bl.wash_stamps), 0) AS wash_stamps,
          COALESCE(MAX(bl.total_washes), 0) AS total_washes,
          COALESCE(MAX(bl.free_washes_earned), 0) AS free_washes_earned
        FROM customers c
        LEFT JOIN bathaque_loyalty bl ON c.bathaque_id = bl.bathaque_id
        WHERE c.bathaque_id IS NOT NULL
          AND TRIM(c.bathaque_id) != ''
          AND (c.is_deleted = 0 OR c.is_deleted IS NULL)
        GROUP BY c.bathaque_id
      ) members
    `),
    // Top Products & Services bought by Bathaque members in last N days
    pool.query(`
      SELECT item_name AS name, SUM(qty) AS count, SUM(rev) AS revenue
      FROM (
        SELECT
          p.name AS item_name,
          SUM(oi.quantity) AS qty,
          SUM(oi.quantity * oi.price) AS rev
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        LEFT JOIN customers c ON o.customer_id = c.id
        JOIN products p ON oi.product_id = p.id
        WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
          AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
          AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
          AND o.status != 'cancelled'
          AND o.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
        GROUP BY p.name
        UNION ALL
        SELECT
          s.service_name AS item_name,
          COUNT(*) AS qty,
          SUM(COALESCE(s.price, 0)) AS rev
        FROM services s
        JOIN orders o ON s.order_id = o.id
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
          AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
          AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
          AND o.status != 'cancelled'
          AND o.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
          AND NOT EXISTS (
            SELECT 1 FROM order_items oi2 WHERE oi2.order_id = o.id
          )
        GROUP BY s.service_name
      ) combined
      WHERE item_name IS NOT NULL AND TRIM(item_name) != ''
      GROUP BY item_name
      ORDER BY count DESC, revenue DESC
      LIMIT 6
    `, [days, days]),
    // Loyalty Revenue split (Product sales vs Service/Wash revenue in last N days)
    pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN o.total ELSE 0 END), 0) AS total_revenue,
        COALESCE((
          SELECT SUM(oi.quantity * oi.price)
          FROM order_items oi
          JOIN products p ON oi.product_id = p.id
          JOIN orders o2 ON oi.order_id = o2.id
          LEFT JOIN customers c2 ON o2.customer_id = c2.id
          WHERE COALESCE(o2.bathaque_id, c2.bathaque_id) IS NOT NULL
            AND TRIM(COALESCE(o2.bathaque_id, c2.bathaque_id)) != ''
            AND (o2.is_deleted = 0 OR o2.is_deleted IS NULL)
            AND o2.status != 'cancelled'
            AND o2.payment_status = 'paid'
            AND o2.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
            AND LOWER(COALESCE(p.category, '')) NOT LIKE '%service%'
            AND LOWER(COALESCE(p.category, '')) != 'vip'
        ), 0) AS product_sales
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
        AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
        AND o.status != 'cancelled'
        AND o.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
    `, [days, days])
  ]);

  // Apple wallet registered count
  let appleWalletUsers = 0;
  try {
    const [wRows] = await pool.query('SELECT COUNT(DISTINCT serial_number) AS cnt FROM apple_wallet_registrations');
    appleWalletUsers = Number(wRows[0]?.cnt) || 0;
  } catch (e) {}

  // Build 7x24 Peak Hours Matrix
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const matrix = Array.from({ length: 7 }, () => Array(24).fill(0));
  let maxCellCount = 0;
  for (const r of heatmapRows) {
    const dIdx = (Number(r.dow) || 1) - 1; // 0=Sun..6=Sat
    const hIdx = Number(r.hr) || 0;
    const cnt = Number(r.cnt) || 0;
    if (dIdx >= 0 && dIdx < 7 && hIdx >= 0 && hIdx < 24) {
      matrix[dIdx][hIdx] = cnt;
      if (cnt > maxCellCount) maxCellCount = cnt;
    }
  }

  // Find most crowded 2-hour window
  let bestSum = 0;
  let bestDay = 0;
  let bestHour = 0;
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 23; h++) {
      const twoHrSum = matrix[d][h] + matrix[d][h + 1];
      if (twoHrSum > bestSum) {
        bestSum = twoHrSum;
        bestDay = d;
        bestHour = h;
      }
    }
  }

  const formatHour = (h) => {
    const norm = h % 24;
    if (norm === 0) return '12 AM';
    if (norm === 12) return '12 PM';
    return norm > 12 ? `${norm - 12} PM` : `${norm} AM`;
  };

  const mostCrowdedLabel = bestSum > 0
    ? `${dayNames[bestDay]} from ${formatHour(bestHour)} to ${formatHour(bestHour + 2)}`
    : 'Not enough visit data yet';

  // Retention calculations
  const visitedCurrent = periodVisitsRows.length;
  const returnedCurrent = periodVisitsRows.filter(r => Number(r.lifetime_visits) >= 2).length;
  const retentionRate = visitedCurrent > 0 ? Math.round((returnedCurrent / visitedCurrent) * 100) : 0;

  const visitedPrev = prevPeriodVisitsRows.length;
  const returnedPrev = prevPeriodVisitsRows.filter(r => Number(r.visits_in_period) >= 2).length;
  const prevRetentionRate = visitedPrev > 0 ? Math.round((returnedPrev / visitedPrev) * 100) : 0;

  // Format 1-stamp-away list
  const now = Date.now();
  const oneStampAway = oneStampAwayRows.map(r => ({
    bathaque_id: r.bathaque_id,
    customer_id: r.customer_id,
    name: r.name || 'APEX Member',
    phone: r.phone || '',
    vehicle_plate: r.vehicle_plate || '',
    stamps_label: '4/5',
    last_visit: r.last_wash_at,
    days_ago: r.last_wash_at
      ? Math.max(0, Math.floor((now - new Date(r.last_wash_at).getTime()) / (1000 * 60 * 60 * 24)))
      : null
  }));

  // Format overdue regular customers (where days_since_last > max(avg_interval * 2, 14))
  const overdueRegulars = [];
  for (const r of regularHistoryRows) {
    const visits = Number(r.total_visits) || 0;
    const span = Number(r.span_days) || 0;
    const daysSince = Number(r.days_since_last) || 0;
    const avgInterval = Math.max(1, Math.round(span / Math.max(1, visits - 1)));
    if (daysSince >= Math.max(avgInterval * 2, 14)) {
      overdueRegulars.push({
        bathaque_id: r.bathaque_id,
        customer_id: r.customer_id,
        name: r.name || 'APEX Member',
        phone: r.phone || '',
        vehicle_plate: r.vehicle_plate || '',
        total_visits: visits,
        avg_interval_days: avgInterval,
        days_since_last: daysSince,
        last_visit: r.last_visit
      });
    }
  }

  // Build complete zero-filled daily time series for Customer Visits & Revenue Over Time
  const dailyMap = new Map();
  for (const r of dailySeriesRows) {
    dailyMap.set(r.day_key, {
      visits: Number(r.visits) || 0,
      revenue: parseFloat(r.revenue || 0)
    });
  }
  const customerVisitsSeries = [];
  const revenueOverTimeSeries = [];
  const todayDate = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(todayDate);
    dt.setDate(todayDate.getDate() - i);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    const key = `${yyyy}-${mm}-${dd}`;
    const shortLabel = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const entry = dailyMap.get(key) || { visits: 0, revenue: 0 };
    customerVisitsSeries.push({ date: key, label: shortLabel, visits: entry.visits });
    revenueOverTimeSeries.push({ date: key, label: shortLabel, revenue: entry.revenue });
  }

  const funnelRow = funnelRows[0] || {};
  const customerFunnel = [
    { stage: 'Signup', count: Number(funnelRow.signup) || 0 },
    { stage: '1+ Stamp', count: Number(funnelRow.one_plus_stamp) || 0 },
    { stage: '50% (3+)', count: Number(funnelRow.halfway) || 0 },
    { stage: 'Reward', count: Number(funnelRow.reward) || 0 }
  ];

  const totalLoyaltyRev = parseFloat(loyaltyRevRows[0]?.total_revenue || 0);
  const productSalesRev = parseFloat(loyaltyRevRows[0]?.product_sales || 0);
  const serviceWashRev = Math.max(0, totalLoyaltyRev - productSalesRev);

  res.json({
    success: true,
    days,
    kpis: {
      today_revenue: parseFloat(todayStatsRows[0]?.today_revenue || 0),
      rewards_this_week: Number(rewardsWeekRows[0]?.rewards_this_week || 0),
      stamps_today: Number(todayStatsRows[0]?.stamps_today || 0),
      total_clients: Number(clientsCountRows[0]?.total_clients || 0),
      apple_wallet_users: appleWalletUsers
    },
    peak_hours: {
      days: dayNames,
      matrix,
      max_count: maxCellCount,
      most_crowded: mostCrowdedLabel
    },
    retention: {
      rate: retentionRate,
      prev_rate: prevRetentionRate,
      diff: retentionRate - prevRetentionRate,
      returned_customers: returnedCurrent,
      total_visited: visitedCurrent,
      one_time_inactive: Number(oneTimeInactiveRows[0]?.cnt || 0)
    },
    one_stamp_away: {
      count: oneStampAway.length,
      customers: oneStampAway.slice(0, 50)
    },
    overdue_regulars: {
      count: overdueRegulars.length,
      customers: overdueRegulars.slice(0, 50)
    },
    customer_visits: customerVisitsSeries,
    top_customers: topCustomersRows.map((r, idx) => ({
      rank: idx + 1,
      bathaque_id: r.bathaque_id,
      customer_id: r.customer_id,
      name: r.name || 'APEX Member',
      visits: Number(r.visits) || 0,
      rewards: Number(r.rewards) || 0
    })),
    customer_funnel: customerFunnel,
    top_products: topProductsRows.map(r => ({
      name: r.name,
      count: Number(r.count) || 0,
      revenue: parseFloat(r.revenue || 0)
    })),
    loyalty_revenue: {
      total_revenue: totalLoyaltyRev,
      product_sales: productSalesRev,
      service_revenue: serviceWashRev
    },
    revenue_over_time: revenueOverTimeSeries
  });
});

// @desc    Get Recent Bathaque Activity Log (Admin only)
// @route   GET /api/bathaque/dashboard/activity
// @access  Private/Admin
const getBathaqueActivityLog = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(`
    SELECT
      o.id AS order_id,
      COALESCE(o.bathaque_id, c.bathaque_id) AS bathaque_id,
      c.id AS customer_id,
      c.name AS customer_name,
      c.vehicle_plate,
      o.total,
      o.discount,
      o.status,
      o.payment_status,
      o.loyalty_stamped,
      o.created_at
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    WHERE COALESCE(o.bathaque_id, c.bathaque_id) IS NOT NULL
      AND TRIM(COALESCE(o.bathaque_id, c.bathaque_id)) != ''
      AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
      AND o.status != 'cancelled'
    ORDER BY o.created_at DESC
    LIMIT 60
  `);

  res.json({
    success: true,
    activities: rows
  });
});

module.exports = {
  checkBathaque,
  searchBathaque,
  awardStamp,
  pushToScanQueue,
  getScanQueue,
  dismissScanQueueItem,
  getBathaqueDashboardCustomers,
  getBathaqueDashboardReports,
  getBathaqueActivityLog
};
