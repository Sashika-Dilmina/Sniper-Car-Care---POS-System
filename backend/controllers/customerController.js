const pool = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const { ensureBathaqueLoyalty, getBathaqueLoyalty } = require('../utils/bathaqueLoyalty');

// @desc    Get all customers
// @route   GET /api/customers
// @access  Private
const getCustomers = asyncHandler(async (req, res) => {
  const { vehicle_type, payment_type, sort_orders, sort_loyalty } = req.query;
  
  let query = `
    SELECT c.*, 
           COUNT(DISTINCT o.id) as total_orders,
           COALESCE(SUM(o.total), 0) as total_spent,
           COALESCE(l.points, 0) as loyalty_points,
           COALESCE(bl.wash_stamps, l.wash_stamps, 0) as wash_stamps,
           FLOOR(COALESCE(bl.wash_stamps, l.wash_stamps, 0) / 5) as pending_free_washes,
           (
             SELECT p2.method 
             FROM payments p2 
             JOIN orders o2 ON p2.order_id = o2.id 
             WHERE o2.customer_id = c.id 
             ORDER BY p2.id DESC 
             LIMIT 1
           ) as last_payment_method
    FROM customers c
    LEFT JOIN orders o ON c.id = o.customer_id AND (o.is_deleted = 0 OR o.is_deleted IS NULL) AND o.status != 'cancelled'
    LEFT JOIN loyalty l ON c.id = l.customer_id
    LEFT JOIN bathaque_loyalty bl ON c.bathaque_id = bl.bathaque_id
    WHERE 1=1
  `;
  const params = [];

  // Filter by vehicle type
  if (vehicle_type && vehicle_type !== 'all') {
    query += ' AND c.vehicle_type = ?';
    params.push(vehicle_type);
  }

  // Filter by payment type (customers who have used specific payment method)
  if (payment_type && payment_type !== 'all') {
    query += ' AND c.id IN (SELECT DISTINCT o3.customer_id FROM orders o3 INNER JOIN payments p3 ON o3.id = p3.order_id WHERE p3.method = ?)';
    params.push(payment_type);
  }

  query += ' GROUP BY c.id';

  // Apply sorting
  let orderBy = ' ORDER BY ';
  const orderClauses = [];

  if (sort_orders && sort_orders !== 'all') {
    orderClauses.push(`total_orders ${sort_orders === 'asc' ? 'ASC' : 'DESC'}`);
  }

  if (sort_loyalty && sort_loyalty !== 'all') {
    orderClauses.push(`wash_stamps ${sort_loyalty === 'asc' ? 'ASC' : 'DESC'}`);
  }

  // If no sorting is specified, default to most recent customers
  if (orderClauses.length > 0) {
    query += orderBy + orderClauses.join(', ');
  } else {
    query += orderBy + 'c.created_at DESC';
  }

  const [customers] = await pool.query(query, params);

  res.json({ customers });
});

