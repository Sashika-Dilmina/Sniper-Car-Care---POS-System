const express = require('express');
const router = express.Router();
const {
  downloadWalletPass,
  registerDevice,
  unregisterDevice,
  getRegistrationsForDevice,
  getLatestPass,
  logWalletErrors,
} = require('../controllers/appleWalletController');

// Public customer download route
router.get('/download/:bathaqueId', downloadWalletPass);

// Apple PassKit Web Service Reference (v1)
router.post('/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier/:serialNumber', registerDevice);
router.delete('/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier/:serialNumber', unregisterDevice);
router.get('/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier', getRegistrationsForDevice);
router.get('/v1/passes/:passTypeIdentifier/:serialNumber', getLatestPass);
router.post('/v1/log', logWalletErrors);

module.exports = router;
