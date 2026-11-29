const mongoose = require('mongoose');

const verificationSchema = new mongoose.Schema(
  {
    productDetails: { type: Boolean, default: false },
    description: { type: Boolean, default: false },
    images: { type: Boolean, default: false },
    specifications: { type: Boolean, default: false },
    condition: { type: Boolean, default: false },
    authenticity: { type: Boolean, default: false },
    sellerInformation: { type: Boolean, default: false },
  },
  { _id: false }
);

const defectSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 150 },
  description: { type: String, required: true, trim: true, maxlength: 1000 },
  severity: {
    type: String,
    enum: ['minor', 'major', 'critical'],
    default: 'minor',
  },
  reportedAt: { type: Date, default: Date.now },
});

const issueSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: [
      'damaged_product',
      'incorrect_information',
      'mismatched_specifications',
      'misleading_images',
      'suspicious_details',
      'other',
    ],
    required: true,
  },
  description: { type: String, required: true, trim: true, maxlength: 1000 },
  severity: {
    type: String,
    enum: ['minor', 'major', 'critical'],
    default: 'minor',
  },
  status: {
    type: String,
    enum: ['open', 'resolved'],
    default: 'open',
  },
  reportedAt: { type: Date, default: Date.now },
});

const statusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: [
        'pending',
        'assigned',
        'in_progress',
        'approved',
        'rejected',
        'requires_reinspection',
      ],
      required: true,
    },
    note: { type: String, default: '', trim: true, maxlength: 1000 },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const inspectionSchema = new mongoose.Schema(
  {
    listing: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      required: true,
      unique: true,
      index: true,
    },
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    inspector: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: [
        'pending',
        'assigned',
        'in_progress',
        'approved',
        'rejected',
        'requires_reinspection',
      ],
      default: 'pending',
      index: true,
    },
    assignedAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    reportSubmittedAt: { type: Date, default: null },
    inspectionMethod: {
      type: String,
      enum: ['digital_review', 'physical_inspection'],
      default: null,
    },
    inspectionDate: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    productCondition: {
      type: String,
      enum: ['new', 'like_new', 'good', 'fair', 'poor', 'damaged'],
      default: null,
    },
    verificationResults: {
      type: verificationSchema,
      default: () => ({}),
    },
    defects: { type: [defectSchema], default: [] },
    issues: { type: [issueSchema], default: [] },
    inspectionNotes: { type: String, default: '', trim: true, maxlength: 5000 },
    recommendation: {
      type: String,
      enum: ['approve', 'reject', 'reinspection'],
      default: null,
    },
    rejectionReason: { type: String, default: '', trim: true, maxlength: 2000 },
    reinspectionReason: { type: String, default: '', trim: true, maxlength: 2000 },
    reinspectionCount: { type: Number, default: 0, min: 0 },
    statusHistory: { type: [statusHistorySchema], default: [] },
  },
  { timestamps: true }
);

inspectionSchema.index({ inspector: 1, status: 1, updatedAt: -1 });
inspectionSchema.index({ seller: 1, status: 1 });
inspectionSchema.index({ status: 1, assignedAt: -1 });

module.exports = mongoose.model('Inspection', inspectionSchema);
