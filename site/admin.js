import { apiToken, decryptNames, encryptNames } from './crypto.js';
import { readSpondExport } from './spond.js';

const $ = (id) => document.getElementById(id);
const key = decodeURIComponent(location.hash.slice(1));
let current = [];
let guessed = [];

const listed = () => [...new Set($('list').value.split('\n').map((n) => n.trim()).filter(Boolean))];

function showDifference() {
  const names = listed();
  const added = names.filter((n) => !current.includes(n));
  const removed = current.filter((n) => !names.includes(n));
  const parts = [`${names.length} people.`];
  if (added.length) parts.push(`New: ${added.join(', ')}.`);
  if (removed.length) parts.push(`Removed: ${removed.join(', ')}.`);
  if (!added.length && !removed.length) parts.push('No changes.');
  if (guessed.length) parts.push(`No name in Spond, taken from the email address: ${guessed.join(', ')}.`);
  $('difference').textContent = parts.join(' ');
}

async function copy(button, text) {
  await navigator.clipboard.writeText(text);
  const label = button.textContent;
  button.textContent = 'Copied';
  setTimeout(() => (button.textContent = label), 2000);
}

$('list').addEventListener('input', () => { guessed = []; showDifference(); });
$('file').addEventListener('change', async () => {
  const [file] = $('file').files;
  if (!file) return;
  try {
    const result = await readSpondExport(await file.arrayBuffer());
    guessed = result.guessed;
    $('list').value = result.names.join('\n');
    showDifference();
  } catch (error) {
    $('difference').textContent = error.message;
  }
});
$('encrypt').addEventListener('click', async (event) =>
  copy(event.currentTarget, JSON.stringify(await encryptNames(listed(), key))));
for (const button of document.querySelectorAll('[data-copy]')) {
  const source = $(button.dataset.copy);
  button.addEventListener('click', () => copy(button, source.value ?? source.textContent));
}
window.addEventListener('hashchange', () => location.reload());

try {
  const camp = await (await fetch('data.json', { cache: 'no-cache' })).json();
  current = await decryptNames(camp.participants, key);
  $('status').textContent = camp.apiUrl ? `${camp.title}. The Google Sheet is connected.` : `${camp.title}. The Google Sheet is not connected yet, so nothing is saved.`;
  $('link').textContent = `${new URL('./', location.href).href}#${key}`;
  $('list').value = current.join('\n');
  showDifference();
  const edit = `https://github.com/${camp.repo}/edit/${camp.branch}/data/`;
  $('edit-list').href = `${edit}participants.enc.json`;
  $('edit-config').href = `${edit}config.json`;
  const script = await (await fetch('Code.gs.txt', { cache: 'no-cache' })).text();
  $('script').value = script.replace('PASTE_TOKEN_HERE', await apiToken(key));
  $('tools').hidden = false;
} catch {
  $('status').textContent = 'Open this page with the invitation key at the end of the address: admin.html#key';
}
