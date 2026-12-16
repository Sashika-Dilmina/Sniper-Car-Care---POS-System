const pool = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const XLSX = require('xlsx');
const path = require('path');
const fs = require('fs');
const { generatePDFReport } = require('../utils/pdfReportGenerator');
const { buildRegisterReport } = require('./registerController');

// Shared report filter: a service only counts when it isn't deleted and its order
// (if any) isn't cancelled or deleted. Used by Commission and Service Sales reports.
const VALID_SERVICE_FILTER = `AND (s.is_deleted = 0 OR s.is_deleted IS NULL)
      AND (s.order_id IS NULL OR EXISTS (
        SELECT 1 FROM orders so
        WHERE so.id = s.order_id AND so.status != 'cancelled' AND (so.is_deleted = 0 OR so.is_deleted IS NULL)
      ))`;

// Helper function to send Excel file
const sendExcelFile = (res, workbook, filename) => {
  const excelBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
  res.send(excelBuffer);
};

// @desc    Get dashboard analytics
// @route   GET /api/analytics/dashboard
// @access  Private
const getDashboardAnalytics = asyncHandler(async (req, res) => {
  const { period = 'today', start_date, end_date } = req.query; // today, week, month, year

  let dateFilter = '';

  if (start_date && end_date) {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (dateRegex.test(start_date) && dateRegex.test(end_date)) {
      dateFilter = `created_at >= '${start_date} 00:00:00' AND created_at <= '${end_date} 23:59:59'`;
    } else {
      dateFilter = "created_at >= CURDATE() AND created_at < CURDATE() + INTERVAL 1 DAY";
    }
  } else {
    switch (period) {
      case 'today':
        dateFilter = 'created_at >= CURDATE() AND created_at < CURDATE() + INTERVAL 1 DAY';
        break;
      case 'week':
        dateFilter = 'created_at >= DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY) AND created_at < DATE_ADD(DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY), INTERVAL 7 DAY)';
        break;
      case 'month':
        dateFilter = "created_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01') AND created_at < DATE_ADD(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 1 MONTH)";
        break;
      case 'year':
        dateFilter = "created_at >= DATE_FORMAT(CURDATE(), '%Y-01-01') AND created_at < DATE_ADD(DATE_FORMAT(CURDATE(), '%Y-01-01'), INTERVAL 1 YEAR)";
        break;
      default:
        dateFilter = 'created_at >= CURDATE() AND created_at < CURDATE() + INTERVAL 1 DAY';
    }
  }

  const pDateFilter = dateFilter.replace(/created_at/g, 'p.created_at');
  const oDateFilter = dateFilter.replace(/created_at/g, 'o.created_at');
  const sDateFilter = dateFilter.replace(/created_at/g, 's.created_at');

  try {
    const [
      [paymentResult],
      [vehicleTypeResult],
      [servicesResult],
      [customersResult],
      [pendingResult],
      [pendingVehiclesResult],
      [pendingVipResult],
      [itemsCostResult],
      [servicesCostResult],
      [freeWashBreakdown],
      [topCustomersResult],
      [topServicesResult],
      [salesByDayResult],
      [categoryRevenueResult],
      [feedbackResult]
    ] = await Promise.all([
      // 1. Payment breakdown
      pool.query(`
        SELECT 
          CASE 
            WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'tap'
            WHEN p.method IN ('mastercard', 'master_card', 'master') THEN 'card'
            ELSE p.method 
          END as method,
          COALESCE(SUM(p.amount), 0) as total_amount
         FROM payments p
         JOIN orders o ON p.order_id = o.id
         WHERE o.status != 'cancelled' AND ${pDateFilter} AND p.status = 'completed'
         GROUP BY 
          CASE 
            WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'tap'
            WHEN p.method IN ('mastercard', 'master_card', 'master') THEN 'card'
            ELSE p.method 
          END
      `),
      // 2. Orders by vehicle type
      pool.query(`
        SELECT 
          COALESCE(c.vehicle_type, vc.vehicle_type) as vehicle_type,
          COUNT(*) as order_count
         FROM orders o
         LEFT JOIN customers c ON o.customer_id = c.id
         LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
         LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
         WHERE ${oDateFilter}
         GROUP BY COALESCE(c.vehicle_type, vc.vehicle_type)
         HAVING vehicle_type IS NOT NULL
      `),
      // 3. Services completed
      pool.query(`
        SELECT COUNT(*) as completed_services 
         FROM services s 
         JOIN orders o ON s.order_id = o.id 
         WHERE ${sDateFilter} AND s.status = 'completed' AND o.payment_status IN ('paid', 'free')
      `),
      // 4. Total customers
      pool.query(`SELECT COUNT(*) as total_customers FROM customers WHERE ${dateFilter}`),
      // 5. Pending payments
      pool.query(`
        SELECT COALESCE(SUM(total), 0) as pending_amount, COUNT(*) as pending_count 
         FROM orders WHERE ${dateFilter} AND payment_status = 'pending' AND status != 'cancelled'
      `),
      // 6. Pending saloon & 4x4 vehicles count
      pool.query(`
        SELECT 
          COALESCE(c.vehicle_type, vc.vehicle_type, 'Saloon') as vehicleType,
          COUNT(*) as count
         FROM orders o
         LEFT JOIN customers c ON o.customer_id = c.id
         LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
         LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
          WHERE o.status IN ('pending', 'processing') 
            AND o.vip_booking_id IS NULL
            AND ${oDateFilter}
            AND (
              EXISTS (SELECT 1 FROM services s WHERE s.order_id = o.id AND s.status IN ('pending', 'in_progress'))
              OR (
                EXISTS (SELECT 1 FROM order_items oi JOIN products p ON oi.product_id = p.id WHERE oi.order_id = o.id AND p.category = 'Services')
                AND NOT EXISTS (SELECT 1 FROM services s WHERE s.order_id = o.id AND s.status = 'completed')
              )
            )
         GROUP BY COALESCE(c.vehicle_type, vc.vehicle_type, 'Saloon')
      `),
      // 7. Pending VIP count
      pool.query(`
        SELECT COUNT(*) as count
         FROM orders o
           WHERE o.status IN ('pending', 'processing') 
             AND o.vip_booking_id IS NOT NULL
             AND ${oDateFilter}
            AND (
              EXISTS (SELECT 1 FROM services s WHERE s.order_id = o.id AND s.status IN ('pending', 'in_progress'))
              OR (
                EXISTS (SELECT 1 FROM order_items oi JOIN products p ON oi.product_id = p.id WHERE oi.order_id = o.id AND p.category = 'Services')
                AND NOT EXISTS (SELECT 1 FROM services s WHERE s.order_id = o.id AND s.status = 'completed')
              )
            )
      `),
      // 8. Cost of order items
      pool.query(`
        SELECT COALESCE(SUM(oi.quantity * COALESCE(p.purchase_price, 0)), 0) as total
         FROM order_items oi
         JOIN products p ON oi.product_id = p.id
         JOIN orders o ON oi.order_id = o.id
         WHERE o.status != 'cancelled' AND ${oDateFilter}
      `),
      // 9. Cost of services
      pool.query(`
        SELECT COALESCE(SUM(COALESCE(p.purchase_price, 0)), 0) as total
         FROM services s
         JOIN orders o ON s.order_id = o.id
         JOIN products p ON s.service_name = p.name
         WHERE o.status != 'cancelled' 
           AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id)
           AND ${oDateFilter}
      `),
      // 10. Free washes breakdown
      pool.query(`
        SELECT 
          COALESCE(c.vehicle_type, vc.vehicle_type, 'Saloon') as vehicle_type,
          COALESCE(SUM(o.discount), 0) as total_amount,
          COUNT(o.id) as washes_count
        FROM orders o
        LEFT JOIN customers c ON o.customer_id = c.id
        LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
        LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
        WHERE o.status != 'cancelled' AND o.payment_status = 'free' AND ${oDateFilter}
        GROUP BY COALESCE(c.vehicle_type, vc.vehicle_type, 'Saloon')
      `),
      // 11. Top customers
      pool.query(`
        SELECT c.id, c.name, c.phone, c.vehicle_plate, COUNT(o.id) as order_count, COALESCE(SUM(o.total), 0) as total_spent
        FROM customers c
        JOIN orders o ON c.id = o.customer_id
        WHERE ${oDateFilter} AND o.payment_status IN ('paid', 'free') AND o.status != 'cancelled'
        GROUP BY c.id, c.name, c.phone, c.vehicle_plate
        ORDER BY total_spent DESC
        LIMIT 5
      `),
      // 12. Top services
      pool.query(`
        SELECT 
          p.name as service_name,
          COUNT(oi.id) as service_count,
          COALESCE(SUM(oi.price * oi.quantity), 0) as total_revenue
        FROM order_items oi
        JOIN products p ON oi.product_id = p.id
        JOIN orders o ON oi.order_id = o.id
        WHERE ${oDateFilter} AND o.payment_status IN ('paid', 'free') AND o.status != 'cancelled'
        GROUP BY p.id, p.name
        ORDER BY service_count DESC
        LIMIT 5
      `),
      // 13. Sales by day
      pool.query(`
        SELECT DATE_FORMAT(created_at, '%Y-%m-%d') as date, COALESCE(SUM(total), 0) as sales
        FROM orders
        WHERE ${dateFilter} AND payment_status IN ('paid', 'free') AND status != 'cancelled'
        GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
        ORDER BY date ASC
      `),
      // 14. Category revenue
      pool.query(`
        SELECT p.category, COALESCE(SUM(oi.price * oi.quantity), 0) as revenue
        FROM order_items oi
        JOIN products p ON oi.product_id = p.id
        JOIN orders o ON oi.order_id = o.id
        WHERE ${oDateFilter} AND o.payment_status IN ('paid', 'free') AND o.status != 'cancelled'
        GROUP BY p.category
        ORDER BY revenue DESC
      `),
      // 15. Feedback
      pool.query(`
        SELECT f.*, c.name as customer_name, c.phone as customer_phone, c.vehicle_plate, c.vehicle_type
        FROM feedback f
        LEFT JOIN customers c ON f.customer_id = c.id
        ORDER BY f.created_at DESC
        LIMIT 10
      `)
    ]);

    const cardPayments = parseFloat(paymentResult.find(item => item.method === 'card')?.total_amount || 0);
    const cashPayments = parseFloat(paymentResult.find(item => item.method === 'cash')?.total_amount || 0);
    const creditPayments = parseFloat(paymentResult.find(item => item.method === 'credit')?.total_amount || 0);
    const tapPayments = parseFloat(paymentResult.find(item => item.method === 'tap')?.total_amount || 0);
    const bankPayments = parseFloat(paymentResult.find(item => item.method === 'bank_transfer')?.total_amount || 0);

    const saloonFreeAmount = freeWashBreakdown.find(f => f.vehicle_type === 'Saloon')?.total_amount || 0;
    const fourWheelFreeAmount = freeWashBreakdown.find(f => f.vehicle_type === '4x4')?.total_amount || 0;
    const freeWashTotal = parseFloat(saloonFreeAmount) + parseFloat(fourWheelFreeAmount);

    const netSales = cashPayments + cardPayments + tapPayments + bankPayments + creditPayments + freeWashTotal;
    const itemsCost = parseFloat(itemsCostResult[0]?.total || 0);
    const servicesCost = parseFloat(servicesCostResult[0]?.total || 0);
    const totalCost = itemsCost + servicesCost;
    const totalProfit = netSales - totalCost;

    const fourWheelOrders = vehicleTypeResult.find(item => item.vehicle_type === '4x4')?.order_count || 0;
    const saloonOrders = vehicleTypeResult.find(item => item.vehicle_type === 'Saloon')?.order_count || 0;
    const pendingSaloonCount = pendingVehiclesResult.find(item => item.vehicleType === 'Saloon')?.count || 0;
    const pending4x4Count = pendingVehiclesResult.find(item => item.vehicleType === '4x4')?.count || 0;

    res.json({
      period,
      summary: {
        total_card_payments: cardPayments,
        total_cash_payments: cashPayments,
        total_tap_payments: tapPayments,
        total_bank_payments: bankPayments,
        total_credit_payments: creditPayments,
        net_sales: netSales,
        total_cost: totalCost,
        total_profit: totalProfit,
        four_wheel_orders: parseInt(fourWheelOrders || 0),
        saloon_orders: parseInt(saloonOrders || 0),
        completed_services: parseInt(servicesResult[0]?.completed_services || 0),
        total_customers: parseInt(customersResult[0]?.total_customers || 0),
        pending_amount: parseFloat(pendingResult[0]?.pending_amount || 0),
        pending_count: parseInt(pendingResult[0]?.pending_count || 0),
        pending_saloon_count: parseInt(pendingSaloonCount || 0),
        pending_4x4_count: parseInt(pending4x4Count || 0),
        pending_vip_count: parseInt(pendingVipResult[0]?.count || 0)
      },
      top_customers: topCustomersResult || [],
      top_services: topServicesResult || [],
      sales_by_day: salesByDayResult || [],
      category_revenue: categoryRevenueResult || [],
      recent_feedback: feedbackResult || []
    });
  } catch (error) {
    console.error('Dashboard analytics error:', error);
    res.status(500).json({ message: 'Error fetching analytics', error: error.message });
  }
});

