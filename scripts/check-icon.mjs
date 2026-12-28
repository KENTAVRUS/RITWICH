import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

const exe = readFileSync(process.argv[2]);
const ico = readFileSync(new URL('../src-tauri/icons/icon.ico', import.meta.url));
const count = ico.readUInt16LE(4);
assert.ok(count > 0 && ico.readUInt32LE(0) === 65536, 'Invalid ICO file');
const sizes = [];
for (let i = 0; i < count; i++) {
  const entry = 6 + 16 * i;
  const length = ico.readUInt32LE(entry + 8);
  const start = ico.readUInt32LE(entry + 12);
  const size = ico[entry] || 256;
  assert.ok(length > 0 && start + length <= ico.length, 'Invalid ICO frame');
  assert.ok(exe.includes(ico.subarray(start, start + length)),
    'Missing application icon at ' + size + 'px. Rebuild Windows resources.');
  sizes.push(size);
}
console.log('Verified icon sizes (px):', sizes.join(', '));
