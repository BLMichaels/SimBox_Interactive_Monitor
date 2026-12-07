(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_RE = /^[A-Z0-9]{6,8}$/;

/* Public SimBox Analytics project — anon key is safe in the browser. Used as the
   monitor↔controller relay so the app works on GitHub Pages / Wix without localhost. */
const SUPABASE_URL = 'https://ututhxkwvhpnoyrfjzbu.supabase.co';
const SUPABASE_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV0dXRoeGt3dmhwbm95cmZqemJ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcxNjM0ODEsImV4cCI6MjEwMjczOTQ4MX0.f9OVkWyDMqxwUx7lH6nyrjKMGjp2xUPIChWlgKbFpDc';

function newCode() {
  const a = new Uint32Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => ALPH[n % ALPH.length]).join('');
}
const clean = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

const params = new URLSearchParams(location.search);
const input = $('roomInput');
input.value = clean(params.get('room')) || newCode();
input.addEventListener('input', () => {
  const p = input.selectionStart;
  input.value = clean(input.value);
  input.setSelectionRange(p, p);
  $('landErr').textContent = '';
});
$('newCode').addEventListener('click', () => {
  input.value = newCode();
  input.focus();
});

function pick(role) {
  const code = clean(input.value);
  if (!ROOM_RE.test(code)) {
    $('landErr').textContent = 'Use a room code of 6 to 8 letters or numbers.';
    input.focus();
    return;
  }
  start(role, code);
}
$('asMonitor').addEventListener('click', () => pick('monitor'));
$('asController').addEventListener('click', () => pick('controller'));
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') pick('controller');
});

/* ---------- share the controller link ---------- */
function controllerLink(code) {
  // Prefer a top-level URL so phones are not stuck inside the Wix iframe.
  return `${location.origin}${location.pathname}?room=${code}&role=controller`;
}
function openShare(code) {
  if (!ROOM_RE.test(code)) {
    $('landErr').textContent = 'Use a room code of 6 to 8 letters or numbers.';
    input.focus();
    return;
  }
  const link = controllerLink(code);
  $('shRoom').textContent = code;
  $('shLink').value = link;
  $('shMsg').textContent = '';
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    $('shQr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) {
    $('shQr').textContent = 'Could not draw the QR code. Use Copy link instead.';
  }
  $('shareModal').hidden = false;
  $('shClose').focus();
}
function closeShare() {
  $('shareModal').hidden = true;
}
$('landShare').addEventListener('click', () => openShare(clean(input.value)));
$('ctlShare').addEventListener('click', () => openShare(room));
function goHome() {
  location.href = location.pathname;
}
$('ctlHome').addEventListener('click', goHome);
$('monHome').addEventListener('click', goHome);
$('shClose').addEventListener('click', closeShare);
$('shareModal').addEventListener('click', (e) => {
  if (e.target === $('shareModal')) closeShare();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('shareModal').hidden) closeShare();
});
async function copyLink() {
  const link = $('shLink').value;
  try {
    await navigator.clipboard.writeText(link);
  } catch (e) {
    $('shLink').select();
    document.execCommand('copy');
  }
  $('shMsg').textContent = 'Link copied.';
}
$('shCopy').addEventListener('click', copyLink);
$('shShare').addEventListener('click', async () => {
  const link = $('shLink').value;
  if (navigator.share) {
    try {
      await navigator.share({
        title: 'SimBox Interactive Monitor controller',
        text: 'Open the controller for room ' + $('shRoom').textContent,
        url: link,
      });
    } catch (e) {
      /* cancelled */
    }
  } else {
    copyLink();
  }
});

/* ---------- connection ---------- */
let role = null;
let room = null;
let joined = false;
let sendFn = () => false;
const peers = { monitors: 0, controllers: 0 };

function localDev() {
  const h = location.hostname;
  return h === 'localhost' || h === '127.0.0.1';
}