// @desc    Get sales report
// @route   GET /api/analytics/reports/sales
// @access  Private
const getSalesReport = asyncHandler(async (req, res) => {
  const { start_date, end_date, format = 'json' } = req.query;

  let query = `
    SELECT o.*,
           c.name as customer_name,
           c.vehicle_plate,
           COUNT(DISTINCT oi.id) as item_count
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN order_items oi ON o.id = oi.order_id
    WHERE (o.is_deleted = 0 OR o.is_deleted IS NULL) AND o.status != 'cancelled'
  `;
  const params = [];

  if (start_date) {
    query += ' AND DATE(o.created_at) >= ?';
    params.push(start_date);
  }

  if (end_date) {
    query += ' AND DATE(o.created_at) <= ?';
    params.push(end_date);
  }

  query += ' GROUP BY o.id ORDER BY o.created_at DESC';

  const [orders] = await pool.query(query, params);

  // Calculate totals
  const totalRevenue = orders.reduce((sum, order) => {
    const val = order.payment_status === 'free' ? parseFloat(order.discount || 0) : parseFloat(order.total || 0);
    return sum + val;
  }, 0);
  const totalOrders = orders.length;

  const report = {
    period: {
      start_date: start_date || null,
      end_date: end_date || null
    },
    summary: {
      total_revenue: totalRevenue,
      total_orders: totalOrders,
      average_order_value: totalOrders > 0 ? totalRevenue / totalOrders : 0
    },
    orders: orders
  };

  if (format === 'csv') {
    // In production, generate CSV file
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=sales-report.csv');
    // Simple CSV implementation
    let csv = 'Order ID,Date,Customer,Vehicle Plate,Total,Status\n';
    orders.forEach(order => {
      csv += `${order.id},${order.created_at},${order.customer_name || 'N/A'},${order.vehicle_plate || 'N/A'},${order.total},${order.payment_status}\n`;
    });
    return res.send(csv);
  }

  res.json(report);
});

// @desc    Get daily business summary
// @route   GET /api/analytics/reports/daily-summary
// @access  Private
const buildDailySummaryData = async ({ date } = {}) => {
  const targetDate = date || new Date().toISOString().split('T')[0];

  // Orders summary (all non-cancelled orders for target date, matching Sales Ledger)
  const [ordersSummary] = await pool.query(
    `SELECT 
        COUNT(*) as total_orders,
        COALESCE(SUM(total), 0) as total_revenue,
        COALESCE(SUM(discount), 0) as total_discounts,
        COUNT(CASE WHEN payment_status = 'paid' THEN 1 END) as paid_orders,
        COUNT(CASE WHEN payment_status = 'pending' THEN 1 END) as pending_orders
     FROM orders
     WHERE DATE(created_at) = ? AND (is_deleted = 0 OR is_deleted IS NULL) AND status != 'cancelled'`,
    [targetDate]
  );

  // Services summary (non-cancelled orders)
  const [servicesSummary] = await pool.query(
    `SELECT 
        COUNT(*) as total_services,
        COALESCE(SUM(s.price), 0) as services_revenue,
        COUNT(CASE WHEN s.status = 'completed' THEN 1 END) as completed_services,
        COUNT(CASE WHEN s.status = 'in_progress' THEN 1 END) as in_progress_services
     FROM services s
     JOIN orders o ON s.order_id = o.id
     WHERE DATE(s.created_at) = ? AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND o.status != 'cancelled'`,
    [targetDate]
  );

  // Payment methods: direct completed sales (excluding credit recoveries)
  const [paymentMethods] = await pool.query(
    `SELECT 
        CASE 
          WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'tap'
          WHEN p.method IN ('card', 'visa', 'mastercard', 'master_card', 'master') THEN 'card'
          ELSE p.method 
        END as method,
        COUNT(*) as count,
        COALESCE(SUM(
          CASE 
            WHEN p.method = 'free' THEN o.discount
            ELSE p.amount 
          END
        ), 0) as total_amount
     FROM payments p
     JOIN orders o ON p.order_id = o.id
     WHERE DATE(o.created_at) = ? AND p.status = 'completed' AND o.status != 'cancelled'
       AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
       AND (p.is_credit_recovery = 0 OR p.is_credit_recovery IS NULL)
       AND p.method != 'credit'
     GROUP BY
        CASE
          WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'tap'
          WHEN p.method IN ('card', 'visa', 'mastercard', 'master_card', 'master') THEN 'card'
          ELSE p.method
        END`,
    [targetDate]
  );

  // Add credit sales for this date
  const [creditSalesRows] = await pool.query(
    `SELECT COUNT(DISTINCT o.id) as count, COALESCE(SUM(cc.amount), 0) as total_amount
     FROM customer_credits cc
     JOIN orders o ON cc.order_id = o.id
     WHERE DATE(o.created_at) = ? AND o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL)`,
    [targetDate]
  );
  if (creditSalesRows.length > 0 && parseFloat(creditSalesRows[0].total_amount) > 0) {
    paymentMethods.push({
      method: 'credit',
      count: creditSalesRows[0].count,
      total_amount: parseFloat(creditSalesRows[0].total_amount)
    });
  }

  // Query all non-cancelled paid/free order items for the target date
  const [orderItems] = await pool.query(
    `SELECT 
        oi.product_id,
        p.name as product_name,
        p.category,
        oi.quantity,
        oi.price,
        o.discount,
        o.total as order_total
     FROM order_items oi
     JOIN products p ON oi.product_id = p.id
     JOIN orders o ON oi.order_id = o.id
     WHERE DATE(o.created_at) = ? AND o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND o.payment_status IN ('paid', 'free', 'credit')`,
    [targetDate]
  );

  // Query all non-cancelled, non-deleted services for the target date
  const [dayServices] = await pool.query(
    `SELECT 
        s.service_name,
        s.vehicle_type,
        s.price as service_price,
        o.discount,
        o.total as order_total
     FROM services s
     JOIN orders o ON s.order_id = o.id
     WHERE DATE(s.created_at) = ? AND o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND (s.is_deleted = 0 OR s.is_deleted IS NULL) AND o.payment_status IN ('paid', 'free', 'credit')`,
    [targetDate]
  );

  // Group and calculate net revenues for Products
  const productMap = {};
  for (const item of orderItems) {
    if (item.category === 'Services' || item.category === 'VIP') continue;
    
    const qty = parseInt(item.quantity) || 0;
    const price = parseFloat(item.price) || 0;
    const itemSubtotal = qty * price;
    
    const discount = parseFloat(item.discount) || 0;
    const orderTotal = parseFloat(item.order_total) || 0;
    const orderSubtotal = orderTotal + discount;
    const netRevenue = orderSubtotal > 0 ? itemSubtotal * (1 - (discount / orderSubtotal)) : 0;
    
    const key = item.product_name;
    if (!productMap[key]) {
      productMap[key] = {
        name: item.product_name,
        category: item.category,
        quantity_sold: 0,
        revenue: 0
      };
    }
    productMap[key].quantity_sold += qty;
    productMap[key].revenue += netRevenue;
  }
  
  const topProductsList = Object.values(productMap)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  // Group and calculate net revenues for Services (Saloon vs 4x4)
  const saloonServicesMap = {};
  const fourWheelServicesMap = {};
  
  for (const s of dayServices) {
    let cleanName = s.service_name.split(' (')[0].trim();
    const cleanNameLower = cleanName.toLowerCase();
    
    if (cleanNameLower.includes('full body service')) cleanName = 'Full Body Service';
    else if (cleanNameLower.includes('full body wash')) cleanName = 'Full Body Wash';
    else if (cleanNameLower.includes('ceramic wash')) cleanName = 'Ceramic Wash';
    else if (cleanNameLower.includes('double soap')) cleanName = 'Double Soap';
    else if (cleanNameLower.includes('body wash')) cleanName = 'Body Wash';
    else if (cleanNameLower.includes('just water')) cleanName = 'Just Water';
    else if (cleanNameLower.includes('saloon vip')) cleanName = 'Saloon VIP Service';
    else if (cleanNameLower.includes('4x4 vip')) cleanName = '4x4 VIP Service';
    
    const price = parseFloat(s.service_price) || 0;
    const discount = parseFloat(s.discount) || 0;
    const orderTotal = parseFloat(s.order_total) || 0;
    const orderSubtotal = orderTotal + discount;
    const netRevenue = orderSubtotal > 0 ? price * (1 - (discount / orderSubtotal)) : 0;
    
    const targetMap = s.vehicle_type === '4x4' ? fourWheelServicesMap : saloonServicesMap;
    
    if (!targetMap[cleanName]) {
      targetMap[cleanName] = {
        name: cleanName,
        category: s.vehicle_type === '4x4' ? '4x4 Service' : 'Saloon Service',
        quantity_sold: 0,
        revenue: 0
      };
    }
    targetMap[cleanName].quantity_sold += 1;
    targetMap[cleanName].revenue += netRevenue;
  }
  
  const topSaloonServicesList = Object.values(saloonServicesMap)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);
    
  const topFourWheelServicesList = Object.values(fourWheelServicesMap)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  // Free washes breakdown query (Saloon vs 4x4)
  const [freeWashBreakdown] = await pool.query(
    `SELECT 
        CASE 
          WHEN LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4x4%' 
            OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4-wheel%' 
            OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4wheel%' 
            OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%suv%' THEN '4x4'
          ELSE 'Saloon'
        END as vehicle_type,
        COALESCE(SUM(o.discount), 0) as total_amount
     FROM orders o
     LEFT JOIN customers c ON o.customer_id = c.id
     LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
     LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
     WHERE DATE(o.created_at) = ? AND (o.payment_status = 'free' OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.method = 'free' AND p.status = 'completed')) AND o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
     GROUP BY 
        CASE 
          WHEN LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4x4%' 
            OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4-wheel%' 
            OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4wheel%' 
            OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%suv%' THEN '4x4'
          ELSE 'Saloon'
        END`,
    [targetDate]
  );

  const saloonFreeAmount = freeWashBreakdown.find(f => f.vehicle_type === 'Saloon')?.total_amount || 0;
  const fourWheelFreeAmount = freeWashBreakdown.find(f => f.vehicle_type === '4x4')?.total_amount || 0;

  // Get sum of order totals for non-cancelled orders for that date (net sales = subtotal - discount)
  const [ordersTotalSum] = await pool.query(
    `SELECT COALESCE(SUM(total), 0) as total_net_sales
     FROM orders
     WHERE DATE(created_at) = ? AND status != 'cancelled' AND (is_deleted = 0 OR is_deleted IS NULL)`,
    [targetDate]
  );
  const totalSales = parseFloat(ordersTotalSum[0].total_net_sales || 0);

  if (ordersSummary[0]) {
    ordersSummary[0].total_sales = totalSales;
    ordersSummary[0].saloon_free_washes_value = parseFloat(saloonFreeAmount);
    ordersSummary[0].four_wheel_free_washes_value = parseFloat(fourWheelFreeAmount);
  }

  const reportData = {
    date: targetDate,
    orders: ordersSummary[0] || {},
    services: servicesSummary[0] || {},
    payment_methods: paymentMethods || [],
    top_products: topProductsList || [],
    top_services_saloon: topSaloonServicesList || [],
    top_services_4x4: topFourWheelServicesList || []
  };

  return reportData;
};

