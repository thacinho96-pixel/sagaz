// Pure-JS perceptual hashing (dHash, 64-bit). No native image deps.
// The browser computes grayscale pixels via <canvas>; here we only need the array.

export const HASH_BITS = 64;

/** gray: Uint8Array|number[] length w*h (0..255). Returns 64-bit BigInt hash. */
export function dhashFromGray(gray, w, h) {
  const W = 9, H = 8;
  const small = new Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = Math.min(w - 1, Math.floor((x * w) / W));
      const sy = Math.min(h - 1, Math.floor((y * h) / H));
      small[y * W + x] = gray[sy * w + sx] ?? 0;
    }
  }
  let hash = 0n;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W - 1; x++) {
      hash = (hash << 1n) | (small[y * W + x] < small[y * W + x + 1] ? 1n : 0n);
    }
  }
  return hash;
}

export function hamming64(a, b) {
  let x = a ^ b;
  let c = 0;
  while (x) { c += Number(x & 1n); x >>= 1n; }
  return c;
}

export function hashToHex(h) { return h.toString(16).padStart(16, '0'); }
export function hexToHash(hex) { return BigInt('0x' + (hex || '0').padStart(16, '0')); }

/** matchRating 0..100 from hamming distance over 64 bits. */
export function matchRatingFromDistance(dist) {
  return Math.max(0, Math.round(100 * (1 - dist / HASH_BITS)));
}

// ---- Minimal PGM/PPM (P2/P5/P3/P6) reader, used by the offline ingest tool. ----
export function readPgm(buffer) {
  // returns {width,height,gray:Uint8Array}
  const data = buffer;
  let pos = 0;
  const tokens = [];
  while (tokens.length < 4) {
    // skip whitespace and comments
    while (pos < data.length) {
      const ch = data[pos];
      if (ch === 0x23) { while (pos < data.length && data[pos] !== 0x0a) pos++; } // '#'
      else if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) pos++;
      else break;
    }
    let start = pos;
    while (pos < data.length) {
      const ch = data[pos];
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d || ch === 0x23) break;
      pos++;
    }
    tokens.push(data.toString('ascii', start, pos).trim());
    // consume single whitespace after token
    if (pos < data.length && (data[pos] === 0x0a || data[pos] === 0x20 || data[pos] === 0x09 || data[pos] === 0x0d)) {
      if (data[pos] === 0x0d && data[pos + 1] === 0x0a) pos++;
      pos++;
    }
  }
  const magic = tokens[0];
  const width = parseInt(tokens[1], 10);
  const height = parseInt(tokens[2], 10);
  const maxval = parseInt(tokens[3], 10) || 255;
  const gray = new Uint8Array(width * height);
  if (magic === 'P5') {
    for (let i = 0; i < width * height; i++) gray[i] = Math.round(((data[pos + i] ?? 0) / maxval) * 255);
  } else if (magic === 'P2') {
    const rest = data.toString('ascii', pos).trim().split(/\s+/);
    for (let i = 0; i < width * height; i++) gray[i] = Math.round((parseInt(rest[i] ?? '0', 10) / maxval) * 255);
  } else {
    throw new Error('readPgm supports P2/P5 grayscale only; convert color to grayscale first (e.g. with ffmpeg).');
  }
  return { width, height, gray };
}
