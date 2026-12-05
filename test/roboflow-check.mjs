// Verify Roboflow key WITHOUT printing it. Usage: node --env-file=.env test/roboflow-check.mjs [image]
import sharp from 'sharp';
import { readFileSync } from 'node:fs';

const key = process.env.ROBOFLOW_API_KEY || '';
const model = process.env.FTB_ROBOFLOW_MODEL || 'clash-of-clans-vop4y/4';

async function testImage() {
  const p = process.argv[2];
  if (p) { try { return await sharp(readFileSync(p)).png().toBuffer(); } catch {} }
  // synthetic fallback (won't contain CoC objects, but can prove auth works)
  return await sharp({ create: { width: 256, height: 256, channels: 3, background: { r: 40, g: 120, b: 40 } } }).png().toBuffer();
}

const img = await testImage();
const url = `https://detect.roboflow.com/${model}?api_key=${encodeURIComponent(key)}`;

const out = { keySet: !!key, keyLength: key.length, keyPrefixLooksRf: key.startsWith('rf_'), model, publishableNote: key.startsWith('rf_') ? 'rf_ prefix = publishable/inferencejs key, NOT private server key' : null };

try {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: img.toString('base64') });
  out.httpStatus = res.status;
  const bodyText = await res.text();
  out.ok = res.ok;
  if (res.ok) {
    const json = JSON.parse(bodyText);
    out.predictions = (json.predictions ?? []).length;
    out.buildingCount = (json.predictions ?? []).length;
    out.image = json.image ?? null;
  } else {
    // do NOT print anything that could echo the key; surface provider message only
    out.providerMessage = (bodyText || '').slice(0, 200).replace(key, '[REDACTED]');
  }
} catch (e) { out.ok = false; out.error = String(e && e.message || e); }

console.log(JSON.stringify(out, null, 2));
