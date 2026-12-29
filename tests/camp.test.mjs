import assert from 'node:assert/strict';
import test from 'node:test';
import { apiToken, decryptNames, encryptNames, newKey } from '../site/crypto.js';
import { readSpondExport } from '../site/spond.js';
import { parseRooms } from '../tools/build.mjs';
import { fakeScript } from './fake-sheet.mjs';

test('rooms.md table', () => {
  const table = (...rows) => ['# Rooms', '| Room | Beds |', '| --- | --- |', ...rows].join('\n');
  assert.deepEqual(parseRooms(table('| Room 1 | 4 |', '|Attic|12|')), [{ name: 'Room 1', beds: 4 }, { name: 'Attic', beds: 12 }]);
  assert.throws(() => parseRooms(table('| Room 1 | four |')), /Room 1/);
  assert.throws(() => parseRooms(table('| A | 4 |', '| A | 4 |')), /twice/);
  assert.throws(() => parseRooms('nothing'), /no rooms/);
});

test('names can only be read with the invitation key', async () => {
  const key = newKey();
  const box = await encryptNames(['Zoë', 'Łukasz'], key);
  assert.deepEqual(await decryptNames(box, key), ['Zoë', 'Łukasz']);
  await assert.rejects(decryptNames(box, newKey()));
  assert.notEqual(await apiToken(key), key);
});

/** An uncompressed .xlsx with one sheet. */
function xlsx(rows) {
  const cell = (v, c, r) => `<c r="${'ABC'[c]}${r + 1}" t="inlineStr"><is><t>${v}</t></is></c>`;
  const xml = `<worksheet><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, c, r)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  const body = Buffer.from(xml);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + name.length + body.length, 16);
  return new Uint8Array(Buffer.concat([local, name, body, central, name, end])).buffer;
}

test('Spond export: only people going, cleaned and unique', async () => {
  const file = xlsx([
    ['My camp'],
    ['Status', 'Name', 'Email'],
    ['Going', 'Ann O&apos;Hara (TCZ)', 'a@example.com'],
    ['Going', '', 'bo.li@example.com'],
    ['Going', 'Ann O&apos;Hara', 'c@example.com'],
    ['Not answered', 'Dan', 'd@example.com'],
  ]);
  assert.deepEqual(await readSpondExport(file), { names: ["Ann O'Hara", 'Bo Li', "Ann O'Hara (2)"], guessed: ['Bo Li'] });
  await assert.rejects(readSpondExport(new ArrayBuffer(40)), /not an .xlsx/);
});

test('sheet script adds the ID heading to a sheet from the first version', () => {
  const { rows, post } = fakeScript('secret');
  post(JSON.stringify({ token: 'secret', action: 'list' }));
  rows[0].length = 9;
  rows.push(['Ann', 'Room 1', new Date(), 'None', 'No', '', '', '', new Date()]);
  const { people } = JSON.parse(JSON.stringify(post(JSON.stringify({ token: 'secret', action: 'list' }))));
  assert.equal(rows[0][9], 'ID or passport number');
  assert.equal(people[0].id, false);
  assert.equal(people[0].room, 'Room 1');
});

test('sheet script', () => {
  const { rows, post } = fakeScript('secret');
  const send = (body) => post(JSON.stringify({ token: 'secret', ...body }));
  const going = ['Ann', 'Bo', 'Cy'];
  const room = (name, to, extra) => send({ action: 'room', name, room: to, beds: 2, going, ...extra });
  const roomOf = (answer, name) => answer.people.find((p) => p.name === name)?.room;

  assert.deepEqual(post(JSON.stringify({ token: 'wrong', action: 'list' })), { error: 'token' });
  assert.deepEqual(post('{'), { error: 'bad-request' });
  assert.deepEqual(send({ action: 'list' }), { people: [], takesId: true });

  room('Ann', 'Room 1');
  assert.equal(roomOf(room('Bo', 'Room 1'), 'Bo'), 'Room 1');
  const full = room('Cy', 'Room 1');
  assert.equal(full.error, 'full');
  assert.equal(roomOf(full, 'Cy'), undefined);
  assert.equal(room('Ann', 'Room 1').error, undefined, 'staying in a full room is fine');
  assert.equal(room('Cy', 'Room 1', { going: ['Bo', 'Cy'] }).error, undefined, 'someone who dropped out frees a bed');
  assert.equal(roomOf(room('Cy', ''), 'Cy'), '');

  assert.equal(send({ action: 'details', name: 'Bo', skis: true, height: 180, weight: 5, shoe: 43 }).error, 'bad-request');
  const saved = send({ action: 'details', name: 'Bo', food: '=SECRET()', skis: true, height: 180, weight: 75, shoe: 43.5 });
  const row = rows.find((r) => r[0] === 'Bo');
  assert.deepEqual(row.slice(3, 8), ['=SECRET()', 'Yes', 180, 75, 43.5]);
  assert.equal(row[1], 'Room 1', 'saving details keeps the room');
  assert.ok(!/SECRET|180|43\.5/.test(JSON.stringify(saved)), 'answers are not sent to other participants');

  assert.equal(send({ action: 'id', name: 'Bo', id: '=A1+B2' }).error, 'bad-request');
  const withId = send({ action: 'id', name: 'Bo', id: ' X1234567 ' });
  assert.equal(row[9], 'X1234567');
  assert.equal(row[1], 'Room 1');
  assert.equal(withId.people.find((p) => p.name === 'Bo').id, true);
  assert.ok(!/X1234567/.test(JSON.stringify(withId)), 'ID numbers are never sent back');
});
