// FindThisBase clan clone frontend. No ads, no analytics, no paywall, no login required.
const MAX_WIDTH = 1280;                 // original: resizeWidth 1280
const MAX_UPLOADS_AT_ONCE = 10;         // original limit
const MAX_SESSION_SEARCHES = 20;        // original: maxUploads 20
const MAX_RESULTS_OPEN = 50;            // original message: 50 results at same time
const TARGET_KB = 300;                  // original: compressAccurately size 300 (KB)
const THUMB_W = 640, THUMB_H = 360;     // original thumbnail 640x360 ~100KB
const ALLOWED = ['png','jpg','jpeg','jfif','pjp','pjpeg','webp'];

const $ = (s) => document.querySelector(s);
const fileInput = $('#fileInput');
$('#uploadBtn').onclick = () => fileInput.click();
const dropZone = document.querySelector('.upload');
if (dropZone) {
  ['dragenter','dragover'].forEach(ev => dropZone.addEventListener(ev, e => { e.preventDefault(); dropZone.classList.add('dragover'); }));
  ['dragleave','drop'].forEach(ev => dropZone.addEventListener(ev, e => { e.preventDefault(); dropZone.classList.remove('dragover'); }));
  dropZone.addEventListener('drop', e => { const files = [...(e.dataTransfer?.files||[])]; if (files.length) handleFiles(files); });
}
$('#modeToggle').checked = localStorage.getItem('forBaselink') === '1';
$('#modeToggle').onchange = () => localStorage.setItem('forBaselink', $('#modeToggle').checked ? '1' : '0');

let scanRequests = [];
let sessionSearches = 0;
let maxId = 1;

// ---------- image utilities (browser canvas; no server-side image lib needed) ----------
function loadImage(fileOrBlob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(fileOrBlob);
  });
}

function drawToCanvas(img, maxWidth, squareTo, angle = 0) {
  const rotated = angle === 90 || angle === 270;
  let w = img.naturalWidth, h = img.naturalHeight;
  const scale = maxWidth ? Math.min(1, maxWidth / Math.max(w, h)) : 1;
  w = Math.round(w * scale); h = Math.round(h * scale);
  const cw = rotated ? h : w, ch = rotated ? w : h;
  const c = document.createElement('canvas');
  let outW = cw, outH = ch;
  if (squareTo) { outW = squareTo.w; outH = squareTo.h; }
  c.width = outW; c.height = outH;
  const ctx = c.getContext('2d');
  ctx.save();
  if (squareTo) { ctx.translate(outW/2, outH/2); ctx.rotate(angle*Math.PI/180); ctx.drawImage(img, -w/2, -h/2, w, h); }
  else { ctx.translate(outW/2, outH/2); ctx.rotate(angle*Math.PI/180); ctx.drawImage(img, -w/2, -h/2, w, h); }
  ctx.restore();
  return c;
}

