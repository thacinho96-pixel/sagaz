// End-to-end with a REAL image (no synthetic hash strings):
//  - generate a distinctive PNG
//  - add it to the clan DB with ONLY `image` (server computes canonical phash via sharp)
//  - scan with ONLY `image` (server-side matching like the original)
//  - scan with a ROTATED copy -> expect resultsRotated
import { spawn } from 'node:child_process';
import assert from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

const PORT = 31338; const BASE = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), 'ftb-e2e-'));
const child = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: String(PORT), FTB_DATA_DIR: dataDir }, stdio: 'ignore' });

async function waitUp(){ for(let i=0;i<50;i++){ try{ const r=await fetch(BASE+'/api/User'); if(r.ok) return; }catch{} await new Promise(r=>setTimeout(r,100)); } throw new Error('no start'); }

// deterministic ASYMMETRIC distinctive pattern (no rotational symmetry)
function makePattern(w=240, h=240){
  const px = Buffer.alloc(w*h*3);
  let s = 123456789;
  const rnd = () => { s = (1103515245*s + 12345) & 0x7fffffff; return s; };
  for(let i=0;i<w*h;i++){ px[i*3]=rnd()&255; px[i*3+1]=rnd()&255; px[i*3+2]=rnd()&255; }
  // a few asymmetric solid blobs (stand-ins for buildings), placed off-center
  for(const [bx,by,bw,bh,r,g,b] of [[20,30,60,50,220,180,40],[150,20,50,45,200,60,50],[40,150,70,60,60,90,200],[150,150,55,55,90,200,110],[95,95,40,35,240,240,240]]){
    for(let y=by;y<by+bh && y<h;y++) for(let x=bx;x<bx+bw && x<w;x++){ const i=(y*w+x)*3; px[i]=r; px[i+1]=g; px[i+2]=b; }
  }
  return px;
}

try {
  await waitUp();
  const w=240,h=240;
  const png = await sharp(makePattern(w,h), { raw: { width:w, height:h, channels:3 } }).png().toBuffer();
  const rotated = await sharp(png).rotate(90).png().toBuffer();

  // add clan base with ONLY image
  let r = await fetch(BASE+'/api/Clan/add', { method:'POST', body: (()=>{ const f=new FormData(); f.set('kind','video'); f.set('title','test base'); f.set('image', new Blob([png],{type:'image/png'}), 'base.png'); return f; })() });
  assert.equal(r.status,200, 'clan add');

  const stored = await (await fetch(BASE+'/api/Clan/bases')).json();
  assert.ok(stored.bases[0].phash, 'server computed phash from image');
  assert.match(stored.bases[0].phash, /^[0-9a-f]{16}$/);

  // scan with ONLY image (no phash fields)
  r = await fetch(BASE+'/api/Scan/scan', { method:'POST', body: (()=>{ const f=new FormData(); f.set('image', new Blob([png],{type:'image/png'}), 'q.png'); return f; })() });
  const scan = await r.json();
  const upright = [...scan.results, ...scan.resultsRotated];
  assert.ok(upright.length>=1, 'image-only scan matched'); 
  assert.ok(upright[0].matchRating >= 99, 'identical image ~100%, got '+upright[0].matchRating);

  // scan ROTATED image only
  r = await fetch(BASE+'/api/Scan/scan', { method:'POST', body: (()=>{ const f=new FormData(); f.set('image', new Blob([rotated],{type:'image/png'}), 'q.png'); return f; })() });
  const scanR = await r.json();
  const combinedR = [...scanR.results, ...scanR.resultsRotated];
  assert.ok(combinedR.length>=1, 'rotated image-only scan matched');
  const bestRot = Math.max(...combinedR.map(x => x.matchRating));
  assert.ok(bestRot >= 90, 'rotated ~high match, got '+bestRot);
  // rotation is reported in resultsRotated
  assert.ok(scanR.resultsRotated.length>=1 || combinedR.some(x => x.rotationAngle>0), 'rotation reported');

  console.log('E2E IMAGE TEST PASSED', { upright: upright[0].matchRating, rotated: combinedR[0].matchRating, resultsRotated: scanR.resultsRotated.length });
} finally { child.kill(); }
