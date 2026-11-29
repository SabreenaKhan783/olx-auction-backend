/**
 * One-off wrapper: local DNS cannot resolve MongoDB Atlas SRV records, so this
 * builds a direct mongodb:// connection string from MONGODB_URL and runs the
 * December deadline update without printing credentials.
 */
require('dotenv').config();

const url = new URL(process.env.MONGODB_URL);
const hosts = [
  'ac-ub8lfj3-shard-00-00.mzjgafs.mongodb.net:27017',
  'ac-ub8lfj3-shard-00-01.mzjgafs.mongodb.net:27017',
  'ac-ub8lfj3-shard-00-02.mzjgafs.mongodb.net:27017',
].join(',');

process.env.MONGODB_URL_DIRECT =
  `mongodb://${url.username}:${url.password}@${hosts}${url.pathname}` +
  `?ssl=true&replicaSet=atlas-hbcqnn-shard-0&authSource=admin`;

require('./updateDecemberDeadlines.js');
