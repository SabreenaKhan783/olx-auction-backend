const Joi = require('joi');
const Inspection = require('../models/Inspection');
const User = require('../models/User');

const populateRecent = [
  {
    path: 'listing',
    select:
      'title category subcategory city images startingPrice currentBid endsAt status verified inspectionScore',
  },
  { path: 'seller', select: 'name avatar' },
];

const profileSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100),
  phone: Joi.string().trim().min(10).max(20),
  avatar: Joi.string().allow('').max(500),
}).min(1);

const getInspectionCounts = async (inspectorId) => {
  const grouped = await Inspection.aggregate([
    { $match: { inspector: inspectorId } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);

  const counts = {
    pending: 0,
    assigned: 0,
    in_progress: 0,
    approved: 0,
    rejected: 0,
    requires_reinspection: 0,
  };

  grouped.forEach((row) => {
    if (Object.prototype.hasOwnProperty.call(counts, row._id)) {
      counts[row._id] = row.count;
    }
  });

  return counts;
};

const buildStats = async (inspectorId) => {
  const counts = await getInspectionCounts(inspectorId);

  const active =
    counts.assigned + counts.in_progress + counts.requires_reinspection;
  const completed = counts.approved + counts.rejected;
  const totalHandled = active + completed;

  return {
    ...counts,
    active,
    completed,
    totalHandled,
    completionRate: totalHandled
      ? Math.round((completed / totalHandled) * 100)
      : 0,
  };
};

const publicInspector = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  avatar: user.avatar || '',
  walletBalance: user.walletBalance || 0,
  status: user.status,
  createdAt: user.createdAt,
});

// GET /api/inspector/dashboard
const getDashboard = async (req, res) => {
  try {
    const inspectorId = req.user._id;

    const [stats, recentInspections] = await Promise.all([
      buildStats(inspectorId),
      Inspection.find({ inspector: inspectorId })
        .populate(populateRecent)
        .sort({ updatedAt: -1 })
        .limit(5),
    ]);

    return res.json({
      inspector: {
        id: req.user._id,
        name: req.user.name,
        avatar: req.user.avatar || '',
      },
      stats,
      recentInspections,
    });
  } catch (err) {
    console.error('Inspector dashboard error:', err);
    return res.status(500).json({ message: 'Failed to load inspector dashboard' });
  }
};

// GET /api/inspector/profile
const getProfile = async (req, res) => {
  try {
    const stats = await buildStats(req.user._id);
    return res.json({ inspector: publicInspector(req.user), stats });
  } catch (err) {
    console.error('Inspector profile fetch error:', err);
    return res.status(500).json({ message: 'Failed to load inspector profile' });
  }
};

// PATCH /api/inspector/profile
const updateProfile = async (req, res) => {
  const { error, value } = profileSchema.validate(req.body, {
    abortEarly: false,
  });
  if (error) {
    return res.status(400).json({
      message: error.details.map((d) => d.message).join(', '),
    });
  }

  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ message: 'Inspector account not found' });
    }

    if (value.name !== undefined) user.name = value.name;
    if (value.phone !== undefined) user.phone = value.phone;
    if (value.avatar !== undefined) user.avatar = value.avatar;

    await user.save();

    return res.json({
      message: 'Profile updated successfully',
      inspector: publicInspector(user),
    });
  } catch (err) {
    console.error('Inspector profile update error:', err);
    return res.status(500).json({ message: 'Failed to update inspector profile' });
  }
};

module.exports = {
  getDashboard,
  getProfile,
  updateProfile,
};