// @desc    Get daily business summary
// @route   GET /api/analytics/reports/daily-summary
// @access  Private
const getDailyBusinessSummary = asyncHandler(async (req, res) => {
  const { date, format = 'json' } = req.query;
  const reportData = await buildDailySummaryData({ date });
  const targetDate = reportData.date;
  const paymentMethods = reportData.payment_methods;
  const topProductsList = reportData.top_products;

  if (format === 'excel') {
    const workbook = XLSX.utils.book_new();
    
    // Summary sheet
    const summaryData = [
      ['Daily Business Summary', targetDate],
      [''],
      ['Orders Summary'],
      ['Total Orders', reportData.orders.total_orders || 0],
      ['Total Sales', reportData.orders.total_sales || 0],
      ['Total Discounts', reportData.orders.total_discounts || 0],
      ['Paid Orders', reportData.orders.paid_orders || 0],
      ['Pending Orders', reportData.orders.pending_orders || 0],
      ['Saloon Free Washes Value', reportData.orders.saloon_free_washes_value || 0],
      ['4x4 Free Washes Value', reportData.orders.four_wheel_free_washes_value || 0],
      [''],
      ['Services Summary'],
      ['Total Services', reportData.services.total_services || 0],
      ['Services Sales', reportData.services.services_revenue || 0],
      ['Completed Services', reportData.services.completed_services || 0],
      ['In Progress Services', reportData.services.in_progress_services || 0],
    ];
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

    // Payment Methods sheet
    if (paymentMethods.length > 0) {
      const paymentData = [
        ['Method', 'Count', 'Total Amount'],
        ...paymentMethods.map(pm => [pm.method, pm.count, pm.total_amount])
      ];
      const paymentSheet = XLSX.utils.aoa_to_sheet(paymentData);
      XLSX.utils.book_append_sheet(workbook, paymentSheet, 'Payment Methods');
    }

    // Top Products sheet
    if (topProductsList.length > 0) {
      const productsData = [
        ['Product Name', 'Category', 'Quantity Sold', 'Revenue'],
        ...topProductsList.map(p => [p.name, p.category, p.quantity_sold, p.revenue])
      ];
      const productsSheet = XLSX.utils.aoa_to_sheet(productsData);
      XLSX.utils.book_append_sheet(workbook, productsSheet, 'Top Products');
    }

    sendExcelFile(res, workbook, `daily-summary-${targetDate}.xlsx`);
    return;
  }

  res.json(reportData);
});

// @desc    Get monthly summary report
// @route   GET /api/analytics/reports/monthly-summary
// @access  Private
const getMonthlySummary = asyncHandler(async (req, res) => {
  const { year, month, format = 'json' } = req.query;
  const targetYear = year || new Date().getFullYear();
  const targetMonth = month || new Date().getMonth() + 1;

  // Monthly orders summary
  const [monthlyOrders] = await pool.query(`
    SELECT 
      DATE(created_at) as date,
      COUNT(*) as orders_count,
      COALESCE(SUM(CASE WHEN payment_status = 'free' THEN discount ELSE total END), 0) as daily_revenue,
      COUNT(CASE WHEN payment_status IN ('paid', 'free') THEN 1 END) as paid_orders
    FROM orders
    WHERE YEAR(created_at) = ? AND MONTH(created_at) = ?
    GROUP BY DATE(created_at)
    ORDER BY date ASC
  `, [targetYear, targetMonth]);

  // Monthly services summary (paid/free orders only)
  const [monthlyServices] = await pool.query(`
    SELECT 
      DATE(s.created_at) as date,
      COUNT(*) as services_count,
      COALESCE(SUM(s.price), 0) as daily_revenue,
      COUNT(CASE WHEN s.status = 'completed' THEN 1 END) as completed_count
    FROM services s
    JOIN orders o ON s.order_id = o.id
    WHERE YEAR(s.created_at) = ? AND MONTH(s.created_at) = ? AND o.payment_status IN ('paid', 'free')
    GROUP BY DATE(s.created_at)
    ORDER BY date ASC
  `, [targetYear, targetMonth]);

  // Monthly totals (paid/free orders only)
  const [monthlyTotals] = await pool.query(`
    SELECT 
      COALESCE(SUM(CASE WHEN o.payment_status = 'free' THEN o.discount ELSE o.total END), 0) as total_revenue,
      COUNT(DISTINCT o.id) as total_orders,
      COALESCE(SUM(s.price), 0) as total_services_revenue,
      COUNT(DISTINCT s.id) as total_services,
      COUNT(DISTINCT o.customer_id) as unique_customers
    FROM orders o
    LEFT JOIN services s ON s.order_id = o.id
    WHERE YEAR(o.created_at) = ? AND MONTH(o.created_at) = ? AND o.payment_status IN ('paid', 'free')
  `, [targetYear, targetMonth]);

  const reportData = {
    year: targetYear,
    month: targetMonth,
    daily_orders: monthlyOrders || [],
    daily_services: monthlyServices || [],
    totals: monthlyTotals[0] || {}
  };

  if (format === 'excel') {
    const workbook = XLSX.utils.book_new();
    
    // Summary sheet
    const summaryData = [
      ['Monthly Summary Report', `${targetMonth}/${targetYear}`],
      [''],
      ['Monthly Totals'],
      ['Total Revenue', reportData.totals.total_revenue || 0],
      ['Total Orders', reportData.totals.total_orders || 0],
      ['Services Revenue', reportData.totals.total_services_revenue || 0],
      ['Total Services', reportData.totals.total_services || 0],
      ['Unique Customers', reportData.totals.unique_customers || 0],
    ];
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

    // Daily Orders sheet
    if (monthlyOrders.length > 0) {
      const ordersData = [
        ['Date', 'Orders Count', 'Daily Revenue', 'Paid Orders'],
        ...monthlyOrders.map(day => [day.date, day.orders_count, day.daily_revenue, day.paid_orders])
      ];
      const ordersSheet = XLSX.utils.aoa_to_sheet(ordersData);
      XLSX.utils.book_append_sheet(workbook, ordersSheet, 'Daily Orders');
    }

    // Daily Services sheet
    if (monthlyServices.length > 0) {
      const servicesData = [
        ['Date', 'Services Count', 'Daily Revenue', 'Completed'],
        ...monthlyServices.map(day => [day.date, day.services_count, day.daily_revenue, day.completed_count])
      ];
      const servicesSheet = XLSX.utils.aoa_to_sheet(servicesData);
      XLSX.utils.book_append_sheet(workbook, servicesSheet, 'Daily Services');
    }

    sendExcelFile(res, workbook, `monthly-summary-${targetYear}-${targetMonth}.xlsx`);
    return;
  }

  res.json(reportData);
});

