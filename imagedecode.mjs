// Server-side image decoding + CANONICAL dHash(64). One source of truth for matching.
// Fixes: (a) image-only uploads now match server-side like the original; (b) consistent hashing
// across browser uploads, clan bases, and YouTube-ingested frames.
import sharp from 'sharp';
import { hashToHex } from './hashutil.mjs';

export const CANONICAL_ANGLES = [0, 90, 180, 270];

/** dHash over a canonical 9x8 grayscale buffer (72 bytes). */
export function dhash9x8(g) {
  let h = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      h = (h << 1n) | (g[y * 9 + x] < g[y * 9 + x + 1] ? 1n : 0n);
    }
  }
  return hashToHex(h);
}

/** Canonical 16-hex dHash(64) for an image buffer, rotated `angle` degrees. Auto-orients EXIF at angle 0. */
export async function phashFromImage(buffer, angle = 0) {
  let pipe = sharp(buffer, { failOn: 'none' });
  // sharp.rotate(0) strips EXIF orientation; explicit angles rotate
  pipe = pipe.rotate(angle).grayscale().resize(9, 8, { fit: 'fill', kernel: 'lanczos3' }).raw();
  const { data } = await pipe.toBuffer({ resolveWithObject: true });
  return dhash9x8(data);
}

/** All four rotations: [{angle:0,hex,fp},{angle:90,...},...]. `fp` = full fused fingerprint. */
export async function phashesFromImage(buffer) {
  const { fingerprintFromImage } = await import('./fingerprint.mjs');
  const out = [];
  for (const angle of CANONICAL_ANGLES) {
    const hex = await phashFromImage(buffer, angle);
    let fp = null; try { fp = await fingerprintFromImage(buffer, angle); } catch {}
    out.push({ angle, hex, fp });
  }
  return out;
}

/** Validate image decodability; returns {width,height,format} or null. */
export async function imageInfo(buffer) {
  try { const m = await sharp(buffer).metadata(); return { width: m.width, height: m.height, format: m.format }; }
  catch { return null; }
}