function status(state) {
  const other = role === 'controller' ? peers.monitors : peers.controllers;
  const noun = role === 'controller' ? 'monitor' : 'controller';
  let txt;
  let cls;
  if (state === 'down') {
    txt = 'Reconnecting';
    cls = 'bad';
  } else if (state === 'connecting') {
    txt = 'Connecting';
    cls = 'wait';
  } else if (other > 0) {
    txt = other === 1 ? `${noun[0].toUpperCase() + noun.slice(1)} connected` : `${other} ${noun}s connected`;
    cls = 'ok';
  } else {
    txt = `Waiting for ${noun}`;
    cls = 'wait';
  }
  if (role === 'controller') {
    $('cbText').textContent = txt;
    $('cbDot').className = 'dot ' + cls;
  } else {
    $('mcText').textContent = `Room ${room} · ${txt}`;
    $('mcDot').className = 'dot ' + cls;
  }
}

function countPresence(state) {
  let monitors = 0;
  let controllers = 0;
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
  } else if (m.t === 'peers') {
    peers.monitors = m.monitors | 0;
    peers.controllers = m.controllers | 0;
    status('up');
  }
}

/* Local python server.py (ws://localhost:8000) for development only. */
function connectLocalWs() {
  let ws = null;
  let retry = 0;
  function wsUrl() {
    return 'ws://localhost:8000/ws';
  }
  function later() {
    retry = Math.min(retry + 1, 6);
    setTimeout(connect, 600 * retry);
  }
  function connect() {
    status('connecting');
    try {
      ws = new WebSocket(wsUrl());
    } catch (e) {
      return later();
    }
    ws.onopen = () => {
      retry = 0;
      ws.send(JSON.stringify({ t: 'join', room, role }));
    };
    ws.onmessage = (ev) => {
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      handleMessage(m);
    };
    ws.onclose = () => {
      joined = false;
      status('down');
      later();
    };
    ws.onerror = () => {
      try {
        ws.close();
      } catch (e) {}
    };
  }
  sendFn = (msg) => {
    if (ws && ws.readyState === 1 && joined) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  };
  connect();
}

/* Production: Supabase Realtime broadcast + presence. */
function connectSupabase() {
  status('connecting');
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    $('landErr').textContent = 'Could not load the connection library. Refresh and try again.';
    status('down');
    return;
  }
  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const channel = client.channel(`simbox-monitor:${room}`, {
    config: { broadcast: { self: false }, presence: { key: `${role}-${Math.random().toString(36).slice(2, 8)}` } },
  });

  sendFn = (msg) => {
    if (!joined) return false;
    channel.send({ type: 'broadcast', event: 'simbox', payload: msg });
    return true;
  };

  channel
    .on('broadcast', { event: 'simbox' }, ({ payload }) => handleMessage(payload))
    .on('presence', { event: 'sync' }, () => countPresence(channel.presenceState()))
    .subscribe(async (statusName) => {
      if (statusName === 'SUBSCRIBED') {
        joined = true;
        try {
          await channel.track({ role, at: Date.now() });
        } catch (e) {}
        // Ask peers for the last state; controllers also push theirs.
        channel.send({ type: 'broadcast', event: 'simbox', payload: { t: 'need' } });
        if (role === 'controller' && window.MON) {
          window.MON.pushState(true);
          if (window.MON.hasSteps()) window.MON.pushSteps();
        }
        status('up');
      } else if (statusName === 'CHANNEL_ERROR' || statusName === 'TIMED_OUT' || statusName === 'CLOSED') {
        joined = false;
        status('down');
      }
    });
}

function connect() {
  if (localDev()) connectLocalWs();
  else connectSupabase();
}

function start(r, code) {
  role = r;
  room = code;
  if (role === 'monitor') {
    try {
      window.__ac = new (window.AudioContext || window.webkitAudioContext)();
      window.__ac.resume();
    } catch (e) {}
  }
  document.body.dataset.mode = role;
  document.body.dataset.room = room;
  document.body.classList.add(role);
  $('landing').hidden = true;
  $('viewport').hidden = false;
  if (role === 'controller') {
    $('ctlBar').hidden = false;
    $('cbRoom').textContent = room;
  } else {
    $('monChip').hidden = false;
  }
  window.REMOTE = {
    role,
    room,
    send(msg) {
      return sendFn(msg);
    },
  };
  const s = document.createElement('script');
  s.src = 'app.js?v=' + (window.__V || Date.now().toString(36));
  s.onload = connect;
  document.body.appendChild(s);
}

const qRole = params.get('role');
if ((qRole === 'monitor' || qRole === 'controller') && ROOM_RE.test(clean(params.get('room')))) {
  start(qRole, clean(params.get('room')));
}
})();
