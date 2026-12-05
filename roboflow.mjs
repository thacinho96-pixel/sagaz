// Roboflow object-detection hook (original findthisbase is "Powered by Roboflow").
// Original model: https://universe.roboflow.com/find-this-base/clash-of-clans-vop4y (CC BY 4.0, 16 classes,
// "CoC-originals-640x640"). NOT verified without ROBOFLOW_API_KEY + network. Without a key this is an honest no-op.
//
// Use to (a) reject screenshots with no Clash of Clans buildings, (b) crop to the base region,
// (c) normalize layout before fingerprinting. NOT required for the verified local dHash matching path.
import sharp from 'sharp';
const DEFAULT_MODEL = 'clash-of-clans-vop4y/4'; // model + version; override with FTB_ROBOFLOW_MODEL

export async function roboflowDetect(imageBuffer, { model, apiKey } = {}) {
  const key = apiKey || process.env.ROBOFLOW_API_KEY;
  if (!key || !imageBuffer) return null; // honest no-op
  const modelId = model || process.env.FTB_ROBOFLOW_MODEL || DEFAULT_MODEL;
  const url = `https://detect.roboflow.com/${modelId}?api_key=${encodeURIComponent(key)}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: imageBuffer.toString('base64'),
    });
    if (!res.ok) return null;
    const json = await res.json();
    // { predictions: [{x,y,width,height,class,confidence,...}], image: {width,height} }
    return {
      ok: true,
      predictions: json.predictions ?? [],
      image: json.image ?? null,
      buildingCount: (json.predictions ?? []).length,
    };
  } catch { return null; }
}

/** True if Roboflow says the image has at least one Clash of Clans object. null if unavailable. */
export async function hasBaseObjects(imageBuffer, opts = {}) {
  const r = await roboflowDetect(imageBuffer, opts);
  if (!r) return null;
  return r.buildingCount > 0;
}

/** Crop image to the union of detected object boxes (+4% pad). Returns PNG buffer or null. */
export async function cropToBoxes(buffer, det) {
  try {
    const meta = await sharp(buffer).metadata();
    const w = det?.image?.width ?? meta.width; const h = det?.image?.height ?? meta.height;
    const boxes = (det?.predictions ?? []).filter(p => p.width > 0 && p.height > 0);
    if (!w || !h || !boxes.length) return null;
    let minX = w, minY = h, maxX = 0, maxY = 0;
    for (const p of boxes) { const x = p.x - p.width / 2, y = p.y - p.height / 2; minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x + p.width); maxY = Math.max(maxY, y + p.height); }
    const pad = 0.04 * Math.max(w, h);
    minX = Math.max(0, Math.floor(minX - pad)); minY = Math.max(0, Math.floor(minY - pad));
    maxX = Math.min(w, Math.ceil(maxX + pad)); maxY = Math.min(h, Math.ceil(maxY + pad));
    const width = maxX - minX, height = maxY - minY;
    if (width < 8 || height < 8) return null;
    return await sharp(buffer).extract({ left: minX, top: minY, width, height }).png().toBuffer();
  } catch { return null; }
}