// @desc    Get single customer
// @route   GET /api/customers/:id
// @access  Private
const getCustomer = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const [customers] = await pool.query(`
    SELECT c.*, 
           COALESCE(l.points, 0) as loyalty_points,
           COALESCE(bl.wash_stamps, l.wash_stamps, 0) as wash_stamps,
           FLOOR(COALESCE(bl.wash_stamps, l.wash_stamps, 0) / 5) as pending_free_washes,
           COALESCE(bl.total_washes, 0) as bathaque_total_washes,
           COALESCE(bl.free_washes_earned, 0) as bathaque_free_washes_earned,
           COALESCE(bl.free_washes_redeemed, 0) as bathaque_free_washes_redeemed
    FROM customers c
    LEFT JOIN loyalty l ON c.id = l.customer_id
    LEFT JOIN bathaque_loyalty bl ON c.bathaque_id = bl.bathaque_id
    WHERE c.id = ?
  `, [id]);

  if (customers.length === 0) {
    return res.status(404).json({ message: 'Customer not found' });
  }

  const customer = customers[0];

  // If customer has a bathaque_id, fetch any other vehicles linked to the same bathaque_id
  let linkedVehicles = [];
  if (customer.bathaque_id) {
    const [linked] = await pool.query(
      `SELECT id, name, phone, vehicle_plate, vehicle_type, province 
       FROM customers 
       WHERE bathaque_id = ? AND id != ? AND (is_deleted = 0 OR is_deleted IS NULL)`,
      [customer.bathaque_id, id]
    );
    linkedVehicles = linked;
  }

  // Get customer orders with credit status
  const [orders] = await pool.query(
    `SELECT o.*, 
            cc.status as credit_status,
            cc.remaining_amount as credit_remaining
     FROM orders o
     LEFT JOIN customer_credits cc ON o.id = cc.order_id
     WHERE o.customer_id = ? 
     ORDER BY o.created_at DESC`,
    [id]
  );

  // Fetch fresh Bathaque Loyalty info if customer has bathaque_id
  let bathaqueLoyalty = null;
  if (customer.bathaque_id) {
    try {
      const { getBathaqueLoyalty } = require('../utils/bathaqueLoyalty');
      bathaqueLoyalty = await getBathaqueLoyalty(pool, customer.bathaque_id);
    } catch (bErr) {
      console.error('[Customer] Error fetching bathaque loyalty:', bErr.message);
    }
  }

  if (!bathaqueLoyalty) {
    const custTotalStamps = Number(customer.wash_stamps) || 0;
    const custPendingFree = Math.floor(custTotalStamps / 5);
    const custCycleStamps = custTotalStamps % 5;
    bathaqueLoyalty = {
      bathaque_id: customer.bathaque_id,
      wash_stamps: custTotalStamps,
      current_stamps: custCycleStamps,
      total_washes: customer.bathaque_total_washes || 0,
      free_washes_earned: customer.bathaque_free_washes_earned || 0,
      free_washes_redeemed: customer.bathaque_free_washes_redeemed || 0,
      pending_free_washes: custPendingFree,
      available_free_washes: custPendingFree,
      is_eligible_for_free: custPendingFree > 0,
      is_free_eligible: custPendingFree > 0,
      stamps_needed: 5 - custCycleStamps
    };
  }

  // Ensure customer has both flat and nested properties
  customer.wash_stamps = bathaqueLoyalty.wash_stamps;
  customer.bathaque_total_washes = bathaqueLoyalty.total_washes;
  customer.bathaque_free_washes_earned = bathaqueLoyalty.free_washes_earned;
  customer.bathaque_free_washes_redeemed = bathaqueLoyalty.free_washes_redeemed;
  customer.bathaque_loyalty = bathaqueLoyalty;
  customer.linked_vehicles = linkedVehicles;
  customer.linked_bathaque_vehicles = linkedVehicles;

  res.json({ customer, orders });
});

// Helper to parse Plate string into Emirate, Code and Plate Number
function parsePlateComponents(plateStr) {
  if (!plateStr) return { plateCode: '', emirate: '', plateNumber: '' };
  
  const cleanStr = plateStr.trim().replace(/\s+/g, ' ');
  const emiratesList = [
    'dubai',
    'abu dhabi',
    'sharjah',
    'ajman',
    'umm al quwain',
    'ras al khaimah',
    'fujairah'
  ];
  
  let detectedEmirate = '';
  let remainingStr = cleanStr;
  
  for (const emirate of emiratesList) {
    const regex = new RegExp(`\\b${emirate}\\b`, 'i');
    if (regex.test(cleanStr)) {
      detectedEmirate = emirate.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      remainingStr = cleanStr.replace(regex, '').trim().replace(/\s+/g, ' ');
      break;
    }
  }
  
  const parts = remainingStr.split(' ').filter(Boolean);
  let plateCode = '';
  let plateNumber = '';
  
  if (parts.length >= 2) {
    plateCode = parts[0];
    plateNumber = parts[parts.length - 1];
  } else if (parts.length === 1) {
    const part = parts[0];
    const match = part.match(/^([A-Za-z]+)?([0-9]+)$/);
    if (match) {
      plateCode = match[1] || '';
      plateNumber = match[2];
    } else {
      plateNumber = part;
    }
  }
  
  return { plateCode, emirate: detectedEmirate, plateNumber };
}

// @desc    Create customer
// @route   POST /api/customers
// @access  Private
const createCustomer = asyncHandler(async (req, res) => {
  const { name, phone, vehicle_plate, vehicle_type, province, bathaque_id } = req.body;
  const cleanBathaqueId = bathaque_id ? bathaque_id.toString().trim() : null;

  let finalPlate = vehicle_plate;
  if (req.body.plate_code && req.body.emirate && req.body.plate_number) {
    finalPlate = `${req.body.plate_code} ${req.body.emirate} ${req.body.plate_number}`;
  }

  if (!name || !phone || !finalPlate || !vehicle_type) {
    return res.status(400).json({ message: 'Please provide all required fields' });
  }

  // Check if customer with same plate exists
  const [existing] = await pool.query(
    'SELECT id FROM customers WHERE vehicle_plate = ?',
    [finalPlate]
  );

  if (existing.length > 0) {
    return res.status(400).json({ message: 'Customer with this vehicle plate already exists' });
  }

  const finalProvince = province || req.body.emirate || null;

  const [result] = await pool.query(
    'INSERT INTO customers (name, phone, bathaque_id, vehicle_plate, vehicle_type, province) VALUES (?, ?, ?, ?, ?, ?)',
    [name, phone, cleanBathaqueId, finalPlate, vehicle_type, finalProvince]
  );

  // Parse components and insert into vehicles table
  const { plateCode, emirate: parsedEmirate, plateNumber } = parsePlateComponents(finalPlate);
  try {
    await pool.query(
      'INSERT INTO vehicles (CustomerId, Emirate, PlateCode, PlateNumber, VehicleRegistrationNumber) VALUES (?, ?, ?, ?, ?)',
      [result.insertId, parsedEmirate, plateCode, plateNumber, finalPlate]
    );
  } catch (vehErr) {
    console.error('[Database] Failed to insert into vehicles table:', vehErr.message);
  }

  // Initialize loyalty points
  await pool.query('INSERT INTO loyalty (customer_id, points) VALUES (?, ?)', [result.insertId, 0]);

  // Ensure Bathaque loyalty row if ID is provided
  if (cleanBathaqueId) {
    try {
      await ensureBathaqueLoyalty(pool, cleanBathaqueId);
    } catch (bErr) {
      console.error('[Bathaque] Failed to ensure loyalty row:', bErr.message);
    }
  }

  const [newCustomer] = await pool.query('SELECT * FROM customers WHERE id = ?', [result.insertId]);

  res.status(201).json({ message: 'Customer created successfully', customer: newCustomer[0] });
});

