import { apiToken, decryptNames } from './crypto.js';

const $ = (id) => document.getElementById(id);
const REFRESH_MS = 10_000;
const MESSAGES = {
  full: 'That room just filled up. Pick another one.',
  token: 'The organiser has changed the invitation link. Ask for the new one.',
  busy: 'Many people are saving right now. Try again in a moment.',
  'bad-request': "That couldn't be saved. Reload the page and try again.",
  network: "That wasn't saved. Check your connection and try again.",
};

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const storage = {
  get(key) { try { return JSON.parse(localStorage.getItem(`tcz:${key}`)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`tcz:${key}`, JSON.stringify(value)); } catch { /* private mode */ } },
};

let camp;
let names = [];
let call;
let people = new Map();
let me = null;
let drag = null;
let loaded = false;
let takesId = false; // whether the sheet's script is new enough to store ID numbers
let changes = 0; // answers to a refresh that started before a change are outdated
let saving = 0;

const beds = (room) => camp.rooms.find((r) => r.name === room)?.beds ?? 0;
const roomOf = (name) => {
  const room = people.get(name)?.room;
  return room && beds(room) ? room : '';
};
const inRoom = (room) =>
  names.filter((n) => roomOf(n) === room).sort((a, b) => people.get(a).since - people.get(b).since);

/* ---------- saving ---------- */

function connect(url, token) {
  return async (action, body = {}) => {
    // A plain-text body keeps this a "simple" request, which Apps Script needs.
    const response = await fetch(url, { method: 'POST', body: JSON.stringify({ token, action, ...body }) });
    if (!response.ok) throw new Error('network');
    return response.json();
  };
}

/** Stands in for the sheet until apiUrl is set in data/config.json. */
async function thisDeviceOnly(action, body = {}) {
  const saved = storage.get('trial') ?? [];
  if (action !== 'list') {
    let person = saved.find((p) => p.name === body.name);
    if (!person) saved.push((person = { name: body.name, room: '', since: 0, details: false }));
    if (action === 'room') Object.assign(person, { room: body.room, since: Date.now() });
    else person.details = true;
    storage.set('trial', saved);
  }
  return { people: saved };
}

const accept = ({ people: list, takesId: canTakeId = false }) => {
  const next = new Map(list.map((p) => [p.name, p]));
  const changed = !loaded || takesId !== canTakeId || JSON.stringify([...next]) !== JSON.stringify([...people]);
  people = next;
  takesId = canTakeId;
  loaded = true;
  if (changed) render();
};

async function save(action, body) {
  changes++;
  saving++;
  let error;
  try {
    const answer = await call(action, body);
    if (answer.people && saving === 1) accept(answer);
    error = answer.error;
  } catch {
    error = 'network';
  }
  saving--;
  changes++;
  return error ? MESSAGES[error] ?? MESSAGES['bad-request'] : null;
}

async function refresh() {
  if (document.hidden || saving) return;
  const before = changes;
  try {
    const answer = await call('list');
    if (before !== changes) return;
    if (answer.people) accept(answer);
    else toast(MESSAGES[answer.error] ?? MESSAGES['bad-request']);
  } catch {
    if (!loaded) toast("The rooms couldn't be loaded. Check your connection; this page keeps trying.");
  }
}

async function moveTo(room) {
  if (!me || !loaded || saving || roomOf(me) === room) return;
  if (room && inRoom(room).length >= beds(room)) return toast(`${room} is full. Pick another one.`);
  const previous = people.get(me);
  people.set(me, { name: me, details: false, ...previous, room, since: Date.now() });
  render();
  const problem = await save('room', { name: me, room, beds: beds(room), going: names });
  if (problem) {
    if (people.get(me)?.room === room) {
      if (previous) people.set(me, previous);
      else people.delete(me);
    }
    render();
    toast(problem);
  } else {
    toast(room ? `Saved. You're in ${room}.` : 'Saved. You have no room now.');
  }
}

/* ---------- drawing ---------- */

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').textContent = ''), 5000);
}

function drawBed(room, name) {
  const mine = name && name === me;
  const canMove = !name && me;
  const bed = el(canMove ? 'button' : 'div', `bed ${name ? 'taken' : 'free'}${mine ? ' mine' : ''}`);
  bed.append(el('span', '', name ?? 'Free'));
  if (name) bed.title = name;
  if (mine) bed.addEventListener('pointerdown', startDrag);
  if (canMove) {
    bed.type = 'button';
    bed.setAttribute('aria-label', `Free bed in ${room}. Sleep here.`);
    bed.addEventListener('click', () => moveTo(room));
  }
  return bed;
}

