require('dotenv').config();
const mongoose = require('mongoose');
const app = require('../src/app');

// Reuse the MongoDB connection across warm serverless invocations.
const cached = global.mongoose || (global.mongoose = { conn: null, promise: null });

if (!cached.promise) {
  cached.promise = mongoose
    .connect(process.env.MONGODB_URL)
    .then((conn) => {
      cached.conn = conn;
      return conn;
    })
    .catch((err) => {
      cached.promise = null;
      console.error('MongoDB connection error:', err.message);
      throw err;
    });
}

// Mongoose buffers commands until the connection is ready, so exporting the
// app immediately is safe — requests just wait for the first connect.
module.exports = app;
