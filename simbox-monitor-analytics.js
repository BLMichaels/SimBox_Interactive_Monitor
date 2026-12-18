(() => {
'use strict';

const ENDPOINT = 'https://ututhxkwvhpnoyrfjzbu.supabase.co/functions/v1/record-simbox-event';
const RESUME_ENDPOINT = 'https://ututhxkwvhpnoyrfjzbu.supabase.co/functions/v1/resume-simbox-monitor';
const RESUME_RE = /^[A-Za-z0-9_-]{12,40}$/;
const CASE_KEY = 'SimBox_Interactive_Monitor';
const APP_VERSION = '1.0.0';
const STORE = 'simbox-monitor-roster';
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_RE = /^[A-Z0-9]{6,8}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const $ = (id) => document.getElementById(id);
const clean = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const clip = (v, n) => String(v || '').trim().slice(0, n);

function newCode() {
  const a = new Uint32Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => ALPH[n % ALPH.length]).join('');
}
function readStore() {
  try {
    const session = JSON.parse(sessionStorage.getItem(STORE) || 'null');
    if (session && session.code) return session;
  } catch (e) {}
  try {
    const local = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (!local || !local.code) return null;
    const at = Date.parse(local.at || '');
    if (!Number.isFinite(at) || Date.now() - at > 12 * 60 * 60 * 1000) return null;
    sessionStorage.setItem(STORE, JSON.stringify(local));
    return local;
  } catch (e) { return null; }
}
function writeStore(row) {
  const raw = JSON.stringify(row);
  sessionStorage.setItem(STORE, raw);
  try { localStorage.setItem(STORE, raw); } catch (e) {}
}
function clearStore() {
  sessionStorage.removeItem(STORE);
  try { localStorage.removeItem(STORE); } catch (e) {}
}
function rememberScreen(screen) {
  const saved = readStore();
  if (!saved || !saved.code) return;
  saved.screen = screen || 'landing';
  if (!RESUME_RE.test(saved.resume || '')) saved.resume = resumeToken();
  writeStore(saved);
  saveResume();
  announceUrl();
}
function resumeToken() {
  const saved = readStore();
  if (saved && RESUME_RE.test(saved.resume || '')) return saved.resume;
  const a = new Uint32Array(3);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => n.toString(36)).join('').slice(0, 18);
}
function handoffUrl() {
  const saved = readStore();
  const url = new URL(location.pathname, location.origin);
  if (saved && ROOM_RE.test(saved.code || '') && RESUME_RE.test(saved.resume || '')) {
    url.searchParams.set('resume', saved.resume);
    url.searchParams.set('room', saved.code);
    if (saved.screen === 'monitor' || saved.screen === 'controller') url.searchParams.set('role', saved.screen);
  } else if (location.search) {
    return location.href;
  }
  return url.toString();
}
function announceUrl() {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'simbox-monitor-url', href: handoffUrl() }, '*');
    }
  } catch (e) {}
}
let pendingSnapshot = null;
let saveTimer = null;
function snapshotNow() {
  const mon = window.MON;
  if (!mon || typeof mon.snapshot !== 'function') return { state: null, steps: null };
  try { return mon.snapshot(); } catch (e) { return { state: null, steps: null }; }
}
function saveResume() {
  const saved = readStore();
  if (!saved || !ROOM_RE.test(saved.code || '') || !saved.email || !RESUME_RE.test(saved.resume || '')) return;
  const snap = pendingSnapshot || snapshotNow();
  const screen = saved.screen === 'monitor' || saved.screen === 'controller' ? saved.screen : 'landing';
  // A controller or monitor save without vitals would wipe the session the phone is about to reopen.
  if ((screen === 'monitor' || screen === 'controller') && !snap.state) return;
  const body = JSON.stringify({
    action: 'save',
    token: saved.resume,
    room: saved.code,
    email: saved.email,
    participants: saved.participants,
    screen,
    state: snap.state,
    steps: snap.steps,
    client_id: saved.clientId || '',
    started_at: saved.at || '',
  });
  try {
    fetch(RESUME_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch (e) {}
}
function scheduleResumeSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveResume, 700);
}
function applyPendingSnapshot() {
  if (!pendingSnapshot || !window.MON || typeof window.MON.restore !== 'function') return;
  window.MON.restore(pendingSnapshot);
  pendingSnapshot = null;
  scheduleResumeSave();
}
async function loadResume(token) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(RESUME_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'load', token }),
    });
    if (res.ok) {
      const row = await res.json();
      if (row && ROOM_RE.test(row.room || '')) return row;
      return null;
    }
    if (res.status !== 404) return null;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
}
function phoneScreen() {
  const shortSide = Math.min(window.screen.width || 0, window.screen.height || 0);
  return shortSide > 0 && shortSide < 700;
}
let handingOff = false;
function beginHandoff() {
  handingOff = true;
  saveResume();
}
function openCurrentScreen() {
  const embedded = window.self !== window.top;
  if (embedded && phoneScreen()) {
    beginHandoff();
    window.open(handoffUrl(), '_blank', 'noopener');
    return;
  }
  goFullscreen();
}
window.addEventListener('message', (event) => {
  if (event.source !== window.parent) return;
  const data = event.data;
  if (!data || data.type !== 'simbox-monitor-handoff') return;
  beginHandoff();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) handingOff = false;
});
function clientId() {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => n.toString(36)).join('').slice(0, 10);
}
function deviceType() {
  const mq = (q) => window.matchMedia && window.matchMedia(q).matches;
  // A mouse or trackpad is a computer. A 1080-tall screen must not be called a tablet.
  const computer = mq('(any-pointer: fine)') || mq('(pointer: fine)') || mq('(any-hover: hover)') || mq('(hover: hover)');
  if (computer) return 'desktop';
  const shortSide = Math.min(window.screen.width || 0, window.screen.height || 0);
  if (shortSide > 0 && shortSide < 700) return 'mobile';
  if (mq('(pointer: coarse)') || mq('(hover: none)')) return 'tablet';
  return 'desktop';
}
function delivery() {
  try { return window.self !== window.top ? 'wix_embedded' : 'github_direct'; } catch (e) { return 'wix_embedded'; }
}
function elapsed(person) {
  const t = person && person.at ? Date.parse(person.at) : NaN;
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.min(43200, Math.round((Date.now() - t) / 1000)));
}
function personMeta(person) {
  const meta = {};
  const email = clip(person && person.email, 64);
  if (!email) return meta;
  meta.personRole = 'facilitator';
  meta.personEmail = email;
  return meta;
}

