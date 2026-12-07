// FindThisBase clan-mode clone. Node built-ins only. No ads. No paywall. No tracking.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname, extname, normalize, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { db } from './db.mjs';
import { matchBases } from './matcher.mjs';
import { phashesFromImage, phashFromImage } from './imagedecode.mjs';
import { fingerprintFromImage } from './fingerprint.mjs';
import { roboflowDetect, cropToBoxes } from './roboflow.mjs';
import { visionFindYouTube, youtubeSearch } from './youtube.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(__dirname, 'public');
const DATA = process.env.FTB_DATA_DIR || join(__dirname, 'data');
const IMAGES = join(DATA, 'images');
const UPLOADS = join(DATA, 'uploads');
const PORT = Number(process.env.PORT || 3000);
const CLAN_MODE = process.env.FTB_CLAN_MODE !== 'false'; // default: clan mode (no paywall)
const ADS = false; // never. (original serves ads; clan clone does not)

await mkdir(IMAGES, { recursive: true });
await mkdir(UPLOADS, { recursive: true });

// ---------- helpers ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8'
};
function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  res.end(data);
}
function json(res, status, obj) { send(res, status, JSON.stringify(obj), { 'content-type': 'application/json; charset=utf-8' }); }

async function readBody(req) { const chunks = []; for await (const c of req) chunks.push(c); return Buffer.concat(chunks); }

