const mongoose = require('mongoose');
const Joi = require('joi');
const Inspection = require('../models/Inspection');
const Listing = require('../models/Listing');

const ACTIVE_STATUSES = ['assigned', 'in_progress', 'requires_reinspection'];
const COMPLETED_STATUSES = ['approved', 'rejected'];
const ALL_STATUSES = [
  'pending',
  'assigned',
  'in_progress',
  'approved',
  'rejected',
  'requires_reinspection',
];
const VERIFICATION_KEYS = [
  'productDetails',
  'description',
  'images',
  'specifications',
  'condition',
  'authenticity',
  'sellerInformation',
];
const CONDITION_VALUES = ['new', 'like_new', 'good', 'fair', 'poor', 'damaged'];
const SEVERITY_VALUES = ['minor', 'major', 'critical'];

const populateInspections = [
  {
    path: 'listing',
    select:
      'title description category subcategory condition city images startingPrice currentBid endsAt auctionDurationDays status verified inspectionScore inspectionDetails seller createdAt',
  },
  { path: 'seller', select: 'name email phone avatar' },
  { path: 'inspector', select: 'name email phone avatar' },
];

const reportSchema = Joi.object({
  productCondition: Joi.string()
    .valid(...CONDITION_VALUES)
    .required(),
  verificationResults: Joi.object({
    productDetails: Joi.boolean().default(false),
    description: Joi.boolean().default(false),
    images: Joi.boolean().default(false),
    specifications: Joi.boolean().default(false),
    condition: Joi.boolean().default(false),
    authenticity: Joi.boolean().default(false),
    sellerInformation: Joi.boolean().default(false),
  }).default({}),
  defects: Joi.array()
    .items(
      Joi.object({
        title: Joi.string().trim().min(3).max(150).required(),
        description: Joi.string().trim().min(3).max(1000).required(),
        severity: Joi.string()
          .valid(...SEVERITY_VALUES)
          .default('minor'),
      })
    )
    .default([]),
  issues: Joi.array()
    .items(
      Joi.object({
        type: Joi.string()
          .valid(
            'damaged_product',
            'incorrect_information',
            'mismatched_specifications',
            'misleading_images',
            'suspicious_details',
            'other'
          )
          .required(),
        description: Joi.string().trim().min(3).max(1000).required(),
        severity: Joi.string()
          .valid(...SEVERITY_VALUES)
          .default('minor'),
      })
    )
    .default([]),
  inspectionNotes: Joi.string().allow('').max(5000).default(''),
  inspectionMethod: Joi.string()
    .valid('digital_review', 'physical_inspection')
    .default('digital_review'),
  recommendation: Joi.string()
    .valid('approve', 'reject', 'reinspection')
    .required(),
  inspectionDate: Joi.date().iso().allow(null).optional(),
});

const rejectSchema = Joi.object({
  rejectionReason: Joi.string().trim().min(3).max(2000).required(),
  inspectionNotes: Joi.string().allow('').max(5000).optional(),
});

const reinspectionSchema = Joi.object({
  reinspectionReason: Joi.string().trim().min(3).max(2000).required(),
  inspectionNotes: Joi.string().allow('').max(5000).optional(),
});

const issueSchema = Joi.object({
  type: Joi.string()
    .valid(
      'damaged_product',
      'incorrect_information',
      'mismatched_specifications',
      'misleading_images',
      'suspicious_details',
      'other'
    )
    .required(),
  description: Joi.string().trim().min(3).max(1000).required(),
  severity: Joi.string()
    .valid(...SEVERITY_VALUES)
    .default('minor'),
});

const statusSchema = Joi.object({
  status: Joi.string()
    .valid('assigned', 'in_progress', 'requires_reinspection')
    .required(),
  note: Joi.string().allow('').max(1000).optional(),
});

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const pushHistory = (inspection, status, note, userId) => {
  inspection.statusHistory.push({
    status,
    note: note || '',
    changedBy: userId,
    changedAt: new Date(),
  });
};