let seq = 0;
let vitalTimer = null;
let pendingVital = null;
let detailsTimer = null;
let lastVital = '';
let exited = false;
let usedMarked = false;
let fallbackClient = '';
const openedRoles = {};

function activeCode() {
  const person = readStore();
  if (person && ROOM_RE.test(person.code || '')) return person.code;
  const fromBody = clean(document.body && document.body.dataset.room);
  if (ROOM_RE.test(fromBody)) return fromBody;
  const fromUrl = clean(new URLSearchParams(location.search).get('room'));
  return ROOM_RE.test(fromUrl) ? fromUrl : '';
}
function ensureClient() {
  const person = readStore();
  if (person && person.clientId) return person.clientId;
  if (!fallbackClient) fallbackClient = clientId();
  return fallbackClient;
}
function eventBody(type, eventKey, metadata) {
  const person = readStore() || {};
  const code = activeCode();
  return {
    event_type: type,
    case_key: CASE_KEY,
    session_id: code,
    event_key: eventKey,
    occurred_at: new Date().toISOString(),
    elapsed_seconds: person.code === code ? elapsed(person) : 0,
    delivery_context: delivery(),
    device_type: deviceType(),
    app_version: APP_VERSION,
    metadata,
  };
}
async function postEvent(body) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  });
  if (!res.ok) throw new Error('record failed');
}
function sendCheckpoint(action, extra) {
  const code = activeCode();
  const id = ensureClient();
  if (!code || !id) return;
  seq += 1;
  const metadata = Object.assign({ kind: 'monitor', action: clip(action, 32) }, personMeta(readStore() || {}), extra || {});
  const mode = document.body.dataset.mode;
  if (mode === 'monitor' || mode === 'controller') metadata.deviceRole = mode;
  const key = `mon.${code}.${id}.${Date.now().toString(36)}.${seq}`;
  postEvent(eventBody('case_checkpoint', key, metadata)).catch(() => {});
}
function sendStarted(extra) {
  const code = activeCode();
  if (!code) return;
  const metadata = Object.assign({ kind: 'monitor', action: 'simulation_started' }, personMeta(readStore() || {}), extra || {});
  metadata.deviceRole = 'controller';
  postEvent(eventBody('case_started', `mon.${code}.started`, metadata)).catch(() => {});
}
function reachBody(code, action) {
  if (!ROOM_RE.test(code)) return null;
  const person = readStore() || {};
  const metadata = { kind: 'reach', action: action };
  if (person.code === code && person.email) {
    metadata.personRole = 'facilitator';
    metadata.personEmail = clip(person.email, 64);
    if (Number.isInteger(person.participants)) metadata.participantCount = person.participants;
  }
  return {
    event_type: 'case_checkpoint',
    case_key: CASE_KEY,
    session_id: code,
    event_key: `mon.${code}.reach.${action}`,
    occurred_at: new Date().toISOString(),
    elapsed_seconds: person.code === code ? elapsed(person) : 0,
    delivery_context: delivery(),
    device_type: deviceType(),
    app_version: APP_VERSION,
    metadata: metadata,
  };
}
function postReach(code, action, beacon) {
  const body = reachBody(code, action);
  if (!body) return;
  if (beacon && navigator.sendBeacon) {
    try {
      const blob = new Blob([JSON.stringify(body)], { type: 'text/plain' });
      if (navigator.sendBeacon(ENDPOINT, blob)) return;
    } catch (e) {}
  }
  postEvent(body).catch(() => {});
}
function scheduleDetails() {
  clearTimeout(detailsTimer);
  detailsTimer = setTimeout(() => {
    const gate = $('gate');
    if (!gate || gate.hidden) return;
    postReach(clean($('sessionCode').value), 'facilitator_details', false);
  }, 2000);
}
function markUsed() {
  if (usedMarked) return;
  const code = activeCode();
  if (!code) return;
  usedMarked = true;
  postReach(code, 'used', false);
}