// @desc    Get payment type report
// @route   GET /api/analytics/reports/payment-types
// @access  Private
const buildPaymentTypeData = async ({ start_date, end_date } = {}) => {
  let dateFilter = '';
  let creditDateFilter = '';
  let recoveryDateFilter = '';
  const params = [];
  const creditParams = [];
  const recoveryParams = [];

  if (start_date && end_date) {
    dateFilter = 'AND DATE(o.created_at) BETWEEN ? AND ?';
    creditDateFilter = 'AND DATE(o.created_at) BETWEEN ? AND ?';
    recoveryDateFilter = 'AND DATE(cp.payment_date) BETWEEN ? AND ?';
    params.push(start_date, end_date);
    creditParams.push(start_date, end_date);
    recoveryParams.push(start_date, end_date);
  } else if (start_date) {
    dateFilter = 'AND DATE(o.created_at) >= ?';
    creditDateFilter = 'AND DATE(o.created_at) >= ?';
    recoveryDateFilter = 'AND DATE(cp.payment_date) >= ?';
    params.push(start_date);
    creditParams.push(start_date);
    recoveryParams.push(start_date);
  } else if (end_date) {
    dateFilter = 'AND DATE(o.created_at) <= ?';
    creditDateFilter = 'AND DATE(o.created_at) <= ?';
    recoveryDateFilter = 'AND DATE(cp.payment_date) <= ?';
    params.push(end_date);
    creditParams.push(end_date);
    recoveryParams.push(end_date);
  }

  // 1. Direct Sales Payments Breakdown by method (excluding credit recovery payments)
  const [directPayments] = await pool.query(`
    SELECT 
      CASE 
        WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'tap'
        WHEN p.method IN ('card', 'visa', 'mastercard', 'master_card', 'master') THEN 'card'
        WHEN p.method = 'free' AND (LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4x4%' OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%suv%' OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4-wheel%') THEN '4x4_free'
        WHEN p.method = 'free' THEN 'saloon_free'
        ELSE p.method 
      END as method,
      COUNT(*) as transaction_count,
      COALESCE(SUM(
        CASE 
          WHEN p.method = 'free' THEN o.discount 
          ELSE p.amount 
        END
      ), 0) as total_amount,
      COUNT(CASE WHEN p.status = 'completed' THEN 1 END) as completed_count,
      COUNT(CASE WHEN p.status = 'pending' THEN 1 END) as pending_count,
      COUNT(CASE WHEN p.status = 'failed' THEN 1 END) as failed_count
    FROM payments p
    JOIN orders o ON p.order_id = o.id
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
    LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
    WHERE 1=1 ${dateFilter} 
      AND o.status != 'cancelled' 
      AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
      AND p.status = 'completed'
      AND (p.is_credit_recovery = 0 OR p.is_credit_recovery IS NULL)
      AND p.method != 'credit'
    GROUP BY 
      CASE 
        WHEN p.method IN ('apple_pay', 'samsung_pay', 'tap_payments', 'tap') THEN 'tap'
        WHEN p.method IN ('card', 'visa', 'mastercard', 'master_card', 'master') THEN 'card'
        WHEN p.method = 'free' AND (LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4x4%' OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%suv%' OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4-wheel%') THEN '4x4_free'
        WHEN p.method = 'free' THEN 'saloon_free'
        ELSE p.method 
      END
  `, params);

  const paymentBreakdown = [...directPayments];

  // 2. Direct Credit Sales (orders granted credit in this period)
  const [creditSales] = await pool.query(`
    SELECT 
      'credit' as method,
      COUNT(DISTINCT o.id) as transaction_count,
      COALESCE(SUM(cc.amount), 0) as total_amount,
      COUNT(DISTINCT o.id) as completed_count,
      0 as pending_count,
      0 as failed_count
    FROM customer_credits cc
    JOIN orders o ON cc.order_id = o.id
    WHERE 1=1 ${creditDateFilter}
      AND o.status != 'cancelled'
      AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
  `, creditParams);

  if (creditSales.length > 0 && parseFloat(creditSales[0].total_amount) > 0) {
    paymentBreakdown.push(creditSales[0]);
  }

  // 3. Free Washes breakdown verification (Saloon vs 4x4)
  const [freeWashOrders] = await pool.query(`
    SELECT 
      CASE 
        WHEN (LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4x4%' OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%suv%' OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4-wheel%') THEN '4x4_free'
        ELSE 'saloon_free'
      END as method,
      COUNT(o.id) as transaction_count,
      COALESCE(SUM(o.discount), 0) as total_amount,
      COUNT(o.id) as completed_count,
      0 as pending_count,
      0 as failed_count
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id
    LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id
    WHERE 1=1 ${dateFilter}
      AND o.status != 'cancelled'
      AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
      AND o.payment_status = 'free'
      AND NOT EXISTS (
        SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.method = 'free' AND p.status = 'completed'
      )
    GROUP BY 
      CASE 
        WHEN (LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4x4%' OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%suv%' OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4-wheel%') THEN '4x4_free'
        ELSE 'saloon_free'
      END
  `, params);

  for (const fwo of freeWashOrders) {
    const existing = paymentBreakdown.find(pb => pb.method === fwo.method);
    if (existing) {
      existing.transaction_count += fwo.transaction_count;
      existing.completed_count += fwo.completed_count;
      existing.total_amount = parseFloat(existing.total_amount) + parseFloat(fwo.total_amount);
    } else if (parseFloat(fwo.total_amount) > 0) {
      paymentBreakdown.push(fwo);
    }
  }

  // 4. Credit Recoveries in this period (Cash Recovery, Card Recovery)
  const [creditRecoveries] = await pool.query(`
    SELECT 
      CASE 
        WHEN cp.payment_method = 'cash' THEN 'cash_recovery'
        WHEN cp.payment_method = 'card' THEN 'card_recovery'
        ELSE CONCAT(cp.payment_method, '_recovery')
      END as method,
      COUNT(cp.id) as transaction_count,
      COALESCE(SUM(cp.amount_paid), 0) as total_amount,
      COUNT(cp.id) as completed_count,
      0 as pending_count,
      0 as failed_count
    FROM credit_payments cp
    JOIN customer_credits cc ON cp.credit_id = cc.id
    LEFT JOIN orders o ON cc.order_id = o.id
    WHERE 1=1 ${recoveryDateFilter}
      AND (o.status IS NULL OR o.status != 'cancelled')
      AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
    GROUP BY 
      CASE 
        WHEN cp.payment_method = 'cash' THEN 'cash_recovery'
        WHEN cp.payment_method = 'card' THEN 'card_recovery'
        ELSE CONCAT(cp.payment_method, '_recovery')
      END
  `, recoveryParams);

  for (const cr of creditRecoveries) {
    if (parseFloat(cr.total_amount) > 0) {
      paymentBreakdown.push(cr);
    }
  }

  // Sort payment breakdown in a standard logical order
  const sortOrder = ['cash', 'card', 'tap', 'bank_transfer', 'credit', 'saloon_free', '4x4_free', 'cash_recovery', 'card_recovery'];
  paymentBreakdown.sort((a, b) => {
    const idxA = sortOrder.indexOf(a.method);
    const idxB = sortOrder.indexOf(b.method);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return b.total_amount - a.total_amount;
  });

  // Payment status summary
  const [statusSummary] = await pool.query(`
    SELECT 
      p.status,
      COUNT(*) as count,
      COALESCE(SUM(
        CASE 
          WHEN p.method = 'free' THEN o.discount 
          ELSE p.amount 
        END
      ), 0) as total_amount
    FROM payments p
    JOIN orders o ON p.order_id = o.id
    WHERE 1=1 ${dateFilter} AND o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
    GROUP BY p.status
  `, params);

  const reportData = {
    period: { start_date: start_date || null, end_date: end_date || null },
    payment_methods: paymentBreakdown || [],
    status_summary: statusSummary || []
  };

  return reportData;
};

// @desc    Get payment type report
// @route   GET /api/analytics/reports/payment-types
// @access  Private
const getPaymentTypeReport = asyncHandler(async (req, res) => {
  const { start_date, end_date, format = 'json' } = req.query;
  const reportData = await buildPaymentTypeData({ start_date, end_date });
  const paymentBreakdown = reportData.payment_methods;
  const statusSummary = reportData.status_summary;

  if (format === 'excel') {
    const workbook = XLSX.utils.book_new();
    
    // Payment Methods sheet
    if (paymentBreakdown.length > 0) {
      const paymentData = [
        ['Method', 'Transactions', 'Completed', 'Pending', 'Failed', 'Total Amount (AED)'],
        ...paymentBreakdown.map(pm => [
          pm.method,
          pm.transaction_count,
          pm.completed_count,
          pm.pending_count,
          pm.failed_count,
          parseFloat(pm.total_amount || 0).toFixed(2)
        ])
      ];
      const paymentSheet = XLSX.utils.aoa_to_sheet(paymentData);
      XLSX.utils.book_append_sheet(workbook, paymentSheet, 'Payment Methods');
    }

    // Status Summary sheet
    if (statusSummary.length > 0) {
      const statusData = [
        ['Status', 'Count', 'Total Amount (AED)'],
        ...statusSummary.map(s => [s.status, s.count, parseFloat(s.total_amount || 0).toFixed(2)])
      ];
      const statusSheet = XLSX.utils.aoa_to_sheet(statusData);
      XLSX.utils.book_append_sheet(workbook, statusSheet, 'Status Summary');
    }

    const filename = `payment-types-${start_date || 'all'}-${end_date || 'all'}.xlsx`;
    sendExcelFile(res, workbook, filename);
    return;
  }

  res.json(reportData);
});

// @desc    Get customer wise report
// @route   GET /api/analytics/reports/customer-wise
// @access  Private
const buildCustomerWiseData = async ({ start_date, end_date } = {}) => {
  let orderDateFilter = '';
  let serviceDateFilter = '';
  const params = [];

  if (start_date && end_date) {
    orderDateFilter = 'AND DATE(o.created_at) BETWEEN ? AND ?';
    serviceDateFilter = 'AND DATE(s.created_at) BETWEEN ? AND ?';
    params.push(start_date, end_date, start_date, end_date);
  }

  // Customer summary
  // Orders and services are aggregated in separate subqueries so they don't
  // multiply each other (joining both directly inflated every total).
  const [customerReport] = await pool.query(`
    SELECT
      c.id,
      c.name,
      c.phone,
      c.vehicle_plate,
      c.vehicle_type,
      COALESCE(oa.total_orders, 0) as total_orders,
      COALESCE(oa.total_spent, 0) as total_spent,
      COALESCE(oa.paid_amount, 0) as paid_amount,
      COALESCE(oa.pending_amount, 0) as pending_amount,
      COALESCE(sa.total_services, 0) as total_services,
      COALESCE(sa.services_spent, 0) as services_spent,
      oa.last_order_date
    FROM customers c
    LEFT JOIN (
      SELECT
        o.customer_id,
        COUNT(*) as total_orders,
        SUM(o.total) as total_spent,
        SUM(CASE WHEN o.payment_status = 'paid' THEN o.total ELSE 0 END) as paid_amount,
        SUM(CASE WHEN o.payment_status = 'pending' THEN o.total ELSE 0 END) as pending_amount,
        MAX(o.created_at) as last_order_date
      FROM orders o
      WHERE o.customer_id IS NOT NULL
        AND o.status != 'cancelled'
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
        ${orderDateFilter}
      GROUP BY o.customer_id
    ) oa ON oa.customer_id = c.id
    LEFT JOIN (
      SELECT
        s.customer_id,
        COUNT(*) as total_services,
        SUM(s.price) as services_spent
      FROM services s
      LEFT JOIN orders o ON s.order_id = o.id
      WHERE s.customer_id IS NOT NULL
        AND (s.is_deleted = 0 OR s.is_deleted IS NULL)
        AND (o.id IS NULL OR (o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL)))
        ${serviceDateFilter}
      GROUP BY s.customer_id
    ) sa ON sa.customer_id = c.id
    WHERE COALESCE(oa.total_orders, 0) > 0 OR COALESCE(sa.total_services, 0) > 0
    ORDER BY total_spent DESC
  `, params);

  return {
    period: { start_date: start_date || null, end_date: end_date || null },
    customers: customerReport || []
  };
};

