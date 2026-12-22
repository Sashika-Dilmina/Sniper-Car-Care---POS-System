const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const {
  downloadWalletPass,
  registerDevice,
  unregisterDevice,
  getRegistrationsForDevice,
  getLatestPass,
  logWalletErrors,
  getSettings,
  saveSettings,
} = require('../controllers/appleWalletController');

// Admin location offer alert settings
router.get('/settings', protect, authorize('admin'), getSettings);
router.put('/settings', protect, authorize('admin'), saveSettings);

// Public customer download route
router.get('/download/:bathaqueId', downloadWalletPass);

// Apple PassKit Web Service Reference (v1)
router.post('/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier/:serialNumber', registerDevice);
router.delete('/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier/:serialNumber', unregisterDevice);
router.get('/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier', getRegistrationsForDevice);
router.get('/v1/passes/:passTypeIdentifier/:serialNumber', getLatestPass);
router.post('/v1/log', logWalletErrors);

module.exports = router;
