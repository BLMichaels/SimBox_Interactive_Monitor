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
$('landShare').addEventListener('click', () => openShare(clean(input.value)));
$('ctlShare').addEventListener('click', () => openShare(room));
function goHome() { location.href = location.pathname; }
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
let ws = null, role = null, room = null, retry = 0, joined = false;
const peers = { monitors: 0, controllers: 0 };

function wsUrl() {
  const base = '__PORT_8000__';
  if (base.startsWith('__')) return 'ws://localhost:8000/ws';
  const dir = location.pathname.replace(/\/[^/]*$/, '');
  return `${location.origin.replace(/^http/, 'ws')}${dir}/${base}/ws`;
}

function send(msg) {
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

function connect() {
  status('connecting');
  try { ws = new WebSocket(wsUrl()); } catch (e) { return later(); }
  ws.onopen = () => { retry = 0; ws.send(JSON.stringify({ t: 'join', room, role })); };
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    const MON = window.MON; if (!MON) return;
    if (m.t === 'hello') {
      joined = true;
      if (m.state) MON.applyRemote(m.state, true);
      else if (role === 'controller') MON.pushState(true);
      if (role === 'controller') {
        if (Array.isArray(m.steps) && m.steps.length) MON.setSteps(m.steps);
        else if (MON.hasSteps()) MON.pushSteps(); // the room lost its steps (for example after a restart), so restore them from this controller
      }
      status('up');
    } else if (m.t === 'state' && m.s) MON.applyRemote(m.s, !!m.instant);
    else if (m.t === 'steps' && role === 'controller') MON.setSteps(m.steps);
    else if (m.t === 'cmd' && role === 'monitor') MON.cmd(m.c);
    else if (m.t === 'peers') { peers.monitors = m.monitors | 0; peers.controllers = m.controllers | 0; status('up'); }
  };
  ws.onclose = () => { joined = false; status('down'); later(); };
  ws.onerror = () => { try { ws.close(); } catch (e) {} };
}
function later() { retry = Math.min(retry + 1, 6); setTimeout(connect, 600 * retry); }

function start(r, code) {
  role = r; room = code;
  if (role === 'monitor') { try { window.__ac = new (window.AudioContext || window.webkitAudioContext)(); window.__ac.resume(); } catch (e) {} }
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
  s.onload = connect;
  document.body.appendChild(s);
}

const qRole = params.get('role');
if ((qRole === 'monitor' || qRole === 'controller') && ROOM_RE.test(clean(params.get('room')))) start(qRole, clean(params.get('room')));
})();
