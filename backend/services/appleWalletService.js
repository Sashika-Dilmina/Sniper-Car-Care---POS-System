const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http2 = require('http2');
const { PKPass } = require('passkit-generator');
const pool = require('../config/database');
const { getBathaqueLoyalty } = require('../utils/bathaqueLoyalty');
const { buildFeedbackUrl, buildPaymentUrl } = require('../utils/customerLinkUtils');

const CERT_DIR = path.join(__dirname, '../certs/apple-wallet');
const MODEL_DIR = path.join(__dirname, '../pass-models/apex-loyalty.pass');
const STRIPS_DIR = path.join(__dirname, '../pass-models/strips');

const PASS_TYPE_ID = process.env.APPLE_PASS_TYPE_ID || 'pass.com.apexcarcare.loyalty';
const TEAM_ID = process.env.APPLE_TEAM_ID || '88GAZM9JS2';
const WEB_SERVICE_URL = (process.env.APPLE_WALLET_WEB_SERVICE_URL || 'https://snipercarcare.com/api/apple-wallet').replace(/\/$/, '');

const DEFAULT_LOCATION_NAME = 'APEX Protection Car Care';
const DEFAULT_LOCATION_ADDRESS = 'S113 - Hay Tiraf - Sharjah - United Arab Emirates';
const DEFAULT_LATITUDE = 25.058722;
const DEFAULT_LONGITUDE = 56.340324;
const DEFAULT_MAX_DISTANCE = 100;
const DEFAULT_RELEVANT_TEXT = "🚗 You're near APEX Protection Car Care! Drop in today for a showroom shine & special offers!";

let tablesEnsured = false;

function hasCertificates() {
  const wwdr = path.join(CERT_DIR, 'wwdr.pem');
  const cert = path.join(CERT_DIR, 'signerCert.pem');
  const key = path.join(CERT_DIR, 'signerKey.key');
  return fs.existsSync(wwdr) && fs.existsSync(cert) && fs.existsSync(key);
}