// @desc    Get customer wise report
// @route   GET /api/analytics/reports/customer-wise
// @access  Private
const getCustomerWiseReport = asyncHandler(async (req, res) => {
  const { start_date, end_date, format = 'json' } = req.query;
  const reportData = await buildCustomerWiseData({ start_date, end_date });
  const customerReport = reportData.customers;

  if (format === 'excel' && customerReport.length > 0) {
    const workbook = XLSX.utils.book_new();
    
    const customerData = [
      ['ID', 'Name', 'Phone', 'Vehicle Plate', 'Vehicle Type', 'Total Orders', 'Total Services', 'Total Spent', 'Services Spent', 'Paid Amount', 'Pending Amount', 'Last Order Date'],
      ...customerReport.map(c => [
        c.id,
        c.name,
        c.phone || 'N/A',
        c.vehicle_plate,
        c.vehicle_type,
        c.total_orders,
        c.total_services,
        c.total_spent,
        c.services_spent,
        c.paid_amount,
        c.pending_amount,
        c.last_order_date ? new Date(c.last_order_date).toLocaleDateString() : 'N/A'
      ])
    ];
    const customerSheet = XLSX.utils.aoa_to_sheet(customerData);
    XLSX.utils.book_append_sheet(workbook, customerSheet, 'Customers');

    const filename = `customer-wise-${start_date || 'all'}-${end_date || 'all'}.xlsx`;
    sendExcelFile(res, workbook, filename);
    return;
  }

  res.json(reportData);
});

// @desc    Get supplier payment report
// @route   GET /api/analytics/reports/supplier-payments
// @access  Private
const buildSupplierData = async ({ start_date, end_date } = {}) => {
  let dateFilter = '';
  const params = [];

  if (start_date && end_date) {
    dateFilter = 'AND DATE(o.created_at) BETWEEN ? AND ?';
    params.push(start_date, end_date);
  }

  // Supplier payment summary based on products sold
  // Order items are only counted when their order matches the period/status filter
  // (previously the filter sat on a LEFT JOIN and never restricted the items).
  const [supplierPayments] = await pool.query(`
    SELECT
      s.id as supplier_id,
      s.name as supplier_name,
      s.contact_person,
      s.phone,
      s.email,
      COUNT(DISTINCT p.id) as products_count,
      COUNT(DISTINCT soi.order_id) as orders_involved,
      COALESCE(SUM(soi.quantity), 0) as items_sold,
      COALESCE(SUM(soi.quantity * soi.price), 0) as total_revenue_from_products
    FROM suppliers s
    LEFT JOIN products p ON s.id = p.supplier_id
    LEFT JOIN (
      SELECT oi.id, oi.order_id, oi.product_id, oi.quantity, oi.price
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      WHERE o.payment_status IN ('paid', 'credit')
        AND o.status != 'cancelled'
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
        ${dateFilter}
    ) soi ON p.id = soi.product_id
    WHERE s.id IS NOT NULL
    GROUP BY s.id
    HAVING products_count > 0
    ORDER BY total_revenue_from_products DESC
  `, params);

  return {
    period: { start_date: start_date || null, end_date: end_date || null },
    suppliers: supplierPayments || []
  };
};

// @desc    Get supplier payment report
// @route   GET /api/analytics/reports/supplier-payments
// @access  Private
const getSupplierPaymentReport = asyncHandler(async (req, res) => {
  const { start_date, end_date, format = 'json' } = req.query;
  const reportData = await buildSupplierData({ start_date, end_date });
  const supplierPayments = reportData.suppliers;

  if (format === 'excel' && supplierPayments.length > 0) {
    const workbook = XLSX.utils.book_new();
    
    const supplierData = [
      ['Supplier ID', 'Supplier Name', 'Contact Person', 'Phone', 'Email', 'Products Count', 'Orders Involved', 'Items Sold', 'Revenue'],
      ...supplierPayments.map(s => [
        s.supplier_id,
        s.supplier_name,
        s.contact_person || 'N/A',
        s.phone || 'N/A',
        s.email || 'N/A',
        s.products_count,
        s.orders_involved,
        s.items_sold || 0,
        s.total_revenue_from_products
      ])
    ];
    const supplierSheet = XLSX.utils.aoa_to_sheet(supplierData);
    XLSX.utils.book_append_sheet(workbook, supplierSheet, 'Suppliers');

    const filename = `supplier-payments-${start_date || 'all'}-${end_date || 'all'}.xlsx`;
    sendExcelFile(res, workbook, filename);
    return;
  }

  res.json(reportData);
});

// @desc    Get purchase of items report
// @route   GET /api/analytics/reports/purchases
// @access  Private
const buildPurchasesData = async ({ start_date, end_date } = {}) => {
  let dateFilter = '';
  const params = [];

  if (start_date && end_date) {
    dateFilter = 'AND DATE(o.created_at) BETWEEN ? AND ?';
    params.push(start_date, end_date);
  }

  // Items purchased/sold
  const [purchases] = await pool.query(`
    SELECT 
      p.id,
      p.name,
      p.category,
      p.supplier_id,
      s.name as supplier_name,
      SUM(oi.quantity) as quantity_sold,
      COUNT(DISTINCT oi.order_id) as order_count,
      COALESCE(SUM(oi.quantity * oi.price), 0) as total_revenue,
      AVG(oi.price) as average_price,
      MIN(oi.price) as min_price,
      MAX(oi.price) as max_price
    FROM order_items oi
    JOIN products p ON oi.product_id = p.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    JOIN orders o ON oi.order_id = o.id
    WHERE o.payment_status IN ('paid', 'credit')
      AND o.status != 'cancelled'
      AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
      ${dateFilter}
    GROUP BY p.id
    ORDER BY total_revenue DESC
  `, params);

  // Category summary
  const [categorySummary] = await pool.query(`
    SELECT 
      p.category,
      COUNT(DISTINCT p.id) as product_count,
      SUM(oi.quantity) as total_quantity_sold,
      COALESCE(SUM(oi.quantity * oi.price), 0) as category_revenue
    FROM order_items oi
    JOIN products p ON oi.product_id = p.id
    JOIN orders o ON oi.order_id = o.id
    WHERE o.payment_status IN ('paid', 'credit')
      AND o.status != 'cancelled'
      AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
      ${dateFilter}
    GROUP BY p.category
    ORDER BY category_revenue DESC
  `, params);

  return {
    period: { start_date: start_date || null, end_date: end_date || null },
    items: purchases || [],
    category_summary: categorySummary || []
  };
};

// @desc    Get purchase of items report
// @route   GET /api/analytics/reports/purchases
// @access  Private
const getPurchasesReport = asyncHandler(async (req, res) => {
  const { start_date, end_date, format = 'json' } = req.query;
  const reportData = await buildPurchasesData({ start_date, end_date });
  const purchases = reportData.items;
  const categorySummary = reportData.category_summary;

  if (format === 'excel') {
    const workbook = XLSX.utils.book_new();
    
    // Category Summary sheet
    if (categorySummary.length > 0) {
      const categoryData = [
        ['Category', 'Product Count', 'Total Quantity Sold', 'Category Revenue'],
        ...categorySummary.map(cat => [
          cat.category,
          cat.product_count,
          cat.total_quantity_sold,
          cat.category_revenue
        ])
      ];
      const categorySheet = XLSX.utils.aoa_to_sheet(categoryData);
      XLSX.utils.book_append_sheet(workbook, categorySheet, 'Category Summary');
    }

    // Items sheet
    if (purchases.length > 0) {
      const itemsData = [
        ['Product ID', 'Product Name', 'Category', 'Supplier', 'Quantity Sold', 'Order Count', 'Average Price', 'Min Price', 'Max Price', 'Total Revenue'],
        ...purchases.map(item => [
          item.id,
          item.name,
          item.category,
          item.supplier_name || 'N/A',
          item.quantity_sold,
          item.order_count,
          item.average_price,
          item.min_price,
          item.max_price,
          item.total_revenue
        ])
      ];
      const itemsSheet = XLSX.utils.aoa_to_sheet(itemsData);
      XLSX.utils.book_append_sheet(workbook, itemsSheet, 'Purchases');
    }

    const filename = `purchases-${start_date || 'all'}-${end_date || 'all'}.xlsx`;
    sendExcelFile(res, workbook, filename);
    return;
  }

  res.json(reportData);
});

