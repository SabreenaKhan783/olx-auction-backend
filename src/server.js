require('dotenv').config();
const mongoose = require('mongoose');
const app = require('./app');
const config = require('./config');

const PORT = config.PORT;

console.log('Connecting to MongoDB...');
mongoose
  .connect(process.env.MONGODB_URL)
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
