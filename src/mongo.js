const mongoose = require('mongoose');

// Hardcoded fallback (Atlas cluster0.fxax9eo) used when no URI is provided.
const FALLBACK_MONGODB_URL =
  'mongodb+srv://db:9QRIeDdIyJ8jV94F@cluster0.fxax9eo.mongodb.net/olx-auction';
const FALLBACK_MONGODB_URL_DIRECT =
  'mongodb://db:9QRIeDdIyJ8jV94F@ac-ttlenmk-shard-00-00.fxax9eo.mongodb.net:27017,' +
  'ac-ttlenmk-shard-00-01.fxax9eo.mongodb.net:27017,' +
  'ac-ttlenmk-shard-00-02.fxax9eo.mongodb.net:27017/olx-auction' +
  '?tls=true&authSource=admin&replicaSet=atlas-pdn6vb-shard-0';

function cleanUri(uri) {
  return (uri || '').trim().replace(/^["']+|["']+$/g, '');
}

async function connectMongo(uri) {
  uri = cleanUri(uri) || FALLBACK_MONGODB_URL_DIRECT;
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) {
    throw new Error(
      `Invalid MongoDB URI (got: ${uri.slice(0, 30)}…). ` +
        'Check MONGODB_URL for stray quotes or text.'
    );
  }
  return mongoose.connect(uri);
}

module.exports = {
  connectMongo,
  FALLBACK_MONGODB_URL,
  FALLBACK_MONGODB_URL_DIRECT,
};