// @desc    Get Profit & Loss statement report
// @route   GET /api/analytics/reports/profit-loss
// @access  Private (Admin)
const buildProfitLossData = async ({ start_date, end_date }) => {
  const [
    [cashSalesResult],
    [cardSalesResult],
    [tapSalesResult],
    [bankSalesResult],
    [creditSalesResult],
    [discountsResult],
    [freeWashBreakdown],
    [itemsCostResult],
    [servicesCostResult],
    [purchasesResult],
    [expensesResult],
    [purchasesByCategory],
    [expensesByCategory],
    [creditsResult],
    [cashRecoveryResult],
    [cardRecoveryResult],
    [bankRecoveryResult]
  ] = await Promise.all([
    // 1. Cash Sales (direct regular sales, excluding credit recovery)
    pool.query("SELECT COALESCE(SUM(p.amount), 0) as total FROM payments p JOIN orders o ON p.order_id = o.id WHERE o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND p.method = 'cash' AND p.status = 'completed' AND (p.is_credit_recovery = 0 OR p.is_credit_recovery IS NULL) AND DATE(o.created_at) BETWEEN ? AND ?", [start_date, end_date]),
    // 2. Card Sales (direct regular sales, excluding credit recovery)
    pool.query("SELECT COALESCE(SUM(p.amount), 0) as total FROM payments p JOIN orders o ON p.order_id = o.id WHERE o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND p.method IN ('card', 'visa', 'mastercard', 'master_card', 'master') AND p.status = 'completed' AND (p.is_credit_recovery = 0 OR p.is_credit_recovery IS NULL) AND DATE(o.created_at) BETWEEN ? AND ?", [start_date, end_date]),
    // 3. Tap Sales (direct regular sales, excluding credit recovery)
    pool.query("SELECT COALESCE(SUM(p.amount), 0) as total FROM payments p JOIN orders o ON p.order_id = o.id WHERE o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND p.method IN ('tap', 'apple_pay', 'samsung_pay', 'tap_payments') AND p.status = 'completed' AND (p.is_credit_recovery = 0 OR p.is_credit_recovery IS NULL) AND DATE(o.created_at) BETWEEN ? AND ?", [start_date, end_date]),
    // 4. Bank Transfer Sales (direct regular sales, excluding credit recovery)
    pool.query("SELECT COALESCE(SUM(p.amount), 0) as total FROM payments p JOIN orders o ON p.order_id = o.id WHERE o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND p.method = 'bank_transfer' AND p.status = 'completed' AND (p.is_credit_recovery = 0 OR p.is_credit_recovery IS NULL) AND DATE(o.created_at) BETWEEN ? AND ?", [start_date, end_date]),
    // 5. Credit Sales (Total credit granted for orders in this period)
    pool.query("SELECT COALESCE(SUM(cc.amount), 0) as total FROM customer_credits cc JOIN orders o ON cc.order_id = o.id WHERE o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND DATE(o.created_at) BETWEEN ? AND ?", [start_date, end_date]),
    // 6. Discounts & Count
    pool.query("SELECT COALESCE(SUM(discount), 0) as total_discounts, COUNT(*) as sales_count FROM orders WHERE status != 'cancelled' AND (is_deleted = 0 OR is_deleted IS NULL) AND DATE(created_at) BETWEEN ? AND ?", [start_date, end_date]),
    // 7. Free Washes breakdown
    pool.query(`SELECT 
      CASE 
        WHEN LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4x4%' 
          OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4-wheel%' 
          OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4wheel%' 
          OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%suv%' THEN '4x4'
        ELSE 'Saloon'
      END as vehicle_type, 
      COALESCE(SUM(o.discount), 0) as total_amount, 
      COUNT(o.id) as washes_count 
    FROM orders o 
    LEFT JOIN customers c ON o.customer_id = c.id 
    LEFT JOIN vip_bookings vb ON o.vip_booking_id = vb.id 
    LEFT JOIN vip_customers vc ON vb.vip_customer_id = vc.id 
    WHERE o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) 
      AND (o.payment_status = 'free' OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.method = 'free' AND p.status = 'completed')) 
      AND DATE(o.created_at) BETWEEN ? AND ? 
    GROUP BY 
      CASE 
        WHEN LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4x4%' 
          OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4-wheel%' 
          OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%4wheel%' 
          OR LOWER(COALESCE(c.vehicle_type, vc.vehicle_type, 'saloon')) LIKE '%suv%' THEN '4x4'
        ELSE 'Saloon'
      END`, [start_date, end_date]),
    // 8. Cost of Order Items
    pool.query(`SELECT COALESCE(SUM(oi.quantity * COALESCE(p.purchase_price, 0)), 0) as total FROM order_items oi JOIN products p ON oi.product_id = p.id JOIN orders o ON oi.order_id = o.id WHERE o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND DATE(o.created_at) BETWEEN ? AND ?`, [start_date, end_date]),
    // 9. Cost of Services
    pool.query(`SELECT COALESCE(SUM(COALESCE(p.purchase_price, 0)), 0) as total FROM services s JOIN orders o ON s.order_id = o.id JOIN products p ON s.service_name = p.name WHERE o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id) AND DATE(o.created_at) BETWEEN ? AND ?`, [start_date, end_date]),
    // 10. Purchases
    pool.query("SELECT COALESCE(SUM(total_price), 0) as total_purchases, COUNT(*) as purchases_count FROM purchases WHERE (is_deleted = 0 OR is_deleted IS NULL) AND DATE(purchase_date) BETWEEN ? AND ?", [start_date, end_date]),
    // 11. Expenses
    pool.query("SELECT COALESCE(SUM(amount), 0) as total_expenses, COUNT(*) as expenses_count FROM expenses WHERE (is_deleted = 0 OR is_deleted IS NULL) AND DATE(expense_date) BETWEEN ? AND ?", [start_date, end_date]),
    // 12. Purchases by Category
    pool.query("SELECT category, COALESCE(SUM(total_price), 0) as total, COUNT(*) as count FROM purchases WHERE (is_deleted = 0 OR is_deleted IS NULL) AND DATE(purchase_date) BETWEEN ? AND ? GROUP BY category", [start_date, end_date]),
    // 13. Expenses by Category
    pool.query("SELECT category, COALESCE(SUM(amount), 0) as total, COUNT(*) as count FROM expenses WHERE (is_deleted = 0 OR is_deleted IS NULL) AND DATE(expense_date) BETWEEN ? AND ? GROUP BY category", [start_date, end_date]),
    // 14. Outstanding Credits (same rules as the Credit report: ignore cancelled/deleted orders)
    pool.query("SELECT COALESCE(SUM(cc.remaining_amount), 0) as total_outstanding, COUNT(*) as count FROM customer_credits cc LEFT JOIN orders o ON cc.order_id = o.id WHERE cc.status != 'fully_paid' AND (o.status IS NULL OR (o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL)))"),
    // 15. Cash Recovery (same rules as the Payment Types report)
    pool.query(`SELECT COALESCE(SUM(cp.amount_paid), 0) as total FROM credit_payments cp JOIN customer_credits cc ON cp.credit_id = cc.id LEFT JOIN orders o ON cc.order_id = o.id WHERE cp.payment_method = 'cash' AND (o.status IS NULL OR o.status != 'cancelled') AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND DATE(cp.payment_date) BETWEEN ? AND ?`, [start_date, end_date]),
    // 16. Card Recovery
    pool.query(`SELECT COALESCE(SUM(cp.amount_paid), 0) as total FROM credit_payments cp JOIN customer_credits cc ON cp.credit_id = cc.id LEFT JOIN orders o ON cc.order_id = o.id WHERE cp.payment_method = 'card' AND (o.status IS NULL OR o.status != 'cancelled') AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND DATE(cp.payment_date) BETWEEN ? AND ?`, [start_date, end_date]),
    // 17. Bank Recovery
    pool.query(`SELECT COALESCE(SUM(cp.amount_paid), 0) as total FROM credit_payments cp JOIN customer_credits cc ON cp.credit_id = cc.id LEFT JOIN orders o ON cc.order_id = o.id WHERE cp.payment_method = 'bank_transfer' AND (o.status IS NULL OR o.status != 'cancelled') AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND DATE(cp.payment_date) BETWEEN ? AND ?`, [start_date, end_date])
  ]);

  const saloonFreeAmount = freeWashBreakdown.find(f => f.vehicle_type === 'Saloon')?.total_amount || 0;
  const saloonFreeCount = freeWashBreakdown.find(f => f.vehicle_type === 'Saloon')?.washes_count || 0;
  const fourWheelFreeAmount = freeWashBreakdown.find(f => f.vehicle_type === '4x4')?.total_amount || 0;
  const fourWheelFreeCount = freeWashBreakdown.find(f => f.vehicle_type === '4x4')?.washes_count || 0;
  
  const freeWashTotal = parseFloat(saloonFreeAmount) + parseFloat(fourWheelFreeAmount);
  const freeWashCount = parseInt(saloonFreeCount) + parseInt(fourWheelFreeCount);

  const cashSales = parseFloat(cashSalesResult[0].total || 0);
  const cardSales = parseFloat(cardSalesResult[0].total || 0);
  const tapSales = parseFloat(tapSalesResult[0].total || 0);
  const bankSales = parseFloat(bankSalesResult[0].total || 0);
  const creditSales = parseFloat(creditSalesResult[0].total || 0);
  const totalDiscounts = parseFloat(discountsResult[0].total_discounts || 0);
  const salesCount = discountsResult[0].sales_count || 0;

  const netSales = cashSales + cardSales + tapSales + bankSales + creditSales;
  const totalSales = netSales + totalDiscounts;

  const itemsCost = parseFloat(itemsCostResult[0].total || 0);
  const servicesCost = parseFloat(servicesCostResult[0].total || 0);
  const totalCost = itemsCost + servicesCost;

  const totalPurchases = parseFloat(purchasesResult[0].total_purchases || 0);
  const totalExpenses = parseFloat(expensesResult[0].total_expenses || 0);
  const netProfit = netSales - totalCost;

  return {
    success: true,
    period: { start_date, end_date },
    summary: {
      total_sales: totalSales,
      net_sales: netSales,
      total_discounts: totalDiscounts,
      sales_count: salesCount,
      total_purchases: totalPurchases,
      purchases_count: purchasesResult[0].purchases_count,
      total_expenses: totalExpenses,
      expenses_count: expensesResult[0].expenses_count,
      total_cost: totalCost,
      net_profit: netProfit,
      outstanding_credit: parseFloat(creditsResult[0].total_outstanding || 0),
      outstanding_credit_count: creditsResult[0].count,
      cash_sales: cashSales,
      card_sales: cardSales,
      tap_sales: tapSales,
      bank_transfer_sales: bankSales,
      credit_sales: creditSales,
      cash_recovery: parseFloat(cashRecoveryResult[0].total || 0),
      card_recovery: parseFloat(cardRecoveryResult[0].total || 0),
      bank_recovery: parseFloat(bankRecoveryResult[0].total || 0),
      total_cash_and_recovery: cashSales + parseFloat(cashRecoveryResult[0].total || 0),
      total_card_and_recovery: cardSales + parseFloat(cardRecoveryResult[0].total || 0),
      free_wash_total: freeWashTotal,
      free_wash_count: freeWashCount,
      saloon_free_wash_total: saloonFreeAmount,
      saloon_free_wash_count: saloonFreeCount,
      fourx4_free_wash_total: fourWheelFreeAmount,
      fourx4_free_wash_count: fourWheelFreeCount
    },
    purchases_by_category: purchasesByCategory || [],
    expenses_by_category: expensesByCategory || []
  };
};

// @desc    Get Profit & Loss statement report
// @route   GET /api/analytics/reports/profit-loss
// @access  Private (Admin)
const getProfitLossReport = asyncHandler(async (req, res) => {
  const { start_date, end_date } = req.query;

  if (!start_date || !end_date) {
    return res.status(400).json({ success: false, message: 'Start date and end date are required' });
  }

  res.json(await buildProfitLossData({ start_date, end_date }));
});

