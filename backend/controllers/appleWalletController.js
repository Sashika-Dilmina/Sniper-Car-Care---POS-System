const pool = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const {
  PASS_TYPE_ID,
  hasCertificates,
  ensureAppleWalletTables,
  getWalletSettings,
  updateWalletSettings,
  verifyPassAuthToken,
  generatePassBuffer,
} = require('../services/appleWalletService');

// @desc    Download signed .pkpass file for a customer's Bathaque ID
// @route   GET /api/apple-wallet/download/:bathaqueId
// @access  Public
const downloadWalletPass = asyncHandler(async (req, res) => {
  const bathaqueId = (req.params.bathaqueId || '').replace(/^BATHAQUE:/i, '').trim();
  if (!bathaqueId) {
    return res.status(400).json({ message: 'Bathaque ID is required' });
  }

  if (!hasCertificates()) {
    return res.status(503).json({ message: 'Apple Wallet is not configured yet on this server.' });
  }

  const { buffer } = await generatePassBuffer(bathaqueId);
  const safeFileName = `APEX_Loyalty_${bathaqueId.replace(/[^a-zA-Z0-9_-]/g, '')}.pkpass`;

  res.set({
    'Content-Type': 'application/vnd.apple.pkpass',
    'Content-Disposition': `attachment; filename="${safeFileName}"`,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  });
  res.send(buffer);
});

// @desc    Apple PassKit: Register a device to receive push notifications for a pass
// @route   POST /api/apple-wallet/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier/:serialNumber
// @access  ApplePass Auth
const registerDevice = asyncHandler(async (req, res) => {
  const { deviceLibraryIdentifier, passTypeIdentifier, serialNumber } = req.params;
  const { pushToken } = req.body || {};

  if (passTypeIdentifier !== PASS_TYPE_ID) {
    return res.status(401).send('Invalid passTypeIdentifier');
  }

  const authorized = await verifyPassAuthToken(serialNumber, req.headers.authorization);
  if (!authorized) {
    return res.status(401).send('Unauthorized');
  }

  if (!pushToken) {
    return res.status(400).send('pushToken is required');
  }

  await ensureAppleWalletTables();

  const [existing] = await pool.query(
    `SELECT id FROM apple_wallet_registrations
     WHERE device_library_identifier = ? AND pass_type_identifier = ? AND serial_number = ?`,
    [deviceLibraryIdentifier, passTypeIdentifier, serialNumber]
  );

  if (existing.length > 0) {
    await pool.query(
      'UPDATE apple_wallet_registrations SET push_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [pushToken, existing[0].id]
    );
    return res.status(200).send('OK');
  }

  await pool.query(
    `INSERT INTO apple_wallet_registrations (device_library_identifier, push_token, pass_type_identifier, serial_number)
     VALUES (?, ?, ?, ?)`,
    [deviceLibraryIdentifier, pushToken, passTypeIdentifier, serialNumber]
  );

  return res.status(201).send('Created');
});

// @desc    Apple PassKit: Unregister a device
// @route   DELETE /api/apple-wallet/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier/:serialNumber
// @access  ApplePass Auth
const unregisterDevice = asyncHandler(async (req, res) => {
  const { deviceLibraryIdentifier, passTypeIdentifier, serialNumber } = req.params;

  const authorized = await verifyPassAuthToken(serialNumber, req.headers.authorization);
  if (!authorized) {
    return res.status(401).send('Unauthorized');
  }

  await ensureAppleWalletTables();

  await pool.query(
    `DELETE FROM apple_wallet_registrations
     WHERE device_library_identifier = ? AND pass_type_identifier = ? AND serial_number = ?`,
    [deviceLibraryIdentifier, passTypeIdentifier, serialNumber]
  );

  return res.status(200).send('OK');
});

