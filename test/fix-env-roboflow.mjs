// Sanitize ROBOFLOW_API_KEY in .env IN PLACE without printing the key.
// Removes leading '#', whitespace, trailing inline ' #...' comment, surrounding quotes. No output of value.
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';

const p = process.argv[2] || '.env';
if (!existsSync(p)) { console.error('no .env at', p); process.exit(1); }

const original = readFileSync(p, 'utf8');
// backup once
if (!existsSync(p + '.bak')) { try { copyFileSync(p, p + '.bak'); } catch {} }

function cleanValue(v) {
  let s = v.trim();
  if (s.startsWith('#')) s = s.slice(1).trim();          // stray leading '#'
  s = s.split(/\s+#/)[0].trim();                          // trailing inline ' # comment'
  s = s.replace(/^["']|["']$/g, '').trim();               // surrounding quotes
  return s;
}

let found = false;
const out = original.split(/\r?\n/).map(line => {
  const m = line.match(/^(\s*ROBOFLOW_API_KEY\s*=\s*)(.*)$/);
  if (!m) return line;
  found = true;
  return 'ROBOFLOW_API_KEY=' + cleanValue(m[2]);
}).join('\n');

writeFileSync(p, out.endsWith('\n') ? out : out + '\n');
console.log('ROBOFLOW_API_KEY line found:', found);
console.log('.env rewritten; backup at', p + '.bak');
