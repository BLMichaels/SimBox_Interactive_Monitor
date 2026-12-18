(() => {
'use strict';

const W = 1918, H = 934;
const REMOTE = window.REMOTE || null;
const MODE = REMOTE ? REMOTE.role : 'local';   // 'monitor' | 'controller' | 'local'
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const gauss = (x, w) => Math.exp(-(x * x) / (2 * w * w));

/* ---------------- Presets ---------------- */
const BASE = {
  hr: 170, rhythm: 'sinus', spo2: 96, perf: 1, pulse: true,
  sys: 78, dia: 50, mapOverride: '', bpMode: 'Manual', bpInterval: 0, bpTime: '11:01', bpAnimate: true,
  rr: 30, temp: 98.6, etco2: 34, imco2: 4, co2Scale: 50, co2Shape: 'normal', co2Sweep: 50, tUnit: 'F', tLabel: 'Tperi', rrLabel: 'awRR', lead: 'II',
  lim: { hrHi: 140, hrLo: 80, spHi: 100, spLo: 92, bpHi: 120, bpLo: 70, rrHi: 40, rrLo: 15, tHi: 101.0, tLo: 79.0, xTachy: 160, xBrady: 50, desat: 85, co2Hi: 65, co2Lo: 25 },
  alarmMode: 'custom', alarmText: 'EXTREME TACHY', alarmLevel: 'red', blinkHR: true, blinkOther: false,
  artifact: false, artifactLevel: 0.6, variation: true, transition: 10, sweep: 75,
  show: { pleth: true, co2: true, nibp: true, rr: true, temp: true },
  sndAlarm: true, sndPulse: true, pitchSpO2: false, volume: 0.6,
  standby: false,
};
const PRESETS = {
  'Normal infant': { hr: 135, etco2: 38, imco2: 0, spo2: 99, sys: 85, dia: 52, mapOverride: '', rr: 38, temp: 98.6, alarmMode: 'auto', artifact: false,
    lim: { hrHi: 180, hrLo: 100, spHi: 100, spLo: 92, bpHi: 110, bpLo: 65, rrHi: 60, rrLo: 25, tHi: 101.0, tLo: 96.0, xTachy: 220, xBrady: 80, desat: 85 } },
  'Normal school age': { hr: 88, etco2: 38, imco2: 0, spo2: 99, sys: 108, dia: 66, mapOverride: '', rr: 20, temp: 98.4, alarmMode: 'auto', artifact: false,
    lim: { hrHi: 140, hrLo: 60, spHi: 100, spLo: 92, bpHi: 130, bpLo: 85, rrHi: 30, rrLo: 12, tHi: 101.0, tLo: 96.0, xTachy: 180, xBrady: 45, desat: 85 } },
  'Normal adult': { hr: 76, etco2: 38, imco2: 0, spo2: 98, sys: 122, dia: 78, mapOverride: '', rr: 16, temp: 98.6, alarmMode: 'auto', artifact: false,
    lim: { hrHi: 120, hrLo: 50, spHi: 100, spLo: 90, bpHi: 160, bpLo: 90, rrHi: 30, rrLo: 8, tHi: 101.0, tLo: 96.0, xTachy: 150, xBrady: 40, desat: 85 } },
};
const RHYTHMS = [
  ['sinus', 'Sinus'], ['svt', 'SVT'], ['afib', 'Atrial fib'], ['vt', 'V tach'], ['vf', 'V fib'], ['asys', 'Asystole'],
];

const deep = (o) => JSON.parse(JSON.stringify(o));
function withPreset(name) {
  const p = deep(PRESETS[name] || {});
  const s = deep(BASE);
  for (const k in p) s[k] = (typeof p[k] === 'object' && p[k] && !Array.isArray(p[k])) ? Object.assign(s[k], p[k]) : p[k];
  return s;
}

/* committed state (what the monitor shows) and draft (what the panel edits) */
let S = (MODE === 'local' && loadFromHash()) || withPreset('Normal infant');
if (MODE !== 'local') S.standby = true; // a new room starts on standby until the controller changes something
let D = deep(S);
let live = true;

function loadFromHash() {
  try {
    if (!location.hash || location.hash.length < 4) return null;
    const obj = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(location.hash.slice(1))))));
    return sanitize(obj);
  } catch (e) { return null; }
}
// Only accept known keys with the expected type, and known values for choice fields,
// so a crafted link cannot inject markup into the page.
const ENUMS = {
  rhythm: ['sinus', 'svt', 'afib', 'vt', 'vf', 'asys'], tUnit: ['F', 'C'], bpMode: ['Manual', 'Auto'],
  tLabel: ['Tperi', 'Temp', 'Tcore', 'Trect', 'Tskin', 'Tax'], rrLabel: ['awRR', 'RR', 'Resp', 'etCO2 RR'],
  lead: ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V', 'V1'], alarmMode: ['custom', 'auto', 'off'], alarmLevel: ['red', 'yellow', 'cyan'], co2Shape: ['normal', 'shark'], co2Scale: [50, 100],
};
function sanitize(obj) {
  const s = deep(BASE);
  if (!obj || typeof obj !== 'object') return s;
  const okNum = (v) => typeof v === 'number' && isFinite(v);
  for (const k in BASE) {
    if (!(k in obj)) continue;
    const v = obj[k], base = BASE[k];
    if (base && typeof base === 'object') {
      if (!v || typeof v !== 'object') continue;
      for (const kk in base) if (kk in v && typeof v[kk] === typeof base[kk] && (typeof base[kk] !== 'number' || okNum(v[kk]))) s[k][kk] = v[kk];
    } else if (k === 'mapOverride') {
      if (v === '' || okNum(v)) s[k] = v;
    } else if (ENUMS[k]) {
      if (ENUMS[k].includes(v)) s[k] = v;
    } else if (typeof base === 'number') {
      if (okNum(v)) s[k] = v;
    } else if (typeof base === 'boolean') {
      if (typeof v === 'boolean') s[k] = v;
    } else if (typeof base === 'string' && typeof v === 'string') {
      s[k] = k === 'bpTime' ? (/^\d{1,2}:\d{2}$/.test(v) ? v : base) : v.slice(0, 60);
    }
  }
  return s;
}
let hashTimer = null;
function saveHash() {
  if (MODE !== 'local') return; // in remote mode the room holds the settings
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    try { history.replaceState(null, '', '#' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(S)))))); } catch (e) {}
  }, 400);
}

/* ---------------- Smooth transitions ---------------- */
const now = () => performance.now() / 1000;
const ramp = {};
function rampTo(key, to, dur) {
  const cur = rampVal(key, to);
  ramp[key] = { from: cur, to, t0: now(), dur: Math.max(0, dur) };
}
function rampVal(key, fallback) {
  const r = ramp[key];
  if (!r) return fallback;
  if (r.dur === 0) return r.to;
  const u = clamp((now() - r.t0) / r.dur, 0, 1);
  return r.from + (r.to - r.from) * u;
}
['hr', 'spo2', 'rr', 'temp', 'perf', 'etco2', 'imco2'].forEach((k) => (ramp[k] = { from: S[k], to: S[k], t0: 0, dur: 0 }));
const cur = (k) => rampVal(k, S[k]);

function commit(instant, track) {
  const prev = S;
  S = deep(D);
  const dur = instant ? 0 : S.transition;
  ['hr', 'spo2', 'rr', 'temp', 'perf', 'etco2', 'imco2'].forEach((k) => { if (prev[k] !== S[k] || instant) rampTo(k, S[k], dur); });
  if (prev.rhythm !== S.rhythm) nextBeat = Math.min(nextBeat, simT + 0.05);
  if (prev.bpInterval !== S.bpInterval) lastAutoBp = now();
  applyStatic();
  evaluateAlarms();
  saveHash();
  setPending(false);
  if (MODE === 'controller' && !applyingRemote) {
    REMOTE.send({ t: 'state', s: S, instant: !!instant });
    if (track !== false) {
      const named = track && track.action;
      trackMonitor(named || (S.standby ? 'standby' : 'vitals'), track && track.extra);
    }
  }
}
function monitorSnap(extra) {
  const n = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v * 10) / 10 : 0);
  const active = typeof steps !== 'undefined' ? steps.find((s) => s.id === activeStep) : null;
  return Object.assign({
    rhythm: String(S.rhythm || '').slice(0, 24),
    hr: Math.round(n(S.hr)),
    spo2: Math.round(n(S.spo2)),
    sys: Math.round(n(S.sys)),
    dia: Math.round(n(S.dia)),
    rr: Math.round(n(S.rr)),
    etco2: Math.round(n(S.etco2)),
    tempF: n(S.temp),
    alarm: String(S.alarmMode || '').slice(0, 24),
    standby: S.standby ? 1 : 0,
    stepName: active ? String(active.name || '').slice(0, 40) : '',
  }, extra || {});
}
function trackMonitor(action, extra) {
  if (MODE !== 'controller' || applyingRemote) return;
  const api = window.SimBoxMonitorAnalytics;
  if (!api || typeof api.note !== 'function') return;
  api.note(action, monitorSnap(extra));
}
let applyingRemote = false;

