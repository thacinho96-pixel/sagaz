import assert from 'node:assert';
import { extractBaselink, extractBaselinks } from '../baselink.mjs';

const desc = `Check out my TH19 base!
Base link: https://link.clashofclans.com/en?action=OpenLayout&id=ABCDEFG1234567890xyz
More info https://example.com/foo and https://link.clashofclans.com/en?action=OpenLayout&id=SECOND, thanks!
Subscribe!`;

const all = extractBaselinks(desc);
assert.ok(all.length >= 2, 'found multiple baselinks: ' + all.length);
assert.ok(all.every(u => u.startsWith('http')));
assert.ok(!all.some(u => u.includes('example.com')), 'only clash links');

const best = extractBaselink(desc);
assert.ok(best.includes('action=OpenLayout'), 'prefers OpenLayout');
assert.ok(best.startsWith('https://link.clashofclans.com/'), 'clash link');
assert.ok(!/[,!.\]}>]$/.test(best), 'trailing punctuation trimmed: ' + best);

assert.equal(extractBaselink('no links here'), null);
assert.deepEqual(extractBaselinks(''), []);
assert.deepEqual(extractBaselinks(null), []);

console.log('BASELINK EXTRACTION PASSED', best);
