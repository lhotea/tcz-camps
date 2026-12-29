// Runs apps-script/Code.gs against an in-memory sheet.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function fakeScript(token) {
  const rows = [];
  let exists = false;
  const sheet = {
    getLastRow: () => rows.length,
    setFrozenRows() {},
    getRange: (row, col, height, width) => ({
      getValues: () => Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => rows[row - 1 + r]?.[col - 1 + c] ?? '')),
      setValues(values) {
        values.forEach((line, r) => line.forEach((value, c) => {
          const target = (rows[row - 1 + r] ??= []);
          target[col - 1 + c] = typeof value === 'string' ? value.replace(/^'/, '') : value;
        }));
        return this;
      },
      setFontWeight() { return this; },
    }),
  };
  const context = vm.createContext({
    Date,
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ text, setMimeType() { return this; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: () => (exists ? sheet : null), insertSheet() { exists = true; return sheet; } }) },
  });
  const code = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8').replace('PASTE_TOKEN_HERE', token);
  vm.runInContext(code, context);
  return { rows, post: (body) => JSON.parse(context.doPost({ postData: { contents: body } }).text) };
}
