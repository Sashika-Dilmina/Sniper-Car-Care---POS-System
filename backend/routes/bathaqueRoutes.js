const express = require('express');
const router = express.Router();
const { 
  checkBathaque, 
  searchBathaque,
  awardStamp,
  pushToScanQueue,
  getScanQueue,
  dismissScanQueueItem,
  getBathaqueDashboardCustomers,
  getBathaqueDashboardReports,
  getBathaqueActivityLog
} = require('../controllers/bathaqueController');
const { protect, authorize } = require('../middleware/auth');

router.get('/check/:bathaque_id', protect, checkBathaque);
router.get('/search', protect, searchBathaque);
router.post('/award-stamp', protect, awardStamp);
router.post('/queue', protect, pushToScanQueue);
router.get('/queue', protect, getScanQueue);
router.delete('/queue/:id', protect, dismissScanQueueItem);

// Admin Bathaque Dashboard analytics & customer registry
router.get('/dashboard/customers', protect, authorize('admin'), getBathaqueDashboardCustomers);
router.get('/dashboard/reports', protect, authorize('admin'), getBathaqueDashboardReports);
router.get('/dashboard/activity', protect, authorize('admin'), getBathaqueActivityLog);

module.exports = router;