function flushVital() {
  if (!pendingVital) return;
  const pending = pendingVital;
  pendingVital = null;
  clearTimeout(vitalTimer);
  lastVital = pending.sig;
  sendCheckpoint(pending.action, pending.extra);
}
function note(action, snap) {
  const extra = {};
  const copy = ['rhythm', 'hr', 'spo2', 'sys', 'dia', 'rr', 'etco2', 'tempF', 'alarm', 'standby', 'stepName', 'stepAct', 'preset', 'control', 'direction', 'choice', 'liveOn'];
  copy.forEach((k) => {
    if (!snap || snap[k] === undefined || snap[k] === '') return;
    extra[k] = typeof snap[k] === 'string' ? clip(snap[k], 40) : snap[k];
  });
  scheduleResumeSave();
  if (action === 'vitals' || action === 'standby') {
    const sig = action + JSON.stringify(extra);
    if (sig === lastVital) return;
    clearTimeout(vitalTimer);
    pendingVital = { action: action, extra: extra, sig: sig };
    vitalTimer = setTimeout(flushVital, 2000);
    markUsed();
    return;
  }
  flushVital();
  if (action === 'simulation_started') sendStarted(extra);
  sendCheckpoint(action, extra);
  markUsed();
}
function opened(role) {
  if (role !== 'monitor' && role !== 'controller') return;
  if (openedRoles[role]) return;
  openedRoles[role] = true;
  sendCheckpoint('opened', { deviceRole: role });
  markUsed();
}
function leave() {
  if (exited) return;
  const gate = $('gate');
  if (gate && !gate.hidden) {
    exited = true;
    clearTimeout(detailsTimer);
    clearTimeout(vitalTimer);
    postReach(clean($('sessionCode').value), 'facilitator_details', true);
    return;
  }
  const mode = document.body.dataset.mode;
  if (mode !== 'monitor' && mode !== 'controller') return;
  const code = activeCode();
  const id = ensureClient();
  if (!code || !id) return;
  exited = true;
  flushVital();
  const metadata = Object.assign({ kind: 'monitor', action: 'exited' }, personMeta(readStore() || {}));
  metadata.deviceRole = mode;
  const body = eventBody('case_exited', `mon.${code}.${id}.exit`, metadata);
  try {
    const blob = new Blob([JSON.stringify(body)], { type: 'text/plain' });
    if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, blob)) return;
  } catch (e) {}
  postEvent(body).catch(() => {});
}

window.SimBoxMonitorAnalytics = { note, opened, rememberScreen, announceUrl, openCurrentScreen, clearStore, applyPendingSnapshot, scheduleResumeSave };