const loadOwnedInspection = async (id, user, { withListing = false } = {}) => {
  if (!isValidId(id)) return { error: { status: 400, message: 'Invalid inspection id' } };

  let query = Inspection.findById(id);
  if (withListing) query = query.populate('listing');
  const inspection = await query;

  if (!inspection) return { error: { status: 404, message: 'Inspection not found' } };
  if (!inspection.inspector || inspection.inspector.toString() !== user._id.toString()) {
    return { error: { status: 403, message: 'This inspection is not assigned to you' } };
  }

  return { inspection };
};

const parseStatusFilter = (status) => {
  if (!status) return ACTIVE_STATUSES;
  if (status === 'all') return ALL_STATUSES;
  const requested = String(status)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const invalid = requested.filter((s) => !ALL_STATUSES.includes(s));
  if (invalid.length || requested.length === 0) return null;
  return requested;
};

// GET /api/inspector/inspections
const listInspections = async (req, res) => {
  try {
    const statuses = parseStatusFilter(req.query.status);
    if (!statuses) {
      return res.status(400).json({ message: 'Invalid inspection status filter' });
    }

    const filter = { inspector: req.user._id, status: { $in: statuses } };
    const inspections = await Inspection.find(filter)
      .populate(populateInspections)
      .sort({ updatedAt: -1 });

    return res.json({ inspections, total: inspections.length });
  } catch (err) {
    console.error('Inspector inspections fetch error:', err);
    return res.status(500).json({ message: 'Failed to fetch inspections' });
  }
};

// GET /api/inspector/inspections/completed
const listCompleted = async (req, res) => {
  try {
    const inspections = await Inspection.find({
      inspector: req.user._id,
      status: { $in: COMPLETED_STATUSES },
    })
      .populate(populateInspections)
      .sort({ completedAt: -1, updatedAt: -1 });

    return res.json({ inspections, total: inspections.length });
  } catch (err) {
    console.error('Completed inspections fetch error:', err);
    return res.status(500).json({ message: 'Failed to fetch completed inspections' });
  }
};

// GET /api/inspector/inspections/history
const listHistory = async (req, res) => {
  try {
    const inspections = await Inspection.find({ inspector: req.user._id })
      .populate(populateInspections)
      .sort({ updatedAt: -1 });

    return res.json({ inspections, total: inspections.length });
  } catch (err) {
    console.error('Inspection history fetch error:', err);
    return res.status(500).json({ message: 'Failed to fetch inspection history' });
  }
};

// GET /api/inspector/inspections/:id
const getInspection = async (req, res) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid inspection id' });
    }

    const inspection = await Inspection.findById(req.params.id).populate(
      populateInspections
    );
    if (!inspection) {
      return res.status(404).json({ message: 'Inspection not found' });
    }

    const isAssignedToMe =
      inspection.inspector &&
      inspection.inspector._id.toString() === req.user._id.toString();

    if (!isAssignedToMe) {
      return res.status(403).json({ message: 'This inspection is not assigned to you' });
    }

    return res.json({ inspection });
  } catch (err) {
    console.error('Inspection detail fetch error:', err);
    return res.status(500).json({ message: 'Failed to fetch inspection' });
  }
};

// PATCH /api/inspector/inspections/:id/start
const startInspection = async (req, res) => {
  try {
    const { inspection, error } = await loadOwnedInspection(
      req.params.id,
      req.user,
      { withListing: false }
    );
    if (error) return res.status(error.status).json({ message: error.message });

    if (!['assigned', 'requires_reinspection'].includes(inspection.status)) {
      return res.status(400).json({
        message: `Cannot start an inspection that is '${inspection.status}'`,
      });
    }

    inspection.status = 'in_progress';
    inspection.startedAt = inspection.startedAt || new Date();
    pushHistory(
      inspection,
      'in_progress',
      inspection.reinspectionCount
        ? 'Re-inspection started'
        : 'Inspection started',
      req.user._id
    );
    await inspection.save();

    const populated = await Inspection.findById(inspection._id).populate(
      populateInspections
    );

    return res.json({ message: 'Inspection started', inspection: populated });
  } catch (err) {
    console.error('Start inspection error:', err);
    return res.status(500).json({ message: 'Failed to start inspection' });
  }
};