// @desc    Generate report PDF for WhatsApp sharing
// @route   GET /api/analytics/reports/pdf
// @access  Private
const getReportPDF = asyncHandler(async (req, res) => {
  const { tab, date, start_date, end_date, register_id } = req.query;

  if (!tab) {
    return res.status(400).json({ success: false, message: 'Tab type is required' });
  }

  let reportData = null;
  const params = { date, start_date, end_date, register_id, isAdmin: req.user?.role === 'admin' };

  // Fetch report data based on the tab.
  // Every tab reuses the exact same data builder as its on-screen report,
  // so the shared PDF always matches what is shown on the Reports page.
  if (tab === 'daily') {
    reportData = await buildDailySummaryData({ date });
  } else if (tab === 'business_summary') {
    if (!start_date || !end_date) {
      return res.status(400).json({ success: false, message: 'Start date and end date are required' });
    }
    reportData = await buildProfitLossData({ start_date, end_date });
  } else if (tab === 'stock') {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin access required for Stock Report' });
    }
    reportData = await buildStockData({ start_date, end_date });
  } else if (tab === 'payment') {
    reportData = await buildPaymentTypeData({ start_date, end_date });
  } else if (tab === 'customer') {
    reportData = await buildCustomerWiseData({ start_date, end_date });
  } else if (tab === 'supplier') {
    reportData = await buildSupplierData({ start_date, end_date });
  } else if (tab === 'purchases') {
    reportData = await buildPurchasesData({ start_date, end_date });
  } else if (tab === 'credit') {
    // Same rules as the on-screen Credit report (GET /api/credits + date filter in Reports page):
    // ignore cancelled/deleted orders, and include credits created OR last paid within the range.
    const [credits] = await pool.query(
      `SELECT cc.*,
              COALESCE(c.name, 'Customer') as customer_name,
              COALESCE(c.phone, 'N/A') as customer_phone,
              COALESCE(c.vehicle_plate, 'N/A') as vehicle_plate,
              COALESCE(c.vehicle_type, 'Saloon') as vehicle_type,
              (SELECT MAX(cp.payment_date) FROM credit_payments cp WHERE cp.credit_id = cc.id) as last_payment_date
       FROM customer_credits cc
       LEFT JOIN customers c ON cc.customer_id = c.id
       LEFT JOIN orders o ON cc.order_id = o.id
       WHERE (o.status IS NULL OR (o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL)))
       ORDER BY cc.status ASC, cc.created_at DESC`
    );
    let filtered = credits;
    if (start_date && end_date) {
      const start = new Date(start_date + 'T00:00:00');
      const end = new Date(end_date + 'T23:59:59');
      filtered = credits.filter(c => {
        const created = new Date(c.created_at);
        const cleared = c.last_payment_date ? new Date(c.last_payment_date) : null;
        return (created >= start && created <= end) || (cleared && cleared >= start && cleared <= end);
      });
    }
    const total_credit_granted = filtered.reduce((sum, c) => sum + parseFloat(c.amount || 0), 0);
    const total_outstanding = filtered.reduce((sum, c) => sum + parseFloat(c.remaining_amount || 0), 0);
    reportData = {
      credits: filtered,
      total_credit_granted,
      total_outstanding,
      total_recovered: total_credit_granted - total_outstanding
    };
  } else if (tab === 'registers') {
    let register;
    if (register_id) {
      const [rows] = await pool.query('SELECT * FROM cash_registers WHERE id = ?', [register_id]);
      if (rows.length === 0) return res.status(404).json({ success: false, message: 'Register session not found' });
      register = rows[0];
    } else {
      const [rows] = await pool.query('SELECT * FROM cash_registers WHERE status = "open" LIMIT 1');
      if (rows.length === 0) return res.status(404).json({ success: false, message: 'No active cash register session' });
      register = rows[0];
    }
    reportData = await buildRegisterReport(register);
  } else if (tab === 'commission') {
    reportData = await buildCommissionData({ start_date, end_date });
  } else if (tab === 'service_sales') {
    reportData = await buildServiceSalesData({ start_date, end_date });
  }

  if (!reportData) {
    return res.status(404).json({ success: false, message: 'No data found for this report type' });
  }

  // 2. Setup output folder and filename
  const reportsDir = path.join(__dirname, '..', 'uploads', 'reports');
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }

  const filename = `report-${tab}-${Date.now()}.pdf`;
  const outputPath = path.join(reportsDir, filename);

  // 3. Generate PDF file
  await generatePDFReport(tab, reportData, params, outputPath);

  // 4. Return download URL
  res.json({
    success: true,
    pdfUrl: `/uploads/reports/${filename}`
  });
});

// @desc    Get Stock report
// @route   GET /api/analytics/reports/stock
// @access  Private (Admin)
const buildStockData = async ({ start_date, end_date } = {}) => {
  const effectiveStart = start_date || end_date || null;
  const effectiveEnd = end_date || start_date || null;
  const hasDateFilter = Boolean(effectiveStart && effectiveEnd);

  // 1. Fetch only real, active retail stock products (exclude deleted/test items and all services)
  const [products] = await pool.query(`
    SELECT
      p.id,
      p.name,
      p.category,
      p.stock,
      p.price AS selling_price,
      p.purchase_price AS cost_price,
      DATE_FORMAT(p.created_at, '%Y-%m-%d') AS created_date
    FROM products p
    WHERE (p.is_deleted = 0 OR p.is_deleted IS NULL)
      AND LOWER(TRIM(p.category)) IN ('car freshner', 'car freshener', 'acce', 'accessories')
    ORDER BY p.name ASC
  `);

  if (products.length === 0) {
    return [];
  }

  const productIds = products.map((p) => p.id);

  // 2. Fetch real product sales (period + post-period to compute exact historical stock balances)
  let salesQuery;
  let salesParams;
  if (hasDateFilter) {
    salesQuery = `
      SELECT
        oi.product_id,
        COALESCE(SUM(CASE WHEN DATE(o.created_at) BETWEEN ? AND ? THEN oi.quantity ELSE 0 END), 0) AS period_qty,
        COALESCE(SUM(CASE WHEN DATE(o.created_at) BETWEEN ? AND ? THEN
          (oi.quantity * oi.price) -
          IF(o.discount > 0 AND (o.total + o.discount) > 0,
             o.discount * ((oi.quantity * oi.price) / (o.total + o.discount)),
             0)
        ELSE 0 END), 0) AS period_revenue,
        COALESCE(SUM(CASE WHEN DATE(o.created_at) > ? THEN oi.quantity ELSE 0 END), 0) AS after_end_qty
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      WHERE oi.product_id IN (?)
        AND o.status != 'cancelled'
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
      GROUP BY oi.product_id
    `;
    salesParams = [effectiveStart, effectiveEnd, effectiveStart, effectiveEnd, effectiveEnd, productIds];
  } else {
    salesQuery = `
      SELECT
        oi.product_id,
        COALESCE(SUM(oi.quantity), 0) AS period_qty,
        COALESCE(SUM(
          (oi.quantity * oi.price) -
          IF(o.discount > 0 AND (o.total + o.discount) > 0,
             o.discount * ((oi.quantity * oi.price) / (o.total + o.discount)),
             0)
        ), 0) AS period_revenue,
        0 AS after_end_qty
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      WHERE oi.product_id IN (?)
        AND o.status != 'cancelled'
        AND (o.is_deleted = 0 OR o.is_deleted IS NULL)
      GROUP BY oi.product_id
    `;
    salesParams = [productIds];
  }

  // 3. Fetch real product purchases (stock-in) from purchases table
  let purchasesQuery;
  let purchasesParams;
  if (hasDateFilter) {
    purchasesQuery = `
      SELECT
        LOWER(TRIM(item_name)) AS norm_name,
        COALESCE(SUM(CASE WHEN DATE(purchase_date) BETWEEN ? AND ? THEN quantity ELSE 0 END), 0) AS period_qty,
        COALESCE(SUM(CASE WHEN DATE(purchase_date) BETWEEN ? AND ? THEN total_price ELSE 0 END), 0) AS period_cost,
        COALESCE(SUM(CASE WHEN DATE(purchase_date) > ? THEN quantity ELSE 0 END), 0) AS after_end_qty
      FROM purchases
      WHERE (is_deleted = 0 OR is_deleted IS NULL)
        AND LOWER(TRIM(category)) = 'product'
      GROUP BY LOWER(TRIM(item_name))
    `;
    purchasesParams = [effectiveStart, effectiveEnd, effectiveStart, effectiveEnd, effectiveEnd];
  } else {
    purchasesQuery = `
      SELECT
        LOWER(TRIM(item_name)) AS norm_name,
        COALESCE(SUM(quantity), 0) AS period_qty,
        COALESCE(SUM(total_price), 0) AS period_cost,
        0 AS after_end_qty
      FROM purchases
      WHERE (is_deleted = 0 OR is_deleted IS NULL)
        AND LOWER(TRIM(category)) = 'product'
      GROUP BY LOWER(TRIM(item_name))
    `;
    purchasesParams = [];
  }

  const [[salesRows], [purchaseRows]] = await Promise.all([
    pool.query(salesQuery, salesParams),
    pool.query(purchasesQuery, purchasesParams)
  ]);

  const salesByProductId = new Map();
  for (const row of salesRows) {
    salesByProductId.set(row.product_id, row);
  }

  const purchasesByName = new Map();
  for (const row of purchaseRows) {
    purchasesByName.set(row.norm_name, row);
  }

  const results = [];

  for (const p of products) {
    const sales = salesByProductId.get(p.id) || {};
    const normName = (p.name || '').trim().toLowerCase();
    const purch = purchasesByName.get(normName) || {};

    const liveStock = Math.max(0, parseInt(p.stock || 0, 10));
    const quantitySold = parseInt(sales.period_qty || 0, 10);
    const salesRevenue = parseFloat(sales.period_revenue || 0);
    const quantityPurchased = parseInt(purch.period_qty || 0, 10);
    const purchaseCost = parseFloat(purch.period_cost || 0);

    const soldAfterEnd = hasDateFilter ? parseInt(sales.after_end_qty || 0, 10) : 0;
    const purchasedAfterEnd = hasDateFilter ? parseInt(purch.after_end_qty || 0, 10) : 0;

    // When a date filter is applied, only include products with real activity (sold, purchased, or added) in that date range
    if (hasDateFilter) {
      const createdInRange = p.created_date && p.created_date >= effectiveStart && p.created_date <= effectiveEnd;
      if (quantitySold === 0 && quantityPurchased === 0 && !createdInRange) {
        continue;
      }
    }

    const closingStock = hasDateFilter
      ? Math.max(0, liveStock + soldAfterEnd - purchasedAfterEnd)
      : liveStock;

    const openingStock = hasDateFilter
      ? Math.max(0, closingStock + quantitySold - quantityPurchased)
      : Math.max(0, liveStock + quantitySold - quantityPurchased);

    const costPrice = parseFloat(p.cost_price || 0);
    const sellingPrice = parseFloat(p.selling_price || 0);
    const stockCostValue = Number((closingStock * costPrice).toFixed(2));
    const stockSellingValue = Number((closingStock * sellingPrice).toFixed(2));
    const netSalesRevenue = Number(salesRevenue.toFixed(2));
    const salesProfit = Number((salesRevenue - (quantitySold * costPrice)).toFixed(2));

    const stockStatus = closingStock === 0 ? 'Out of Stock' : (closingStock <= 5 ? 'Low Stock' : 'Good');
    const quantityShort = closingStock <= 5 ? (5 - closingStock) : 0;

    results.push({
      id: p.id,
      name: (p.name || '').trim(),
      category: p.category,
      live_stock: liveStock,
      opening_stock: openingStock,
      quantity_purchased: quantityPurchased,
      purchase_cost: Number(purchaseCost.toFixed(2)),
      quantity_sold: quantitySold,
      current_stock: closingStock,
      cost_price: costPrice,
      selling_price: sellingPrice,
      stock_cost_value: stockCostValue,
      stock_selling_value: stockSellingValue,
      sales_revenue: netSalesRevenue,
      sales_profit: salesProfit,
      stock_status: stockStatus,
      quantity_short: quantityShort,
      created_date: p.created_date
    });
  }

  return results;
};

