const express = require('express');
const requireAuth = require('../middleware/auth');
const role = require('../middleware/role');
const {
  listInspections,
  listCompleted,
  listHistory,
  getInspection,
  startInspection,
  submitReport,
  approveInspection,
  rejectInspection,
  requestReinspection,
  updateStatus,
  addIssue,
} = require('../controllers/inspectionController');
const {
  getDashboard,
  getProfile,
  updateProfile,
} = require('../controllers/inspectorController');

const router = express.Router();

router.use(requireAuth);
router.use(role('inspector'));

router.get('/dashboard', getDashboard);

router.get('/profile', getProfile);
router.patch('/profile', updateProfile);

router.get('/inspections', listInspections);
router.get('/inspections/completed', listCompleted);
router.get('/inspections/history', listHistory);

router.get('/inspections/:id', getInspection);
router.patch('/inspections/:id/start', startInspection);
router.patch('/inspections/:id/report', submitReport);
router.patch('/inspections/:id/approve', approveInspection);
router.patch('/inspections/:id/reject', rejectInspection);
router.patch('/inspections/:id/reinspection', requestReinspection);
router.patch('/inspections/:id/status', updateStatus);
router.post('/inspections/:id/issues', addIssue);

module.exports = router;