// PATCH /api/inspector/inspections/:id/report
const submitReport = async (req, res) => {
  const { error: validationError, value } = reportSchema.validate(req.body, {
    abortEarly: false,
  });
  if (validationError) {
    return res.status(400).json({
      message: validationError.details.map((d) => d.message).join(', '),
    });
  }

  try {
    const { inspection, error } = await loadOwnedInspection(
      req.params.id,
      req.user,
      { withListing: false }
    );
    if (error) return res.status(error.status).json({ message: error.message });

    if (!['assigned', 'in_progress', 'requires_reinspection'].includes(inspection.status)) {
      return res.status(400).json({
        message: `A report cannot be submitted while the inspection is '${inspection.status}'`,
      });
    }

    if (inspection.status !== 'in_progress') {
      inspection.startedAt = inspection.startedAt || new Date();
      pushHistory(
        inspection,
        'in_progress',
        'Inspection started automatically with report submission',
        req.user._id
      );
    }

    inspection.status = 'in_progress';
    inspection.productCondition = value.productCondition;
    inspection.verificationResults = value.verificationResults;
    inspection.defects = value.defects;
    inspection.issues = value.issues;
    inspection.inspectionNotes = value.inspectionNotes;
    inspection.inspectionMethod = value.inspectionMethod;
    inspection.recommendation = value.recommendation;
    inspection.rejectionReason = '';
    inspection.inspectionDate = value.inspectionDate || new Date();
    inspection.reportSubmittedAt = new Date();
    pushHistory(
      inspection,
      'in_progress',
      `Inspection report submitted (recommendation: ${value.recommendation})`,
      req.user._id
    );
    await inspection.save();

    const populated = await Inspection.findById(inspection._id).populate(
      populateInspections
    );

    return res.json({ message: 'Inspection report saved', inspection: populated });
  } catch (err) {
    console.error('Submit inspection report error:', err);
    return res.status(500).json({ message: 'Failed to save inspection report' });
  }
};

// PATCH /api/inspector/inspections/:id/approve
const approveInspection = async (req, res) => {
  try {
    const { inspection, error } = await loadOwnedInspection(
      req.params.id,
      req.user,
      { withListing: true }
    );
    if (error) return res.status(error.status).json({ message: error.message });

    if (inspection.status !== 'in_progress') {
      return res.status(400).json({
        message: `Only in-progress inspections can be approved (current: '${inspection.status}')`,
      });
    }

    if (!inspection.reportSubmittedAt) {
      return res.status(400).json({
        message: 'Submit an inspection report before approving the listing',
      });
    }

    if (inspection.recommendation !== 'approve') {
      return res.status(400).json({
        message: 'The submitted report must recommend approval before the listing can be approved',
      });
    }

    if (!inspection.listing) {
      return res.status(404).json({ message: 'The listing for this inspection no longer exists' });
    }

    const results = inspection.verificationResults || {};
    const verifiedCount = VERIFICATION_KEYS.filter((key) => results[key]).length;
    const inspectionScore = Math.round((verifiedCount / VERIFICATION_KEYS.length) * 100);
    const now = new Date();

    inspection.status = 'approved';
    inspection.recommendation = 'approve';
    inspection.completedAt = now;
    inspection.reportSubmittedAt = inspection.reportSubmittedAt || now;
    inspection.rejectionReason = '';
    inspection.reinspectionReason = '';
    pushHistory(inspection, 'approved', 'Listing approved after inspection', req.user._id);

    const listing = inspection.listing;
    listing.status = 'approved';
    listing.verified = true;
    listing.inspectionScore = inspectionScore;
    listing.inspectionDetails = {
      ...(listing.inspectionDetails?.toObject
        ? listing.inspectionDetails.toObject()
        : listing.inspectionDetails || {}),
      legalDocumentation: 'Reviewed and approved by an OLX Inspector',
    };

    if (!listing.endsAt || new Date(listing.endsAt) <= now) {
      const duration = listing.auctionDurationDays || 5;
      listing.endsAt = new Date(now.getTime() + duration * 24 * 60 * 60 * 1000);
    }

    await Promise.all([listing.save(), inspection.save()]);

    const populated = await Inspection.findById(inspection._id).populate(
      populateInspections
    );

    return res.json({
      message: 'Listing approved and published to the live auction',
      inspection: populated,
    });
  } catch (err) {
    console.error('Approve inspection error:', err);
    return res.status(500).json({ message: 'Failed to approve inspection' });
  }
};

