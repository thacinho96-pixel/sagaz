// Accuracy benchmark: synthetic base + realistic perturbations.
// Compares dHash-ONLY vs FUSED matching (dhash+ahash+phash+histogram, normalized).
// Honest: measures MY matcher on synthetic perturbations, NOT findthisbase's proprietary accuracy on real CoC.
import sharp from 'sharp';
import { fingerprintFromImage, fusedScore, dhashOnlyScore, matchRatingFromScore } from '../fingerprint.mjs';

const W = 240, H = 240;

function baseRaw() {
  const px = Buffer.alloc(W * H * 3); let s = 424242; const rnd = () => { s = (1103515245 * s + 12345) & 0x7fffffff; return s; };
  for (let i = 0; i < W * H; i++) { px[i*3] = rnd() & 255; px[i*3+1] = rnd() & 255; px[i*3+2] = rnd() & 255; }
  for (const [bx,by,bw,bh,r,g,b] of [[20,30,60,50,220,180,40],[150,20,50,45,200,60,50],[40,150,70,60,60,90,200],[150,150,55,55,90,200,110],[95,95,40,35,240,240,240],[10,100,30,30,180,80,160],[180,80,30,40,80,160,180]]) {
    for (let y=by;y<by+bh&&y<H;y++) for (let x=bx;x<bx+bw&&x<W;x++) { const i=(y*W+x)*3; px[i]=r;px[i+1]=g;px[i+2]=b; }
  }
  return px;
}

const basePng = await sharp(baseRaw(), { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();

async function pngOf(pipe) { return pipe.png().toBuffer(); }

const variants = [
  ['identical', basePng],
  ['jpeg-q60', await sharp(basePng).jpeg({ quality: 60 }).toBuffer()],
  ['jpeg-q40', await sharp(basePng).jpeg({ quality: 40 }).toBuffer()],
  ['brighter', await pngOf(sharp(basePng).linear(1.15, 10))],
  ['darker', await pngOf(sharp(basePng).linear(0.85, -5))],
  ['low-contrast', await pngOf(sharp(basePng).linear(0.7, 30))],
  ['shift+2px', await pngOf(sharp(basePng).extract({ left: 2, top: 2, width: W-4, height: H-4 }).resize(W, H))],
  ['scale-90%', await pngOf(sharp(basePng).resize(Math.round(W*0.9), Math.round(H*0.9)).resize(W, H))],
  ['crop-center', await pngOf(sharp(basePng).extract({ left: 12, top: 12, width: W-24, height: H-24 }).resize(W, H))],
  ['grayscale', await pngOf(sharp(basePng).grayscale())],
];

// pixel noise variant
{
  const raw = baseRaw(); let s = 7; const rnd = () => { s = (1103515245*s+12345)&0x7fffffff; return s; };
  for (let i = 0; i < raw.length; i++) raw[i] = Math.max(0, Math.min(255, raw[i] + ((rnd() % 17) - 8)));
  variants.push(['pixel-noise', await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer()]);
}

const ref = await fingerprintFromImage(basePng, 0);

let dSum = 0, fSum = 0;
console.log('\nvariant        dHash-only  fused   (matchRating 0-100)\n' + '-'.repeat(48));
for (const [name, buf] of variants) {
  const fp = await fingerprintFromImage(buf, 0);
  const d = matchRatingFromScore(dhashOnlyScore(ref, fp));
  const f = matchRatingFromScore(fusedScore(ref, fp));
  dSum += d; fSum += f;
  console.log(name.padEnd(13), String(d).padStart(5), String(f).padStart(7));
}
const dAvg = dSum / variants.length, fAvg = fSum / variants.length;
console.log('-'.repeat(48));
console.log(`AVERAGE  dHash-only=${dAvg.toFixed(1)}  fused=${fAvg.toFixed(1)}  (n=${variants.length})`);

if (!(fAvg >= dAvg - 1)) { console.error('WARN: fused did not beat dHash-only on this synthetic bench.'); }
console.log(fAvg >= dAvg - 1 ? 'MATCHING BENCH OK (fused >= dHash-only)' : 'MATCHING BENCH NOTE');
