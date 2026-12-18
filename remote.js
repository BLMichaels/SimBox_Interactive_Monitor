(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_RE = /^[A-Z0-9]{6,8}$/;

function newCode() {
  const a = new Uint32Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => ALPH[n % ALPH.length]).join('');
}
const clean = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

const params = new URLSearchParams(location.search);
const input = $('roomInput');
input.value = clean(params.get('room')) || newCode();
input.addEventListener('input', () => { const p = input.selectionStart; input.value = clean(input.value); input.setSelectionRange(p, p); $('landErr').textContent = ''; });
$('newCode').addEventListener('click', () => { input.value = newCode(); input.focus(); });

function pick(role) {
  const code = clean(input.value);
  if (!ROOM_RE.test(code)) { $('landErr').textContent = 'Use a room code of 6 to 8 letters or numbers.'; input.focus(); return; }
  start(role, code);
}
$('asMonitor').addEventListener('click', () => pick('monitor'));
$('asController').addEventListener('click', () => pick('controller'));
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick('controller'); });


/* ---------- share the controller link ---------- */
function controllerLink(code) {
  return `${location.origin}${location.pathname}?room=${code}&role=controller`;
}
function openShare(code) {
  if (!ROOM_RE.test(code)) { $('landErr').textContent = 'Use a room code of 6 to 8 letters or numbers.'; input.focus(); return; }
  const link = controllerLink(code);
  $('shRoom').textContent = code;
  $('shLink').value = link;
  $('shMsg').textContent = '';
  try {
    const qr = window.qrcode(0, 'M'); qr.addData(link); qr.make();
    $('shQr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) { $('shQr').textContent = 'Could not draw the QR code. Use Copy link instead.'; }
  $('shareModal').hidden = false;
  $('shClose').focus();
}
function closeShare() { $('shareModal').hidden = true; }
function drawLandQr() {
  const code = clean(input.value);
  const box = $('landQr');
  if (!ROOM_RE.test(code)) { box.innerHTML = ''; return; }
  try { const qr = window.qrcode(0, 'M'); qr.addData(controllerLink(code)); qr.make(); box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch (e) { box.innerHTML = ''; }
}
input.addEventListener('input', drawLandQr);
$('newCode').addEventListener('click', drawLandQr);
window.__qrReady = drawLandQr;
drawLandQr();

let fittingLanding = false;
function fitLanding() {
  if (fittingLanding) return;
  fittingLanding = true;
  document.querySelectorAll('.landing').forEach((land) => {
    if (land.hidden) { land.style.zoom = ''; return; }
    land.style.zoom = '1';
    const needed = land.scrollHeight;
    const avail = window.innerHeight || land.clientHeight;
    const scale = needed > avail + 2 ? Math.max(window.innerWidth > 520 ? 0.72 : 0.7, Math.min(1, avail / needed)) : 1;
    land.style.zoom = scale === 1 ? '' : String(Math.round(scale * 1000) / 1000);
  });
  fittingLanding = false;
}
window.addEventListener('resize', fitLanding);
if (window.ResizeObserver) {
  document.querySelectorAll('.landing').forEach((land) => new ResizeObserver(fitLanding).observe(land));
}
new MutationObserver(fitLanding).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['hidden'] });
fitLanding();
$('landShare').addEventListener('click', () => openShare(clean(input.value)));
$('ctlShare').addEventListener('click', () => openShare(room));
function goHome() {
  if (window.SimBoxMonitorAnalytics && window.SimBoxMonitorAnalytics.rememberScreen) window.SimBoxMonitorAnalytics.rememberScreen('landing');
  location.href = location.pathname;
}
$('ctlHome').addEventListener('click', goHome);
$('monHome').addEventListener('click', goHome);
$('shClose').addEventListener('click', closeShare);
$('shareModal').addEventListener('click', (e) => { if (e.target === $('shareModal')) closeShare(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('shareModal').hidden) closeShare(); });
async function copyLink() {
  const link = $('shLink').value;
  try { await navigator.clipboard.writeText(link); }
  catch (e) { $('shLink').select(); document.execCommand('copy'); }
  $('shMsg').textContent = 'Link copied.';
}
$('shCopy').addEventListener('click', copyLink);
$('shShare').addEventListener('click', async () => {
  const link = $('shLink').value;
  if (navigator.share) {
    try { await navigator.share({ title: 'SimBox Interactive Monitor controller', text: 'Open the controller for room ' + $('shRoom').textContent, url: link }); } catch (e) { /* cancelled */ }
  } else { copyLink(); }
});

/* ---------- connection ---------- */
/* GitHub Pages and the Wix embed have no local WebSocket server. Production rooms
   relay through Supabase Realtime. localhost still uses server.py. */
const SUPABASE_URL = 'https://ututhxkwvhpnoyrfjzbu.supabase.co';
const SUPABASE_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV0dXRoeGt3dmhwbm95cmZqemJ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcxNjM0ODEsImV4cCI6MjEwMjczOTQ4MX0.f9OVkWyDMqxwUx7lH6nyrjKMGjp2xUPIChWlgKbFpDc';

let ws = null, channel = null, role = null, room = null, retry = 0, joined = false;
const peers = { monitors: 0, controllers: 0 };

function localDev() {
  const h = location.hostname;
  return h === 'localhost' || h === '127.0.0.1';
}

function wsUrl() {
  return 'ws://localhost:8000/ws';
}

function send(msg) {
  if (channel && joined) {
    channel.send({ type: 'broadcast', event: 'simbox', payload: msg });
    return true;
  }
  if (ws && ws.readyState === 1 && joined) { ws.send(JSON.stringify(msg)); return true; }
  return false;
}

function status(state) {
  const other = role === 'controller' ? peers.monitors : peers.controllers;
  const noun = role === 'controller' ? 'monitor' : 'controller';
  let txt, cls;
  if (state === 'down') { txt = 'Reconnecting'; cls = 'bad'; }
  else if (state === 'connecting') { txt = 'Connecting'; cls = 'wait'; }
  else if (other > 0) { txt = other === 1 ? `${noun[0].toUpperCase() + noun.slice(1)} connected` : `${other} ${noun}s connected`; cls = 'ok'; }
  else { txt = `Waiting for ${noun}`; cls = 'wait'; }
  if (role === 'controller') { $('cbText').textContent = txt; $('cbDot').className = 'dot ' + cls; }
  else { $('mcText').textContent = `Room ${room} · ${txt}`; $('mcDot').className = 'dot ' + cls; }
}

function handleMessage(m) {
  const MON = window.MON;
  if (!MON || !m || typeof m !== 'object') return;
  if (m.t === 'hello') {
    joined = true;
    if (m.state) MON.applyRemote(m.state, true);
    else if (role === 'controller') MON.pushState(true);
    if (role === 'controller') {
      if (Array.isArray(m.steps) && m.steps.length) MON.setSteps(m.steps);
      else if (MON.hasSteps()) MON.pushSteps();
    }
    status('up');
  } else if (m.t === 'state' && m.s) MON.applyRemote(m.s, !!m.instant);
  else if (m.t === 'steps' && role === 'controller') MON.setSteps(m.steps);
  else if (m.t === 'cmd' && role === 'monitor') MON.cmd(m.c);
  else if (m.t === 'need' && role === 'controller') {
    MON.pushState(true);
    if (MON.hasSteps()) MON.pushSteps();
  } else if (m.t === 'peers') { peers.monitors = m.monitors | 0; peers.controllers = m.controllers | 0; status('up'); }
}

function countPresence(state) {
  let monitors = 0, controllers = 0;
  Object.keys(state || {}).forEach((key) => {
    (state[key] || []).forEach((meta) => {
      if (meta.role === 'monitor') monitors += 1;
      if (meta.role === 'controller') controllers += 1;
    });
  });
  peers.monitors = monitors;
  peers.controllers = controllers;
  if (joined) status('up');
}

function connectSupabase() {
  status('connecting');
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    status('down');
    const err = $('landErr');
    if (err) err.textContent = 'Could not load the connection library. Refresh and try again.';
    return;
  }
  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const next = client.channel('simbox-monitor:' + room, {
    config: { broadcast: { self: false }, presence: { key: role + '-' + Math.random().toString(36).slice(2, 8) } },
  });
  channel = next;
  next
    .on('broadcast', { event: 'simbox' }, ({ payload }) => { if (channel !== next) return; handleMessage(payload); })
    .on('presence', { event: 'sync' }, () => { if (channel === next) countPresence(next.presenceState()); })
    .subscribe(async (name) => {
      if (channel !== next) return;
      if (name === 'SUBSCRIBED') {
        joined = true;
        retry = 0;
        try { await next.track({ role, at: Date.now() }); } catch (e) {}
        next.send({ type: 'broadcast', event: 'simbox', payload: { t: 'need' } });
        if (role === 'controller' && window.MON) {
          window.MON.pushState(true);
          if (window.MON.hasSteps()) window.MON.pushSteps();
        }
        status('up');
      } else if (name === 'CHANNEL_ERROR' || name === 'TIMED_OUT' || name === 'CLOSED') {
        if (channel !== next) return;
        channel = null;
        joined = false;
        status('down');
        try { next.unsubscribe(); } catch (e) {}
        later();
      }
    });
}

