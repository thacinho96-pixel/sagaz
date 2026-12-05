# FindThisBase — Clan Clone (ad-free, no paywall, self-hosted)

A private, **no-ads / no-paywall / no-tracking** clone of [findthisbase.com](https://findthisbase.com)
(Clash of Clans screenshot → matching **3-star YouTube videos** / **baselinks**), for your clan.
**Node ≥22 + 1 dependency (`sharp`, image decode); storage is Node built-in `node:sqlite`.** Not affiliated with Supercell or findthisbase. See `RESEARCH.md`
for the full reverse-engineering report and honesty notes.

## Run

```bash
cd findthisbase-clone
npm start            # http://localhost:3000   (PORT env to change)
```

Open `http://localhost:3000`, hit **📤 Upload Image(s)**, pick a Clash of Clans screenshot.

- **🎬 3-star video** / **🏰 Baselink** toggle
- results: match rating, date, extraInfo, rotation, providedBy, **🔍 Inspect**, **🔗 Link**, **📤 Share/Copy**
- **no ads, no login required, no tokens to buy** — `hadToken=true`, `hiddenResults=0`, `tokenCost=0`
- **🛡️ Clan library**: add your known bases (screenshot + YouTube URL + baselink + channel + TH + info) so they
  become findable by screenshot. SQLite at `data/findthisbase.db`.

## Test

```bash
npm test             # smoke + real-image e2e + baselink; no external keys
npm run test:ingest  # local-video ingestion e2e (needs ffmpeg; no key); uses `yt-dlp` only for YouTube
npm run test:all     # everything
npm run bench        # matching accuracy benchmark (fused vs dHash-only on synthetic perturbations)
```

## API (original-compatible shape + clan extras)

Base `/api`.

| Method | Path | Notes |
|---|---|---|
| POST | `/Scan/scan` · `/Scan/scan-for-user` | multipart `image` + optional `phash,phash90,phash180,phash270` (`th`); `{errorCode,results,resultsRotated,hiddenResults,hadToken,tokenCost}` |
| POST | `/Baselink/scan` · `/Baselink/scan-for-user` | same; `baselinkUrl,providedBy,providedByUrl` |
| POST | `/Youtube/screenshot-search` | **search YouTube videos by uploaded screenshot** (own ingested index + optional Google Vision) |
| POST | `/Youtube/search` | `q` → YouTube Data API v3 (needs `YOUTUBE_API_KEY`) |
| POST/GET/DELETE | `/Clan/add` · `/Clan/bases` · `/Clan/:id` | clan library |
| POST | `/Auth/register` · `/Auth/login` · `/Auth/logout` · `/Auth/refresh` · `/Auth/verify` · `/Auth/reset` · `/Auth/changepassword` | simple optional auth (Bearer) |
| POST | `/Auth/login/google` · `/Auth/login/discord` | `501` unless you add provider keys |
| GET/DELETE | `/User` | `email,tokens,tokensExpired,validUntil,isLoggedIn,isLoaded,clanMode,ads:false` |
| POST | `/Payments/link` | **disabled** in clan mode |
| GET | `/Servers/id?serverId=` | clan noop (Discord bot not included) |

### Result shapes
video: `{baseImage,dateTimeAdded,matchRating,url,usedArmyImage,rotationAngle,extraInfo,providedBy,providedByUrl}`
baselink: `{baseImage,dateTimeAdded,matchRating,baselinkUrl,providedBy,providedByUrl,rotationAngle,extraInfo}`

## Matching (honest)
- **canonical dHash(64-bit)** computed **server-side** from `image` via `sharp` (one source of truth across uploads,
  clan bases, ingested frames); a client may instead send `phash,phash90,phash180,phash270`. **Image-only matching
  works** like the original. Hamming similarity; `matchRating=round(100*(1-dist/64))`;
  threshold `FTB_MATCH_THRESHOLD` (default 55); rotation tested 0/90/180/270 → `results` + `resultsRotated`.
- **Stronger "fused" matching when available** (`fingerprint.mjs`): **dHash + aHash + pHash(DCT) + grayscale
  histogram**, `.normalize()`, `lanczos3`; `fusedScore = max(dHash-only, weighted)` (never worse); stored per
  base (`fingerprint`); **fallback = canonical dHash**. `npm run bench` measures on synthetic perturbations
  (synthetic, **not** findthisbase's proprietary accuracy).
- **Not** identical to findthisbase, which uses **Roboflow object detection + proprietary layout fingerprinting +
  a proprietary YouTube-derived database** (server-side, not public). Optional hooks:
  - `ROBOFLOW_API_KEY` → object detection; original model **Roboflow CC BY 4.0** `find-this-base/clash-of-clans-vop4y`
    (wired `roboflowDetect`/`hasBaseObjects`; `FTB_ROBOFLOW_MODEL`, default `clash-of-clans-vop4y/4`; not part of
    the verified path; unverified without key).
  - `GOOGLE_CLOUD_VISION_API_KEY` → Web Detection reverse image search, filter `youtube.com`.
- **YouTube screenshot search** needs YOUR ingested index. See below.

## Ingest videos (your requirement)
`ffmpeg` + `yt-dlp` are required; **both installed here via `winget`** (`winget install Gyan.FFmpeg`,
`winget install yt-dlp.yt-dlp`; **restart the shell** so PATH refreshes).

```bash
# LOCAL FILE — NO key, NO yt-dlp. **VERIFIED** (test/ingest-e2e.mjs)
npm run ingest-youtube -- --file ./my3star.mp4 --providedBy "my clan" --title "TH19 base" --th 19 --kind video
npm run ingest-youtube -- --file ./x.mp4 --kind baselink --baselink "https://link.clashofclans.com/en?action=OpenLayout&id=..."

# YOUTUBE — needs YOUTUBE_API_KEY + network; NOT verified here (no key). Structure complete.
npm run ingest-youtube -- --video https://www.youtube.com/watch?v=VIDEOID --frames 8
npm run ingest-youtube -- "Clash of Clans TH19 3 star" --max 5 --frames 6          # search mode
```
Extracts frames → canonical dHash → stores `url=...&t=SEC`, `providedBy`, `providedByUrl`, `title`, `th`,
timestamp; **auto-extracts `baselinkUrl`** from the video description (`baselink.mjs`, `action=OpenLayout`) and/or
`--baselink`; adds a `baselink`-kind row when a baselink is found. 
**Respect YouTube ToS, `robots.txt`, per-video license, and findthisbase's own ToS; do NOT scrape findthisbase's
live API; findthisbase's DB is proprietary; Clash of Clans is Supercell IP.**

## Env
`PORT` · `FTB_DATA_DIR` · `FTB_CLAN_MODE`(default true) · `FTB_MATCH_THRESHOLD` · `FTB_MAX_RESULTS` ·
`YOUTUBE_API_KEY` · `GOOGLE_CLOUD_VISION_API_KEY` · `ROBOFLOW_API_KEY` · `FTB_ROBOFLOW_MODEL` · `FTB_ROBOFLOW_FILTER`(default on; `false` to disable pre-filter).
No secrets are
hardcoded; none copied from findthisbase.

## Verified vs not
**Verified here**: Angular/API reverse-engineering; `/Scan`,`/Baselink` contract; `hiddenResults/hadToken/
tokenCost`; Scantokens; auth names; `/Payments/link`; `/Servers/id`; upload rules; rotation; clan DB; no ads;
`npm test` + `npm run test:ingest` pass; server serves UI + API; **local-video ingestion verified** (match≥98);
**image-only matching verified**; **rotation verified**; **baselink extraction verified**; `ffmpeg`+`yt-dlp`
installed. **Not verified**: findthisbase exact matching accuracy; **YouTube live ingestion (no `YOUTUBE_API_KEY`)**;
Google Vision; Roboflow; OAuth; payments; Discord bot; `process*` routes;
original ad partners; exact original legal text; original `shareText` punctuation. **Not copied**: proprietary
backend, proprietary DB, secrets, branding, verbatim code, Supercell assets. See `RESEARCH.md`.