// PATCH /api/inspector/inspections/:id/reject
const rejectInspection = async (req, res) => {
  const { error: validationError, value } = rejectSchema.validate(req.body, {
    abortEarly: false,
  });
  if (validationError) {
    return res.status(400).json({
      message: validationError.details.map((d) => d.message).join(', '),
    });
  }

  try {
    const { inspection, error } = await loadOwnedInspection(
      req.params.id,
      req.user,
      { withListing: true }
    );
    if (error) return res.status(error.status).json({ message: error.message });

    if (inspection.status !== 'in_progress') {
      return res.status(400).json({
        message: `Only in-progress inspections can be rejected (current: '${inspection.status}')`,
      });
    }

    if (!inspection.listing) {
      return res.status(404).json({ message: 'The listing for this inspection no longer exists' });
    }

    const now = new Date();
    inspection.status = 'rejected';
    inspection.recommendation = 'reject';
    inspection.rejectionReason = value.rejectionReason;
    inspection.reinspectionReason = '';
    if (value.inspectionNotes !== undefined) {
      inspection.inspectionNotes = value.inspectionNotes;
    }
    inspection.completedAt = now;
    inspection.reportSubmittedAt = inspection.reportSubmittedAt || now;
    pushHistory(
      inspection,
      'rejected',
      `Listing rejected: ${value.rejectionReason}`,
      req.user._id
    );

    const listing = inspection.listing;
    listing.status = 'rejected';
    listing.verified = false;

    await Promise.all([listing.save(), inspection.save()]);

    const populated = await Inspection.findById(inspection._id).populate(
      populateInspections
    );

    return res.json({
      message: 'Inspection rejected. The seller has been notified via listing status.',
      inspection: populated,
    });
  } catch (err) {
    console.error('Reject inspection error:', err);
    return res.status(500).json({ message: 'Failed to reject inspection' });
  }
};

// PATCH /api/inspector/inspections/:id/reinspection
const requestReinspection = async (req, res) => {
  const { error: validationError, value } = reinspectionSchema.validate(req.body, {
    abortEarly: false,
  });
  if (validationError) {
    return res.status(400).json({
      message: validationError.details.map((d) => d.message).join(', '),
    });
  }

  try {
    const { inspection, error } = await loadOwnedInspection(
      req.params.id,
      req.user,
      { withListing: true }
    );
    if (error) return res.status(error.status).json({ message: error.message });

    if (!['in_progress', 'approved', 'rejected', 'requires_reinspection'].includes(inspection.status)) {
      return res.status(400).json({
        message: `Re-inspection cannot be requested while the inspection is '${inspection.status}'`,
      });
    }

    if (!inspection.listing) {
      return res.status(404).json({ message: 'The listing for this inspection no longer exists' });
    }

    inspection.status = 'requires_reinspection';
    inspection.recommendation = 'reinspection';
    inspection.reinspectionReason = value.reinspectionReason;
    inspection.rejectionReason = '';
    if (value.inspectionNotes !== undefined) {
      inspection.inspectionNotes = value.inspectionNotes;
    }
    inspection.reinspectionCount = (inspection.reinspectionCount || 0) + 1;
    inspection.completedAt = null;
    inspection.reportSubmittedAt = null;
    pushHistory(
      inspection,
      'requires_reinspection',
      `Re-inspection requested: ${value.reinspectionReason}`,
      req.user._id
    );

    const listing = inspection.listing;
    listing.status = 'pending';
    listing.verified = false;
    listing.inspectionScore = 0;

    await Promise.all([listing.save(), inspection.save()]);

    const populated = await Inspection.findById(inspection._id).populate(
      populateInspections
    );

    return res.json({
      message: 'Re-inspection requested. The listing is back in the review queue.',
      inspection: populated,
    });
  } catch (err) {
    console.error('Request reinspection error:', err);
    return res.status(500).json({ message: 'Failed to request re-inspection' });
  }
};

