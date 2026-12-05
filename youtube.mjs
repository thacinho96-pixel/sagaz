// "Search YouTube videos by the uploaded screenshot to find the correct base."
//
// Two complementary mechanisms (both PLUGGABLE; NOT verified without keys/tools in this environment):
//
// 1) Own ingested index (reliable): ingest-youtube.mjs downloads Clash of Clans 3-star videos,
//    extracts frames, computes dHash, stores rows in `bases` (kind='video', sourceVideoId, timestampSec,
//    url=https://www.youtube.com/watch?v=<id>&t=<sec>, providedBy=channel). Screenshot matching then
//    finds the video + exact timestamp via matcher.matchBases. This mirrors findthisbase's own pipeline.
//
// 2) Google Cloud Vision Web Detection fallback (requires GOOGLE_CLOUD_VISION_API_KEY):
//    reverse-image-search the screenshot across the web and keep youtube.com results.
//    There is no official YouTube reverse-image API.
//
// NOTE (honesty): findthisbase's own video database is proprietary and is NOT scraped here.

export async function visionFindYouTube(imageBuffer, { mimeType = 'image/jpeg' } = {}) {
  const key = process.env.GOOGLE_CLOUD_VISION_API_KEY;
  if (!key) return { ok: false, reason: 'GOOGLE_CLOUD_VISION_API_KEY not set', results: [] };

  const body = {
    requests: [{
      image: { content: imageBuffer.toString('base64') },
      features: [{ type: 'WEB_DETECTION', maxResults: 20 }],
    }],
  };

  const res = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${key}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) return { ok: false, reason: `vision ${res.status}`, results: [] };

  const json = await res.json();
  const web = json?.responses?.[0]?.webDetection ?? {};
  const pages = [...(web.pagesWithMatchingImages ?? []), ...(web.fullMatchingImages ?? []), ...(web.partialMatchingImages ?? [])];
  const seen = new Set();
  const results = [];
  for (const p of pages) {
    const url = p.url ?? p.pageUrl;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    if (/youtube\.com|youtu\.be/.test(url)) results.push({ url, source: 'google-vision-web-detection' });
  }
  // best-guess labels as extra hints
  const labels = (web.bestGuessLabels ?? []).map(l => l.label).filter(Boolean);
  return { ok: true, results, labels };
}

// YouTube Data API v3 search (finds candidate 3-star videos; frame matching happens via own index).
export async function youtubeSearch(query, { maxResults = 10 } = {}) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return { ok: false, reason: 'YOUTUBE_API_KEY not set', results: [] };
  const u = new URL('https://www.googleapis.com/youtube/v3/search');
  u.searchParams.set('part', 'snippet');
  u.searchParams.set('type', 'video');
  u.searchParams.set('maxResults', String(maxResults));
  u.searchParams.set('q', query);
  u.searchParams.set('key', key);
  const res = await fetch(u);
  if (!res.ok) return { ok: false, reason: `youtube ${res.status}`, results: [] };
  const json = await res.json();
  return {
    ok: true,
    results: (json.items ?? []).map(it => ({
      videoId: it.id?.videoId,
      title: it.snippet?.title,
      channelTitle: it.snippet?.channelTitle,
      channelId: it.snippet?.channelId,
      publishedAt: it.snippet?.publishedAt,
      url: `https://www.youtube.com/watch?v=${it.id?.videoId}`,
    })),
  };
}
