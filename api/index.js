require('dotenv').config();
const dns = require('dns');

// Some resolvers fail on MongoDB Atlas SRV lookups; match server.js.
try {
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
} catch (e) {
  console.warn('Could not set custom DNS servers:', e.message);
}

const app = require('../src/app');
const {
  connectMongo,
  FALLBACK_MONGODB_URL,
  FALLBACK_MONGODB_URL_DIRECT,
} = require('../src/mongo');

// Reuse the MongoDB connection across warm serverless invocations.
const cached = global.mongoose || (global.mongoose = { conn: null, promise: null });

// Prefer direct mongodb:// connections on serverless — no SRV DNS lookup.
const mongoUrl =
  process.env.MONGODB_URL_DIRECT ||
  FALLBACK_MONGODB_URL_DIRECT ||
  process.env.MONGODB_URL ||
  FALLBACK_MONGODB_URL;

if (!cached.promise) {
  cached.promise = connectMongo(mongoUrl)
    .then((conn) => {
      cached.conn = conn;
      return conn;
    })
    .catch((err) => {
      cached.promise = null;
      console.error('MongoDB connection error:', err.message, err.code || '');
      // Do not rethrow: an unhandled rejection would crash the function.
      // Mongoose buffers commands, so requests fail with a DB error
      // instead of taking down the whole deployment.
    });
}

module.exports = app;