/* ---------------- Stage scaling & canvases ---------------- */
const stage = $('stage');
let scale = 1;
const co2 = (() => { const cv = $('co2Cv'); return { cv, ctx: cv.getContext('2d'), x: +cv.dataset.x, y: +cv.dataset.y, w: +cv.dataset.w, h: +cv.dataset.h }; })();
const waves = [$('ecgCv'), $('plCv')].map((cv) => ({ cv, ctx: cv.getContext('2d'), x: +cv.dataset.x, y: +cv.dataset.y, w: +cv.dataset.w, h: +cv.dataset.h }));
function frameBox() {
  const vp = $('viewport');
  const rect = vp.getBoundingClientRect();
  // clientWidth ignores a scrollbar and any 1918px stage that spilled past the frame
  const vw = Math.min(rect.width || 0, vp.clientWidth || rect.width || 0, document.documentElement.clientWidth || rect.width || 0);
  const vh = Math.min(rect.height || 0, vp.clientHeight || rect.height || 0);
  return { vw, vh };
}
function fit() {
  const { vw, vh } = frameBox();
  if (vw < 8 || vh < 8) return;
  // Fit the whole monitor inside the frame. A 1px inset keeps the left edge from clipping.
  const pad = 1;
  scale = Math.min((vw - pad * 2) / W, (vh - pad * 2) / H);
  if (!isFinite(scale) || scale <= 0) return;
  const x = Math.max(0, (vw - W * scale) / 2);
  const y = Math.max(0, (vh - H * scale) / 2);
  stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  const dpr = window.devicePixelRatio || 1;
  const k = scale * dpr;
  [...waves, co2].forEach((wv) => {
    wv.cv.style.left = wv.x + 'px'; wv.cv.style.top = wv.y + 'px';
    wv.cv.style.width = wv.w + 'px'; wv.cv.style.height = wv.h + 'px';
    wv.cv.width = Math.round(wv.w * k); wv.cv.height = Math.round(wv.h * k);
    wv.ctx.setTransform(k, 0, 0, k, 0, 0);
    wv.ctx.lineJoin = 'round'; wv.ctx.lineCap = 'round';
  });
  sweepX = 0; lastPts = [null, null];
  prefill();
  prefillCO2();
}
window.addEventListener('resize', fit);
if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
if (window.ResizeObserver) new ResizeObserver(() => fit()).observe($('viewport'));

/* ---------------- Physiology signal model ---------------- */
let simT = 0;            // simulated seconds
let nextBeat = 0.2;
const beats = [];        // {t, rr, kind}
let lastBeatSoundT = 0;
let fibPhase = 0;

function scheduleBeats(upTo) {
  while (nextBeat <= upTo) {
    const r = S.rhythm;
    const hr = clamp(cur('hr'), 1, 350);
    let rr = 60 / hr;
    if (r === 'vf' || r === 'asys') { nextBeat += 0.25; continue; }
    if (r === 'sinus') rr *= 1 + (S.variation ? rnd(-0.025, 0.025) : 0);
    if (r === 'afib') rr *= rnd(0.62, 1.45);
    beats.push({ t: nextBeat, rr, kind: r });
    if (beats.length > 8) beats.shift();
    nextBeat += rr;
  }
}

function qrsTemplate(dt, b) {
  const rr = b.rr;
  if (b.kind === 'vt') {
    return 0.72 * gauss(dt - 0.02, 0.04) - 0.5 * gauss(dt - 0.15, 0.055) + 0.06 * gauss(dt - 0.28, 0.05);
  }
  const sr = Math.sqrt(rr);
  let v = 0;
  if (b.kind === 'sinus') v += 0.11 * gauss(dt + 0.105, 0.02);
  v += -0.07 * gauss(dt + 0.017, 0.006);
  v += 0.78 * gauss(dt, 0.0075);
  v += -0.2 * gauss(dt - 0.017, 0.007);
  v += 0.06 * gauss(dt - 0.07, 0.02);
  v += 0.2 * gauss(dt - (0.05 + 0.21 * sr), 0.012 + 0.028 * sr);
  return v;
}

// cheap smooth noise
const nSeeds = Array.from({ length: 6 }, () => [rnd(6, 26), rnd(0, 6.28), rnd(0.3, 1.6)]);
function artifactAt(t) {
  let v = 0;
  for (const [f, p, m] of nSeeds) v += Math.sin(2 * Math.PI * f * t + p + 3 * Math.sin(m * t));
  const env = 0.55 + 0.45 * Math.sin(2 * Math.PI * 0.37 * t) * Math.sin(2 * Math.PI * 0.11 * t + 1);
  return (v / 3) * env + 0.35 * Math.sin(2 * Math.PI * 1.3 * t + Math.sin(0.5 * t) * 2) + rnd(-0.12, 0.12);
}

function ecgAt(t) {
  const r = S.rhythm;
  let v = 0;
  if (r === 'vf') {
    v = 0.55 * Math.sin(2 * Math.PI * 4.7 * t + 1.7 * Math.sin(0.9 * t)) * (0.6 + 0.4 * Math.sin(0.43 * t))
      + 0.22 * Math.sin(2 * Math.PI * 7.3 * t + Math.sin(1.7 * t)) + 0.1 * Math.sin(2 * Math.PI * 2.1 * t);
  } else if (r === 'asys') {
    v = 0.015 * Math.sin(2 * Math.PI * 0.3 * t);
  } else {
    for (let i = beats.length - 1; i >= 0; i--) {
      const dt = t - beats[i].t;
      if (dt > 1.6) break;
      if (dt < -0.25) continue;
      v += qrsTemplate(dt, beats[i]);
    }
    if (r === 'afib') v += 0.035 * Math.sin(2 * Math.PI * 6.2 * t + Math.sin(2.3 * t) * 2) + 0.02 * Math.sin(2 * Math.PI * 9.1 * t);
  }
  if (S.artifact) v += artifactAt(t) * S.artifactLevel * 0.55;
  return v;
}

function plethShape(u) {
  if (u < 0 || u > 1) return 0;
  // quick rise, rounded peak, slower fall with a slight shoulder, narrow pointed trough
  if (u < 0.3) return Math.sin((u / 0.6) * Math.PI);
  const d = (u - 0.3) / 0.7;
  return Math.max(0, Math.cos(d * Math.PI / 2) + 0.07 * gauss(d - 0.4, 0.14));
}
function perfusing() { return S.pulse && S.rhythm !== 'vf' && S.rhythm !== 'asys'; }
function plethAt(t) {
  if (!perfusing()) return S.artifact ? 0.08 + artifactAt(t + 3) * 0.06 * S.artifactLevel : 0.02;
  let b = null;
  const delay = 0.22;
  for (let i = beats.length - 1; i >= 0; i--) { if (beats[i].t + delay <= t) { b = beats[i]; break; } }
  let v = 0;
  if (b) {
    const dur = Math.max(b.rr, 0.28);
    v = plethShape((t - b.t - delay) / dur);
    if (b.kind === 'vt') v *= 0.45;
  }
  v = 0.02 + v * 0.96 * clamp(cur('perf'), 0, 1);
  if (S.artifact) v += artifactAt(t + 7) * 0.22 * S.artifactLevel;
  return v;
}

/* ---------------- Sweep renderer ---------------- */
let sweepX = 0;
let lastPts = [null, null];
const GAP = 18;
const ECG_BASE = 107, ECG_GAIN = 100; // px within ecg canvas
const PL_TOP = 10, PL_BOT = 188;        // px within pleth canvas (268 / 446 on stage)

function sampleY(i, t) {
  if (S.standby) return i === 0 ? ECG_BASE : PL_BOT;
  if (i === 0) return ECG_BASE - ecgAt(t) * ECG_GAIN;
  const v = plethAt(t);
  return PL_BOT - v * (PL_BOT - PL_TOP);
}

