// Verifies the LOCAL-FILE ingestion pipeline end-to-end WITHOUT any external keys:
//   sharp image -> ffmpeg test video -> ingest-youtube.mjs --file -> server scan -> match.
// Requires `ffmpeg` on PATH (or a standard winget location). `yt-dlp` NOT needed for --file mode.
import { spawnSync, spawn } from 'node:child_process';
import assert from 'node:assert';
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import sharp from 'sharp';

function findOnPath(cmd){
  const r = spawnSync(process.platform==='win32' ? 'where' : 'which', [cmd], { encoding:'utf8' });
  if (r.status===0 && r.stdout.trim()) return r.stdout.trim().split(/\r?\n/)[0];
  // winget locations
  const roots = [process.env.LOCALAPPDATA, process.env.USERPROFILE].filter(Boolean);
  const pkgs = ['C:\\Users\\Thacio\\AppData\\Local\\Microsoft\\WinGet\\Packages'];
  const dirs = [
    ...roots.map(r=>join(r,'Microsoft','WinGet','Packages')),
    ...pkgs, 'C:\\Users\\Thacio\\AppData\\Local\\Microsoft\\WinGet\\Links',
  ];
  for (const d of dirs){
    try { for (const sub of readdirSync(d)){ const bin = join(d, sub); const exe1=join(bin,cmd+'.exe'); if(existsSync(exe1)) return exe1; const exe2=join(bin,'bin',cmd+'.exe'); if(existsSync(exe2)) return exe2; // ffmpeg-9.1-full_build
      try { for (const s2 of readdirSync(bin)){ const exe3=join(bin,s2,'bin',cmd+'.exe'); if(existsSync(exe3)) return exe3; } } catch {}
    } } catch {}
  }
  return null;
}

// asymmetric pattern (same idea as e2e)
function makePattern(w=240,h=240){
  const px=Buffer.alloc(w*h*3); let s=99991; const rnd=()=>{ s=(1103515245*s+12345)&0x7fffffff; return s; };
  for(let i=0;i<w*h;i++){ px[i*3]=rnd()&255; px[i*3+1]=rnd()&255; px[i*3+2]=rnd()&255; }
  for(const [bx,by,bw,bh,r,g,b] of [[20,30,60,50,220,180,40],[150,20,50,45,200,60,50],[40,150,70,60,60,90,200],[150,150,55,55,90,200,110],[95,95,40,35,240,240,240]]){
    for(let y=by;y<by+bh&&y<h;y++) for(let x=bx;x<bx+bw&&x<w;x++){ const i=(y*w+x)*3; px[i]=r;px[i+1]=g;px[i+2]=b; }
  }
  return px;
}

const FF = findOnPath('ffmpeg');
if (!FF) { console.error('SKIP: ffmpeg not found'); process.exit(0); }
const ffDir = dirname(FF);
const origPath = process.env.Path ?? process.env.PATH ?? '';
const PATH = [ffDir, origPath].join(delimiter);
const CHILD_ENV = { PATH, Path: PATH };

const tmp = mkdtempSync(join(tmpdir(), 'ftb-ing-'));
const dataDir = join(tmp, 'data');
const framePng = join(tmp, 'frame.png');
const video = join(tmp, 'test.mp4');
const shot = join(tmp, 'shot.png');

// 1) distinctive frame
await sharp(makePattern(240,240), { raw:{ width:240, height:240, channels:3 } }).png().toFile(framePng);
// 2) short video from it
let r = spawnSync(FF, ['-y','-loop','1','-i',framePng,'-t','3','-pix_fmt','yuv420p',video], { stdio:'ignore' });
assert.equal(r.status, 0, 'ffmpeg make video');
// 3) screenshot from the video
r = spawnSync(FF, ['-y','-i',video,'-frames:v','1',shot], { stdio:'ignore' });
assert.equal(r.status, 0, 'ffmpeg extract shot');

// 4) run local-file ingestion (no keys, no yt-dlp)
const PORT = 31339; const BASE = `http://localhost:${PORT}`;
r = spawnSync(process.execPath, ['ingest-youtube.mjs','--file',video,'--kind','video','--providedBy','test','--title','test base','--th','19','--frames','6'], { cwd: join(process.cwd()), env: { ...process.env, ...CHILD_ENV, FTB_DATA_DIR: dataDir }, encoding:'utf8' });
process.stdout.write(r.stdout||''); process.stderr.write(r.stderr||'');
assert.equal(r.status, 0, 'ingest exit 0');

// 5) start server on same data dir + scan with the screenshot only
const child = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, ...CHILD_ENV, PORT:String(PORT), FTB_DATA_DIR: dataDir }, stdio:'ignore' });
async function waitUp(){ for(let i=0;i<50;i++){ try{ const q=await fetch(BASE+'/api/User'); if(q.ok) return; }catch{} await new Promise(r=>setTimeout(r,100)); } throw new Error('no start'); }
try {
  await waitUp();
  const shotBuf = await sharp(shot).toBuffer();
  const fd = new FormData(); fd.set('image', new Blob([shotBuf], { type:'image/png' }), 'shot.png');
  const res = await fetch(BASE+'/api/Scan/scan', { method:'POST', body: fd });
  const json = await res.json();
  const combined = [...json.results, ...json.resultsRotated];
  assert.ok(combined.length >= 1, 'ingested frame matched screenshot');
  const best = Math.max(...combined.map(x=>x.matchRating));
  assert.ok(best >= 85, 'high match on ingested video frame, got '+best);
  // confirm rows were inserted
  const clan = await (await fetch(BASE+'/api/Clan/bases?kind=video')).json();
  assert.ok(clan.count >= 1, 'rows inserted');
  console.log('INGEST E2E PASSED', { frames: clan.count, bestMatch: best, kind: clan.bases[0].kind, providedBy: clan.bases[0].providedBy, th: clan.bases[0].th });
} finally { child.kill(); }
