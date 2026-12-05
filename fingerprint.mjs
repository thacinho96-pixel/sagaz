// Stronger, multi-feature perceptual fingerprint + fused similarity. No external keys.
// Combines dHash + aHash + pHash(DCT) + grayscale histogram, with contrast/brightness normalization.
// Used when both sides have a full fingerprint; otherwise matcher falls back to canonical dHash hamming.
import sharp from 'sharp';
import { hashToHex, hexToHash, hamming64 } from './hashutil.mjs';

function dhash9x8(g) { let h = 0n; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) h = (h << 1n) | (g[y * 9 + x] < g[y * 9 + x + 1] ? 1n : 0n); return hashToHex(h); }
function ahash8(g) { let sum = 0; for (let i = 0; i < 64; i++) sum += g[i]; const avg = sum / 64; let h = 0n; for (let i = 0; i < 64; i++) h = (h << 1n) | (g[i] >= avg ? 1n : 0n); return hashToHex(h); }

function phashDct(g32) {
  const N = 32; const dct = [];
  for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) {
    let s = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      s += g32[y * N + x] * Math.cos((2 * x + 1) * u * Math.PI / (2 * N)) * Math.cos((2 * y + 1) * v * Math.PI / (2 * N));
    }
    dct.push(s);
  }
  const coeffs = dct.slice(1); // drop DC
  const sorted = [...coeffs].sort((a, b) => a - b); const med = sorted[Math.floor(sorted.length / 2)];
  let h = 0n; for (const c of coeffs) h = (h << 1n) | (c > med ? 1n : 0n);
  return hashToHex(h);
}

function histIntersect(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += Math.min(a[i], b[i] ?? 0); return s; }
function hammingHex(a, b) { return hamming64(hexToHash(a || '0'), hexToHash(b || '0')); }

async function grayHistogram(buf, angle) {
  const { data } = await sharp(buf, { failOn: 'none' }).rotate(angle).grayscale().normalize().resize(64, 64, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  const hist = new Array(16).fill(0); for (const v of data) hist[v >> 4]++;
  const total = data.length || 1; return hist.map(c => c / total);
}

export async function fingerprintFromImage(buffer, angle = 0) {
  const pipe = sharp(buffer, { failOn: 'none' }).rotate(angle).grayscale().normalize();
  const [d9, a8, p32, hist] = await Promise.all([
    pipe.clone().resize(9, 8, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer(),
    pipe.clone().resize(8, 8, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer(),
    pipe.clone().resize(32, 32, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer(),
    grayHistogram(buffer, angle),
  ]);
  return { dhash: dhash9x8(d9), ahash: ahash8(a8), phash: phashDct(p32), hist };
}

/** Fused similarity 0..1. Weights favor structural hashes, histogram for robustness.
 *  Never worse than dHash-only: returns max(dHash-only, weighted fusion). dHash is already brightness-invariant. */
export function fusedScore(a, b) {
  if (!a || !b) return 0;
  const dD = 1 - hammingHex(a.dhash, b.dhash) / 64;
  const dA = 1 - hammingHex(a.ahash, b.ahash) / 64;
  const dP = 1 - hammingHex(a.phash, b.phash) / 64;
  const dH = histIntersect(a.hist ?? [], b.hist ?? []);
  const weighted = 0.35 * dD + 0.25 * dA + 0.25 * dP + 0.15 * dH;
  return Math.max(dD, weighted);
}

export function matchRatingFromScore(score) { return Math.max(0, Math.min(100, Math.round(100 * score))); }

/** Convenience: dHash-only similarity 0..1 for comparison. */
export function dhashOnlyScore(a, b) { return 1 - hammingHex(a.dhash, b.dhash) / 64; }