function drawColumn(x0, x1, t0, t1) {
  const steps = Math.max(1, Math.ceil((x1 - x0) / 1));
  waves.forEach((wv, i) => {
    const ctx = wv.ctx;
    if (i === 1 && !S.show.pleth) return;
    ctx.strokeStyle = i === 0 ? '#13ff08' : '#15fffc';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    let p = lastPts[i];
    if (p) ctx.moveTo(p[0], p[1]);
    for (let s = 1; s <= steps; s++) {
      const x = x0 + ((x1 - x0) * s) / steps;
      const t = t0 + ((t1 - t0) * s) / steps;
      const y = sampleY(i, t);
      if (!p) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      p = [x, y];
    }
    ctx.stroke();
    lastPts[i] = p;
  });
}
function erase(x) {
  waves.forEach((wv) => {
    const a = x + 1.5;
    wv.ctx.clearRect(a, 0, GAP, wv.h);
    if (a + GAP > wv.w) wv.ctx.clearRect(0, 0, a + GAP - wv.w, wv.h);
  });
}

function advance(dt) {
  const speed = S.sweep;
  let remaining = dt;
  while (remaining > 1e-6) {
    const w = waves[0].w;
    const pxLeft = w - sweepX;
    const pxWanted = remaining * speed;
    const px = Math.min(pxLeft, pxWanted);
    const sdt = px / speed;
    scheduleBeats(simT + sdt + 0.3);
    drawColumn(sweepX, sweepX + px, simT, simT + sdt);
    simT += sdt; sweepX += px; remaining -= sdt;
    if (sweepX >= w - 0.01) { sweepX = 0; lastPts = [null, null]; }
    erase(sweepX);
    if (px <= 0) break;
  }
}
function prefill() {
  // draw one screen of history so the monitor looks "running" right away
  waves.forEach((wv) => wv.ctx.clearRect(0, 0, wv.w, wv.h));
  const w = waves[0].w, speed = S.sweep;
  const span = w / speed;
  const saveT = simT, saveBeats = beats.slice(), saveNext = nextBeat;
  const start = Math.max(0, simT - span * 0.62);
  // synthesize from a past time with fresh beat schedule
  beats.length = 0; nextBeat = start + 0.1; simT = start;
  sweepX = 0; lastPts = [null, null];
  const ahead = span * 0.62;
  let tt = 0;
  while (tt < ahead) { const st = Math.min(0.05, ahead - tt); scheduleBeats(simT + st + 0.3); drawColumn(sweepX, sweepX + st * speed, simT, simT + st); simT += st; sweepX += st * speed; tt += st; }
  // draw right side as "older" sweep
  const keepX = sweepX, keepPts = lastPts, keepT = simT, keepBeats = beats.slice(), keepNext = nextBeat;
  let x = keepX + GAP + 2;
  let t2 = simT - (w - x) / speed - 0.5;
  beats.length = 0; nextBeat = t2 + 0.13; lastPts = [null, null];
  while (x < w) { const st = Math.min(0.05, (w - x) / speed); scheduleBeats(t2 + st + 0.3); drawColumn(x, x + st * speed, t2, t2 + st); x += st * speed; t2 += st; }
  beats.length = 0; keepBeats.forEach((b) => beats.push(b)); nextBeat = keepNext;
  sweepX = keepX; lastPts = keepPts; simT = keepT;
  erase(sweepX);
  void saveT; void saveBeats; void saveNext;
}

/* ---------------- Capnography ----------------
   Shape matched to the reference: near-vertical upstroke rounding into a plateau that keeps
   rising slightly, vertical drop at inspiration, then an exponential tail to baseline. */
const breaths = [];      // {t, T, pk, s}
let nextBreath = 0;
let co2X = 0, co2Last = null;
const CO2_ZERO = 198;    // y of the 0 line inside the CO2 canvas (656 on stage)
const CO2_SPAN = 178;    // px from 0 line to top scale line
function co2Base() { return Math.max(0, cur('imco2') - 3); }
function breathValue(b, t) {
  const T = b.T, u = t - b.t, base = co2Base();
  if (S.co2Shape !== 'shark') {
    // rounded box shape: smooth rise, flat top that climbs slightly, smooth fall, flat baseline
    const r = 0.09 * T, E = 0.7 * T, f = 0.08 * T;
    const sm = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (x * 6 - 15) + 10); };
    if (u < r) return b.s + (b.pk * 0.94 - b.s) * sm(u / r);
    if (u < E) return b.pk * (0.94 + 0.06 * ((u - r) / (E - r)));
    if (u < E + f) return base + (b.pk - base) * (1 - sm((u - E) / f));
    return base;
  }
  const E = 0.45 * T;
  const rise = (x) => 1 - Math.exp(-x / (0.16 * T));
  if (u < E) return b.s + (b.pk - b.s) * rise(u) / rise(E);
  const w = u - E;
  return base + (b.pk - base) * (0.65 * Math.exp(-w / (0.012 * T)) + 0.35 * Math.exp(-w / (0.11 * T)));
}
function co2At(t) {
  let b = null;
  for (let i = breaths.length - 1; i >= 0; i--) if (breaths[i].t <= t) { b = breaths[i]; break; }
  if (!b) return co2Base();
  return breathValue(b, t);
}
function scheduleBreaths(upTo) {
  while (nextBreath <= upTo) {
    const rr = cur('rr');
    if (rr < 1) { nextBreath += 0.5; continue; } // apnea: no new breaths, the trace decays to baseline
    let T = 60 / clamp(rr, 1, 120);
    if (S.variation) T *= 1 + rnd(-0.04, 0.04);
    const pk = Math.max(0, cur('etco2') * (S.variation ? 1 + rnd(-0.015, 0.015) : 1));
    const s = co2At(nextBreath);
    breaths.push({ t: nextBreath, T, pk, s });
    if (breaths.length > 6) breaths.shift();
    nextBreath += T;
  }
}
function co2Y(t) {
  const v = S.standby ? 0 : co2At(t);
  return clamp(CO2_ZERO - (v / S.co2Scale) * CO2_SPAN, 2, co2.h - 2);
}
function drawCO2(x0, x1, t0, t1) {
  const ctx = co2.ctx;
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
  ctx.beginPath();
  let p = co2Last;
  if (p) ctx.moveTo(p[0], p[1]);
  const steps = Math.max(1, Math.ceil(x1 - x0));
  for (let s = 1; s <= steps; s++) {
    const x = x0 + ((x1 - x0) * s) / steps, t = t0 + ((t1 - t0) * s) / steps;
    scheduleBreaths(t);
    const y = co2Y(t);
    if (!p) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    p = [x, y];
  }
  ctx.stroke();
  co2Last = p;
}
function eraseCO2(x) {
  const a = x + 1.5, g = 18;
  co2.ctx.clearRect(a, 0, g, co2.h);
  if (a + g > co2.w) co2.ctx.clearRect(0, 0, a + g - co2.w, co2.h);
}
function advanceCO2(t0, t1) {
  if (!S.show.co2) return;
  const speed = S.co2Sweep;
  let t = t0;
  while (t < t1 - 1e-6) {
    const px = Math.min(co2.w - co2X, (t1 - t) * speed);
    const dt = px / speed;
    drawCO2(co2X, co2X + px, t, t + dt);
    co2X += px; t += dt;
    if (co2X >= co2.w - 0.01) { co2X = 0; co2Last = null; }
    eraseCO2(co2X);
    if (px <= 0) break;
  }
}
function prefillCO2() {
  // fill the screen with history so the trace is visible right away (drawn oldest first)
  co2.ctx.clearRect(0, 0, co2.w, co2.h);
  if (!S.show.co2) return;
  const w = co2.w, speed = S.co2Sweep, gap = 20;
  co2X = Math.round(w * 0.3);
  breaths.length = 0;
  const tStart = simT - (w - gap) / speed;
  nextBreath = tStart;
  co2Last = null;
  drawCO2(co2X + gap, w, tStart, tStart + (w - co2X - gap) / speed);
  co2Last = null;
  drawCO2(0, co2X, simT - co2X / speed, simT);
  eraseCO2(co2X);
}

