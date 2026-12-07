// Ingest Clash of Clans 3-star videos (YouTube OR a local video file) into your screenshot->video index.
//
// REQUIREMENTS for frame extraction: `ffmpeg` on PATH. For YouTube downloads: `yt-dlp` on PATH.
//   (On this machine both were installed via `winget install Gyan.FFmpeg` + `winget install yt-dlp.yt-dlp`;
//    restart the shell after install so PATH refreshes.)
//   - YouTube search mode additionally needs YOUTUBE_API_KEY (YouTube Data API v3).  <-- not verified (no key)
//   - LOCAL FILE mode (`--file`) needs NO YouTube key and NO yt-dlp.   <-- VERIFIED (test/ingest-e2e.mjs)
//
// findthisbase original builds a proprietary DB conceptually:
//   find 3-star videos -> extract frames -> object-detect buildings (Roboflow) -> fingerprint layout -> store.
// This clone stores a CANONICAL dHash(64) per frame (via sharp, same as matching) + video id + exact timestamp
// + channel + source + optional baselink (auto-extracted from the video description, or `--baselink`).
//
// Usage:
//   node ingest-youtube.mjs --file ./my3star.mp4 --providedBy "my clan" --title "TH19 base" --th 19
//   node ingest-youtube.mjs --video https://www.youtube.com/watch?v=VIDEOID --frames 8
//   node ingest-youtube.mjs --video VIDEOID --kind baselink --th 19
//   YOUTUBE_API_KEY=... node ingest-youtube.mjs "Clash of Clans TH19 3 star" --max 5 --frames 6
//   node ingest-youtube.mjs --file ./x.mp4 --kind baselink --baselink "https://link.clashofclans.com/en?action=OpenLayout&id=..."
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { db } from './db.mjs';
import { readPgm, dhashFromGray, hashToHex } from './hashutil.mjs';
import { phashFromImage } from './imagedecode.mjs';
import { fingerprintFromImage } from './fingerprint.mjs';
import { youtubeSearch } from './youtube.mjs';
import { extractBaselink } from './baselink.mjs';

function has(cmd, flag = '--version') { const r = spawnSync(cmd, [flag], { stdio: 'ignore' }); return r.status === 0; }
function arg(name, def = null) { const i = process.argv.indexOf('--' + name); return i >= 0 ? (process.argv[i + 1] ?? true) : def; }

const query = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null;
const maxVideos = parseInt(arg('max', '5'), 10);
const framesPerVideo = parseInt(arg('frames', '6'), 10);
const kind = arg('kind', 'video');
const explicitVideo = arg('video', null);
const localFile = arg('file', null);

function videoIdFrom(u) {
  if (!u) return null;
  const s = String(u);
  const m = s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : (/^[A-Za-z0-9_-]{11}$/.test(s) ? s : null);
}