// @desc    Update customer
// @route   PUT /api/customers/:id
// @access  Private
const updateCustomer = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { name, phone, vehicle_plate, vehicle_type, province, bathaque_id } = req.body;
  const cleanBathaqueId = bathaque_id !== undefined ? (bathaque_id ? bathaque_id.toString().trim() : null) : undefined;

  const [customers] = await pool.query('SELECT id FROM customers WHERE id = ?', [id]);
  if (customers.length === 0) {
    return res.status(404).json({ message: 'Customer not found' });
  }

  let finalPlate = vehicle_plate;
  if (req.body.plate_code && req.body.emirate && req.body.plate_number) {
    finalPlate = `${req.body.plate_code} ${req.body.emirate} ${req.body.plate_number}`;
  }
  const finalProvince = province || req.body.emirate || null;

  // Check if another customer has the same plate
  const [existingCheck] = await pool.query(
    'SELECT id FROM customers WHERE vehicle_plate = ? AND id != ?',
    [finalPlate, id]
  );

  if (existingCheck.length > 0) {
    return res.status(400).json({ message: 'Another customer with this vehicle plate already exists' });
  }

  if (cleanBathaqueId !== undefined) {
    await pool.query(
      'UPDATE customers SET name = ?, phone = ?, bathaque_id = ?, vehicle_plate = ?, vehicle_type = ?, province = ? WHERE id = ?',
      [name, phone, cleanBathaqueId, finalPlate, vehicle_type, finalProvince, id]
    );
    if (cleanBathaqueId) {
      try {
        await ensureBathaqueLoyalty(pool, cleanBathaqueId);
      } catch (bErr) {
        console.error('[Bathaque] Failed to ensure loyalty row on update:', bErr.message);
      }
    }
  } else {
    await pool.query(
      'UPDATE customers SET name = ?, phone = ?, vehicle_plate = ?, vehicle_type = ?, province = ? WHERE id = ?',
      [name, phone, finalPlate, vehicle_type, finalProvince, id]
    );
  }

  // Sync vehicles table
  const { plateCode, emirate: parsedEmirate, plateNumber } = parsePlateComponents(finalPlate);
  try {
    const [existingVehicles] = await pool.query(
      'SELECT VehicleId FROM vehicles WHERE CustomerId = ? AND VehicleRegistrationNumber = ?',
      [id, finalPlate]
    );
    
    if (existingVehicles.length === 0) {
      await pool.query(
        'INSERT INTO vehicles (CustomerId, Emirate, PlateCode, PlateNumber, VehicleRegistrationNumber) VALUES (?, ?, ?, ?, ?)',
        [id, parsedEmirate, plateCode, plateNumber, finalPlate]
      );
    }
  } catch (vehErr) {
    console.error('[Database] Failed to sync vehicles table on update:', vehErr.message);
  }

  const [updated] = await pool.query('SELECT * FROM customers WHERE id = ?', [id]);

  res.json({ message: 'Customer updated successfully', customer: updated[0] });
});

// @desc    Delete customer
// @route   DELETE /api/customers/:id
// @access  Private (Admin only)
const deleteCustomer = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  const [customers] = await pool.query('SELECT id FROM customers WHERE id = ?', [id]);
  if (customers.length === 0) {
    return res.status(404).json({ message: 'Customer not found' });
  }

  await pool.query(
    'UPDATE customers SET is_deleted = 1, delete_reason = ? WHERE id = ?',
    [reason || 'No reason specified', id]
  );

  res.json({ message: 'Customer deleted successfully' });
});

module.exports = {
  getCustomers,
  getCustomer,
  createCustomer,
  updateCustomer,
  deleteCustomer
};

