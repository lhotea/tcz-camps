// node tools/encrypt-list.mjs export.xlsx
// Writes data/participants.enc.json. Uses the key in INVITE_KEY, or makes a new one
// (which replaces the invitation link, so the Google Sheet script needs its new token too).
import { readFile, writeFile } from 'node:fs/promises';
import { encryptNames, newKey } from '../site/crypto.js';
import { readSpondExport } from '../site/spond.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: [INVITE_KEY=...] node tools/encrypt-list.mjs export.xlsx');
  process.exit(1);
}
const key = process.env.INVITE_KEY || newKey();
const { names, guessed } = await readSpondExport(new Uint8Array(await readFile(file)).buffer);
await writeFile(new URL('../data/participants.enc.json', import.meta.url), `${JSON.stringify(await encryptNames(names, key))}\n`);
console.log(`Encrypted ${names.length} names.`);
if (guessed.length) console.log(`No name in Spond, taken from the email address: ${guessed.join(', ')}`);
if (!process.env.INVITE_KEY) console.log(`New invitation key, keep it safe and out of the repo: ${key}`);
