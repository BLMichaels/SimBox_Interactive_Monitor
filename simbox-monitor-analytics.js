(() => {
'use strict';

const ENDPOINT = 'https://ututhxkwvhpnoyrfjzbu.supabase.co/functions/v1/record-simbox-event';
const CASE_KEY = 'SimBox_Interactive_Monitor';
const APP_VERSION = '1.0.0';
const STORE = 'simbox-monitor-roster';
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_RE = /^[A-Z0-9]{6,8}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORG_TYPES = ['hospital', 'academic', 'ems', 'urgent_care', 'other', 'unaffiliated'];

const $ = (id) => document.getElementById(id);
const clean = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const clip = (v, n) => String(v || '').trim().slice(0, n);

function newCode() {
  const a = new Uint32Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => ALPH[n % ALPH.length]).join('');
}
function readStore() {
  try { return JSON.parse(sessionStorage.getItem(STORE) || 'null'); } catch (e) { return null; }
}
function writeStore(row) {
  sessionStorage.setItem(STORE, JSON.stringify(row));
}
function clientId() {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => n.toString(36)).join('').slice(0, 10);
}
function deviceType() {
  const w = Math.min(window.screen.width || 0, window.screen.height || 0);
  if (w && w < 700) return 'mobile';
  if (w && w < 1100) return 'tablet';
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
  const meta = {
    personRole: person.role === 'participant' ? 'participant' : 'facilitator',
  };
  const email = clip(person.email, 64);
  if (email) meta.personEmail = email;
  return meta;
}

let seq = 0;
let vitalTimer = null;
let lastVital = '';
let exited = false;
const openedRoles = {};

function eventBody(type, eventKey, metadata) {
  const person = readStore() || {};
  return {
    event_type: type,
    case_key: CASE_KEY,
    session_id: person.code,
    event_key: eventKey,
    occurred_at: new Date().toISOString(),
    elapsed_seconds: elapsed(person),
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
  const person = readStore();
  if (!person || !person.code || !person.clientId) return;
  seq += 1;
  const metadata = Object.assign({ kind: 'monitor', action: clip(action, 32) }, personMeta(person), extra || {});
  const mode = document.body.dataset.mode;
  if (mode === 'monitor' || mode === 'controller') metadata.deviceRole = mode;
  const key = `mon.${person.code}.${person.clientId}.${Date.now().toString(36)}.${seq}`;
  postEvent(eventBody('case_checkpoint', key, metadata)).catch(() => {});
}
function sendStarted(extra) {
  const person = readStore();
  if (!person || !person.code) return;
  const metadata = Object.assign({ kind: 'monitor', action: 'simulation_started' }, personMeta(person), extra || {});
  metadata.deviceRole = 'controller';
  postEvent(eventBody('case_started', `mon.${person.code}.started`, metadata)).catch(() => {});
}

function note(action, snap) {
  const extra = {};
  const copy = ['rhythm', 'hr', 'spo2', 'sys', 'dia', 'rr', 'etco2', 'tempF', 'alarm', 'standby', 'stepName', 'stepAct', 'preset'];
  copy.forEach((k) => {
    if (!snap || snap[k] === undefined || snap[k] === '') return;
    extra[k] = typeof snap[k] === 'string' ? clip(snap[k], 40) : snap[k];
  });
  if (action === 'vitals' || action === 'standby') {
    const sig = action + JSON.stringify(extra);
    if (sig === lastVital) return;
    clearTimeout(vitalTimer);
    vitalTimer = setTimeout(() => {
      lastVital = sig;
      sendCheckpoint(action, extra);
    }, 2000);
    return;
  }
  if (action === 'simulation_started') sendStarted(extra);
  sendCheckpoint(action, extra);
}
function opened(role) {
  if (role !== 'monitor' && role !== 'controller') return;
  if (openedRoles[role]) return;
  openedRoles[role] = true;
  sendCheckpoint('opened', { deviceRole: role });
}
function leave() {
  if (exited) return;
  const person = readStore();
  if (!person || !person.code) return;
  exited = true;
  clearTimeout(vitalTimer);
  const metadata = Object.assign({ kind: 'monitor', action: 'exited' }, personMeta(person));
  const mode = document.body.dataset.mode;
  if (mode === 'monitor' || mode === 'controller') metadata.deviceRole = mode;
  const body = eventBody('case_exited', `mon.${person.code}.${person.clientId}.exit`, metadata);
  try {
    const blob = new Blob([JSON.stringify(body)], { type: 'text/plain' });
    if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, blob)) return;
  } catch (e) {}
  postEvent(body).catch(() => {});
}

window.SimBoxMonitorAnalytics = { note, opened };

