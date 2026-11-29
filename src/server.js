require('dotenv').config();
const dns = require('dns');

// Local dev only: some ISPs/routers fail Atlas DNS lookups.
// Vercel (api/index.js) intentionally has no DNS overrides.
try {
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
} catch (e) {
  console.warn('Could not set custom DNS servers:', e.message);
}

const { connectMongo } = require('./mongo');
const app = require('./app');
const config = require('./config');

const PORT = config.PORT;

console.log('Connecting to MongoDB...');
connectMongo(process.env.MONGODB_URL || process.env.MONGODB_URL_DIRECT)
  .then(() => {
    console.log('MongoDB connected successfully');
    app.listen(PORT, () =>
      console.log(`Server running on port ${PORT}`)
    );
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
    // Still start server so health checks and informative errors work
    app.listen(PORT, () =>
      console.log(`Server running on port ${PORT} (MongoDB connection failed)`)
    );
  });