/* ---------------- Numerics ---------------- */
const disp = { hr: 0, spo2: 0, rr: 0, temp: 0, etco2: 0, imco2: 0 };
let lastNumUpdate = { hr: 0, spo2: 0, rr: 0, co2: 0 };
function fmtTemp(f) { return S.tUnit === 'C' ? ((f - 32) * 5 / 9).toFixed(1) : f.toFixed(1); }
// Horizontal squeeze so a value stays in its column and does not cover the waveform or the alarm limits.
function putNum(id, text, sx) {
  const el = $(id);
  el.textContent = text;
  el.style.setProperty('--sx', sx);
}
function numSx(text, wide, narrow, digits) {
  const t = String(text);
  return t.replace(/\s/g, '').length >= digits ? narrow : wide;
}
function updateNumerics(force) {
  if (S.standby) {
    putNum('hrNum', '--', '0.92');
    putNum('spNum', '--', '0.92');
    putNum('rrNum', '--', '0.91');
    putNum('co2Num', '--', '0.88');
    putNum('imNum', '--', '0.91');
    putNum('tNum', '--', '0.9');
    return;
  }
  const t = now();
  const v = S.variation;
  if (force || t - lastNumUpdate.hr > 1) {
    lastNumUpdate.hr = t;
    let h = cur('hr');
    if (v && S.rhythm !== 'vf' && S.rhythm !== 'asys') h += (S.rhythm === 'afib' ? rnd(-4, 4) : (Math.random() < 0.35 ? (Math.random() < 0.5 ? -1 : 1) : 0));
    disp.hr = Math.round(h);
    const hrText = S.rhythm === 'asys' ? '0' : S.rhythm === 'vf' ? '-?-' : String(disp.hr);
    putNum('hrNum', hrText, numSx(hrText, '0.92', '0.62', 3));
  }
  if (force || t - lastNumUpdate.spo2 > 2) {
    lastNumUpdate.spo2 = t;
    let s = cur('spo2');
    if (v && Math.random() < 0.25) s += Math.random() < 0.5 ? -1 : 1;
    disp.spo2 = clamp(Math.round(s), 0, 100);
    const spText = perfusing() ? String(disp.spo2) : '-?-';
    putNum('spNum', spText, numSx(spText, '0.92', '0.62', 3));
  }
  if (force || t - lastNumUpdate.rr > 3) {
    lastNumUpdate.rr = t;
    let r = cur('rr');
    if (v && Math.random() < 0.3) r += Math.random() < 0.5 ? -1 : 1;
    disp.rr = Math.max(0, Math.round(r));
    const rrText = String(disp.rr);
    putNum('rrNum', rrText, numSx(rrText, '0.91', '0.62', 3));
  }
  if (force || t - lastNumUpdate.co2 > 2.5) {
    lastNumUpdate.co2 = t;
    let e = cur('etco2');
    if (v && Math.random() < 0.35) e += Math.random() < 0.5 ? -1 : 1;
    disp.etco2 = cur('rr') < 1 ? 0 : Math.max(0, Math.round(e));
    disp.imco2 = Math.max(0, Math.round(cur('imco2')));
    const co2Text = String(disp.etco2);
    putNum('co2Num', co2Text, numSx(co2Text, '0.88', '0.58', 3));
    putNum('imNum', String(disp.imco2), '0.91');
  }
  disp.temp = cur('temp');
  const tempText = fmtTemp(disp.temp);
  putNum('tNum', tempText, numSx(tempText, '0.9', '0.56', 4));
}

function applyStatic() {
  const L = S.lim;
  $('hrHi').textContent = L.hrHi; $('hrLo').textContent = L.hrLo;
  $('spHi').textContent = L.spHi; $('spLo').textContent = L.spLo;
  $('bpHi').textContent = L.bpHi; $('bpLo').textContent = L.bpLo;
  $('co2Hi').textContent = L.co2Hi; $('co2Lo').textContent = L.co2Lo;
  $('co2ScHi').textContent = S.co2Scale; $('co2ScMid').textContent = S.co2Scale / 2;
  $('co2Block').classList.toggle('off', !S.show.co2);
  if (!S.show.co2) co2.ctx.clearRect(0, 0, co2.w, co2.h);
  $('rrHi').textContent = L.rrHi; $('rrLo').textContent = L.rrLo;
  $('tHi').textContent = fmtTemp(+L.tHi); $('tLo').textContent = fmtTemp(+L.tLo);
  $('tLbl').textContent = S.tLabel; $('rrLbl').textContent = S.rrLabel; $('leadLbl').textContent = S.lead;
  $('bpMode').textContent = S.bpInterval ? 'Auto' : S.bpMode;
  $('bpTime').textContent = S.bpTime;
  if (!bpMeasuring) renderBP();
  $('plethBlock').classList.toggle('off', !S.show.pleth);
  $('spo2Block').classList.toggle('off', !S.show.pleth);
  $('nibpBlock').classList.toggle('off', !S.show.nibp);
  $('rrBlock').classList.toggle('off', !S.show.rr);
  $('tempBlock').classList.toggle('off', !S.show.temp);
  if (!S.show.pleth) waves[1].ctx.clearRect(0, 0, waves[1].w, waves[1].h);
  updateNumerics(true);
}
const mapOf = (s) => (s.mapOverride !== '' && s.mapOverride != null) ? Math.round(+s.mapOverride) : Math.round(s.dia + (s.sys - s.dia) / 3);
function renderBP() {
  if (S.standby) { $('bpNum').textContent = '--/--'; $('bpMap').textContent = '(--)'; $('bpMap').style.visibility = 'visible'; return; }
  $('bpNum').textContent = `${S.sys}/${S.dia}`;
  $('bpMap').textContent = `(${mapOf(S)})`;
  $('bpMap').style.visibility = 'visible';
}