function formPerson() {
  return {
    code: clean($('sessionCode').value),
    clientId: clientId(),
    role: 'facilitator',
    email: clip($('gateEmail').value, 64).toLowerCase(),
    participants: Math.round(Number($('gateCount').value)),
    at: new Date().toISOString(),
  };
}
function invalid(person) {
  if (!EMAIL_RE.test(person.email) || person.email.length > 64) return 'Enter an email of 64 characters or fewer.';
  if (!Number.isInteger(person.participants) || person.participants < 0 || person.participants > 25) return 'Choose the number of Participants.';
  if (!ROOM_RE.test(person.code)) return 'Use a session code of 6 to 8 letters or numbers.';
  return '';
}
function prefill(saved) {
  if (!saved || saved.joined) return;
  if (saved.email) $('gateEmail').value = saved.email;
  if (saved.participants >= 0 && saved.participants <= 25) $('gateCount').value = String(saved.participants);
}
function enter(code, role) {
  $('gate').hidden = true;
  const room = window.SimBoxMonitorRoom;
  if (!room) return;
  room.lock(code);
  if (role === 'monitor' || role === 'controller') room.open(role);
  else {
    $('landing').hidden = false;
    rememberScreen('landing');
    try {
      const resume = new URLSearchParams(location.search).get('resume');
      const query = resume ? `?room=${code}&resume=${encodeURIComponent(resume)}` : `?room=${code}`;
      history.replaceState(null, '', `${location.pathname}${query}`);
    } catch (e) {}
    postReach(code, 'main_screen', false);
  }
  announceUrl();
}

function goFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) return;
  const req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
  if (!req) return;
  try {
    const pending = req.call(el);
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (e) {}
}

async function submit(ev) {
  ev.preventDefault();
  const err = $('gateErr');
  const person = formPerson();
  const problem = invalid(person);
  if (problem) { err.textContent = problem; return; }
  // Fullscreen has to start in this click, before the recording request.
  goFullscreen();
  clearTimeout(detailsTimer);
  const btn = $('gateSubmit');
  btn.disabled = true;
  err.textContent = 'Recording this session…';
  const metadata = {
    kind: 'roster',
    action: 'registered',
    personRole: person.role,
    personEmail: person.email,
    participantCount: person.participants,
  };
  try {
    person.resume = resumeToken();
    person.screen = 'landing';
    writeStore(person);
    saveResume();
    await postEvent(eventBody('case_checkpoint', `mon.${person.code}.${person.clientId}.roster`, metadata));
    const params = new URLSearchParams(location.search);
    const role = params.get('role');
    enter(person.code, role === 'monitor' || role === 'controller' ? role : '');
  } catch (e) {
    clearStore();
    err.textContent = 'Could not record this session. Check the connection and try again.';
    btn.disabled = false;
    scheduleDetails();
  }
}

async function boot() {
  const params = new URLSearchParams(location.search);
  const urlRoom = clean(params.get('room'));
  const urlRole = params.get('role');
  const resume = String(params.get('resume') || '');
  let saved = readStore();
  const change = $('changeSession');
  if (change) change.addEventListener('click', () => {
    clearStore();
    location.href = location.pathname;
  });
  document.querySelectorAll('[data-phone-full]').forEach((btn) => {
    btn.addEventListener('click', openCurrentScreen);
  });
  $('gateForm').addEventListener('submit', submit);
  window.addEventListener('pagehide', () => {
    saveResume();
    if (!handingOff) leave();
  });
  setInterval(() => { if (readStore()) saveResume(); }, 8000);
  announceUrl();
  if (RESUME_RE.test(resume)) {
    try {
      const row = await loadResume(resume);
      if (row) {
        const screen = row.screen === 'monitor' || row.screen === 'controller' ? row.screen : '';
        const started = Date.parse(row.started_at || '');
        const keptClient = typeof row.client_id === 'string' && /^[A-Za-z0-9]{2,20}$/.test(row.client_id)
          ? row.client_id
          : ((saved && saved.clientId) || clientId());
        writeStore({
          code: row.room,
          clientId: keptClient,
          role: 'facilitator',
          email: clip(row.email, 64).toLowerCase(),
          participants: Math.round(Number(row.participants)),
          at: Number.isFinite(started) ? new Date(started).toISOString() : new Date().toISOString(),
          screen: screen || 'landing',
          resume,
        });
        pendingSnapshot = (row.state || row.steps) ? { state: row.state, steps: row.steps } : null;
        enter(row.room, screen);
        return;
      }
    } catch (e) {}
  }
  const pendingRole = urlRole === 'monitor' || urlRole === 'controller' ? urlRole : '';
  // A QR code or controller link already names the room and the screen. Open it.
  // A visit with no role is the facilitator, even if a room code is in the address.
  if (urlRoom && ROOM_RE.test(urlRoom) && pendingRole) {
    enter(urlRoom, pendingRole);
    return;
  }
  if (saved && saved.code && !saved.joined && ROOM_RE.test(saved.code) && (!urlRoom || urlRoom === saved.code)) {
    const screen = saved.screen === 'monitor' || saved.screen === 'controller' ? saved.screen : '';
    enter(saved.code, screen);
    return;
  }
  $('sessionCode').value = newCode();
  prefill(saved);
  scheduleDetails();
}

window.SimBoxMonitorBoot = boot;
if (window.SimBoxMonitorRoom) boot();
})();