async function parseForm(req) {
  const body = await readBody(req);
  const ct = req.headers['content-type'] || '';
  if (ct.includes('multipart/form-data') || ct.includes('application/x-www-form-urlencoded')) {
    const r = new Request('http://localhost/', { method: 'POST', headers: { 'content-type': ct }, body });
    return r.formData();
  }
  // JSON body -> wrap in a shallow FormData
  const fd = new FormData();
  try { const j = JSON.parse(body.toString('utf8') || '{}'); for (const [k, v] of Object.entries(j)) fd.set(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch {}
  return fd;
}

function f(form, name) { const v = form.get(name); return v == null ? null : (typeof v === 'string' ? v : null); }

function collectPhashes(form) {
  const out = [];
  const direct = [
    { angle: 0, hex: f(form, 'phash') ?? f(form, 'phash0') ?? f(form, 'phashUpright') },
    { angle: 90, hex: f(form, 'phash90') ?? f(form, 'phashRotated90') },
    { angle: 180, hex: f(form, 'phash180') ?? f(form, 'phashRotated180') },
    { angle: 270, hex: f(form, 'phash270') ?? f(form, 'phashRotated270') },
  ];
  for (const d of direct) if (d.hex) out.push(d);
  const pj = f(form, 'phashes');
  if (pj) { try { const arr = JSON.parse(pj); for (const v of arr) if (v && v.hex) out.push({ angle: v.angle ?? 0, hex: v.hex }); } catch {} }
  return out;
}

// ---------- auth ----------
function hashPassword(password, salt) { return scryptSync(password, salt, 64).toString('hex'); }
function makeToken() { return randomBytes(32).toString('hex'); }
function userFromReq(req) {
  const auth = req.headers['authorization'] || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return null;
  const s = db.prepare('SELECT userId FROM sessions WHERE token = ?').get(token);
  if (!s) return null;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(s.userId) ?? null;
}
function publicUser(u) {
  if (!u) {
    // clan guest: full access, no paywall
    return { email: null, tokens: 999999, tokensExpired: false, validUntil: null, isLoggedIn: false, isLoaded: true, clanMode: CLAN_MODE, ads: ADS };
  }
  return { email: u.email, tokens: u.tokens ?? 999999, tokensExpired: !!u.tokensExpired, validUntil: u.validUntil ?? null, isLoggedIn: true, isLoaded: true, clanMode: CLAN_MODE, ads: ADS };
}

// ---------- static ----------
function staticHeaders(filePath) {
  const ext = extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const isHtml = ext === '.html';
  const isAsset = ['.css', '.js', '.mjs', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.webmanifest'].includes(ext);
  return {
    'content-type': type,
    'cache-control': isHtml ? 'no-cache' : (isAsset ? 'public, max-age=3600, stale-while-revalidate=86400' : 'public, max-age=300'),
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    ...(isHtml ? { 'content-security-policy': "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; script-src 'self'; connect-src 'self' https:; frame-src https://www.youtube.com https://www.youtube-nocookie.com; object-src 'none'; base-uri 'self'; form-action 'self'" } : {})
  };
}

async function serveStatic(res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  // Google Search Console HTML file verification: /googleXXXX.html
  if (/^\/google[a-z0-9]+\.html$/i.test(rel)) {
    const name = basename(rel);
    return send(res, 200, `google-site-verification: ${name}`, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const safe = normalize(rel).replace(/^([/\\])+/, '');
  const filePath = join(PUBLIC, safe);
  if (!filePath.startsWith(PUBLIC)) return send(res, 403, 'forbidden', { 'content-type': 'text/plain' });
  try {
    let data = await readFile(filePath);
    const isHtml = extname(filePath).toLowerCase() === '.html';
    if (isHtml) {
      const gsv = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();
      if (gsv) data = Buffer.from(data.toString('utf8').replace('</head>', `  <meta name="google-site-verification" content="${gsv.replace(/[^a-zA-Z0-9_-]/g,'')}" />\n</head>`));
    }
    return send(res, 200, data, staticHeaders(filePath));
  } catch {
    // SPA fallback
    try {
      const htmlPath = join(PUBLIC, 'index.html');
      let data = await readFile(htmlPath);
      const gsv = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();
      if (gsv) data = Buffer.from(data.toString('utf8').replace('</head>', `  <meta name="google-site-verification" content="${gsv.replace(/[^a-zA-Z0-9_-]/g,'')}" />\n</head>`));
      return send(res, 200, data, staticHeaders(htmlPath));
    }
    catch { return send(res, 404, 'not found', { 'content-type': 'text/plain' }); }
  }
}

// ---------- routes ----------
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const path = url.pathname;
    const method = req.method || 'GET';

    // CORS for clan devices
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'authorization, content-type');
    res.setHeader('access-control-allow-methods', 'GET, POST, DELETE, OPTIONS');
    if (method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    // ---- serve stored images ----
    if (path.startsWith('/images/')) {
      const name = basename(decodeURIComponent(path.slice('/images/'.length)));
      try { const data = await readFile(join(IMAGES, name)); return send(res, 200, data, { 'content-type': MIME[extname(name).toLowerCase()] || 'application/octet-stream', 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' }); }
      catch { return send(res, 404, 'not found', { 'content-type': 'text/plain' }); }
    }
    if (path.startsWith('/uploads/')) {
      const name = basename(decodeURIComponent(path.slice('/uploads/'.length)));
      try { const data = await readFile(join(UPLOADS, name)); return send(res, 200, data, { 'content-type': MIME[extname(name).toLowerCase()] || 'application/octet-stream', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' }); }
      catch { return send(res, 404, 'not found', { 'content-type': 'text/plain' }); }
    }

    // ---- health ----
    if (path === '/healthz' || path === '/api/health') return json(res, 200, { ok: true, clanMode: CLAN_MODE, ads: ADS });

    // ---- API ----
    if (path.startsWith('/api/')) {
      res.setHeader('x-robots-tag', 'noindex, nofollow');
      const user = userFromReq(req);

      // ---- Scan (3-star video) & Baselink, original-compatible ----
      const scanMatch = /^\/api\/(Scan|Baselink)\/(scan|scan-for-user)$/.exec(path);
      if (method === 'POST' && scanMatch) {
        const kind = scanMatch[1] === 'Baselink' ? 'baselink' : 'video';
        const form = await parseForm(req);
        const thRaw = f(form, 'th'); const th = thRaw ? parseInt(thRaw, 10) : null;

        // read uploaded image once (raw bytes)
        let imageBuf = null; const image = form.get('image');
        if (image && typeof image !== 'string' && typeof image.arrayBuffer === 'function') imageBuf = Buffer.from(await image.arrayBuffer());

        // persist uploaded image (optional) for later inspect; not required for matching
        let uploadedName = null;
        if (imageBuf) {
          uploadedName = `${Date.now()}-${randomBytes(4).toString('hex')}${extname(image.name || '.jpg') || '.jpg'}`;
          await writeFile(join(UPLOADS, uploadedName), imageBuf);
        }

        // CANONICAL matching phash computed server-side from `image`; fall back to client-sent phashes.
        let phashes = [];
        if (imageBuf) { try { phashes = await phashesFromImage(imageBuf); } catch { phashes = []; } }
        if (!phashes.length) phashes = collectPhashes(form);

        // Optional Roboflow (only when ROBOFLOW_API_KEY set; original is object-detection based). Not verified w/o key.
        // pre-filter (FTB_ROBOFLOW_FILTER): no CoC objects -> no match. crop (FTB_ROBOFLOW_CROP): add cropped+normalized variant.
        let roboflowReject = false;
        if (imageBuf && process.env.ROBOFLOW_API_KEY) {
          const det = await roboflowDetect(imageBuf).catch(() => null);
          if (process.env.FTB_ROBOFLOW_FILTER !== 'false') roboflowReject = !!det && (det.buildingCount ?? 0) === 0;
          if (process.env.FTB_ROBOFLOW_CROP === 'true' && det && (det.predictions?.length)) {
            try { const cropped = await cropToBoxes(imageBuf, det); if (cropped) { const pc = await phashesFromImage(cropped); if (pc.length) phashes = [...phashes, ...pc]; } } catch {}
          }
        }

        const result = roboflowReject
          ? { errorCode: 0, results: [], resultsRotated: [], hiddenResults: 0, hadToken: true, tokenCost: 0, filtered: 'no-coc-objects' }
          : matchBases({ kind, phashes, th });

        // YouTube screenshot fallback (pluggable; only when own index has no match & keys present)
        if (kind === 'video' && result.results.length === 0 && result.resultsRotated.length === 0 && imageBuf) {
          const vision = await visionFindYouTube(imageBuf).catch(() => null);
          if (vision?.ok && vision.results.length) result.youTubeFallback = vision.results;
        }

        result.uploadedImageUrl = uploadedName ? `/uploads/${uploadedName}` : null;
        // shape parity with original `ni`: { errorCode, results, resultsRotated, hiddenResults, hadToken, tokenCost }
        return json(res, 200, result);
      }

      // ---- explicit "search YouTube by screenshot" endpoint (user requirement) ----
      if (method === 'POST' && path === '/api/Youtube/screenshot-search') {
        const form = await parseForm(req);
        let imageBuf = null; const image = form.get('image');
        if (image && typeof image !== 'string' && typeof image.arrayBuffer === 'function') imageBuf = Buffer.from(await image.arrayBuffer());
        let phashes = [];
        if (imageBuf) { try { phashes = await phashesFromImage(imageBuf); } catch { phashes = []; } }
        if (!phashes.length) phashes = collectPhashes(form);
        const local = matchBases({ kind: 'video', phashes });
        const vision = imageBuf ? await visionFindYouTube(imageBuf).catch(() => null) : null;
        const combined = [...local.results, ...local.resultsRotated];
        return json(res, 200, {
          errorCode: 0,
          results: combined,
          ownIndexCount: combined.length,
          youTubeFallback: vision?.ok ? vision.results : [],
          visionAvailable: !!process.env.GOOGLE_CLOUD_VISION_API_KEY,
          note: combined.length ? 'matched your ingested YouTube index' : 'no local match; add frames via `npm run ingest-youtube` or set GOOGLE_CLOUD_VISION_API_KEY',
        });
      }

      if (method === 'POST' && path === '/api/Youtube/search') {
        const form = await parseForm(req); const q = f(form, 'q') ?? url.searchParams.get('q') ?? '';
        return json(res, 200, await youtubeSearch(q));
      }

      // ---- clan database management (extra; original relies on its own scraped DB) ----
      if (method === 'POST' && path === '/api/Clan/add') {
        const form = await parseForm(req);
        const kind = (f(form, 'kind') || 'video');
        let phash = f(form, 'phash');
        let fingerprint = null;
        let baseImage = f(form, 'baseImage');
        const image = form.get('image');
        if (image && typeof image !== 'string' && typeof image.arrayBuffer === 'function') {
          const buf = Buffer.from(await image.arrayBuffer());
          const name = `${Date.now()}-${randomBytes(4).toString('hex')}${extname(image.name || '.jpg') || '.jpg'}`;
          await writeFile(join(IMAGES, name), buf);
          baseImage = `/images/${name}`;
          // canonical server-side hash + full fused fingerprint; override any client-sent values
          try { phash = await phashFromImage(buf, 0); } catch { /* keep provided phash if any */ }
          try { fingerprint = JSON.stringify(await fingerprintFromImage(buf, 0)); } catch {}
        }
        const info = db.prepare(`INSERT INTO bases
          (kind, baseImage, phash, dateTimeAdded, matchRating, url, baselinkUrl, providedBy, providedByUrl, usedArmyImage, rotationAngle, extraInfo, th, title, sourceVideoId, timestampSec, fingerprint)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
          kind, baseImage, phash, f(form, 'dateTimeAdded') || new Date().toISOString(), 0,
          f(form, 'url'), f(form, 'baselinkUrl'), f(form, 'providedBy'), f(form, 'providedByUrl'),
          f(form, 'usedArmyImage') === '1' ? 1 : 0, f(form, 'rotationAngle') ? parseInt(f(form, 'rotationAngle'), 10) : 0,
          f(form, 'extraInfo'), f(form, 'th') ? parseInt(f(form, 'th'), 10) : null, f(form, 'title'),
          f(form, 'sourceVideoId'), f(form, 'timestampSec') ? parseFloat(f(form, 'timestampSec')) : null, fingerprint);
        return json(res, 200, { ok: true, id: info.lastInsertRowid });
      }
      if (method === 'GET' && path === '/api/Clan/bases') {
        const kind = url.searchParams.get('kind');
        const rows = kind ? db.prepare('SELECT * FROM bases WHERE kind = ? ORDER BY id DESC').all(kind) : db.prepare('SELECT * FROM bases ORDER BY id DESC').all();
        return json(res, 200, { count: rows.length, bases: rows });
      }
      if (method === 'DELETE' && /^\/api\/Clan\/\d+$/.test(path)) {
        const id = parseInt(path.split('/').pop(), 10);
        db.prepare('DELETE FROM bases WHERE id = ?').run(id);
        return json(res, 200, { ok: true });
      }

      // ---- Auth (original-compatible names; simplified; OAuth needs your own keys) ----
      if (method === 'POST' && path === '/api/Auth/register') {
        const form = await parseForm(req); const email = f(form, 'email'); const password = f(form, 'password') || '';
        if (!email) return json(res, 400, { error: 'email required' });
        const salt = randomBytes(16).toString('hex');
        try { db.prepare('INSERT INTO users (email, passwordHash, salt) VALUES (?,?,?)').run(email, hashPassword(password, salt), salt); }
        catch { return json(res, 409, { error: 'email already registered' }); }
        const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        const token = makeToken(); db.prepare('INSERT INTO sessions (token, userId) VALUES (?,?)').run(token, u.id);
        return json(res, 200, { token, user: publicUser(u) });
      }
      if (method === 'POST' && path === '/api/Auth/login') {
        const form = await parseForm(req); const email = f(form, 'email'); const password = f(form, 'password') || '';
        const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (!u) return json(res, 401, { error: 'invalid credentials' });
        const ok = timingSafeEqual(Buffer.from(u.passwordHash), Buffer.from(hashPassword(password, u.salt)));
        if (!ok) return json(res, 401, { error: 'invalid credentials' });
        const token = makeToken(); db.prepare('INSERT INTO sessions (token, userId) VALUES (?,?)').run(token, u.id);
        return json(res, 200, { token, user: publicUser(u) });
      }
      if (method === 'POST' && path === '/api/Auth/logout') {
        const auth = req.headers['authorization'] || ''; const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
        if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
        return json(res, 200, { ok: true });
      }
      if (method === 'POST' && path === '/api/Auth/refresh') { return json(res, 200, { ok: true }); }
      if (method === 'GET' && path === '/api/Auth/authorize') { return json(res, 200, publicUser(user)); }
      if (method === 'POST' && (path === '/api/Auth/verify' || path === '/api/Auth/reset' || path === '/api/Auth/changepassword')) { return json(res, 200, { ok: true }); }
      if (method === 'POST' && (path === '/api/Auth/login/google' || path === '/api/Auth/login/discord')) {
        return json(res, 501, { error: 'OAuth not configured in clan clone; set your own provider keys', provider: path });
      }

      // ---- User ----
      if (method === 'GET' && path === '/api/User') { return json(res, 200, publicUser(user)); }
      if (method === 'DELETE' && path === '/api/User') {
        if (user) { db.prepare('DELETE FROM sessions WHERE userId = ?').run(user.id); db.prepare('DELETE FROM users WHERE id = ?').run(user.id); }
        return json(res, 200, { ok: true });
      }

      // ---- Payments (disabled in clan mode; original: POST /Payments/link {serverId,tokens} -> payment link) ----
      if (method === 'POST' && path === '/api/Payments/link') {
        return json(res, 200, { ok: false, disabled: true, url: null, reason: 'clan mode: no paywall, no tokens to buy' });
      }

      // ---- Servers (Discord bot in original; clan clone noop) ----
      if (method === 'GET' && path === '/api/Servers/id') {
        const serverId = url.searchParams.get('serverId') ?? '';
        return json(res, 200, { serverId, tokens: 999999, clanMode: CLAN_MODE, discordBot: false });
      }

      return json(res, 404, { error: 'not found', path });
    }

    // ---- frontend ----
    if (method === 'GET') return serveStatic(res, path);
    return send(res, 404, 'not found', { 'content-type': 'text/plain' });
  } catch (err) {
    return json(res, 500, { error: String(err && err.message || err) });
  }
});

server.listen(PORT, () => {
  console.log(`FindThisBase clan clone listening on http://localhost:${PORT}  (clanMode=${CLAN_MODE}, ads=${ADS})`);
});