function drawRoom({ name, beds: count }) {
  const sleepers = inRoom(name);
  const free = count - sleepers.length;
  const room = el('article', `room${free <= 0 ? ' full' : ''}`);
  room.dataset.room = name;
  const header = el('header');
  header.append(el('h3', '', name), el('span', '', free > 0 ? `${free} free` : free < 0 ? `${-free} too many` : 'Full'));
  const bunks = el('div', 'bunks');
  for (let i = 0; i < Math.max(count, sleepers.length); i += 2) {
    const bunk = el('div', 'bunk');
    bunk.append(drawBed(name, sleepers[i]));
    if (i + 1 < Math.max(count, sleepers.length)) bunk.append(drawBed(name, sleepers[i + 1]));
    bunks.append(bunk);
  }
  room.append(header, bunks);
  return room;
}

function render() {
  if (drag) return; // redrawing would drop the tag being dragged; endDrag() redraws
  const housed = names.filter(roomOf).length;

  const entrance = el('div', 'entrance');
  entrance.append(el('div', 'portal'), el('p', '', loaded ? `${housed} of ${names.length} people have a bed` : 'Loading who sleeps where'));
  $('rooms').replaceChildren(...camp.rooms.map(drawRoom), entrance);

  $('who').hidden = !!me;
  $('details').hidden = !me;
  $('id-form').hidden = !me || !takesId;
  if (!me) $('next').hidden = true;
  $('tray').hidden = !me;
  if (!me) return drawNames();

  const room = roomOf(me);
  $('leave').hidden = !room;
  $('tray-text').textContent = room ? `${me}, you're in ${room}. Drag your bed to move.` : 'Drag your name to a room, or tap a free bed.';
  if (room) $('tray-tag').replaceChildren();
  else {
    const tag = el('div', 'tag', me);
    tag.addEventListener('pointerdown', startDrag);
    $('tray-tag').replaceChildren(tag);
  }
  const saved = people.get(me)?.details;
  $('details-saved').hidden = !saved;
  $('next').hidden = !saved;
  const idSaved = !!people.get(me)?.id;
  $('id-saved').hidden = !idSaved;
  const missing = [!room && 'a room', takesId && !idSaved && 'the ID or passport number'].filter(Boolean);
  $('next-text').textContent = missing.length
    ? `Food and skis are saved for ${me}. Still missing: ${missing.join(' and ')}.`
    : `${me} is all set: a bed in ${room}, and everything else is saved.`;
  $('details-saved').textContent = storage.get(`details:${me}`)
    ? 'Your answers are saved. You can still change them.'
    : 'Answers for you are already saved from another device. Saving again replaces them.';
}

const plain = (text) => text.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
function drawNames() {
  const query = plain($('search').value);
  const found = names.filter((n) => plain(n).includes(query)).sort((a, b) => a.localeCompare(b));
  $('no-names').hidden = found.length > 0;
  $('names').replaceChildren(...found.map((name) => {
    const room = roomOf(name);
    const button = el('button', room ? 'chosen' : '', name);
    button.type = 'button';
    button.title = room || 'No room yet';
    button.addEventListener('click', () => setMe(name));
    return button;
  }));
}

function setMe(name) {
  me = name;
  storage.set('me', name);
  $('search').value = '';
  fillDetails();
  render();
  if (name) document.querySelector('.house').scrollIntoView({ block: 'start' });
  else {
    $('search').focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }
}

/* ---------- dragging (pointer events, so it works with fingers too) ---------- */

function startDrag(event) {
  if (event.button !== 0 || drag || saving || !loaded) return;
  event.preventDefault();
  const source = event.currentTarget;
  drag = { source, id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, ghost: null, room: null, edgeReady: false };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('keydown', onKey);
}

function onMove(event) {
  if (event.pointerId !== drag.id) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (!drag.ghost) {
    if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 6) return;
    drag.ghost = el('div', 'tag ghost', me);
    document.body.append(drag.ghost);
    document.body.classList.add('dragging');
    drag.source.classList.add('lifted');
    requestAnimationFrame(scrollAtEdges);
  }
  follow();
}

function follow() {
  drag.ghost.style.transform = `translate(${drag.x}px, ${drag.y}px) translate(-50%, -70%)`;
  const target = document.elementFromPoint(drag.x, drag.y)?.closest('.room') ?? null;
  if (target === drag.room) return;
  drag.room?.classList.remove('over');
  drag.room = target;
  if (target && !target.classList.contains('full')) target.classList.add('over');
}

function scrollAtEdges() {
  if (!drag?.ghost) return;
  const bottom = $('tray').getBoundingClientRect().top;
  const down = drag.y - (bottom - 50);
  const up = 70 - drag.y;
  if (down < 0) drag.edgeReady = true; // the tag starts at the bottom edge: don't scroll right away
  const speed = up > 0 ? -up / 5 : down > 0 && drag.edgeReady ? Math.min(down, 70) / 5 : 0;
  if (speed) {
    window.scrollBy({ top: speed, behavior: 'instant' });
    follow();
  }
  requestAnimationFrame(scrollAtEdges);
}