// @desc    Get Stock report
// @route   GET /api/analytics/reports/stock
// @access  Private (Admin)
const getStockReport = asyncHandler(async (req, res) => {
  const { start_date, end_date } = req.query;
  const effectiveStart = start_date || end_date || null;
  const effectiveEnd = end_date || start_date || null;
  const stockData = await buildStockData({ start_date: effectiveStart, end_date: effectiveEnd });

  const summary = {
    total_products: stockData.length,
    total_stock_items: stockData.reduce((sum, item) => sum + item.current_stock, 0),
    out_of_stock_items: stockData.filter((item) => item.current_stock === 0).length,
    low_stock_items: stockData.filter((item) => item.current_stock > 0 && item.current_stock <= 5).length,
    total_units_purchased: stockData.reduce((sum, item) => sum + item.quantity_purchased, 0),
    total_units_sold: stockData.reduce((sum, item) => sum + item.quantity_sold, 0),
    total_stock_cost_value: Number(stockData.reduce((sum, item) => sum + item.stock_cost_value, 0).toFixed(2)),
    total_stock_selling_value: Number(stockData.reduce((sum, item) => sum + item.stock_selling_value, 0).toFixed(2)),
    total_sales_revenue: Number(stockData.reduce((sum, item) => sum + item.sales_revenue, 0).toFixed(2)),
    total_sales_profit: Number(stockData.reduce((sum, item) => sum + item.sales_profit, 0).toFixed(2))
  };

  res.json({
    success: true,
    filtered: Boolean(effectiveStart && effectiveEnd),
    period: { start_date: effectiveStart || 'All Time', end_date: effectiveEnd || 'All Time' },
    summary,
    stock: stockData
  });
});

// @desc    Get Commission Report
// @route   GET /api/analytics/reports/commission
// @access  Private (Admin)
const buildCommissionData = async ({ start_date, end_date } = {}) => {
  // Only count services that are not deleted and whose order is not cancelled/deleted
  let dateFilter = VALID_SERVICE_FILTER;
  const params = [];

  if (start_date && end_date) {
    dateFilter += ' AND DATE(s.created_at) BETWEEN ? AND ?';
    params.push(start_date, end_date);
  }

  // Saloon services (strict core 3: Full Body Service, Double Soap, Ceramic Wash)
  const [saloonServices] = await pool.query(`
    SELECT
      p.name as service_name,
      COUNT(DISTINCT s.id) as quantity,
      COUNT(DISTINCT s.id) * 1 as commission
    FROM products p
    LEFT JOIN services s ON (s.service_name = p.name OR s.service_name LIKE CONCAT(p.name, ' (%'))
      AND s.vehicle_type = 'Saloon'
      AND s.status = 'completed'
      ${dateFilter}
    WHERE p.category = 'Services'
      AND p.vehicle_type IN ('Saloon', 'Both')
      AND p.name IN ('Full Body Service', 'Double Soap', 'Ceramic Wash')
      AND (p.is_deleted = 0 OR p.is_deleted IS NULL)
    GROUP BY p.name
    ORDER BY p.name ASC
  `, params);

  // 4x4 services (strict core 3: Full Body Wash / Full Body Service, Double Soap, Ceramic Wash)
  const [fourx4Services] = await pool.query(`
    SELECT
      p.name as service_name,
      COUNT(DISTINCT s.id) as quantity,
      COUNT(DISTINCT s.id) * 1 as commission
    FROM products p
    LEFT JOIN services s ON (s.service_name = p.name OR s.service_name LIKE CONCAT(p.name, ' (%'))
      AND s.vehicle_type = '4x4'
      AND s.status = 'completed'
      ${dateFilter}
    WHERE p.category = 'Services'
      AND p.vehicle_type IN ('4x4', 'Both')
      AND p.name IN ('Full Body Wash', 'Full Body Service', 'Double Soap', 'Ceramic Wash')
      AND (p.is_deleted = 0 OR p.is_deleted IS NULL)
    GROUP BY p.name
    ORDER BY p.name ASC
  `, params);

  // VIP orders (orders linked to vip_bookings) grouped by vehicle type (with commission multiplied by 3)
  let vipDateFilter = '';
  const vipParams = [];
  if (start_date && end_date) {
    vipDateFilter = 'AND DATE(o.created_at) BETWEEN ? AND ?';
    vipParams.push(start_date, end_date);
  }

  const [vipServices] = await pool.query(`
    SELECT
      types.v_type as vehicle_type,
      COUNT(DISTINCT o.id) as quantity,
      COUNT(DISTINCT o.id) * 3 as commission
    FROM (SELECT 'Saloon' as v_type UNION SELECT '4x4' as v_type) types
    LEFT JOIN vip_customers vc ON vc.vehicle_type = types.v_type
    LEFT JOIN vip_bookings vb ON vb.vip_customer_id = vc.id
    LEFT JOIN orders o ON o.vip_booking_id = vb.id AND o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) ${vipDateFilter}
    GROUP BY types.v_type
    ORDER BY types.v_type ASC
  `, vipParams);

  return {
    success: true,
    period: { start_date: start_date || null, end_date: end_date || null },
    saloon: saloonServices || [],
    fourx4: fourx4Services || [],
    vip: vipServices || []
  };
};

// @desc    Get Commission Report
// @route   GET /api/analytics/reports/commission
// @access  Private (Admin)
const getCommissionReport = asyncHandler(async (req, res) => {
  const { start_date, end_date } = req.query;
  res.json(await buildCommissionData({ start_date, end_date }));
});

// @desc    Get Service Sales Report
// @route   GET /api/analytics/reports/service-sales
// @access  Private (Admin)
const buildServiceSalesData = async ({ start_date, end_date } = {}) => {
  // Only count services that are not deleted and whose order is not cancelled/deleted
  // (the LEFT JOIN on orders below did not exclude them on its own)
  let dateFilter = VALID_SERVICE_FILTER;
  const params = [];

  if (start_date && end_date) {
    dateFilter += ' AND DATE(s.created_at) BETWEEN ? AND ?';
    params.push(start_date, end_date);
  }

  // Saloon services with price details (non-cancelled orders)
  const [saloonServices] = await pool.query(`
    SELECT
      p.name as service_name,
      COUNT(DISTINCT s.id) as quantity,
      COALESCE(SUM(s.price), 0) as selling_price,
      COALESCE(SUM(s.price - IF(o.discount > 0, o.discount * (s.price / NULLIF(o.total + o.discount, 0)), 0)), 0) as net_price,
      COALESCE(SUM(IF(s.id IS NOT NULL, p.purchase_price, 0)), 0) as cost_price,
      COALESCE(SUM(s.price - IF(o.discount > 0, o.discount * (s.price / NULLIF(o.total + o.discount, 0)), 0) - COALESCE(p.purchase_price, 0)), 0) as profit
    FROM products p
    LEFT JOIN services s ON (s.service_name = p.name OR s.service_name LIKE CONCAT(p.name, ' (%'))
      AND s.vehicle_type = 'Saloon'
      AND s.status = 'completed'
      ${dateFilter}
    LEFT JOIN orders o ON s.order_id = o.id AND o.status != 'cancelled'
    WHERE p.category = 'Services' AND p.vehicle_type IN ('Saloon', 'Both') AND p.name != 'Saloon VIP Service'
      AND (p.is_deleted = 0 OR p.is_deleted IS NULL)
    GROUP BY p.name
    ORDER BY p.name ASC
  `, params);

  // 4x4 services with price details (non-cancelled orders)
  const [fourx4Services] = await pool.query(`
    SELECT
      p.name as service_name,
      COUNT(DISTINCT s.id) as quantity,
      COALESCE(SUM(s.price), 0) as selling_price,
      COALESCE(SUM(s.price - IF(o.discount > 0, o.discount * (s.price / NULLIF(o.total + o.discount, 0)), 0)), 0) as net_price,
      COALESCE(SUM(IF(s.id IS NOT NULL, p.purchase_price, 0)), 0) as cost_price,
      COALESCE(SUM(s.price - IF(o.discount > 0, o.discount * (s.price / NULLIF(o.total + o.discount, 0)), 0) - COALESCE(p.purchase_price, 0)), 0) as profit
    FROM products p
    LEFT JOIN services s ON (s.service_name = p.name OR s.service_name LIKE CONCAT(p.name, ' (%'))
      AND s.vehicle_type = '4x4'
      AND s.status = 'completed'
      ${dateFilter}
    LEFT JOIN orders o ON s.order_id = o.id AND o.status != 'cancelled'
    WHERE p.category = 'Services' AND p.vehicle_type IN ('4x4', 'Both') AND p.name != '4x4 VIP Service'
      AND (p.is_deleted = 0 OR p.is_deleted IS NULL)
    GROUP BY p.name
    ORDER BY p.name ASC
  `, params);

  // VIP orders by vehicle type (non-cancelled orders)
  let vipDateFilter = '';
  const vipParams = [];
  if (start_date && end_date) {
    vipDateFilter = 'AND DATE(o.created_at) BETWEEN ? AND ?';
    vipParams.push(start_date, end_date);
  }

  const [vipServices] = await pool.query(`
    SELECT
      types.v_type as service_name,
      COUNT(DISTINCT o.id) as quantity,
      COALESCE(SUM(o.total + o.discount), 0) as selling_price,
      COALESCE(SUM(o.total), 0) as net_price,
      0 as cost_price,
      COALESCE(SUM(o.total), 0) as profit
    FROM (SELECT 'Saloon' as v_type UNION SELECT '4x4' as v_type) types
    LEFT JOIN vip_customers vc ON vc.vehicle_type = types.v_type
    LEFT JOIN vip_bookings vb ON vb.vip_customer_id = vc.id
    LEFT JOIN orders o ON o.vip_booking_id = vb.id AND o.status != 'cancelled' AND (o.is_deleted = 0 OR o.is_deleted IS NULL) ${vipDateFilter}
    GROUP BY types.v_type
    ORDER BY types.v_type ASC
  `, vipParams);

  return {
    success: true,
    period: { start_date: start_date || null, end_date: end_date || null },
    saloon: saloonServices || [],
    fourx4: fourx4Services || [],
    vip: vipServices || []
  };
};

const getServiceSalesReport = asyncHandler(async (req, res) => {
  const { start_date, end_date } = req.query;
  res.json(await buildServiceSalesData({ start_date, end_date }));
});

module.exports = {
  getDashboardAnalytics,
  getSalesReport,
  getDailyBusinessSummary,
  getMonthlySummary,
  getPaymentTypeReport,
  getCustomerWiseReport,
  getSupplierPaymentReport,
  getPurchasesReport,
  getProfitLossReport,
  getStockReport,
  getReportPDF,
  getCommissionReport,
  getServiceSalesReport
};