// perceptual dHash (64-bit) matching server hashutil.mjs
function dhashFromCanvas(canvas) {
  const W = 9, H = 8;
  const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
  const ctx = tmp.getContext('2d'); ctx.drawImage(canvas, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const gray = new Array(W*H);
  for (let i = 0; i < W*H; i++) gray[i] = Math.round(0.299*d[i*4] + 0.587*d[i*4+1] + 0.114*d[i*4+2]);
  let hash = 0n;
  for (let y = 0; y < H; y++) for (let x = 0; x < W-1; x++) hash = (hash<<1n) | (gray[y*W+x] < gray[y*W+x+1] ? 1n : 0n);
  return hash.toString(16).padStart(16, '0');
}

function canvasToBlob(canvas, type, quality) { return new Promise(res => canvas.toBlob(res, type, quality)); }

async function compressToJpeg(file, maxWidth, targetKB, squareTo = null) {
  const img = await loadImage(file);
  const canvas = drawToCanvas(img, maxWidth, squareTo, 0);
  let q = 0.92, blob = await canvasToBlob(canvas, 'image/jpeg', q);
  // iterate quality down to approach target size (like imageConversion.compressAccurately)
  while (blob && blob.size > targetKB*1024 && q > 0.3) { q -= 0.07; blob = await canvasToBlob(canvas, 'image/jpeg', q); }
  return blob;
}

async function computePhashes(file) {
  const img = await loadImage(file);
  const angles = [0, 90, 180, 270];
  const out = [];
  for (const angle of angles) {
    const canvas = drawToCanvas(img, MAX_WIDTH, null, angle);
    out.push({ angle, hex: dhashFromCanvas(canvas) });
  }
  return out; // [{angle:0,...},{angle:90,...},{angle:180,...},{angle:270,...}]
}

// ---------- upload flow (mirrors original onUpload + 1.5s sequential queue) ----------
async function handleFiles(selectedFiles) {
  const notice = $('#notice'); notice.hidden = true;
  const files = [...(selectedFiles || [])];
  if (files.length > MAX_UPLOADS_AT_ONCE) { showNotice(`🛑 Máximo de 10 imagens por vez.`); fileInput.value=''; return; }
  const forBaselink = $('#modeToggle').checked;

  for (const file of files) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!ALLOWED.includes(ext)) { showNotice(`🛑 Arquivo ${file.name} não enviado. Só .png, .jpg/.jpeg, .webp.`); continue; }
    if (sessionSearches >= MAX_SESSION_SEARCHES) { showNotice(`🛑 Máximo de ${MAX_SESSION_SEARCHES} buscas. Recarregue a página.`); break; }
    if (scanRequests.length >= MAX_RESULTS_OPEN) { showNotice(`🛑 Você tem 50 resultados abertos. Feche alguns ou recarregue.`); break; }

    // original: full image ~1280px JPEG 300KB + 640x360 thumbnail; only `image` is sent
    const full = await compressToJpeg(file, MAX_WIDTH, TARGET_KB);
    const name = file.name.replace(/\.[^.]+$/, '');
    const image = new File([full], name + '.jpeg', { type: 'image/jpeg' });
    const previewThumb = URL.createObjectURL(await compressToJpeg(image, null, 100, { w: THUMB_W, h: THUMB_H }));
    const phashes = await computePhashes(image);

    const scan = { id: maxId++, title: name, previewThumb, originalImg: previewThumb, phashes, forBaselink, status: 'searching', result: null };
    scanRequests = [scan, ...scanRequests];
    render();
    sessionSearches++;

    try {
      const fd = new FormData();
      fd.append('image', image);
      fd.append('phash', phashes.find(p=>p.angle===0).hex);
      fd.append('phash90', phashes.find(p=>p.angle===90).hex);
      fd.append('phash180', phashes.find(p=>p.angle===180).hex);
      fd.append('phash270', phashes.find(p=>p.angle===270).hex);
      const endpoint = forBaselink ? '/api/Baselink/scan' : '/api/Scan/scan';
      const res = await fetch(endpoint, { method: 'POST', body: fd });
      if (!res.ok) throw new Error('scan failed ' + res.status);
      scan.result = await res.json();
      scan.status = 'done';
    } catch (err) {
      scan.status = 'failed'; scan.error = String(err);
    }
    render(); saveResults();
  }
  fileInput.value = '';
}
fileInput.onchange = async (e) => { await handleFiles([...(e.target.files||[])]); fileInput.value=''; };

function showNotice(msg){ const n=$('#notice'); n.hidden=false; n.textContent=msg; }

// ---------- result model (mirrors original shareText / shareAllText) ----------
function fmtDate(d){ if(!d) return ''; const dt=new Date(d); return isNaN(dt) ? '' : dt.toISOString().slice(0,10); }
function shareText(r, baselink){
  let t = `Match Rating: ${r.matchRating}%${r.extraInfo ? ' - ' + r.extraInfo : ''}\nDate: ${fmtDate(r.dateTimeAdded)}`;
  if (r.rotationAngle > 0) t += `\nRotation: ${r.rotationAngle}°`;
  t += baselink ? `\nBaselink: ${r.baselinkUrl ?? ''}` : `\nVideo: ${r.url ?? ''}`;
  return t;
}
function shareAllText(r, baselink){
  return `${r.matchRating}% - ${r.extraInfo ? r.extraInfo + ' - ' : ''} ${fmtDate(r.dateTimeAdded)} ${r.rotationAngle>0 ? ' - ' + r.rotationAngle + '°' : ''}\n${baselink ? (r.baselinkUrl ?? '') : (r.url ?? '')}`;
}
function ratingClass(n){ return n>=75 ? 'ok' : n>=55 ? 'mid' : 'bad'; }