function onKey(event) {
  if (event.key === 'Escape') endDrag({ type: 'pointercancel', pointerId: drag.id });
}

function endDrag(event) {
  if (event.pointerId !== drag.id) return;
  const { ghost, room, source } = drag;
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', endDrag);
  window.removeEventListener('pointercancel', endDrag);
  window.removeEventListener('keydown', onKey);
  ghost?.remove();
  source.classList.remove('lifted');
  document.body.classList.remove('dragging');
  drag = null;
  render();
  if (event.type === 'pointerup' && ghost && room) moveTo(room.dataset.room);
}

/* ---------- food and skis ---------- */

const form = $('details');
const wantsSkis = () => form.elements.skis.value;

function fillDetails() {
  form.reset();
  $('id-form').reset();
  $('id-error').textContent = '';
  const saved = me && storage.get(`details:${me}`);
  if (saved) {
    form.elements.food.value = saved.food;
    form.elements.skis.value = saved.skis ? 'yes' : 'no';
    for (const field of ['height', 'weight', 'shoe']) form.elements[field].value = saved[field] ?? '';
  }
  $('sizes').hidden = wantsSkis() !== 'yes';
  $('details-error').textContent = '';
}

form.addEventListener('change', () => ($('sizes').hidden = wantsSkis() !== 'yes'));
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const fail = (text, field) => {
    $('details-error').textContent = text;
    field?.focus();
  };
  fail('');
  if (!wantsSkis()) return fail('Choose whether you want to rent skis.', form.elements.skis[0]);
  const answer = { food: form.elements.food.value.trim(), skis: wantsSkis() === 'yes' };
  if (answer.skis) {
    const fields = [['height', 'height in cm, between 100 and 230'], ['weight', 'weight in kg, between 25 and 200'], ['shoe', 'EU shoe size, between 28 and 52, whole or half']];
    for (const [name] of fields) form.elements[name].removeAttribute('aria-invalid');
    for (const [name, hint] of fields) {
      const input = form.elements[name];
      if (!input.value || !input.checkValidity()) {
        input.setAttribute('aria-invalid', 'true');
        return fail(`Enter your ${hint}.`, input);
      }
      answer[name] = Number(input.value);
    }
  }
  const button = form.querySelector('.primary');
  const person = me;
  button.disabled = true;
  const problem = await save('details', { name: person, ...answer });
  button.disabled = false;
  if (problem) return fail(problem);
  storage.set(`details:${person}`, answer);
  render();
  toast('Saved your food and ski answers.');
});

/* ---------- ID number: sent to the sheet, never kept on this device ---------- */

$('id-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('id-number');
  const number = input.value.trim();
  $('id-error').textContent = '';
  if (!/^[A-Za-z0-9][A-Za-z0-9 .\/-]{4,29}$/.test(number)) {
    $('id-error').textContent = 'Enter the number as printed on your ID card or passport: 5 to 30 letters and digits.';
    return input.focus();
  }
  const button = event.target.querySelector('.primary');
  const person = me;
  button.disabled = true;
  const problem = await save('id', { name: person, id: number });
  button.disabled = false;
  if (problem) return ($('id-error').textContent = problem);
  if (me === person) input.value = '';
  toast('Saved your ID number.');
});

/* ---------- start ---------- */

$('search').addEventListener('input', drawNames);
$('leave').addEventListener('click', () => moveTo(''));
for (const id of ['not-me', 'another']) $(id).addEventListener('click', () => setMe(null));
document.addEventListener('visibilitychange', refresh);
window.addEventListener('hashchange', () => location.reload());

async function start() {
  const key = decodeURIComponent(location.hash.slice(1)) || storage.get('key');
  if (!key) return ($('gate').hidden = false);
  try {
    const response = await fetch('data.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error();
    camp = await response.json();
  } catch {
    $('gate').querySelector('h1').textContent = "The page couldn't load";
    $('gate-text').textContent = 'Check your connection and reload.';
    return ($('gate').hidden = false);
  }
  try {
    names = await decryptNames(camp.participants, key);
  } catch {
    return ($('gate').hidden = false);
  }
  storage.set('key', key);
  document.title = camp.title;
  $('title').textContent = camp.title;
  $('facts').textContent = `${camp.when}, ${camp.where}`;
  $('offline').hidden = !!camp.apiUrl;
  call = camp.apiUrl ? connect(camp.apiUrl, await apiToken(key)) : thisDeviceOnly;

  const saved = storage.get('me');
  me = names.includes(saved) ? saved : null;
  fillDetails();
  render();
  $('app').hidden = false;
  await refresh();
  setInterval(refresh, REFRESH_MS);
}
start();