/* NIBP measurement cycle */
let bpMeasuring = false;
let lastAutoBp = now();
function clock() { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function measureBP() {
  if (bpMeasuring || S.standby) return;
  const finish = () => {
    bpMeasuring = false;
    S.bpTime = clock(); D.bpTime = S.bpTime;
    const f = document.querySelector('[data-k="bpTime"]'); if (f) f.value = S.bpTime;
    applyStatic(); evaluateAlarms(); saveHash();
  };
  if (!S.bpAnimate) { finish(); return; }
  bpMeasuring = true;
  const target = Math.round(Math.max(S.sys + 35, 100));
  const t0 = now(); const inflate = 4, deflate = 9;
  $('bpMap').style.visibility = 'hidden';
  const tick = () => {
    if (!bpMeasuring) return;
    const e = now() - t0;
    let p;
    if (e < inflate) p = (e / inflate) * target;
    else if (e < inflate + deflate) p = target - ((e - inflate) / deflate) * (target - Math.max(S.dia - 10, 10));
    else { finish(); return; }
    $('bpNum').textContent = String(Math.round(p / 3) * 3);
    setTimeout(tick, 250);
  };
  tick();
}

/* ---------------- Alarms ---------------- */
let activeAlarm = null;
let alarmParams = new Set();
let silencedUntil = 0;
function evaluateAlarms() {
  if (S.standby) {
    alarmParams = new Set(); activeAlarm = null; $('banner').hidden = true;
    ['hrNum', 'spNum', 'bpNum', 'rrNum', 'tNum', 'co2Num'].forEach((id) => $(id).classList.remove('blink'));
    return;
  }
  const L = S.lim; const list = [];
  const hr = disp.hr, r = S.rhythm;
  alarmParams = new Set();
  if (S.alarmMode === 'custom') {
    if (S.alarmText.trim()) list.push({ lvl: S.alarmLevel, text: S.alarmText.trim(), p: 'hr' });
  } else if (S.alarmMode === 'auto') {
    if (r === 'asys') list.push({ lvl: 'red', text: 'ASYSTOLE', p: 'hr' });
    else if (r === 'vf') list.push({ lvl: 'red', text: 'VFIB/VTACH', p: 'hr' });
    else if (r === 'vt') list.push({ lvl: 'red', text: 'VTACH', p: 'hr' });
    else if (hr >= L.xTachy) list.push({ lvl: 'red', text: 'EXTREME TACHY', p: 'hr' });
    else if (hr <= L.xBrady) list.push({ lvl: 'red', text: 'EXTREME BRADY', p: 'hr' });
    if (perfusing() && S.show.pleth && disp.spo2 < L.desat) list.push({ lvl: 'red', text: 'DESAT', p: 'sp' });
    if (!['asys', 'vf', 'vt'].includes(r) && hr < L.xTachy && hr > L.hrHi) list.push({ lvl: 'yellow', text: `HR HIGH ${hr} > ${L.hrHi}`, p: 'hr' });
    if (!['asys', 'vf'].includes(r) && hr > L.xBrady && hr < L.hrLo) list.push({ lvl: 'yellow', text: `HR LOW ${hr} < ${L.hrLo}`, p: 'hr' });
    if (r === 'afib') list.push({ lvl: 'cyan', text: 'IRREGULAR HR', p: null });
    if (perfusing() && S.show.pleth && disp.spo2 >= L.desat && disp.spo2 < L.spLo) list.push({ lvl: 'yellow', text: `SpO2 LOW ${disp.spo2} < ${L.spLo}`, p: 'sp' });
    if (S.show.nibp && !bpMeasuring && S.sys > L.bpHi) list.push({ lvl: 'yellow', text: `NBPs HIGH ${S.sys} > ${L.bpHi}`, p: 'bp' });
    if (S.show.nibp && !bpMeasuring && S.sys < L.bpLo) list.push({ lvl: 'yellow', text: `NBPs LOW ${S.sys} < ${L.bpLo}`, p: 'bp' });
    if (S.show.rr && disp.rr > L.rrHi) list.push({ lvl: 'yellow', text: `${S.rrLabel} HIGH ${disp.rr} > ${L.rrHi}`, p: 'rr' });
    if (S.show.rr && disp.rr < L.rrLo) list.push({ lvl: 'yellow', text: `${S.rrLabel} LOW ${disp.rr} < ${L.rrLo}`, p: 'rr' });
    if (S.show.co2 && cur('rr') < 1) list.push({ lvl: 'red', text: 'APNEA', p: 'co2' });
    else if (S.show.co2 && disp.etco2 > L.co2Hi) list.push({ lvl: 'yellow', text: `etCO2 HIGH ${disp.etco2} > ${L.co2Hi}`, p: 'co2' });
    else if (S.show.co2 && disp.etco2 < L.co2Lo) list.push({ lvl: 'yellow', text: `etCO2 LOW ${disp.etco2} < ${L.co2Lo}`, p: 'co2' });
    if (S.show.temp && disp.temp > L.tHi) list.push({ lvl: 'yellow', text: `${S.tLabel} HIGH ${fmtTemp(disp.temp)} > ${fmtTemp(+L.tHi)}`, p: 't' });
    if (S.show.temp && disp.temp < L.tLo) list.push({ lvl: 'yellow', text: `${S.tLabel} LOW ${fmtTemp(disp.temp)} < ${fmtTemp(+L.tLo)}`, p: 't' });
  }
  const rank = { red: 3, yellow: 2, cyan: 1 };
  list.sort((a, b) => rank[b.lvl] - rank[a.lvl]);
  list.forEach((a) => { if (a.p && a.lvl !== 'cyan') alarmParams.add(a.p); });
  activeAlarm = list[0] || null;
  const bn = $('banner');
  if (!activeAlarm) { bn.hidden = true; }
  else {
    bn.hidden = false;
    bn.className = 'banner' + (activeAlarm.lvl === 'yellow' ? ' yellow' : activeAlarm.lvl === 'cyan' ? ' cyan' : '');
    const stars = activeAlarm.lvl === 'red' ? '***' : activeAlarm.lvl === 'yellow' ? '**' : '';
    bn.innerHTML = (stars ? `<span class="stars">${stars.replace(/\*/g, '&#x2731;')}</span>` : '') + escapeHtml(activeAlarm.text);
  }
  const blinkOn = (p) => alarmParams.has(p) && (p === 'hr' ? S.blinkHR : S.blinkOther) && S.alarmMode !== 'off';
  $('hrNum').classList.toggle('blink', blinkOn('hr'));
  $('spNum').classList.toggle('blink', blinkOn('sp'));
  $('bpNum').classList.toggle('blink', blinkOn('bp'));
  $('rrNum').classList.toggle('blink', blinkOn('rr'));
  $('tNum').classList.toggle('blink', blinkOn('t'));
  $('co2Num').classList.toggle('blink', blinkOn('co2'));
}
const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- Audio ----------------
   Tones matched to the reference recording:
   QRS beep  ~538 Hz, 0.15 s, square-ish (odd harmonics), one per detected beat
   Red alarm ~953 Hz, ~0.6 s with decay, repeating about once per second
*/
let ac = null, master = null, waveTable = null;
function audio() {
  if (!ac) {
    try {
      ac = window.__ac || new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.connect(ac.destination);
      const real = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]);
      const imag = new Float32Array([0, 1, 0, 0.24, 0, 0.11, 0, 0.06, 0]);
      waveTable = ac.createPeriodicWave(real, imag);
    } catch (e) { return null; }
  }
  if (ac.state === 'suspended') ac.resume();
  master.gain.value = S.volume;
  return ac;
}
// envelope: list of [time, gain] points after start
function tone(freq, env, when = 0) {
  const a = ac; if (!a || a.state !== 'running' || MODE === 'controller') return; // created on first user gesture; controller stays silent
  master.gain.value = S.volume;
  const t = a.currentTime + when;
  const o = a.createOscillator(), g = a.createGain();
  o.setPeriodicWave(waveTable); o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  env.forEach(([dt, v]) => g.gain.linearRampToValueAtTime(v, t + dt));
  o.connect(g); g.connect(master); o.start(t); o.stop(t + env[env.length - 1][0] + 0.02);
}
const ENV_QRS = [[0.006, 0.17], [0.13, 0.17], [0.155, 0]];
const ENV_RED = [[0.01, 0.36], [0.28, 0.36], [0.42, 0.22], [0.58, 0.2], [0.72, 0]];
const ENV_YEL = [[0.01, 0.3], [0.3, 0.3], [0.42, 0]];
const ENV_CYAN = [[0.01, 0.2], [0.25, 0.2], [0.35, 0]];
let nextAlarmSound = 0;
function alarmSoundTick() {
  if (!S.sndAlarm || !activeAlarm || S.alarmMode === 'off') { nextAlarmSound = 0; return; }
  const t = now();
  if (t < silencedUntil || t < nextAlarmSound) return;
  if (activeAlarm.lvl === 'red') { tone(953, ENV_RED); nextAlarmSound = t + 1.03; }
  else if (activeAlarm.lvl === 'yellow') { tone(715, ENV_YEL); nextAlarmSound = t + 2.0; }
  else { tone(538, ENV_CYAN); nextAlarmSound = t + 20; }
}
function beepPitch() {
  if (!S.pitchSpO2) return 538;
  // reference pitch at 96 percent, dropping about 1.5 percent per SpO2 point below that
  const sp = clamp(disp.spo2 || 96, 50, 100);
  return 538 * Math.pow(1.015, sp - 96);
}
function pulseSoundTick() {
  // beep on every detected QRS so the rate follows HR
  if (S.standby || !S.sndPulse || S.rhythm === 'vf' || S.rhythm === 'asys') { lastBeatSoundT = simT; return; }
  for (const b of beats) {
    if (b.t > lastBeatSoundT && b.t <= simT) { tone(beepPitch(), ENV_QRS); lastBeatSoundT = b.t; }
  }
  if (lastBeatSoundT < simT - 2) lastBeatSoundT = simT;
}
// browsers only allow sound after a click or key press, so unlock on the first one
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => audio(), { passive: true }));
if (window.__ac && MODE !== 'controller') audio();

/* ---------------- Main loop ---------------- */
let lastFrame = performance.now();
let lastAlarmEval = 0;
function frame(ts) {
  let dt = (ts - lastFrame) / 1000; lastFrame = ts;
  if (dt > 0.25) dt = 0.25; // tab was hidden
  const tBefore = simT;
  advance(dt);
  advanceCO2(tBefore, simT);
  updateNumerics(false);
  if (ts - lastAlarmEval > 300) { lastAlarmEval = ts; evaluateAlarms(); }
  pulseSoundTick();
  alarmSoundTick();
  if (S.bpInterval && !bpMeasuring && now() - lastAutoBp > S.bpInterval * 60) { lastAutoBp = now(); measureBP(); }
  requestAnimationFrame(frame);
}

/* ---------------- Control panel ---------------- */
const pBody = $('pBody');
const get = (path) => path.split('.').reduce((o, k) => o[k], D);
const set = (path, val) => { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], D)[last] = val; };

function setPending(p) {
  const b = $('applyBtn');
  b.disabled = !p; b.classList.toggle('pending', p);
  b.textContent = p ? 'Apply changes' : (live ? 'Live' : 'No changes');
}
function changed(track) {
  if (live) commit(false, track); else setPending(true); updateQuickDim();
}