// ---------- rendering ----------
function render(){
  const root = $('#results'); root.innerHTML='';
  for (const scan of scanRequests){
    const card = document.createElement('div'); card.className='scan';
    const imgsrc = scan.result?.results?.[0]?.baseImage || scan.previewThumb;
        let inner = `<div class="row scan-head"><strong>${escapeHtml(scan.title)}</strong><button class="btn-ghost" data-del="${scan.id}" aria-label="Remover">Remover</button></div>`;
    if (scan.status === 'searching') inner += `<p class="muted searching">Buscando correspondencias...</p>`;
    else if (scan.status === 'failed') inner += `<p class="bad">Falhou: ${escapeHtml(scan.error||'')}</p>`;
    else {
      const results = [...(scan.result?.results||[]), ...(scan.result?.resultsRotated||[])];
      inner += `<img class="scan-preview" src="${imgsrc}" alt="Base enviada" loading="lazy" />`;
      if (!results.length) inner += `<p class="muted">Nenhuma base correspondente ainda. Adicione a biblioteca do cla ou ingira videos do YouTube.</p>`;
      else inner += `<div class="matches">${results.map((r,i)=>resultCard(scan, r, scan.forBaselink, i)).join('')}</div>`;
      if (scan.result?.hiddenResults) inner += `<p class="muted">${scan.result.hiddenResults} resultados ocultos (no clone sem paywall aparecem; original exigiria credito).</p>`;
      if (results.length) inner += `<div class="scan-actions"><button class="btn-secondary" data-shareall="${scan.id}">Compartilhar todos</button></div>`;
    }
    card.innerHTML = inner; root.appendChild(card);
  }
  root.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{ scanRequests=scanRequests.filter(s=>s.id!=b.dataset.del); render(); saveResults(); });
  root.querySelectorAll('[data-shareall]').forEach(b=>b.onclick=()=>shareAll(b.dataset.shareall));
  root.querySelectorAll('[data-inspect]').forEach(b=>b.onclick=()=>inspect(b.dataset.inspect, b.dataset.baseto, b.dataset.basefrom));
  root.querySelectorAll('[data-link]').forEach(b=>b.onclick=()=>window.open(b.dataset.link, '_blank'));
  root.querySelectorAll('[data-share]').forEach(b=>b.onclick=()=>shareOne(b.dataset.share));
}

