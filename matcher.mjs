// Matching engine: compare an uploaded screenshot's perceptual hash against stored bases.
// Mirrors findthisbase semantics: results + resultsRotated, matchRating, isRotated -> rotationAngle,
// errorCode, hiddenResults, hadToken, tokenCost. In clan mode nothing is hidden and nothing costs tokens.
import { db } from './db.mjs';
import { hexToHash, hamming64, matchRatingFromDistance } from './hashutil.mjs';
import { fusedScore, matchRatingFromScore } from './fingerprint.mjs';

export const MATCH_THRESHOLD = Number(process.env.FTB_MATCH_THRESHOLD ?? 55);
export const DEFAULT_LIMIT = Number(process.env.FTB_MAX_RESULTS ?? 50);

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }

// --- Original findthisbase model is Roboflow CC BY 4.0; optional hook for object detection. ---
// Requires ROBOFLOW_API_KEY + network. Not part of the verified local matching path.
export { roboflowDetect, hasBaseObjects } from './roboflow.mjs';

function toResult(row, matchRating, rotationAngle, kind) {
  const base = {
    baseImage: row.baseImage ?? null,
    dateTimeAdded: row.dateTimeAdded ?? row.createdAt ?? null,
    matchRating,
    rotationAngle: rotationAngle ?? row.rotationAngle ?? 0,
    extraInfo: row.extraInfo ?? null,
    // clan clone: always expose origin (original video model omits these; UI reads them)
    providedBy: row.providedBy ?? null,
    providedByUrl: row.providedByUrl ?? null,
  };
  if (kind === 'baselink') {
    return { ...base, baselinkUrl: row.baselinkUrl ?? null };
  }
  return { ...base, url: row.url ?? null, usedArmyImage: !!row.usedArmyImage };
}

/**
 * @param kind 'video' | 'baselink'
 * @param phashes array like [{angle:0, hex}, {angle:90, hex}, {angle:180, hex}, {angle:270, hex}]
 */
export function matchBases({ kind, phashes, limit = DEFAULT_LIMIT, th = null }) {
  const variants = (phashes || []).filter(v => v && v.hex).map(v => ({ angle: v.angle ?? 0, hash: hexToHash(v.hex), fp: v.fp ?? null }));
  const upright = variants.find(v => v.angle === 0) ?? variants[0];
  const rotated = variants.filter(v => v !== upright);
  const queryFp = upright?.fp ?? null;

  const where = th != null ? 'WHERE kind = ? AND (th IS NULL OR th = ?)' : 'WHERE kind = ?';
  const params = th != null ? [kind, th] : [kind];
  const rows = db.prepare(`SELECT * FROM bases ${where}`).all(...params);

  const results = [];
  const resultsRotated = [];

  if (upright) {
    for (const row of rows) {
      if (!row.phash) continue;
      const stored = hexToHash(row.phash);

      // upright match: fused multi-feature score when both fingerprints available, else dHash hamming
      const upDist = hamming64(upright.hash, stored);
      const storedFp = row.fingerprint ? safeJson(row.fingerprint) : null;
      const upRating = (queryFp && storedFp)
        ? matchRatingFromScore(fusedScore(queryFp, storedFp))
        : matchRatingFromDistance(upDist);
      if (upRating >= MATCH_THRESHOLD) {
        results.push(toResult(row, upRating, row.rotationAngle ?? 0, kind));
      }

      // user's upload rotated -> match stored base; report best rotation
      let bestRot = null;
      for (const v of rotated) {
        const d = hamming64(v.hash, stored);
        if (!bestRot || d < bestRot.d) bestRot = { v, d };
      }
      if (bestRot) {
        const rating = matchRatingFromDistance(bestRot.d);
        if (rating >= MATCH_THRESHOLD && rating >= upRating) {
          resultsRotated.push(toResult(row, rating, bestRot.v.angle, kind));
        }
      }
    }
  }

  results.sort((a, b) => b.matchRating - a.matchRating);
  resultsRotated.sort((a, b) => b.matchRating - a.matchRating);

  return {
    errorCode: 0,
    results: results.slice(0, limit),
    resultsRotated: resultsRotated.slice(0, limit),
    hiddenResults: 0,   // clan mode: nothing hidden behind paywall (original used this when logged out / out of tokens)
    hadToken: true,     // clan mode: never out of credit
    tokenCost: 0,       // clan mode: scans are free
  };
}
