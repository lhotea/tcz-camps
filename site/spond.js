// Reads the names of everyone "Going" from a Spond attendance export (.xlsx).
// Runs in the browser and in Node; the file itself never leaves the computer.

async function unzip(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not an .xlsx file.');
  const files = {};
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files[name] = { method, raw: bytes.subarray(start, start + size) };
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async (name) => {
    const file = files[name];
    if (!file) return '';
    if (file.method === 0) return new TextDecoder().decode(file.raw);
    return new Response(new Blob([file.raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}

const unescapeXml = (s) =>
  s.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, hex, dec, named) =>
    named ? { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[named] : String.fromCodePoint(hex ? parseInt(hex, 16) : +dec));
const textOf = (xml) => unescapeXml([...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(''));

function readRows(xml, strings) {
  return [...xml.matchAll(/<row[\s>][\s\S]*?<\/row>/g)].map(([row]) => {
    const cells = {};
    for (const [, attrs, body = ''] of row.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const column = /r="([A-Z]+)/.exec(attrs)?.[1];
      const value = /<v>([^<]*)<\/v>/.exec(body)?.[1] ?? '';
      cells[column] = /t="s"/.test(attrs) ? strings[+value] ?? '' : /t="inlineStr"/.test(attrs) ? textOf(body) : unescapeXml(value);
    }
    return cells;
  });
}

const clean = (name) => name.replace(/\s*\((?:tcz|trigether)\)\s*$/i, '').replace(/\s+/g, ' ').trim();
const nameFromEmail = (email) =>
  email.split('@')[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/** Returns { names, guessed }: guessed names come from the email of people without a name in Spond. */
export async function readSpondExport(buffer) {
  const read = await unzip(buffer);
  const strings = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textOf(m[1] ?? ''));
  for (let sheet = 1; ; sheet++) {
    const xml = await read(`xl/worksheets/sheet${sheet}.xml`);
    if (!xml) break;
    const rows = readRows(xml, strings);
    const headerAt = rows.findIndex((r) => Object.values(r).includes('Status') && Object.values(r).includes('Name'));
    if (headerAt < 0) continue;
    const column = Object.fromEntries(Object.entries(rows[headerAt]).map(([k, v]) => [v, k]));
    const names = [];
    const guessed = [];
    for (const row of rows.slice(headerAt + 1)) {
      if (row[column.Status] !== 'Going') continue;
      let name = clean(row[column.Name] ?? '');
      if (!name) {
        name = nameFromEmail(row[column.Email] ?? '') || 'Unnamed';
        guessed.push(name);
      }
      let unique = name;
      for (let n = 2; names.includes(unique); n++) unique = `${name} (${n})`;
      names.push(unique);
    }
    if (!names.length) throw new Error('Nobody in this export has the status "Going".');
    return { names, guessed };
  }
  throw new Error('No sheet with "Status" and "Name" columns. Export the attendance list from Spond in English.');
}