function numRow(label, key, min, max, step, color) {
  const v = get(key);
  return `<div class="row" style="--acc:${color || '#3fbf8f'}"><label for="n_${key}">${label}</label>
    <input type="number" id="n_${key}" data-k="${key}" data-t="num" min="${min}" max="${max}" step="${step}" value="${v}">
    <input type="range" data-k="${key}" data-t="num" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="${label}"></div>`;
}
function numField(label, key, step = 1) {
  return `<label class="field"><span>${label}</span><input type="number" data-k="${key}" data-t="num" step="${step}" value="${get(key)}"></label>`;
}
function textField(label, key, ph = '') {
  return `<label class="field"><span>${label}</span><input type="text" data-k="${key}" data-t="text" value="${escapeHtml(String(get(key)))}" placeholder="${ph}"></label>`;
}
function selField(label, key, opts, type = 'text') {
  return `<label class="field"><span>${label}</span><select data-k="${key}" data-t="${type}">${opts.map(([v, l]) => `<option value="${v}" ${String(get(key)) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
}
function chk(label, key) {
  return `<label class="chk"><input type="checkbox" data-k="${key}" data-t="bool" ${get(key) ? 'checked' : ''}> ${label}</label>`;
}
function chips(key, opts) {
  return `<div class="chips" data-chips="${key}">${opts.map(([v, l]) => `<button type="button" class="chip ${get(key) === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
}
function sec(title, color, body, open) {
  return `<details class="sec" ${open ? 'open' : ''}><summary><span class="dot" style="background:${color}"></span>${title}</summary><div class="sec-body">${body}</div></details>`;
}

/* ---------------- Case steps (controller only, saved for this room) ---------------- */
let steps = [];          // [{id, name, s}]
let activeStep = null;
const MAX_STEPS = 25;
function stepsSection() {
  const rows = steps.map((st, i) => `
    <div class="step ${st.id === activeStep ? 'on' : ''}" data-id="${escapeHtml(st.id)}">
      <span class="step-n">${i + 1}</span>
      <input type="text" class="step-name" data-step-name value="${escapeHtml(st.name)}" maxlength="40" aria-label="Step ${i + 1} name">
      <button type="button" class="btn primary sm" data-act="go">Go</button>
      <div class="step-tools">
        <button type="button" class="icon-sm" data-act="update" title="Replace with current monitor settings" aria-label="Update step with current settings">&#x21bb;</button>
        <button type="button" class="icon-sm" data-act="up" title="Move up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>&#x2191;</button>
        <button type="button" class="icon-sm" data-act="down" title="Move down" aria-label="Move down" ${i === steps.length - 1 ? 'disabled' : ''}>&#x2193;</button>
        <button type="button" class="icon-sm del" data-act="del" title="Delete step" aria-label="Delete step">&times;</button>
      </div>
    </div>`).join('');
  return sec('Case steps', '#3fbf8f', `
    ${steps.length ? `<div class="steps">${rows}</div>` : '<div class="hint">No steps yet. Set up the monitor, name the step below, then save it.</div>'}
    <div class="step-add">
      <input type="text" id="newStepName" maxlength="40" placeholder="Step ${steps.length + 1} name" aria-label="New step name">
      <button type="button" class="btn" id="saveStep" ${steps.length >= MAX_STEPS ? 'disabled' : ''}>Save as step</button>
    </div>
    <div class="hint">Go moves the monitor to that step, ramping over the transition time. To build steps without changing the monitor, turn off Live updates first, then set values and save. Steps are kept for this room code until the room has been empty for 2 hours.</div>
  `, true);
}
function stepId() { return Math.random().toString(36).slice(2, 10); }
function stepPayload(st) { return { id: st.id, name: st.name, s: st.s }; }
function pushSteps() { if (MODE === 'controller') REMOTE.send({ t: 'steps', steps: steps.map(stepPayload) }); }
function goStep(st) {
  const keep = { transition: S.transition, sndAlarm: S.sndAlarm, sndPulse: S.sndPulse, pitchSpO2: S.pitchSpO2, volume: S.volume };
  const wasStandby = D.standby;
  D = Object.assign(sanitize(st.s), keep);
  D.standby = wasStandby;
  activeStep = st.id;
  commit(false, false);
  refreshPanel(true);
}
function stepAction(act, id) {
  const i = steps.findIndex((s) => s.id === id); if (i < 0) return;
  const stepName = steps[i].name;
  if (act === 'go') { goStep(steps[i]); trackMonitor('step', { stepName, stepAct: 'go' }); return; }
  if (act === 'update') { steps[i].s = deep(D); }
  else if (act === 'up' && i > 0) [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]];
  else if (act === 'down' && i < steps.length - 1) [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]];
  else if (act === 'del') { if (!confirmDel(id)) return; steps.splice(i, 1); if (activeStep === id) activeStep = null; }
  pushSteps(); refreshPanel(true);
  if (act === 'update') flash(id);
  if (act === 'update' || act === 'del' || act === 'up' || act === 'down') trackMonitor('step', { stepName, stepAct: act });
}
let pendingDel = null, pendingDelT = 0;
function confirmDel(id) {
  // two clicks within 3 seconds to delete, so a stray tap does not lose a step
  if (pendingDel === id && performance.now() - pendingDelT < 3000) { pendingDel = null; return true; }
  pendingDel = id; pendingDelT = performance.now();
  const b = pBody.querySelector(`.step[data-id="${CSS.escape(id)}"] [data-act="del"]`);
  if (b) { b.classList.add('arm'); b.title = 'Click again to delete'; setTimeout(() => b.classList.remove('arm'), 3000); }
  return false;
}
function flash(id) {
  const row = pBody.querySelector(`.step[data-id="${CSS.escape(id)}"]`);
  if (row) { row.classList.add('saved'); setTimeout(() => row.classList.remove('saved'), 900); }
}
function saveStep() {
  if (steps.length >= MAX_STEPS) return;
  const inp = $('newStepName');
  const name = (inp && inp.value.trim()) || `Step ${steps.length + 1}`;
  const st = { id: stepId(), name: name.slice(0, 40), s: deep(D) };
  steps.push(st); if (live) activeStep = st.id;
  pushSteps(); refreshPanel(true);
  trackMonitor('step', { stepName: st.name, stepAct: 'save' });
}

/* ---------------- Quick vitals (controller) ---------------- */
const QUICK = {
  hr: { min: 0, max: 300, d: 1, dec: 0 }, spo2: { min: 0, max: 100, d: 1, dec: 0 },
  sys: { min: 0, max: 300, d: 1, dec: 0 }, dia: { min: 0, max: 250, d: 1, dec: 0 },
  rr: { min: 0, max: 100, d: 1, dec: 0 }, etco2: { min: 0, max: 100, d: 1, dec: 0 }, temp: { min: 86, max: 110, d: 0.1, dec: 1 },
};
const QUICK_SHOW = { spo2: 'pleth', sys: 'nibp', dia: 'nibp', rr: 'rr', etco2: 'co2', temp: 'temp' };
function qStepper(key, label) {
  const q = QUICK[key];
  return `<div class="q-step">
    ${label ? `<span class="q-sub">${label}</span>` : ''}
    <div class="q-row">
      <button type="button" class="q-btn" data-q="${key}" data-d="-${q.d}" aria-label="Lower ${label || key}">&minus;</button>
      <input type="number" class="q-val" data-k="${key}" data-t="num" step="${q.d}" min="${q.min}" max="${q.max}" value="${get(key)}" aria-label="${label || key}">
      <button type="button" class="q-btn" data-q="${key}" data-d="${q.d}" aria-label="Raise ${label || key}">+</button>
    </div></div>`;
}
function qTile(key, title, color, extra = '') {
  return `<div class="q-tile" data-qtile="${key}" style="--qc:${color}"><div class="q-head"><span class="q-name">${title}</span>${extra}</div>${qStepper(key)}</div>`;
}
function quickSection() {
  return `<div class="quick" id="quick">
    <div class="q-title">Quick vitals</div>
    <div class="q-grid">
      ${qTile('hr', 'HR', '#13ff08')}
      ${qTile('spo2', 'SpO2', '#15fffc')}
      <div class="q-tile wide" data-qtile="sys" style="--qc:#ee2a41">
        <div class="q-head"><span class="q-name">NIBP</span><button type="button" class="btn sm" data-bpnow>Cycle NIBP</button></div>
        <div class="q-pair">${qStepper('sys', 'Systolic')}${qStepper('dia', 'Diastolic')}</div>
      </div>
      ${qTile('rr', 'RR', '#ffffff')}
      ${qTile('etco2', 'etCO2', '#ffffff')}
      ${qTile('temp', 'Temp °F', '#13ff08')}
    </div>
    ${chips('rhythm', RHYTHMS)}
  </div>`;
}
function updateQuickDim() {
  if (MODE !== 'controller') return;
  Object.entries(QUICK_SHOW).forEach(([k, s]) => { const t = pBody.querySelector(`[data-qtile="${k}"]`); if (t) t.classList.toggle('dim', !D.show[s]); });
}
function nudge(key, d) {
  const q = QUICK[key];
  const v = clamp(+(+get(key) + d).toFixed(q.dec), q.min, q.max);
  set(key, v);
  pBody.querySelectorAll(`[data-k="${key}"]`).forEach((o) => (o.value = v));
  changed(false);
}
let holdT = null, holdI = null, gesture = null;
function stopHold() {
  clearTimeout(holdT); clearInterval(holdI); holdT = holdI = null;
  if (!gesture) return;
  const g = gesture; gesture = null;
  const extra = { control: g.key, direction: g.d > 0 ? 'up' : 'down' };
  const raw = Number(get(g.key));
  if (Number.isFinite(raw)) extra[g.key === 'temp' ? 'tempF' : g.key] = g.key === 'temp' ? Math.round(raw * 10) / 10 : Math.round(raw);
  trackMonitor('control', extra);
}
pBody.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-q]'); if (!b) return;
  e.preventDefault();
  const key = b.dataset.q, d = +b.dataset.d;
  gesture = { key, d };
  nudge(key, d);
  clearTimeout(holdT); clearInterval(holdI);
  holdT = setTimeout(() => { holdI = setInterval(() => nudge(key, d), 90); }, 420);
});
window.addEventListener('pagehide', () => { if (gesture) stopHold(); }, true);
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => pBody.addEventListener(ev, stopHold));
window.addEventListener('blur', stopHold);

