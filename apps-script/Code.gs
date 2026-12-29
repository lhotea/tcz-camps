/**
 * Saves room choices, food needs and ski rentals in the Google Sheet this script
 * belongs to. Get a copy with the right token from the site's admin page.
 */
const TOKEN = 'PASTE_TOKEN_HERE';

const SHEET = 'Answers';
const HEADERS = ['Name', 'Room', 'Room chosen', 'Food needs', 'Rent skis', 'Height (cm)', 'Weight (kg)', 'Shoe size (EU)', 'Food and skis saved', 'ID or passport number'];

function doPost(e) {
  return ContentService.createTextOutput(JSON.stringify(handle_(e))).setMimeType(ContentService.MimeType.JSON);
}

function handle_(e) {
  let request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (error) {
    return { error: 'bad-request' };
  }
  if (!request || request.token !== TOKEN) return { error: 'token' };

  if (request.action === 'list') return { people: readPeople_(sheet_()), takesId: true };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { error: 'busy' };
  try {
    const sheet = sheet_();
    const error = request.action === 'room' ? saveRoom_(sheet, request)
      : request.action === 'details' ? saveDetails_(sheet, request)
      : request.action === 'id' ? saveId_(sheet, request)
      : 'bad-request';
    SpreadsheetApp.flush();
    const result = { people: readPeople_(sheet), takesId: true };
    if (error) result.error = error;
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** request: name, room ('' to leave), beds, going (names on the current participant list) */
function saveRoom_(sheet, request) {
  if (!validName_(request.name)) return 'bad-request';
  const room = String(request.room || '').slice(0, 60);
  if (room) {
    // People who dropped out no longer hold a bed.
    const going = Array.isArray(request.going) ? request.going : [];
    const others = readPeople_(sheet).filter(function (p) {
      return p.room === room && p.name !== request.name && going.indexOf(p.name) >= 0;
    });
    if (!(others.length < Number(request.beds))) return 'full';
  }
  sheet.getRange(rowFor_(sheet, request.name), 2, 1, 2).setValues([[text_(room), room ? new Date() : '']]);
}

/** request: name, food, skis (true or false), height, weight, shoe */
function saveDetails_(sheet, request) {
  if (!validName_(request.name) || typeof request.skis !== 'boolean') return 'bad-request';
  const sizes = request.skis ? [Number(request.height), Number(request.weight), Number(request.shoe)] : ['', '', ''];
  if (request.skis) {
    const ok = sizes[0] >= 100 && sizes[0] <= 230 && sizes[1] >= 25 && sizes[1] <= 200 && sizes[2] >= 28 && sizes[2] <= 52;
    if (!ok) return 'bad-request';
  }
  const food = String(request.food || '').trim().slice(0, 500) || 'None';
  sheet.getRange(rowFor_(sheet, request.name), 4, 1, 6)
    .setValues([[text_(food), request.skis ? 'Yes' : 'No'].concat(sizes, [new Date()])]);
}

/** request: name, id */
function saveId_(sheet, request) {
  const id = String(request.id || '').trim();
  if (!validName_(request.name) || !/^[A-Za-z0-9][A-Za-z0-9 .\/-]{4,29}$/.test(id)) return 'bad-request';
  sheet.getRange(rowFor_(sheet, request.name), 10, 1, 1).setValues([[text_(id)]]);
}

/** What participants can see of each other. Food needs, body sizes and ID numbers stay in the sheet. */
function readPeople_(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, HEADERS.length).getValues()
    .filter(function (row) { return row[0] !== ''; })
    .map(function (row) {
      return {
        name: String(row[0]),
        room: String(row[1]),
        since: row[2] instanceof Date ? row[2].getTime() : 0,
        details: row[4] !== '',
        id: row[9] !== ''
      };
    });
}

function rowFor_(sheet, name) {
  const last = sheet.getLastRow();
  const names = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < names.length; i++) {
    if (String(names[i][0]) === name) return i + 2;
  }
  sheet.getRange(last + 1, 1, 1, 1).setValues([[text_(name)]]);
  return last + 1;
}

function sheet_() {
  const file = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = file.getSheetByName(SHEET);
  if (!sheet) {
    sheet = file.insertSheet(SHEET, 0);
    sheet.setFrozenRows(1);
  }
  // Also adds the headings of columns that came with a newer version of this script.
  const heading = sheet.getRange(1, 1, 1, HEADERS.length);
  if (heading.getValues()[0][HEADERS.length - 1] === '') heading.setValues([HEADERS]).setFontWeight('bold');
  return sheet;
}

function validName_(name) {
  return typeof name === 'string' && name.trim() !== '' && name.length <= 100;
}

/** A leading apostrophe makes Sheets keep the value as text, never as a formula or date. */
function text_(value) {
  return value ? "'" + value : '';
}