// @desc    Apple PassKit: Get serial numbers for passes associated with a device
// @route   GET /api/apple-wallet/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier
// @access  Public (Apple Wallet Spec)
const getRegistrationsForDevice = asyncHandler(async (req, res) => {
  const { deviceLibraryIdentifier, passTypeIdentifier } = req.params;
  const { passesUpdatedSince } = req.query;

  await ensureAppleWalletTables();

  let query = `
    SELECT r.serial_number, UNIX_TIMESTAMP(p.updated_at) AS updated_ts
    FROM apple_wallet_registrations r
    JOIN apple_wallet_passes p ON r.serial_number = p.bathaque_id
    WHERE r.device_library_identifier = ? AND r.pass_type_identifier = ?
  `;
  const params = [deviceLibraryIdentifier, passTypeIdentifier];

  if (passesUpdatedSince && !isNaN(Number(passesUpdatedSince))) {
    query += ' AND UNIX_TIMESTAMP(p.updated_at) > ?';
    params.push(Number(passesUpdatedSince));
  }

  const [rows] = await pool.query(query, params);
  if (rows.length === 0) {
    return res.status(204).send();
  }

  const serialNumbers = rows.map((r) => r.serial_number);
  const maxTs = Math.max(...rows.map((r) => Number(r.updated_ts) || 0));

  return res.status(200).json({
    serialNumbers,
    lastUpdated: String(maxTs || Math.floor(Date.now() / 1000)),
  });
});

// @desc    Apple PassKit: Get latest version of a pass
// @route   GET /api/apple-wallet/v1/passes/:passTypeIdentifier/:serialNumber
// @access  ApplePass Auth
const getLatestPass = asyncHandler(async (req, res) => {
  const { passTypeIdentifier, serialNumber } = req.params;

  if (passTypeIdentifier !== PASS_TYPE_ID) {
    return res.status(401).send('Invalid passTypeIdentifier');
  }

  const authorized = await verifyPassAuthToken(serialNumber, req.headers.authorization);
  if (!authorized) {
    return res.status(401).send('Unauthorized');
  }

  const { buffer, updatedAt } = await generatePassBuffer(serialNumber);
  const lastModified = new Date(updatedAt).toUTCString();

  if (req.headers['if-modified-since']) {
    const ifMod = new Date(req.headers['if-modified-since']).getTime();
    const passMod = Math.floor(new Date(updatedAt).getTime() / 1000) * 1000;
    if (!isNaN(ifMod) && passMod <= ifMod) {
      return res.status(304).send();
    }
  }

  res.set({
    'Content-Type': 'application/vnd.apple.pkpass',
    'Last-Modified': lastModified,
    'Cache-Control': 'no-cache',
  });
  return res.status(200).send(buffer);
});

// @desc    Apple PassKit: Log errors sent by Wallet app
// @route   POST /api/apple-wallet/v1/log
// @access  Public
const logWalletErrors = asyncHandler(async (req, res) => {
  const logs = req.body?.logs || [];
  if (Array.isArray(logs) && logs.length > 0) {
    console.warn('[AppleWallet Client Log]:', logs);
  }
  return res.status(200).send('OK');
});

// @desc    Admin: Get Apple Wallet location alert settings & active device count
// @route   GET /api/apple-wallet/settings
// @access  Private (Admin)
const getSettings = asyncHandler(async (req, res) => {
  await ensureAppleWalletTables();
  const settings = await getWalletSettings();
  const [countRows] = await pool.query(
    'SELECT COUNT(*) AS device_count, COUNT(DISTINCT serial_number) AS pass_count FROM apple_wallet_registrations WHERE pass_type_identifier = ?',
    [PASS_TYPE_ID]
  );
  res.json({
    success: true,
    settings,
    stats: {
      registered_devices: Number(countRows[0]?.device_count || 0),
      registered_passes: Number(countRows[0]?.pass_count || 0),
    },
  });
});

// @desc    Admin: Update Apple Wallet location offer alert & push refresh to all registered passes
// @route   PUT /api/apple-wallet/settings
// @access  Private (Admin)
const saveSettings = asyncHandler(async (req, res) => {
  const { location_enabled, location_name, location_address, latitude, longitude, max_distance, relevant_text } = req.body || {};
  const result = await updateWalletSettings({
    location_enabled,
    location_name,
    location_address,
    latitude,
    longitude,
    max_distance,
    relevant_text,
  });
  res.json({
    success: true,
    message: `Location offer saved! Updated ${result.pushedDevices} active iPhone Wallet device(s).`,
    ...result,
  });
});

module.exports = {
  downloadWalletPass,
  registerDevice,
  unregisterDevice,
  getRegistrationsForDevice,
  getLatestPass,
  logWalletErrors,
  getSettings,
  saveSettings,
};
