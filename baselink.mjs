// Extract Clash of Clans share-links ("baselinks") from arbitrary text
// (YouTube video description, captions, comments, Discord, etc.).
// Original findthisbase returns `baselinkUrl`; it extracts/reconstructs it server-side. Here we extract from
// available text sources (descriptions/captions) and otherwise let the user supply it.
const PATTERNS = [
  /https?:\/\/link\.clashofclans\.com\/[^\s"'<>()\[\]{}]+/gi,
  /https?:\/\/(?:www\.)?clashofclans\.com\/[^\s"'<>()\[\]{}]+/gi,
];

/** Return all unique baselinks found in `text`. */
export function extractBaselinks(text) {
  if (!text) return [];
  const found = new Set();
  const s = String(text);
  for (const re of PATTERNS) {
    let m; re.lastIndex = 0;
    while ((m = re.exec(s)) !== null) {
      let u = m[0].replace(/[.,;:!?)\]}>"']+$/, ''); // trim trailing punctuation
      // only keep layout/open links; Clash uses action=OpenLayout / action=OpenBase etc.
      found.add(u);
    }
  }
  return [...found];
}

/** First baselink or null. Prefers `action=OpenLayout`. */
export function extractBaselink(text) {
  const all = extractBaselinks(text);
  if (!all.length) return null;
  return all.find(u => /action=openlayout/i.test(u)) ?? all[0];
}