async function ensureAppleWalletTables() {
  if (tablesEnsured) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS apple_wallet_passes (
        bathaque_id VARCHAR(64) PRIMARY KEY,
        auth_token VARCHAR(128) NOT NULL,
        latest_message VARCHAR(500) DEFAULT NULL,
        latest_status VARCHAR(100) DEFAULT 'Active Member',
        active_order_id INT DEFAULT NULL,
        active_payment_url VARCHAR(500) DEFAULT NULL,
        active_payment_amount DECIMAL(10,2) DEFAULT NULL,
        active_feedback_url VARCHAR(500) DEFAULT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS apple_wallet_registrations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        device_library_identifier VARCHAR(128) NOT NULL,
        push_token VARCHAR(255) NOT NULL,
        pass_type_identifier VARCHAR(128) NOT NULL,
        serial_number VARCHAR(64) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_device_pass (device_library_identifier, pass_type_identifier, serial_number),
        INDEX idx_serial (serial_number)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS apple_wallet_settings (
        id INT PRIMARY KEY DEFAULT 1,
        location_enabled TINYINT(1) NOT NULL DEFAULT 1,
        location_name VARCHAR(150) DEFAULT 'APEX Protection Car Care',
        location_address VARCHAR(255) DEFAULT 'S113 - Hay Tiraf - Sharjah - United Arab Emirates',
        latitude DOUBLE NOT NULL DEFAULT 25.058722,
        longitude DOUBLE NOT NULL DEFAULT 56.340324,
        max_distance INT NOT NULL DEFAULT 100,
        relevant_text VARCHAR(255) NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    // Ensure location_name & location_address columns exist on existing DBs
    try {
      const [cols] = await pool.query('SHOW COLUMNS FROM apple_wallet_settings');
      const names = new Set(cols.map((c) => c.Field));
      if (!names.has('location_name')) {
        await pool.query("ALTER TABLE apple_wallet_settings ADD COLUMN location_name VARCHAR(150) DEFAULT 'APEX Protection Car Care'");
      }
      if (!names.has('location_address')) {
        await pool.query("ALTER TABLE apple_wallet_settings ADD COLUMN location_address VARCHAR(255) DEFAULT 'S113 - Hay Tiraf - Sharjah - United Arab Emirates'");
      }
    } catch (colErr) {
      console.warn('[AppleWallet] Could not check extra columns:', colErr.message);
    }

    const [settingRows] = await pool.query('SELECT id FROM apple_wallet_settings WHERE id = 1');
    if (settingRows.length === 0) {
      await pool.query(
        'INSERT INTO apple_wallet_settings (id, location_enabled, location_name, location_address, latitude, longitude, max_distance, relevant_text) VALUES (1, 1, ?, ?, ?, ?, ?, ?)',
        [DEFAULT_LOCATION_NAME, DEFAULT_LOCATION_ADDRESS, DEFAULT_LATITUDE, DEFAULT_LONGITUDE, DEFAULT_MAX_DISTANCE, DEFAULT_RELEVANT_TEXT]
      );
    }

    tablesEnsured = true;
  } catch (err) {
    console.error('[AppleWallet] Failed to ensure tables:', err.message);
  }
}

async function getWalletSettings() {
  await ensureAppleWalletTables();
  try {
    const [rows] = await pool.query('SELECT * FROM apple_wallet_settings WHERE id = 1');
    if (rows.length > 0) {
      return {
        location_enabled: Boolean(rows[0].location_enabled),
        location_name: rows[0].location_name || DEFAULT_LOCATION_NAME,
        location_address: rows[0].location_address || DEFAULT_LOCATION_ADDRESS,
        latitude: Number(rows[0].latitude),
        longitude: Number(rows[0].longitude),
        max_distance: Number(rows[0].max_distance) || DEFAULT_MAX_DISTANCE,
        relevant_text: rows[0].relevant_text || DEFAULT_RELEVANT_TEXT,
        updated_at: rows[0].updated_at,
      };
    }
  } catch (err) {
    console.error('[AppleWallet] Error loading settings:', err.message);
  }
  return {
    location_enabled: true,
    location_name: DEFAULT_LOCATION_NAME,
    location_address: DEFAULT_LOCATION_ADDRESS,
    latitude: DEFAULT_LATITUDE,
    longitude: DEFAULT_LONGITUDE,
    max_distance: DEFAULT_MAX_DISTANCE,
    relevant_text: DEFAULT_RELEVANT_TEXT,
  };
}

async function updateWalletSettings({ location_enabled, location_name, location_address, latitude, longitude, max_distance, relevant_text }) {
  await ensureAppleWalletTables();
  const current = await getWalletSettings();

  const nextEnabled = location_enabled !== undefined ? (location_enabled ? 1 : 0) : (current.location_enabled ? 1 : 0);
  const nextName = (location_name !== undefined && String(location_name).trim())
    ? String(location_name).trim().slice(0, 140)
    : (current.location_name || DEFAULT_LOCATION_NAME);
  const nextAddress = (location_address !== undefined && String(location_address).trim())
    ? String(location_address).trim().slice(0, 240)
    : (current.location_address || DEFAULT_LOCATION_ADDRESS);
  const nextLat = latitude !== undefined && !isNaN(Number(latitude)) ? Number(latitude) : current.latitude;
  const nextLng = longitude !== undefined && !isNaN(Number(longitude)) ? Number(longitude) : current.longitude;
  const nextDist = max_distance !== undefined && !isNaN(Number(max_distance))
    ? Math.min(1000, Math.max(50, parseInt(max_distance, 10)))
    : current.max_distance;
  const nextText = (relevant_text !== undefined && String(relevant_text).trim())
    ? String(relevant_text).trim().slice(0, 250)
    : current.relevant_text;

  await pool.query(
    `UPDATE apple_wallet_settings
     SET location_enabled = ?, location_name = ?, location_address = ?, latitude = ?, longitude = ?, max_distance = ?, relevant_text = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = 1`,
    [nextEnabled, nextName, nextAddress, nextLat, nextLng, nextDist, nextText]
  );

  // Mark all passes as updated and push silent refresh to all registered iPhone Wallet passes
  await pool.query('UPDATE apple_wallet_passes SET updated_at = CURRENT_TIMESTAMP');

  const [regs] = await pool.query(
    'SELECT DISTINCT serial_number FROM apple_wallet_registrations WHERE pass_type_identifier = ?',
    [PASS_TYPE_ID]
  );

  let pushedDevices = 0;
  for (const row of regs) {
    const res = await pushUpdateToBathaqueDevices(row.serial_number);
    if (res && res.successCount) pushedDevices += res.successCount;
  }

  return {
    settings: await getWalletSettings(),
    registeredPasses: regs.length,
    pushedDevices,
  };
}

async function ensureWalletPassRecord(bathaqueId) {
  await ensureAppleWalletTables();
  const cleanId = (bathaqueId || '').toString().trim();
  if (!cleanId) return null;

  const [rows] = await pool.query(
    'SELECT * FROM apple_wallet_passes WHERE bathaque_id = ?',
    [cleanId]
  );

  if (rows.length > 0) {
    return rows[0];
  }

  const authToken = crypto.randomBytes(32).toString('hex');
  try {
    await pool.query(
      'INSERT INTO apple_wallet_passes (bathaque_id, auth_token, latest_status) VALUES (?, ?, ?)',
      [cleanId, authToken, 'Active Member']
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_ENTRY') throw err;
  }

  const [created] = await pool.query(
    'SELECT * FROM apple_wallet_passes WHERE bathaque_id = ?',
    [cleanId]
  );
  return created[0] || null;
}

async function verifyPassAuthToken(serialNumber, authHeader) {
  await ensureAppleWalletTables();
  if (!authHeader || !authHeader.startsWith('ApplePass ')) {
    return false;
  }
  const providedToken = authHeader.slice('ApplePass '.length).trim();
  if (!providedToken) return false;

  const [rows] = await pool.query(
    'SELECT auth_token FROM apple_wallet_passes WHERE bathaque_id = ?',
    [serialNumber]
  );
  if (rows.length === 0) return false;

  try {
    const a = Buffer.from(rows[0].auth_token, 'utf8');
    const b = Buffer.from(providedToken, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

async function generatePassBuffer(bathaqueId) {
  if (!hasCertificates()) {
    throw new Error('Apple Wallet certificates are not configured on server.');
  }

  const cleanId = (bathaqueId || '').toString().trim();
  if (!cleanId) {
    throw new Error('Bathaque ID is required.');
  }

  const passRecord = await ensureWalletPassRecord(cleanId);

  // Fetch customer(s) linked to this Bathaque ID
  const [customers] = await pool.query(
    `SELECT id, name, phone, vehicle_plate, vehicle_type, province
     FROM customers
     WHERE bathaque_id = ? AND (is_deleted = 0 OR is_deleted IS NULL)
     ORDER BY id ASC`,
    [cleanId]
  );

  const primaryCustomer = customers[0] || null;
  const loyalty = await getBathaqueLoyalty(pool, cleanId);

  const totalStamps = Number(loyalty?.wash_stamps) || 0;
  const pendingFree = Math.floor(totalStamps / 5);
  const cycleStamps = totalStamps % 5;
  const totalWashes = Number(loyalty?.total_washes) || 0;

  const customerName = primaryCustomer?.name || 'APEX Loyalty Member';
  const vehiclePlate = primaryCustomer?.vehicle_plate || 'Registered Member';
  const vehicleCountText = customers.length > 1 ? `${vehiclePlate} (+${customers.length - 1})` : vehiclePlate;

  const walletSettings = await getWalletSettings();

  const passProps = {
    serialNumber: cleanId,
    authenticationToken: passRecord.auth_token,
    webServiceURL: WEB_SERVICE_URL,
    passTypeIdentifier: PASS_TYPE_ID,
    teamIdentifier: TEAM_ID,
    organizationName: 'APEX Protection Car Care',
    description: 'APEX Protection Car Care Loyalty Pass',
  };
  if (walletSettings.location_enabled && walletSettings.max_distance) {
    passProps.maxDistance = walletSettings.max_distance;
  }

  const pass = await PKPass.from(
    {
      model: MODEL_DIR,
      certificates: {
        wwdr: fs.readFileSync(path.join(CERT_DIR, 'wwdr.pem')),
        signerCert: fs.readFileSync(path.join(CERT_DIR, 'signerCert.pem')),
        signerKey: fs.readFileSync(path.join(CERT_DIR, 'signerKey.key')),
      },
    },
    passProps
  );

  pass.setBarcodes({
    format: 'PKBarcodeFormatQR',
    message: cleanId,
    messageEncoding: 'iso-8859-1',
    altText: cleanId,
  });

  // Location-based Lock Screen offer alert (Geofencing near APEX Protection Car Care)
  if (
    walletSettings.location_enabled &&
    !isNaN(walletSettings.latitude) &&
    !isNaN(walletSettings.longitude)
  ) {
    pass.setLocations({
      latitude: walletSettings.latitude,
      longitude: walletSettings.longitude,
      relevantText: walletSettings.relevant_text || DEFAULT_RELEVANT_TEXT,
    });
  }

  // Attach dynamic visual Car Wash progress strip (5 car slots that color in per wash)
  const clampedCycle = Math.max(0, Math.min(4, cycleStamps));
  const stripVariant = pendingFree > 0
    ? (clampedCycle === 0 ? 'stamps-5' : `free-${clampedCycle}`)
    : `stamps-${clampedCycle}`;

  for (const suffix of ['', '@2x', '@3x']) {
    const filePath = path.join(STRIPS_DIR, `${stripVariant}${suffix}.png`);
    if (fs.existsSync(filePath)) {
      pass.addBuffer(`strip${suffix}.png`, fs.readFileSync(filePath));
    }
  }

  // Front of card fields (no primaryFields so the visual car strip in the middle is completely clear)
  if (pendingFree > 0) {
    pass.headerFields.push({
      key: 'reward',
      label: 'FREE WASH',
      value: `${pendingFree} READY`,
    });
  } else {
    pass.headerFields.push({
      key: 'status',
      label: 'STATUS',
      value: passRecord.latest_status || 'Active Member',
    });
  }

  pass.secondaryFields.push(
    {
      key: 'memberName',
      label: 'MEMBER',
      value: customerName,
    },
    {
      key: 'vehicle',
      label: 'VEHICLE',
      value: vehicleCountText,
    },
    {
      key: 'bathaqueId',
      label: 'LOYALTY ID',
      value: cleanId,
    }
  );

  // Back of card (Pass Details -> "..." button at top right)
  // Dynamic Payment Link (ONLY shown when there is a pending-payment completed order)
  if (passRecord.active_payment_url) {
    const amtText = passRecord.active_payment_amount
      ? `AED ${parseFloat(passRecord.active_payment_amount).toFixed(2)}`
      : '';
    pass.backFields.push({
      key: 'paymentLink',
      label: passRecord.active_order_id
        ? `PAY FOR ORDER #${passRecord.active_order_id}`
        : 'PAY FOR YOUR SERVICE',
      value: passRecord.active_payment_url,
      attributedValue: `<a href="${passRecord.active_payment_url}">Tap here to Pay ${amtText}</a>`,
    });
  }

  // Dynamic Feedback Link (ONLY shown after a service is completed)
  if (passRecord.active_feedback_url) {
    pass.backFields.push({
      key: 'feedbackLink',
      label: passRecord.active_order_id
        ? `RATE YOUR SERVICE (ORDER #${passRecord.active_order_id})`
        : 'RATE YOUR SERVICE',
      value: passRecord.active_feedback_url,
      attributedValue: `<a href="${passRecord.active_feedback_url}">Tap here to leave feedback ⭐</a>`,
    });
  }

  // Latest Notification Message (changeMessage triggers iPhone Lock Screen Push Notification!)
  if (passRecord.latest_message) {
    pass.backFields.push({
      key: 'latestNotification',
      label: 'LATEST UPDATE',
      value: passRecord.latest_message,
      changeMessage: '%@',
    });
  }

  pass.backFields.push(
    {
      key: 'loyaltySummary',
      label: 'LOYALTY PROGRAM (BUY 5, GET 6TH FREE)',
      value: `Current Stamps: ${cycleStamps}/5 | Pending Free Washes: ${pendingFree} | Total Washes: ${totalWashes}`,
    },
    {
      key: 'brandInfo',
      label: 'APEX PROTECTION CAR CARE',
      value: 'Kalba, Sharjah, UAE — Present your QR code at every visit to collect wash stamps.',
    }
  );

  return {
    buffer: pass.getAsBuffer(),
    updatedAt: passRecord.updated_at || new Date(),
  };
}

function sendApnsPush(pushToken) {
  return new Promise((resolve) => {
    if (!hasCertificates() || !pushToken) {
      return resolve({ ok: false, reason: 'missing_cert_or_token' });
    }

    let client;
    try {
      client = http2.connect('https://api.push.apple.com', {
        cert: fs.readFileSync(path.join(CERT_DIR, 'signerCert.pem')),
        key: fs.readFileSync(path.join(CERT_DIR, 'signerKey.key')),
      });
    } catch (err) {
      return resolve({ ok: false, reason: err.message });
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      try { client.close(); } catch {}
      resolve(result);
    };

    const timer = setTimeout(() => finish({ ok: false, reason: 'apns_timeout' }), 8000);

    client.on('error', (err) => {
      clearTimeout(timer);
      finish({ ok: false, reason: err.message });
    });

    const req = client.request({
      ':method': 'POST',
      ':path': `/3/device/${pushToken}`,
      'apns-topic': PASS_TYPE_ID,
      'apns-push-type': 'background',
      'content-type': 'application/json',
    });

    let statusCode = 0;
    let respBody = '';

    req.on('response', (headers) => {
      statusCode = headers[':status'] || 0;
    });
    req.on('data', (chunk) => {
      respBody += chunk.toString();
    });
    req.on('end', () => {
      clearTimeout(timer);
      finish({ ok: statusCode === 200, statusCode, body: respBody });
    });
    req.on('error', (err) => {
      clearTimeout(timer);
      finish({ ok: false, reason: err.message });
    });

    req.end(JSON.stringify({}));
  });
}

async function pushUpdateToBathaqueDevices(bathaqueId) {
  await ensureAppleWalletTables();
  const cleanId = (bathaqueId || '').toString().trim();
  if (!cleanId || !hasCertificates()) {
    return { delivered: false, deviceCount: 0 };
  }

  const [regs] = await pool.query(
    'SELECT id, push_token FROM apple_wallet_registrations WHERE serial_number = ? AND pass_type_identifier = ?',
    [cleanId, PASS_TYPE_ID]
  );

  if (regs.length === 0) {
    return { delivered: false, deviceCount: 0 };
  }

  let successCount = 0;
  for (const reg of regs) {
    const res = await sendApnsPush(reg.push_token);
    if (res.ok) {
      successCount += 1;
    } else if (res.statusCode === 410) {
      // Token is no longer active on Apple APNs -> clean up stale registration
      try {
        await pool.query('DELETE FROM apple_wallet_registrations WHERE id = ?', [reg.id]);
      } catch {}
    } else {
      console.warn(`[AppleWallet] APNs push failed for ${cleanId}:`, res);
    }
  }

  return { delivered: successCount > 0, deviceCount: regs.length, successCount };
}

async function resolveBathaqueForOrder(orderId) {
  const [rows] = await pool.query(
    `SELECT o.id, o.total, o.discount, o.status, o.payment_status, o.customer_id,
            COALESCE(o.bathaque_id, c.bathaque_id) AS bathaque_id,
            c.name AS customer_name, c.vehicle_plate, c.vehicle_type
     FROM orders o
     LEFT JOIN customers c ON o.customer_id = c.id
     WHERE o.id = ?`,
    [orderId]
  );
  return rows[0] || null;
}

/**
 * Trigger 1: Order Created (Check-in notification, clears previous payment/feedback links)
 */
async function notifyOrderCreated(orderId) {
  try {
    const order = await resolveBathaqueForOrder(orderId);
    if (!order || !order.bathaque_id) return { delivered: false, deviceCount: 0 };

    await ensureWalletPassRecord(order.bathaque_id);

    const msg = `Welcome to APEX Protection Car Care! Order #${order.id} confirmed — your vehicle service has started.`;
    await pool.query(
      `UPDATE apple_wallet_passes
       SET latest_message = ?,
           latest_status = 'In Progress',
           active_order_id = ?,
           active_payment_url = NULL,
           active_payment_amount = NULL,
           active_feedback_url = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE bathaque_id = ?`,
      [msg, order.id, order.bathaque_id]
    );

    return await pushUpdateToBathaqueDevices(order.bathaque_id);
  } catch (err) {
    console.error('[AppleWallet] notifyOrderCreated error:', err.message);
    return { delivered: false, deviceCount: 0 };
  }
}

/**
 * Trigger 2: Service Completed (Done button pressed)
 * Dynamically exposes Payment Link (if unpaid) & Feedback Link on Pass Details,
 * updates live stamps, and pushes Lock Screen notification.
 */
async function notifyOrderCompleted(orderId) {
  try {
    const order = await resolveBathaqueForOrder(orderId);
    if (!order || !order.bathaque_id) return { delivered: false, deviceCount: 0 };

    await ensureWalletPassRecord(order.bathaque_id);

    const loyalty = await getBathaqueLoyalty(pool, order.bathaque_id);
    const totalStamps = Number(loyalty?.wash_stamps) || 0;
    const pendingFree = Math.floor(totalStamps / 5);
    const cycleStamps = totalStamps % 5;

    const isUnpaid = order.payment_status !== 'paid' && order.payment_status !== 'free' && parseFloat(order.total || 0) > 0;
    const paymentUrl = isUnpaid
      ? buildPaymentUrl({
          vehicleType: order.vehicle_type || 'Saloon',
          plate: order.vehicle_plate,
          orderId: order.id,
        })
      : null;

    const feedbackUrl = buildFeedbackUrl({
      vehicleType: order.vehicle_type || 'Saloon',
      customerId: order.customer_id,
      plate: order.vehicle_plate,
      orderId: order.id,
    });

    const stampNote = pendingFree > 0
      ? `🎉 You have ${pendingFree} FREE wash${pendingFree > 1 ? 'es' : ''} ready!`
      : `Stamps: ${cycleStamps}/5.`;

    const actionHint = isUnpaid
      ? 'Tap (...) at top right to Pay & Leave Feedback.'
      : 'Tap (...) at top right to Leave Feedback ⭐';

    const msg = `Order #${order.id} is complete & ready for pickup! ${stampNote} ${actionHint}`;

    await pool.query(
      `UPDATE apple_wallet_passes
       SET latest_message = ?,
           latest_status = 'Ready for Pickup',
           active_order_id = ?,
           active_payment_url = ?,
           active_payment_amount = ?,
           active_feedback_url = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE bathaque_id = ?`,
      [msg, order.id, paymentUrl, isUnpaid ? parseFloat(order.total || 0) : null, feedbackUrl, order.bathaque_id]
    );

    return await pushUpdateToBathaqueDevices(order.bathaque_id);
  } catch (err) {
    console.error('[AppleWallet] notifyOrderCompleted error:', err.message);
    return { delivered: false, deviceCount: 0 };
  }
}

/**
 * Trigger 3: Order Paid / Free Wash Redeemed
 * Automatically removes Payment Link from Pass Details while keeping Feedback Link available.
 */
async function notifyOrderPaid(orderId) {
  try {
    const order = await resolveBathaqueForOrder(orderId);
    if (!order || !order.bathaque_id) return { delivered: false, deviceCount: 0 };

    await ensureWalletPassRecord(order.bathaque_id);

    const feedbackUrl = buildFeedbackUrl({
      vehicleType: order.vehicle_type || 'Saloon',
      customerId: order.customer_id,
      plate: order.vehicle_plate,
      orderId: order.id,
    });

    const msg = order.payment_status === 'free'
      ? `Free Wash redeemed for Order #${order.id}! Thank you for visiting APEX Protection Car Care.`
      : `Payment confirmed for Order #${order.id}! Thank you for visiting APEX Protection Car Care.`;

    await pool.query(
      `UPDATE apple_wallet_passes
       SET latest_message = ?,
           latest_status = 'Active Member',
           active_order_id = ?,
           active_payment_url = NULL,
           active_payment_amount = NULL,
           active_feedback_url = COALESCE(active_feedback_url, ?),
           updated_at = CURRENT_TIMESTAMP
       WHERE bathaque_id = ?`,
      [msg, order.id, feedbackUrl, order.bathaque_id]
    );

    return await pushUpdateToBathaqueDevices(order.bathaque_id);
  } catch (err) {
    console.error('[AppleWallet] notifyOrderPaid error:', err.message);
    return { delivered: false, deviceCount: 0 };
  }
}

module.exports = {
  PASS_TYPE_ID,
  TEAM_ID,
  hasCertificates,
  ensureAppleWalletTables,
  getWalletSettings,
  updateWalletSettings,
  ensureWalletPassRecord,
  verifyPassAuthToken,
  generatePassBuffer,
  pushUpdateToBathaqueDevices,
  notifyOrderCreated,
  notifyOrderCompleted,
  notifyOrderPaid,
};
