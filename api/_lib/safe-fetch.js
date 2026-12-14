// Downloads a calendar file from a link someone pasted, safely: public https
// addresses only (never this server's own network), a size cap, a time limit
// and at most a few redirects. The address is checked at connection time, so a
// name that later points somewhere private can't slip through.

const https = require('https');
const dns = require('dns');
const net = require('net');

const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 9000;
const MAX_REDIRECTS = 4;

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff');
}

function safeLookup(host, opts, cb) {
  dns.lookup(host, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    const ok = (addrs || []).filter(a => !isPrivateIp(a.address));
    if (!ok.length || ok.length !== addrs.length) return cb(Object.assign(new Error('blocked address'), { code: 'BLOCKED' }));
    if (opts && opts.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, 'https://');
  let u;
  try { u = new URL(s); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  if (u.port && u.port !== '443') return null;
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, ''))) return null; // names only
  return u;
}

function fetchCalendarText(input, redirects = 0) {
  const u = typeof input === 'string' ? normalizeUrl(input) : input;
  if (!u) return Promise.reject(Object.assign(new Error('bad link'), { code: 'BAD_URL' }));
  return new Promise((resolve, reject) => {
    const req = https.get(u, { lookup: safeLookup, timeout: TIMEOUT_MS, headers: { 'User-Agent': 'Progrex-Calendar/1.0', Accept: 'text/calendar, */*' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirects >= MAX_REDIRECTS) return reject(Object.assign(new Error('too many redirects'), { code: 'FETCH' }));
        const next = normalizeUrl(new URL(res.headers.location, u).toString());
        return next ? fetchCalendarText(next, redirects + 1).then(resolve, reject) : reject(Object.assign(new Error('bad redirect'), { code: 'BAD_URL' }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(Object.assign(new Error('status ' + res.statusCode), { code: 'STATUS', status: res.statusCode })); }
      let size = 0; const chunks = [];
      res.on('data', c => { size += c.length; if (size > MAX_BYTES) { req.destroy(); reject(Object.assign(new Error('too big'), { code: 'TOO_BIG' })); } else chunks.push(c); });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'FETCH' })));
    req.on('error', e => reject(e.code === 'BLOCKED' ? Object.assign(e, { code: 'BAD_URL' }) : Object.assign(e, { code: e.code === 'BAD_URL' ? 'BAD_URL' : 'FETCH' })));
  });
}

module.exports = { fetchCalendarText, normalizeUrl, isPrivateIp };
