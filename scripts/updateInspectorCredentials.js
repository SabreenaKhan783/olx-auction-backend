require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const User = require('../src/models/User');

const INSPECTOR_ID = '6aee43272584e9ac69fed8b0';
const NEW_EMAIL = 'inspector@gmail.com';
const NEW_PASSWORD = 'inspector123';

const url = new URL(process.env.MONGODB_URL);
const hosts = [
  'ac-ub8lfj3-shard-00-00.mzjgafs.mongodb.net:27017',
  'ac-ub8lfj3-shard-00-01.mzjgafs.mongodb.net:27017',
  'ac-ub8lfj3-shard-00-02.mzjgafs.mongodb.net:27017',
].join(',');
const uri =
  `mongodb://${url.username}:${url.password}@${hosts}${url.pathname}` +
  '?ssl=true&replicaSet=atlas-hbcqnn-shard-0&authSource=admin';

mongoose.connect(uri).then(async () => {
  const hash = await bcrypt.hash(NEW_PASSWORD, 12);
  const res = await User.updateOne(
    { _id: INSPECTOR_ID },
    { $set: { email: NEW_EMAIL, password: hash } }
  );
  console.log('matched:', res.matchedCount, 'modified:', res.modifiedCount);
  const u = await User.findById(INSPECTOR_ID).select('name email role status');
  console.log(u);
  process.exit(0);
}).catch((e) => { console.error(e.message); process.exit(1); });