function connectLocal() {
  status('connecting');
  clearTimeout(timer);
  let sock;
  try { sock = new WebSocket(wsUrl()); } catch (e) { return later(); }
  ws = sock; joined = false;
  sock.onopen = () => { if (ws !== sock) return; retry = 0; sock.send(JSON.stringify({ t: 'join', room, role })); };
  sock.onmessage = (ev) => {
    if (ws !== sock) return;
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    handleMessage(m);
  };
  sock.onclose = () => { if (ws !== sock) return; joined = false; status('down'); later(); };
  sock.onerror = () => { try { sock.close(); } catch (e) {} };
}

function connect() {
  if (localDev()) connectLocal();
  else connectSupabase();
}
let timer = null, hiddenAt = 0;
function later() { clearTimeout(timer); retry = Math.min(retry + 1, 6); timer = setTimeout(connect, 600 * retry); }
// reconnect right away when the device wakes up or the network returns
function reconnectNow() {
  if (!role) return;
  const oldWs = ws; ws = null;
  const oldCh = channel; channel = null;
  joined = false;
  try { if (oldWs) oldWs.close(); } catch (e) {}
  try { if (oldCh) oldCh.unsubscribe(); } catch (e) {}
  retry = 0; connect();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  const wsDown = !ws || ws.readyState !== 1;
  const chDown = !channel;
  if (role && ((localDev() ? wsDown : chDown) || !joined || Date.now() - hiddenAt > 3000)) reconnectNow();
});
window.addEventListener('online', () => { if (role) reconnectNow(); });
window.addEventListener('pageshow', (e) => { if (e.persisted && role) reconnectNow(); });
setInterval(() => { if (joined) send({ t: 'ping' }); }, 20000);