function syncOrgFields() {
  const type = $('gateOrgType').value;
  const unaffiliated = type === 'unaffiliated';
  $('gateOrgWrap').hidden = unaffiliated;
  $('gateOrg').required = !unaffiliated;
  const labels = {
    hospital: 'Hospital name',
    academic: 'Institution name',
    ems: 'Agency name',
    urgent_care: 'Urgent care name',
    other: 'Organization name',
  };
  $('gateOrgLabel').textContent = labels[type] || 'Organization name';
}
function formPerson() {
  const orgType = $('gateOrgType').value;
  const orgName = orgType === 'unaffiliated' ? 'Unaffiliated' : clip($('gateOrg').value, 64);
  return {
    code: clean($('sessionCode').value),
    clientId: clientId(),
    role: 'facilitator',
    name: clip($('gateName').value, 64),
    email: clip($('gateEmail').value, 64).toLowerCase(),
    city: clip($('gateCity').value, 64),
    region: clip($('gateState').value, 8),
    orgType,
    organization: orgName,
    participants: Math.round(Number($('gateCount').value)),
    at: new Date().toISOString(),
  };
}
function invalid(person) {
  if (person.name.length < 2) return 'Enter your full name.';
  if (!EMAIL_RE.test(person.email) || person.email.length > 64) return 'Enter an email of 64 characters or fewer.';
  if (person.city.length < 2) return 'Enter the city.';
  if (!person.region) return 'Choose a state.';
  if (!ORG_TYPES.includes(person.orgType)) return 'Choose an organization type.';
  if (person.orgType !== 'unaffiliated' && person.organization.length < 2) return 'Enter the organization name.';
  if (!Number.isInteger(person.participants) || person.participants < 1 || person.participants > 500) return 'Enter the number of participants, from 1 to 500.';
  if (!ROOM_RE.test(person.code)) return 'Use a session code of 6 to 8 letters or numbers.';
  return '';
}
function prefill(saved) {
  if (!saved || saved.joined) return;
  if (saved.name) $('gateName').value = saved.name;
  if (saved.email) $('gateEmail').value = saved.email;
  if (saved.city) $('gateCity').value = saved.city;
  if (saved.region) $('gateState').value = saved.region;
  if (saved.orgType) $('gateOrgType').value = saved.orgType;
  if (saved.organization && saved.organization !== 'Unaffiliated') $('gateOrg').value = saved.organization;
  else if (saved.hospital) $('gateOrg').value = saved.hospital;
  if (saved.participants) $('gateCount').value = String(saved.participants);
  syncOrgFields();
}
function joinStore(code) {
  const existing = readStore();
  if (existing && existing.code === code && existing.clientId && !existing.joined) return existing;
  const person = {
    code,
    clientId: (existing && existing.code === code && existing.clientId) ? existing.clientId : clientId(),
    role: 'facilitator',
    joined: true,
    at: new Date().toISOString(),
  };
  writeStore(person);
  return person;
}
function enter(code, role) {
  $('gate').hidden = true;
  const room = window.SimBoxMonitorRoom;
  if (!room) return;
  room.lock(code);
  if (role === 'monitor' || role === 'controller') room.open(role);
  else $('landing').hidden = false;
}

async function submit(ev) {
  ev.preventDefault();
  const err = $('gateErr');
  const person = formPerson();
  const problem = invalid(person);
  if (problem) { err.textContent = problem; return; }
  const btn = $('gateSubmit');
  btn.disabled = true;
  err.textContent = 'Recording this session…';
  const metadata = {
    kind: 'roster',
    action: 'registered',
    personRole: person.role,
    personName: person.name,
    personEmail: person.email,
    personCity: person.city,
    personRegion: person.region,
    personOrgType: person.orgType,
    personOrganization: person.organization,
    participantCount: person.participants,
  };
  try {
    writeStore(person);
    await postEvent(eventBody('case_checkpoint', `mon.${person.code}.${person.clientId}.roster`, metadata));
    const params = new URLSearchParams(location.search);
    const role = params.get('role');
    enter(person.code, role === 'monitor' || role === 'controller' ? role : '');
  } catch (e) {
    sessionStorage.removeItem(STORE);
    err.textContent = 'Could not record this session. Check the connection and try again.';
    btn.disabled = false;
  }
}

function boot() {
  const params = new URLSearchParams(location.search);
  const urlRoom = clean(params.get('room'));
  const urlRole = params.get('role');
  const saved = readStore();
  const change = $('changeSession');
  if (change) change.addEventListener('click', () => {
    sessionStorage.removeItem(STORE);
    location.href = location.pathname;
  });
  $('newSession').addEventListener('click', () => {
    $('sessionCode').value = newCode();
    $('gateErr').textContent = '';
  });
  $('sessionCode').addEventListener('input', () => {
    const el = $('sessionCode');
    const p = el.selectionStart;
    el.value = clean(el.value);
    if (p != null) el.setSelectionRange(p, p);
  });
  $('gateForm').addEventListener('submit', submit);
  $('gateOrgType').addEventListener('change', syncOrgFields);
  $('showJoin').addEventListener('click', () => {
    $('gateForm').hidden = true;
    $('joinForm').hidden = false;
    $('joinCode').value = clean($('sessionCode').value);
    $('joinErr').textContent = '';
    $('joinCode').focus();
  });
  $('backToSetup').addEventListener('click', () => {
    $('joinForm').hidden = true;
    $('gateForm').hidden = false;
  });
  $('joinCode').addEventListener('input', () => {
    const el = $('joinCode');
    const p = el.selectionStart;
    el.value = clean(el.value);
    if (p != null) el.setSelectionRange(p, p);
  });
  $('joinForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const code = clean($('joinCode').value);
    if (!ROOM_RE.test(code)) { $('joinErr').textContent = 'Use a session code of 6 to 8 letters or numbers.'; return; }
    joinStore(code);
    const role = urlRole === 'monitor' || urlRole === 'controller' ? urlRole : '';
    enter(code, role);
  });
  window.addEventListener('pagehide', leave);
  const pendingRole = urlRole === 'monitor' || urlRole === 'controller' ? urlRole : '';
  if (urlRoom && ROOM_RE.test(urlRoom)) {
    if (!(saved && saved.code === urlRoom && saved.clientId && !saved.joined)) joinStore(urlRoom);
    enter(urlRoom, pendingRole);
    return;
  }
  if (saved && saved.code && ROOM_RE.test(saved.code)) {
    enter(saved.code, pendingRole);
    return;
  }
  $('sessionCode').value = newCode();
  prefill(saved);
}

window.SimBoxMonitorBoot = boot;
if (window.SimBoxMonitorRoom) boot();
})();