async function main() {
  if (!has('ffmpeg', '-version')) { console.error('ERROR: `ffmpeg` is required on PATH for frame extraction.'); process.exit(1); }

  const imagesDir = join(process.env.FTB_DATA_DIR || 'data', 'images'); mkdirSync(imagesDir, { recursive: true });

  const insert = db.prepare(`INSERT INTO bases
    (kind, baseImage, phash, dateTimeAdded, matchRating, url, baselinkUrl, providedBy, providedByUrl, extraInfo, title, th, sourceVideoId, timestampSec, fingerprint)
    VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  const providedBy = arg('providedBy', null);
  const providedByUrl = arg('providedByUrl', null);
  const titleArg = arg('title', null);
  const thArg = arg('th', null); const th = thArg ? parseInt(thArg, 10) : null;
  const baselinkArg = arg('baselink', null);

  // Build list of video sources. Each: {videoId, localPath, title, channelTitle, channelId, providedBy, providedByUrl, url, sourceVideoId, description}
  let sources = [];

  if (localFile) {
    if (!existsSync(localFile)) { console.error('ERROR: file not found:', localFile); process.exit(1); }
    sources = [{
      videoId: basename(localFile).replace(/\.[^.]+$/, ''),
      localPath: localFile, title: titleArg, channelTitle: providedBy, channelId: null,
      providedBy: providedBy, providedByUrl, url: null, sourceVideoId: null, description: null,
    }];
  } else {
    if (!has('yt-dlp')) { console.error('ERROR: `yt-dlp` is required on PATH for YouTube download. (Local `--file` mode does not need it.)'); process.exit(1); }
    if (explicitVideo) {
      const videoId = videoIdFrom(explicitVideo);
      sources = [{ videoId, localPath: null, title: titleArg, channelTitle: providedBy, channelId: null, providedBy, providedByUrl, url: `https://www.youtube.com/watch?v=${videoId}`, sourceVideoId: videoId, description: null }];
    } else if (query) {
      const s = await youtubeSearch(query, { maxResults: maxVideos });
      if (!s.ok) { console.error('YouTube search failed:', s.reason); process.exit(1); }
      sources = s.results.map(r => ({ videoId: r.videoId, localPath: null, title: r.title, channelTitle: r.channelTitle, channelId: r.channelId, providedBy: r.channelTitle, providedByUrl: r.channelId ? `https://www.youtube.com/channel/${r.channelId}` : null, url: r.url, sourceVideoId: r.videoId, description: null }));
    } else { console.error('Provide --file <video>, --video <id|url>, or a search query.'); process.exit(1); }
  }

  for (const v of sources) {
    if (!v.videoId && !v.localPath) continue;
    const tmp = mkdtempSync(join(tmpdir(), 'ftb-yt-'));
    let videoFile = v.localPath;

    if (!videoFile) {
      videoFile = join(tmp, 'video.%(ext)s');
      const dl = spawnSync('yt-dlp', ['-f', 'b[height<=720]/bv*[height<=720]+ba/b', '-o', videoFile, `https://www.youtube.com/watch?v=${v.videoId}`], { stdio: 'inherit' });
      if (dl.status !== 0) { console.error('download failed', v.videoId); continue; }
      const actual = readdirSync(tmp).find(f => f.startsWith('video.') && !f.endsWith('.pgm') && !f.endsWith('.png'));
      if (!actual) { console.error('downloaded file missing for', v.videoId); continue; }
      videoFile = join(tmp, actual);
      // capture description to auto-extract a baselink
      const d = spawnSync('yt-dlp', ['--skip-download', '--print', 'description', `https://www.youtube.com/watch?v=${v.videoId}`], { encoding: 'utf8' });
      if (d.status === 0) v.description = d.stdout || '';
    }

    // one frame every N seconds; emit PGM (fallback hashing) + PNG (hashing + serving)
    const framesEvery = Math.max(1, Math.floor(60 / framesPerVideo));
    const pgmPattern = join(tmp, 'f-%04d.pgm');
    const pngPattern = join(tmp, 'f-%04d.png');
    spawnSync('ffmpeg', ['-i', videoFile, '-vf', `fps=1/${framesEvery},scale=256:-1,format=gray`, pgmPattern], { stdio: 'ignore' });
    spawnSync('ffmpeg', ['-i', videoFile, '-vf', `fps=1/${framesEvery},scale=640:-1`, pngPattern], { stdio: 'ignore' });

    // baselink: explicit, or auto-extracted from description
    const baselinkUrl = baselinkArg || (v.description ? extractBaselink(v.description) : null) || null;

    const frames = readdirSync(tmp).filter(f => f.endsWith('.png')).sort();
    for (let i = 0; i < frames.length; i++) {
      const pngName = frames[i];
      let hex; let fingerprint = null;
      try {
        const pngBuf = readFileSync(join(tmp, pngName));
        hex = await phashFromImage(pngBuf, 0);
        try { fingerprint = JSON.stringify(await fingerprintFromImage(pngBuf, 0)); } catch {}
      }
      catch { const { width, height, gray } = readPgm(readFileSync(join(tmp, pngName.replace('.png', '.pgm')))); hex = hashToHex(dhashFromGray(gray, width, height)); }
      const timestampSec = i * framesEvery;
      let baseImage = null;
      try { const outName = `${v.videoId}-${String(i).padStart(4, '0')}.png`; copyFileSync(join(tmp, pngName), join(imagesDir, outName)); baseImage = `/images/${outName}`; } catch {}

      const isLocal = !!v.localPath;
      const watchUrl = isLocal ? (v.url ?? null) : `https://www.youtube.com/watch?v=${v.videoId}&t=${timestampSec}s`;
      const rowKind = kind;
      const sourceVideoId = v.sourceVideoId ?? (isLocal ? null : v.videoId);
      insert.run(rowKind, baseImage, hex, new Date().toISOString(), watchUrl, baselinkUrl,
        v.providedBy ?? v.channelTitle ?? null, v.providedByUrl ?? null, v.title ?? null, v.title ?? null, th, sourceVideoId, timestampSec, fingerprint);

      // ALSO index a baselink-kind row when we found a baselink and caller didn't restrict kind
      if (baselinkUrl && kind === 'video') {
        insert.run('baselink', baseImage, hex, new Date().toISOString(), watchUrl, baselinkUrl,
          v.providedBy ?? v.channelTitle ?? null, v.providedByUrl ?? null, v.title ?? null, v.title ?? null, th, sourceVideoId, timestampSec, fingerprint);
      }
    }
    console.log(`ingested ${v.videoId ?? v.localPath} (${frames.length} frames)${baselinkUrl ? ' baselink=' + baselinkUrl : ''}`);
  }
  console.log('done.');
}

main().catch(e => { console.error(e); process.exit(1); });
