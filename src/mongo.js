const dns = require('dns').promises;
const mongoose = require('mongoose');

// Hardcoded fallback (Atlas cluster0.fxax9eo) used when MONGODB_URL is unset.
const FALLBACK_MONGODB_URL =
  'mongodb+srv://db:9QRIeDdIyJ8jV94F@cluster0.fxax9eo.mongodb.net/olx-auction';
const FALLBACK_MONGODB_URL_DIRECT =
  'mongodb://db:9QRIeDdIyJ8jV94F@ac-ttlenmk-shard-00-00.fxax9eo.mongodb.net:27017,' +
  'ac-ttlenmk-shard-00-01.fxax9eo.mongodb.net:27017,' +
  'ac-ttlenmk-shard-00-02.fxax9eo.mongodb.net:27017/olx-auction' +
  '?tls=true&authSource=admin&replicaSet=atlas-pdn6vb-shard-0';

// Build a direct mongodb:// URI from a mongodb+srv:// URI by resolving the
// SRV/TXT records ourselves. Returns null for non-SRV or non-Atlas URIs.
async function toDirectUri(uri) {
  try {
    const u = new URL(uri);
    if (!u.protocol.startsWith('mongodb+srv')) return null;

    const srvName = `_mongodb._tcp.${u.hostname}`;
    const [records, txt] = await Promise.all([
      dns.resolveSrv(srvName),
      dns.resolveTxt(srvName).catch(() => []),
    ]);
    if (!records.length) return null;

    const hosts = records
      .map((r) => `${r.name}:${r.port || 27017}`)
      .join(',');

    const params = new URLSearchParams(u.search);
    if (!params.has('tls') && !params.has('ssl')) params.set('tls', 'true');
    for (const chunks of txt) {
      const s = chunks.join('');
      for (const pair of s.split('&')) {
        const [k, v] = pair.split('=');
        if (k && v && !params.has(k)) params.set(k, v);
      }
    }

    const auth = u.username ? `${u.username}:${u.password}@` : '';
    const db = u.pathname.replace(/^\//, '');
    const qs = params.toString();
    return `mongodb://${auth}${hosts}/${db}${qs ? `?${qs}` : ''}`;
  } catch {
    return null;
  }
}

const isDnsError = (err) =>
  /querySrv|ENOTFOUND|EAI_AGAIN|getaddrinfo|ECONNREFUSED|queryTxt/i.test(
    err.message || ''
  );

// Connect with the SRV URI; on DNS failure retry with a direct mongodb://
// URI (from MONGODB_URL_DIRECT if set, else resolved from SRV/TXT records).
async function connectMongo(uri) {
  uri = (uri || FALLBACK_MONGODB_URL)
    .trim()
    .replace(/^["']+|["']+$/g, '');
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) {
    throw new Error(
      `Invalid MongoDB URI (got: ${uri.slice(0, 30)}…). ` +
        'Check MONGODB_URL for stray quotes or text.'
    );
  }
  try {
    return await mongoose.connect(uri);
  } catch (err) {
    if (!isDnsError(err)) throw err;

    const direct =
      (process.env.MONGODB_URL_DIRECT || '').trim().replace(/^["']+|["']+$/g, '') ||
      (uri === FALLBACK_MONGODB_URL ? FALLBACK_MONGODB_URL_DIRECT : null) ||
      (await toDirectUri(uri));
    if (!direct) throw err;

    console.warn(
      `SRV lookup failed (${err.message}); retrying with direct hosts.`
    );
    return mongoose.connect(direct);
  }
}

module.exports = {
  connectMongo,
  toDirectUri,
  FALLBACK_MONGODB_URL,
  FALLBACK_MONGODB_URL_DIRECT,
};