// PATCH /api/inspector/inspections/:id/status
const updateStatus = async (req, res) => {
  const { error: validationError, value } = statusSchema.validate(req.body, {
    abortEarly: false,
  });
  if (validationError) {
    return res.status(400).json({
      message: validationError.details.map((d) => d.message).join(', '),
    });
  }

  try {
    const { inspection, error } = await loadOwnedInspection(
      req.params.id,
      req.user,
      { withListing: false }
    );
    if (error) return res.status(error.status).json({ message: error.message });

    const allowedTransitions = {
      assigned: ['in_progress'],
      in_progress: ['requires_reinspection'],
      requires_reinspection: ['in_progress'],
    };

    if (!(allowedTransitions[inspection.status] || []).includes(value.status)) {
      return res.status(400).json({
        message: `Cannot change status from '${inspection.status}' to '${value.status}' using this endpoint`,
      });
    }

    if (value.status === 'requires_reinspection' && !value.note) {
      return res.status(400).json({
        message: 'A note explaining the re-inspection is required',
      });
    }

    inspection.status = value.status;
    if (value.status === 'in_progress') {
      inspection.startedAt = inspection.startedAt || new Date();
    }
    if (value.status === 'requires_reinspection') {
      inspection.reinspectionReason = value.note;
      inspection.rejectionReason = '';
      inspection.reinspectionCount = (inspection.reinspectionCount || 0) + 1;
      inspection.completedAt = null;
      inspection.reportSubmittedAt = null;
    }
    pushHistory(inspection, value.status, value.note, req.user._id);
    await inspection.save();

    if (value.status === 'requires_reinspection') {
      await Listing.findByIdAndUpdate(inspection.listing, {
        status: 'pending',
        verified: false,
        inspectionScore: 0,
      });
    }

    const populated = await Inspection.findById(inspection._id).populate(
      populateInspections
    );

    return res.json({ message: 'Inspection status updated', inspection: populated });
  } catch (err) {
    console.error('Update inspection status error:', err);
    return res.status(500).json({ message: 'Failed to update inspection status' });
  }
};

// POST /api/inspector/inspections/:id/issues
const addIssue = async (req, res) => {
  const { error: validationError, value } = issueSchema.validate(req.body, {
    abortEarly: false,
  });
  if (validationError) {
    return res.status(400).json({
      message: validationError.details.map((d) => d.message).join(', '),
    });
  }

  try {
    const { inspection, error } = await loadOwnedInspection(
      req.params.id,
      req.user
    );
    if (error) return res.status(error.status).json({ message: error.message });

    if (!['assigned', 'in_progress', 'requires_reinspection'].includes(inspection.status)) {
      return res.status(400).json({
        message: `Issues cannot be added while the inspection is '${inspection.status}'`,
      });
    }

    inspection.issues.push({ ...value, status: 'open', reportedAt: new Date() });
    await inspection.save();

    const populated = await Inspection.findById(inspection._id).populate(
      populateInspections
    );

    return res.status(201).json({ message: 'Issue recorded', inspection: populated });
  } catch (err) {
    console.error('Add inspection issue error:', err);
    return res.status(500).json({ message: 'Failed to record inspection issue' });
  }
};

module.exports = {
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
};