function standbyBar() {
  return `<div class="standby-bar" ${D.standby ? '' : 'hidden'}><div><strong>Monitor on standby</strong><span>Nothing is running yet. Set up your numbers, then tap Start.</span></div><button type="button" class="btn primary sm" data-start>Start</button></div>`;
}
function renderPanel() {
  pBody.innerHTML = [
    MODE === 'controller' ? standbyBar() : '',
    MODE === 'controller' ? quickSection() : '',
    MODE === 'controller' ? stepsSection() : '',
    sec('Scenario', '#8fa39a', `
      <div class="chips" id="presetChips">${Object.keys(PRESETS).map((n) => `<button type="button" class="chip" data-preset="${n}">${n}</button>`).join('')}</div>
      ${numRow('Transition time (sec)', 'transition', 0, 120, 1)}
      <div class="hint">Changes to HR, SpO2, perfusion, RR, etCO2 and temp ramp over this time. Set to 0 for instant changes. Turn off Live updates below to stage several changes and apply them together.</div>
    `, false),
    sec('ECG and heart rate', '#13ff08', `
      ${chips('rhythm', RHYTHMS)}
      ${numRow('HR', 'hr', 0, 300, 1, '#13ff08')}
      <div class="pair">${numField('HR high limit', 'lim.hrHi')}${numField('HR low limit', 'lim.hrLo')}</div>
      <div class="pair">${numField('Extreme tachy at', 'lim.xTachy')}${numField('Extreme brady at', 'lim.xBrady')}</div>
      <div class="pair">${selField('Lead label', 'lead', ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V', 'V1'].map((x) => [x, x]))}</div>
      ${chk('Seizure / movement artifact', 'artifact')}
      ${numRow('Artifact strength', 'artifactLevel', 0.1, 1.5, 0.05, '#13ff08')}
    `, false),
    sec('SpO2 and pleth', '#15fffc', `
      ${numRow('SpO2', 'spo2', 50, 100, 1, '#15fffc')}
      ${numRow('Pleth amplitude', 'perf', 0, 1, 0.05, '#15fffc')}
      <div class="pair">${numField('SpO2 high limit', 'lim.spHi')}${numField('SpO2 low limit', 'lim.spLo')}</div>
      <div class="pair">${numField('Desat alarm below', 'lim.desat')}</div>
      ${chk('Pulse present (pleth follows ECG)', 'pulse')}
    `),
    sec('CO2 / capnography', '#ffffff', `
      ${chk('Show CO2 waveform and etCO2 on the monitor', 'show.co2')}
      ${numRow('etCO2 (mmHg)', 'etco2', 0, 100, 1, '#e6ebe8')}
      ${numRow('imCO2 (mmHg)', 'imco2', 0, 20, 1, '#e6ebe8')}
      <div class="pair">${numField('etCO2 high limit', 'lim.co2Hi')}${numField('etCO2 low limit', 'lim.co2Lo')}</div>
      <div class="pair">${selField('Waveform shape', 'co2Shape', [['normal', 'Normal'], ['shark', 'Shark fin (obstructive)']])}${selField('Scale', 'co2Scale', [[50, '0 to 50'], [100, '0 to 100']], 'num')}</div>
      ${numRow('CO2 sweep speed (px/sec)', 'co2Sweep', 10, 120, 1, '#e6ebe8')}
      <div class="hint">Breaths follow the RR set in the Respiratory rate section. Set RR to 0 for apnea and the trace goes flat.</div>
    `),
    sec('NIBP', '#ee2a41', `
      <div class="pair">${numField('Systolic', 'sys')}${numField('Diastolic', 'dia')}</div>
      <div class="pair">${numField('MAP (blank = auto)', 'mapOverride')}${textField('Time shown', 'bpTime', 'HH:MM')}</div>
      <div class="pair">${numField('Sys high limit', 'lim.bpHi')}${numField('Sys low limit', 'lim.bpLo')}</div>
      <div class="pair">${selField('Mode', 'bpInterval', [[0, 'Manual'], [1, 'Auto 1 min'], [3, 'Auto 3 min'], [5, 'Auto 5 min'], [15, 'Auto 15 min']], 'num')}</div>
      ${chk('Animate cuff inflation when cycling', 'bpAnimate')}
      <div class="btns"><button class="btn" id="bpNow" type="button">Cycle NIBP now</button></div>
      <div class="hint">Cycling stamps the current time and shows the values entered above.</div>
    `),
    sec('Respiratory rate', '#ffffff', `
      ${numRow('RR', 'rr', 0, 100, 1, '#e6ebe8')}
      <div class="pair">${numField('RR high limit', 'lim.rrHi')}${numField('RR low limit', 'lim.rrLo')}</div>
      <div class="pair">${selField('Label', 'rrLabel', [['awRR', 'awRR'], ['RR', 'RR'], ['Resp', 'Resp'], ['etCO2 RR', 'etCO2 RR']])}</div>
    `),
    sec('Temperature', '#13ff08', `
      ${numRow('Temp (°F)', 'temp', 90, 108, 0.1, '#13ff08')}
      <div class="pair">${numField('High limit (°F)', 'lim.tHi', 0.1)}${numField('Low limit (°F)', 'lim.tLo', 0.1)}</div>
      <div class="pair">${selField('Label', 'tLabel', [['Tperi', 'Tperi'], ['Temp', 'Temp'], ['Tcore', 'Tcore'], ['Trect', 'Trect'], ['Tskin', 'Tskin'], ['Tax', 'Tax']])}${selField('Display unit', 'tUnit', [['F', '°F'], ['C', '°C']])}</div>
    `),
    sec('Alarm banner', '#e80001', `
      ${chips('alarmMode', [['custom', 'Custom text'], ['auto', 'Automatic'], ['off', 'Off']])}
      ${textField('Custom alarm text', 'alarmText', 'EXTREME TACHY')}
      ${chips('alarmLevel', [['red', 'Red ***'], ['yellow', 'Yellow **'], ['cyan', 'Cyan info']])}
      ${chk('Flash HR numeric during alarm', 'blinkHR')}
      ${chk('Flash other numerics during their alarms', 'blinkOther')}
      <div class="hint">Automatic mode builds the banner from the rhythm and limits above, highest priority first.</div>
    `),
    sec('Display and sound', '#8fa39a', `
      <div class="pair">${chk('Pleth / SpO2', 'show.pleth')}${chk('NIBP', 'show.nibp')}</div>
      <div class="pair">${chk('CO2 / etCO2', 'show.co2')}${chk('Resp rate', 'show.rr')}</div>
      <div class="pair">${chk('Temperature', 'show.temp')}</div>
      ${numRow('Sweep speed (px/sec)', 'sweep', 30, 250, 5)}
      ${chk('Natural variation in numbers', 'variation')}
      ${chk('Alarm tones', 'sndAlarm')}
      ${chk('Heartbeat beep (follows HR)', 'sndPulse')}
      ${chk('Beep pitch drops as SpO2 falls', 'pitchSpO2')}
      ${numRow('Volume', 'volume', 0, 1, 0.05)}
      <div class="btns">
        <button class="btn" id="silence" type="button">Silence 2 min</button>
      </div>
      ${MODE === 'controller' ? '<div class="hint">Sounds play on the monitor screen, not on this controller. The room keeps these settings, so reopening the controller with the same code picks up where you left off. On the monitor screen, click once anywhere to allow sound.</div>' : ''}
      <div class="hint" ${MODE === 'controller' ? 'hidden' : ''}>Sound starts after your first click or key press on the page. Shortcuts: <kbd>C</kbd> controls, <kbd>S</kbd> silence, <kbd>N</kbd> cycle NIBP. For a clean full screen display, use your browser full screen (F11 on Windows, Ctrl Cmd F on Mac). The page link updates with your settings, so bookmarking it saves the scenario.</div>
    `),
  ].join('');
  updateQuickDim();
}

