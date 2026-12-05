// Smoke test: verifies the verifiable core WITHOUT external keys/tools.
//  - API-compatible shape (errorCode, results, resultsRotated, hiddenResults, hadToken, tokenCost)
//  - screenshot matching by perceptual hash, rotation merge (resultsRotated), matchRating
//  - baselink vs video kinds, clan DB add, payments-disabled, user, token fields
import { spawn } from 'node:child_process';
import assert from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 31337;
const BASE = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(join(tmpdir(), 'ftb-test-'));

const child = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: String(PORT), FTB_DATA_DIR: dataDir }, stdio: 'ignore' });

async function waitUp(){ for (let i=0;i<50;i++){ try { const r=await fetch(BASE+'/api/User'); if(r.ok) return; } catch {} await new Promise(r=>setTimeout(r,100)); } throw new Error('server did not start'); }

function fd(obj){ const f=new FormData(); for(const [k,v] of Object.entries(obj)) f.set(k,String(v)); return f; }

try {
  await waitUp();
  const HASH = '0123456789abcdef';

  // add a clan video base + a clan baselink base
  let r = await fetch(BASE+'/api/Clan/add', { method:'POST', body: fd({ kind:'video', phash:HASH, title:'TH19 meta', url:'https://www.youtube.com/watch?v=abc&t=12s', providedBy:'TestChannel', providedByUrl:'https://www.youtube.com/@test', extraInfo:'army X', th:'19' }) });
  assert.equal(r.status, 200); assert.equal((await r.json()).ok, true);

  r = await fetch(BASE+'/api/Clan/add', { method:'POST', body: fd({ kind:'baselink', phash:HASH, baselinkUrl:'https://link.clashofclans.com/en?action=OpenLayout&id=TEST', providedBy:'clan', th:'19' }) });
  assert.equal(r.status, 200);

  // list clan bases
  r = await fetch(BASE+'/api/Clan/bases'); const list = await r.json();
  assert.equal(list.count, 2);

  // SCAN (video): upright match + rotated match; verify shape + matchRating
  r = await fetch(BASE+'/api/Scan/scan', { method:'POST', body: fd({ phash:HASH, phash90:HASH, phash180:HASH, phash270:HASH }) });
  assert.equal(r.status, 200);
  const scan = await r.json();
  assert.ok(Array.isArray(scan.results) && Array.isArray(scan.resultsRotated));
  assert.ok(scan.results.some(x => x.matchRating === 100), 'expected 100% match');
  assert.ok('errorCode' in scan && 'hiddenResults' in scan && 'hadToken' in scan && 'tokenCost' in scan);
  assert.equal(scan.hadToken, true); assert.equal(scan.hiddenResults, 0); assert.equal(scan.tokenCost, 0);
  assert.ok(scan.results[0].url.includes('youtube')); assert.equal(scan.results[0].providedBy, 'TestChannel');
  assert.ok('rotationAngle' in scan.results[0]);

  // scan-for-user variant
  r = await fetch(BASE+'/api/Scan/scan-for-user', { method:'POST', body: fd({ phash:HASH }) }); assert.equal(r.status, 200);

  // BASELINK
  r = await fetch(BASE+'/api/Baselink/scan', { method:'POST', body: fd({ phash:HASH }) });
  const bl = await r.json();
  assert.ok(bl.results.some(x => x.baselinkUrl && x.baselinkUrl.includes('OpenLayout')), 'baselink result');
  assert.ok(bl.results[0].baselinkUrl.startsWith('https://link.clashofclans.com'));
  assert.ok('providedBy' in bl.results[0] && 'providedByUrl' in bl.results[0]);

  // Payments disabled in clan mode
  r = await fetch(BASE+'/api/Payments/link', { method:'POST', body: fd({ serverId:'x', tokens:40 }) });
  const pay = await r.json(); assert.equal(pay.disabled, true); assert.equal(pay.url, null);

  // User + Servers
  r = await fetch(BASE+'/api/User'); const u = await r.json(); assert.equal(u.isLoaded, true); assert.ok(u.tokens > 0);
  r = await fetch(BASE+'/api/Servers/id?serverId=123'); const srv = await r.json(); assert.equal(srv.serverId, '123');

  // Auth register + login + token
  r = await fetch(BASE+'/api/Auth/register', { method:'POST', body: fd({ email:'a@b.c', password:'secret' }) });
  const reg = await r.json(); assert.ok(reg.token); assert.equal(reg.user.isLoggedIn, true);
  r = await fetch(BASE+'/api/User', { headers: { authorization: 'Bearer ' + reg.token } }); const me = await r.json(); assert.equal(me.email, 'a@b.c');

  // YouTube screenshot-search endpoint exists
  r = await fetch(BASE+'/api/Youtube/screenshot-search', { method:'POST', body: fd({ phash:HASH }) });
  const yt = await r.json(); assert.equal(yt.errorCode, 0); assert.ok(Array.isArray(yt.results));

  console.log('SMOKE TEST PASSED');
} finally {
  child.kill();
}