function start(r, code) {
  role = r; room = code;
  if (window.SimBoxMonitorAnalytics && window.SimBoxMonitorAnalytics.rememberScreen) window.SimBoxMonitorAnalytics.rememberScreen(r);
  if (role === 'monitor') { try { window.__ac = new (window.AudioContext || window.webkitAudioContext)(); window.__ac.resume(); } catch (e) {} }
  try {
    const resume = new URLSearchParams(location.search).get('resume');
    const query = resume
      ? `?room=${code}&role=${r}&resume=${encodeURIComponent(resume)}`
      : `?room=${code}&role=${r}`;
    history.replaceState(null, '', `${location.pathname}${query}`);
  } catch (e) {}
  if (window.SimBoxMonitorAnalytics && window.SimBoxMonitorAnalytics.announceUrl) window.SimBoxMonitorAnalytics.announceUrl();
  document.body.dataset.mode = role;
  document.body.dataset.room = room;
  document.body.classList.add(role);
  $('landing').hidden = true;
  $('viewport').hidden = false;
  if (role === 'controller') { $('ctlBar').hidden = false; $('cbRoom').textContent = room; }
  else { $('monChip').hidden = false; }
  window.REMOTE = { role, room, send };
  const s = document.createElement('script');
  s.src = 'app.js?v=' + (window.__V || Date.now().toString(36));
  s.onload = () => {
    connect();
    if (window.SimBoxMonitorAnalytics && window.SimBoxMonitorAnalytics.applyPendingSnapshot) {
      window.SimBoxMonitorAnalytics.applyPendingSnapshot();
    }
  };
  document.body.appendChild(s);
  if (window.SimBoxMonitorAnalytics) window.SimBoxMonitorAnalytics.opened(role);
}

function lockCode(code) {
  const c = clean(code);
  input.value = c;
  input.readOnly = true;
  $('newCode').hidden = true;
  drawLandQr();
}
window.SimBoxMonitorRoom = {
  lock: lockCode,
  open: pick,
  code: () => clean(input.value),
};
if (typeof window.SimBoxMonitorBoot === 'function') window.SimBoxMonitorBoot();
})();