function syncInputs(key) {
  pBody.querySelectorAll(`[data-k="${key}"]`).forEach((el) => {
    if (el.type === 'checkbox') el.checked = !!get(key);
    else if (el !== document.activeElement) el.value = get(key);
  });
}

pBody.addEventListener('input', (e) => {
  const el = e.target; const k = el.dataset.k; if (!k) return;
  let v;
  if (el.dataset.t === 'bool') v = el.checked;
  else if (el.dataset.t === 'num') {
    if (k === 'mapOverride') v = el.value === '' ? '' : +el.value;
    else { if (el.value === '' || isNaN(+el.value)) return; v = +el.value; }
  } else v = el.value;
  set(k, v);
  pBody.querySelectorAll(`[data-k="${k}"]`).forEach((o) => { if (o === el) return; if (o.type === 'checkbox') o.checked = !!v; else o.value = v; });
  if (k === 'alarmText' && D.alarmMode !== 'custom') { D.alarmMode = 'custom'; refreshChips('alarmMode'); }
  if (k === 'sndAlarm' || k === 'sndPulse') audio();
  if (['sweep', 'show.pleth', 'show.co2', 'co2Sweep'].includes(k) && live) { commit(false, { extra: { control: k } }); fit(); return; }
  changed({ extra: { control: String(k).slice(0, 40) } });
});
function refreshChips(key) {
  pBody.querySelectorAll(`[data-chips="${key}"] .chip`).forEach((c) => c.classList.toggle('on', c.dataset.v === get(key)));
}
pBody.addEventListener('click', (e) => {
  const sb = e.target.closest('[data-act]');
  if (sb && !sb.disabled) { stepAction(sb.dataset.act, sb.closest('.step').dataset.id); return; }
  if (e.target.id === 'saveStep') { saveStep(); return; }
  const c = e.target.closest('.chip');
  if (c && c.dataset.preset) {
    const wasSb = D.standby; D = withPreset(c.dataset.preset); D.standby = wasSb;
    D.sndAlarm = S.sndAlarm; D.sndPulse = S.sndPulse; D.pitchSpO2 = S.pitchSpO2; D.volume = S.volume; D.transition = S.transition;
    const openIdx = [...pBody.querySelectorAll('details')].map((d) => d.open);
    renderPanel();
    pBody.querySelectorAll('details').forEach((d, i) => (d.open = openIdx[i]));
    changed(false);
    trackMonitor('preset', { preset: String(c.dataset.preset || '').slice(0, 40) });
    return;
  }
  if (c) {
    const box = c.parentElement; const key = box.dataset.chips; set(key, c.dataset.v); refreshChips(key);
    if (key === 'rhythm') { changed(false); trackMonitor('rhythm', { rhythm: String(c.dataset.v || '').slice(0, 24) }); return; }
    if (key === 'alarmMode' || key === 'alarmLevel') { changed(false); trackMonitor('alarm', { control: key, choice: String(c.dataset.v || '').slice(0, 24) }); return; }
    changed({ extra: { control: key } });
    return;
  }
  if (e.target.closest('[data-bpnow]') || e.target.id === 'bpNow') { if (!live) commit(false, false); measureBP(); if (MODE === 'controller') REMOTE.send({ t: 'cmd', c: 'nibp' }); trackMonitor('nibp'); }
  if (e.target.closest('[data-start]')) { D.standby = false; commit(true, false); trackMonitor('simulation_started'); refreshPanel(true); return; }
  if (e.target.id === 'silence') { silence(); trackMonitor('silence'); }
});

function silence(fromRemote) { if (MODE === 'controller' && !fromRemote) REMOTE.send({ t: 'cmd', c: 'silence' }); silencedUntil = now() + 120; const b = $('silence'); if (b) { b.textContent = 'Silenced'; setTimeout(() => (b.textContent = 'Silence 2 min'), 2500); } }

pBody.addEventListener('change', (e) => {
  if (!e.target.matches('[data-step-name]')) return;
  const st = steps.find((s) => s.id === e.target.closest('.step').dataset.id); if (!st) return;
  st.name = e.target.value.trim().slice(0, 40) || st.name; e.target.value = st.name;
  pushSteps();
});
pBody.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'newStepName') { e.preventDefault(); saveStep(); }
  else if (e.target.matches('[data-step-name]')) e.target.blur();
});
$('liveMode').addEventListener('change', (e) => {
  live = e.target.checked;
  trackMonitor('live', { liveOn: live ? 1 : 0 });
  if (live) commit(false, false); else setPending(false);
});
$('applyBtn').addEventListener('click', () => commit(false, { action: 'apply' }));

const panel = $('panel');
function togglePanel(force) {
  const open = force !== undefined ? force : panel.hidden;
  panel.hidden = !open;
  if (open) { D = deep(S); const openIdx = [...pBody.querySelectorAll('details')].map((d) => d.open); renderPanel(); if (openIdx.length) pBody.querySelectorAll('details').forEach((d, i) => (d.open = openIdx[i])); setPending(false); }
}
$('gear').addEventListener('click', () => togglePanel());
$('closePanel').addEventListener('click', () => togglePanel(false));

window.addEventListener('keydown', (e) => {
  if (e.target.matches('input[type=text], input[type=number], select, textarea')) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (MODE === 'controller') return;
  if (MODE === 'local' && k === 'c') togglePanel();
  else if (MODE === 'local' && k === 'escape') togglePanel(false);
  else if (k === 's') silence();
  else if (k === 'n') measureBP();
});

/* hide cursor and gear when idle */
let idleTimer;
function wake() { document.body.classList.remove('idle'); clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (panel.hidden) document.body.classList.add('idle'); }, 3000); }
['mousemove', 'mousedown', 'touchstart', 'keydown'].forEach((ev) => window.addEventListener(ev, wake, { passive: true }));

/* ---------------- Remote hooks ---------------- */
function refreshPanel(keepDraft) {
  if (panel.hidden) return;
  const open = {};
  pBody.querySelectorAll('details').forEach((d) => (open[d.querySelector('summary').textContent.trim()] = d.open));
  const scroll = pBody.scrollTop;
  if (!keepDraft) D = deep(S);
  renderPanel();
  pBody.querySelectorAll('details').forEach((d) => { const k = d.querySelector('summary').textContent.trim(); if (k in open) d.open = open[k]; });
  pBody.scrollTop = scroll;
}
window.MON = {
  applyRemote(state, instant) {
    D = sanitize(state);
    applyingRemote = true;
    const prevSweep = S.sweep, prevCo2 = S.co2Sweep, prevShow = JSON.stringify(S.show);
    commit(instant);
    applyingRemote = false;
    if (prevSweep !== S.sweep || prevCo2 !== S.co2Sweep || prevShow !== JSON.stringify(S.show)) fit();
    // another controller changed things: update this controller's inputs unless the user is typing
    if (MODE === 'controller' && !pBody.contains(document.activeElement)) refreshPanel();
  },
  pushState(instant) { REMOTE.send({ t: 'state', s: S, instant: !!instant }); },
  setSteps(list) {
    if (!Array.isArray(list)) return;
    steps = list.filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && x.s && typeof x.s === 'object')
      .slice(0, MAX_STEPS).map((x) => ({ id: x.id.slice(0, 12), name: String(x.name || 'Step').slice(0, 40), s: x.s }));
    if (MODE === 'controller' && !pBody.contains(document.activeElement)) refreshPanel(true);
  },
  hasSteps() { return steps.length > 0; },
  pushSteps,
  snapshot() { return { state: deep(S), steps: steps.map(stepPayload) }; },
  restore(snap) {
    if (!snap || typeof snap !== 'object') return;
    if (snap.state) this.applyRemote(snap.state, true);
    if (Array.isArray(snap.steps)) this.setSteps(snap.steps);
    if (REMOTE) {
      this.pushState(true);
      if (this.hasSteps()) this.pushSteps();
    }
  },
  cmd(c) { if (c === 'nibp') measureBP(); else if (c === 'silence') silence(true); },
};
if (MODE === 'controller') {
  $('closePanel').hidden = true;
  $('gear').hidden = true;
  panel.hidden = false;
  window.addEventListener('resize', () => requestAnimationFrame(fit));
}
if (MODE === 'monitor') $('gear').hidden = true;

/* ---------------- Boot ---------------- */
renderPanel();
applyStatic();
const boot = () => { fit(); evaluateAlarms(); wake(); requestAnimationFrame((t) => { lastFrame = t; requestAnimationFrame(frame); }); };
if (document.fonts && document.fonts.ready) document.fonts.ready.then(boot); else boot();
})();