function resultCard(scan, r, baselink, i){
  const baseTo = r.baseImage || '';
  const id = `${scan.id}:${i}`;
  const link = baselink ? (r.baselinkUrl||'') : (r.url||'');
  const rating = Number(r.matchRating || 0);
  return `<article class="match-card">
    <div class="match-top">
      <span class="rating ${ratingClass(rating)}">${rating}%</span>
      <span class="muted">${fmtDate(r.dateTimeAdded)}</span>
      ${r.rotationAngle>0 ? `<span class="tag">Rotacao ${r.rotationAngle}°</span>` : ''}
    </div>
    ${r.extraInfo ? `<p class="muted match-info">${escapeHtml(r.extraInfo)}</p>` : ''}
    ${r.providedBy ? `<p class="muted match-info">Por <a href="${escapeAttr(r.providedByUrl||'#')}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.providedBy)}</a></p>` : ''}
    <div class="match-actions">
      <button class="btn-secondary" data-inspect="${id}" data-baseto="${escapeAttr(baseTo)}" data-basefrom="${escapeAttr(scan.originalImg||'')}">Inspecionar</button>
      <button class="btn-secondary" data-link="${escapeAttr(link)}" ${link ? '' : 'disabled'}>Abrir link</button>
      <button class="btn-secondary" data-share="${id}">Compartilhar</button>
    </div>
  </article>`;
}

// keep last rendered results for share lookups
function allResults(scan){ return [...(scan.result?.results||[]), ...(scan.result?.resultsRotated||[])]; }

async function shareOne(key){
  const [sid, idx] = key.split(':'); const scan = scanRequests.find(s=>s.id==sid); if(!scan) return;
  const r = allResults(scan)[+idx]; if(!r) return;
  const text = shareText(r, scan.forBaselink);
  if (navigator.share) { try { await navigator.share({ title:'FindThisBase base result', text }); return; } catch {} }
  await navigator.clipboard.writeText(text);
  showNotice('Resultado copiado para a area de transferencia.');
}
async function shareAll(sid){
  const scan = scanRequests.find(s=>s.id==sid); if(!scan) return;
  let t=''; for(const r of allResults(scan)) t += shareAllText(r, scan.forBaselink) + '\n';
  await navigator.clipboard.writeText(t);
  showNotice('Resultados copiados para a area de transferencia.');
}

// ---------- inspect (compare your uploaded base vs found base) ----------
let inspectShowOriginal = false; let inspectData = { baseTo:'', baseFrom:'' };
function inspect(key, baseTo, baseFrom){
  inspectData = { baseTo, baseFrom }; inspectShowOriginal=false;
  $('#inspectImg').src = baseTo || baseFrom || '';
  $('#toggleOriginal').textContent = 'Show original';
  $('#inspect').hidden=false; document.body.style.overflow='hidden';
}
$('#closeInspect').onclick=()=>{ $('#inspect').hidden=true; document.body.style.overflow=''; };
$('#inspect').onclick=(e)=>{ if(e.target.id==='inspect'){ $('#inspect').hidden=true; document.body.style.overflow=''; } };
$('#toggleOriginal').onclick=()=>{ inspectShowOriginal=!inspectShowOriginal; $('#inspectImg').src = inspectShowOriginal ? inspectData.baseFrom : inspectData.baseTo; $('#toggleOriginal').textContent = inspectShowOriginal ? 'Show found base' : 'Show original'; };

// ---------- saved results (original saves 15 in localStorage for logged-in users; clan mode keeps last 15) ----------
function saveResults(){
  const t = scanRequests.filter(s=>s.result).slice(0,15).map(s=>({ id:s.id, title:s.title, previewThumb:s.previewThumb, originalImg:s.originalImg, status:s.status, result:s.result, forBaselink:s.forBaselink }));
  try { localStorage.setItem('savedResults', JSON.stringify(t)); } catch {}
}

// ---------- clan library ----------
const addForm = $('#addForm');
addForm.onsubmit = async (e)=>{
  e.preventDefault();
  const fd = new FormData(addForm);
  fd.set('kind', $('#addKind').value);
  const imgFile = $('#addImage').files[0];
  // compute phash for the image in the browser, no server image lib needed
  if (imgFile){
    const img = await loadImage(imgFile);
    const canvas = drawToCanvas(img, MAX_WIDTH, null, 0);
    fd.set('phash', dhashFromCanvas(canvas));
    // replace raw image with a compressed jpeg
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.9);
    fd.set('image', new File([blob], 'base.jpeg', { type:'image/jpeg' }));
  }
  const res = await fetch('/api/Clan/add', { method:'POST', body:fd });
  if (res.ok){ addForm.reset(); refreshClan(); }
};
$('#refreshClan').onclick = refreshClan;
async function refreshClan(){
  const res = await fetch('/api/Clan/bases'); const data = await res.json();
  // war bases: manual uploads (no sourceVideoId) first; hide bulk-ingested frames from this view
  const bases = (data.bases||[]).filter(b=>!b.sourceVideoId).slice(0, 100);
  $('#clanList').innerHTML = bases.map(b=>{
    const link = b.url || b.baselinkUrl || '';
    const img = b.baseImage || '';
    return `<article class="war-card" data-war="${b.id}">
      <button class="war-card-hit" data-open-war="${b.id}" aria-label="Abrir ${escapeAttr(b.title||'base')}">
        ${img ? `<img class="war-thumb" src="${escapeAttr(img)}" alt="${escapeAttr(b.title||'Base')}" loading="lazy" />` : '<div class="war-thumb war-thumb-empty">Sem print</div>'}
        <div class="war-card-body">
          <strong class="war-title">${escapeHtml(b.title||('Base #'+b.id))}</strong>
          <span class="muted war-meta">${escapeHtml(b.extraInfo||'')} ${link ? '• link pronto' : '• sem link'}</span>
        </div>
      </button>
      <div class="war-actions">
        ${link ? `<a class="btn-secondary war-link" href="${escapeAttr(link)}" target="_blank" rel="noopener noreferrer">Abrir ataque</a>` : ''}
        ${b.baselinkUrl && b.baselinkUrl!==link ? `<a class="btn-secondary war-link" href="${escapeAttr(b.baselinkUrl)}" target="_blank" rel="noopener noreferrer">Baselink</a>` : ''}
        <button class="btn-ghost war-del" data-id="${b.id}" type="button">Remover</button>
      </div>
    </article>`;
  }).join('') || '<p class="muted">Nenhuma base da guerra ainda. Adicione a primeira.</p>';
  $('#clanList').querySelectorAll('a[data-id]').forEach(a=>a.onclick=async(e)=>{ e.preventDefault(); await fetch('/api/Clan/'+a.dataset.id, {method:'DELETE'}); refreshClan(); });
}

function escapeHtml(s){ return String(s??'').replace(/[&<>]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])); }
function escapeAttr(s){ return String(s??'').replace(/["'&<>]/g, c=>({'"':'&quot;',"'":'&#39;','&':'&amp;','<':'&lt;','>':'&gt;'}[c])); }

refreshClan();
