// Builds dist/ from site/ and data/. No dependencies and no secrets needed.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);

export function parseRooms(markdown) {
  const rooms = [];
  const rows = markdown.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('|'));
  const body = rows.findIndex((l) => /^\|[\s:|-]+$/.test(l)) + 1;
  for (const line of body ? rows.slice(body) : []) {
    const [name, beds] = line.split('|').slice(1).map((c) => c.trim());
    if (!name || !/^[1-9]\d?$/.test(beds ?? '')) throw new Error(`rooms.md: expected "| Room name | number of beds |" but found: ${line}`);
    if (name.length > 60) throw new Error(`rooms.md: room name is longer than 60 characters: ${name}`);
    if (rooms.some((r) => r.name === name)) throw new Error(`rooms.md: "${name}" is listed twice`);
    rooms.push({ name, beds: Number(beds) });
  }
  if (!rooms.length) throw new Error('rooms.md: no rooms found in the table');
  return rooms;
}

export async function build(out = new URL('dist/', root)) {
  const read = (path) => readFile(new URL(path, root), 'utf8');
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n');
  const leaked = tracked.filter((f) => /\.(xlsx?|csv)$/i.test(f));
  if (leaked.length) {
    throw new Error(`${leaked.join(', ')}: Spond exports hold personal data and this repo is public. Remove the file AND its git history, then use admin.html to update the list.`);
  }
  const config = JSON.parse(await read('data/config.json'));
  if (config.apiUrl && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(config.apiUrl)) {
    throw new Error('config.json: apiUrl must look like https://script.google.com/macros/s/.../exec');
  }
  const participants = JSON.parse(await read('data/participants.enc.json'));
  if (!participants.iv || !participants.data) throw new Error('participants.enc.json: paste the whole text from admin.html');
  const data = {
    ...config,
    rooms: parseRooms(await read('data/rooms.md')),
    participants,
    repo: process.env.GITHUB_REPOSITORY ?? 'lhotea/tcz-camps',
    branch: process.env.GITHUB_REF_NAME ?? 'main',
  };
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await cp(new URL('site/', root), out, { recursive: true });
  await cp(new URL('apps-script/Code.gs', root), new URL('Code.gs.txt', out));
  await writeFile(new URL('data.json', out), JSON.stringify(data));
  return data;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const { rooms } = await build();
    console.log(`Built dist/: ${rooms.length} rooms, ${rooms.reduce((n, r) => n + r.beds, 0)} beds`);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
