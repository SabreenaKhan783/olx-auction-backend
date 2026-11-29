require('dotenv').config();
const dns = require('dns');
try { dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']); } catch (e) {}
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const User = require('../src/models/User');

const NEW_PASSWORD = process.argv[2] || 'Admin123456';

(async () => {
  await mongoose.connect(process.env.MONGODB_URL);
  console.log('Connected to MongoDB');

  const admin = await User.findOne({ role: 'admin' }).select('email');
  if (!admin) {
    console.log('No admin account found. Create one via POST /api/auth/admin');
    process.exit(1);
  }

  admin.password = await bcrypt.hash(NEW_PASSWORD, 12);
  await admin.save();

  console.log(`Admin password reset for: ${admin.email}`);
  console.log(`New password: ${NEW_PASSWORD}`);
  console.log('Use these credentials at http://localhost:3001/login');
  process.exit(0);
})().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
