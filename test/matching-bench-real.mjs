import sharp from 'sharp';
import { fingerprintFromImage, fusedScore, dhashOnlyScore, matchRatingFromScore } from '../fingerprint.mjs';

const src = process.argv[2] || 'C:/Users/Thacio/AppData/Local/Temp/opencode/coc-base.webp';
const base = await sharp(src).png().toBuffer();
const meta = await sharp(base).metadata();
const W = meta.width, H = meta.height;
async function pngOf(pipe){ return pipe.png().toBuffer(); }

const variants = [
  ['identical', base],
  ['jpeg-q60', await sharp(base).jpeg({ quality: 60 }).toBuffer()],
  ['jpeg-q40', await sharp(base).jpeg({ quality: 40 }).toBuffer()],
  ['brighter', await pngOf(sharp(base).linear(1.15, 10))],
  ['darker', await pngOf(sharp(base).linear(0.85, -5))],
  ['shift+3px', await pngOf(sharp(base).extract({ left:3, top:3, width:W-6, height:H-6 }).resize(W,H))],
  ['scale-90%', await pngOf(sharp(base).resize(Math.round(W*0.9), Math.round(H*0.9)).resize(W,H))],
  ['crop-center', await pngOf(sharp(base).extract({ left:Math.round(W*0.06), top:Math.round(H*0.06), width:Math.round(W*0.88), height:Math.round(H*0.88) }).resize(W,H))],
  ['grayscale', await pngOf(sharp(base).grayscale())],
];

const ref = await fingerprintFromImage(base, 0);
let dSum=0,fSum=0;
console.log('\nREAL CoC image', W+'x'+H, '\nvariant        dHash-only  fused\n' + '-'.repeat(44));
for (const [name, buf] of variants){
  const fp = await fingerprintFromImage(buf, 0);
  const d = matchRatingFromScore(dhashOnlyScore(ref, fp));
  const f = matchRatingFromScore(fusedScore(ref, fp));
  dSum+=d; fSum+=f;
  console.log(name.padEnd(13), String(d).padStart(5), String(f).padStart(7));
}
console.log('-'.repeat(44));
console.log(`AVERAGE dHash-only=${(dSum/variants.length).toFixed(1)} fused=${(fSum/variants.length).toFixed(1)} n=${variants.length}`);
