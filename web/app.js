'use strict';

const $ = (id) => document.getElementById(id);
const data = JSON.parse($('map-data').textContent);
const engine = packingEngine(data, polygonClipping);
const { codes, parts, transform, areas, same } = engine;
const tx = texasGame(data, engine, polygonClipping, rigidWorld(data));
let texasMode = new URLSearchParams(location.search).get('mode') === 'texas';
const evaluate = (p, strict = false) => (texasMode ? tx.evaluate(p, strict) : engine.evaluate(p));
const validate = (doc) => (texasMode ? tx.validate(doc) : engine.validate(doc));
const labelFor = (box) => (texasMode ? fmt(box.factor, 4) + '×' : fmt(box.side) + ' km');
const references = [
  engine.validate(JSON.parse($('solution-data').textContent)),
  tx.validate(JSON.parse($('texas-data').textContent)),
];
const geographic = [Object.fromEntries(codes.map((k) => [k, [0, 0, 0]])), tx.geographic()];
let best = references[+texasMode],
  original = geographic[+texasMode];
const names = data.states;
const canvas = $('board'),
  ctx = canvas.getContext('2d');
const storageKey = 'packing.' + data.id;
const fmt = (v, places = 2) =>
  v.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
const signed = (a) => (((a % 360) + 540) % 360) - 180;
const palette = {
  '#f48a6b': 'GA IL KS MN MS NV VT WA WV WY',
  '#f7c757': 'AL AR CA CO ID KY MD MI NJ RI SD',
  '#79c5aa': 'CT IN LA ME MO NC ND NM OR PA',
  '#8db8ee': 'AZ MA MT NE OH SC TX VA WI',
  '#bfabe3': 'DE FL IA NH NY OK TN UT',
};
const colors = {};
for (const [color, states] of Object.entries(palette)) {
  for (const k of states.split(' ')) colors[k] = color;
}
for (const k of codes.slice().sort((a, b) => names[a].name.localeCompare(names[b].name))) {
  $('state').add(new Option(names[k].name + ' (' + k + ')', k));
}

const sessions = new Map();
const presets = new WeakSet([...references, ...geographic]);
function freshLayout() {
  const layout = texasMode ? tx.shuffle() : shufflePacking(data, transform);
  presets.add(layout);
  return layout;
}
let poses = freshLayout(),
  draft = readDraft(),
  autoShake = true;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const autoKey = storageKey + '.autoShake';
let motion = null,
  shaking = null;
function draftKey() {
  return storageKey + (texasMode ? '.texas' : '');
}
function readDraft() {
  try {
    const saved = localStorage.getItem(draftKey());
    if (saved) return validate(JSON.parse(saved));
  } catch {}
  return null;
}
try {
  autoShake = localStorage.getItem(autoKey) !== 'off';
} catch {
  /* Private browsing can disable storage. */
}

let stats = evaluate(poses),
  view = { ...stats, zoom: 1 },
  selection = '',
  hover = '';
let drag = null,
  labels = true,
  width,
  scale,
  dpr,
  bad = new Set();
let undo = [],
  redo = [],
  toastTimer,
  lastEdit = 0,
  lastAction = '',
  frame;
const paths = {};
const navIcon = $('status').innerHTML;
const documentFor = (poses) => (texasMode ? tx.asDocument(poses) : { map: data.id, poses });
const usableWidth = () => width - 2 * Math.min(29, Math.max(21, width * 0.044));
const world = (x, y) => [view.cx + (x - width / 2) / scale, view.cy - (y - width / 2) / scale];
const screen = ([x, y]) => [width / 2 + (x - view.cx) * scale, width / 2 - (y - view.cy) * scale];
const pointer = (e) => {
  const box = canvas.getBoundingClientRect();
  return [e.clientX - box.left, e.clientY - box.top];
};
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3000);
}
function scheduleDraw() {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = null;
      draw();
      if (motion) scheduleDraw();
    });
}
function resize() {
  width = canvas.getBoundingClientRect().width;
  dpr = Math.max(1.5, window.devicePixelRatio);
  canvas.width = canvas.height = Math.round(width * dpr);
  draw();
}
function pathOf(k) {
  const g = parts[k];
  if (paths[k]?.source !== g) {
    const path = new Path2D();
    for (const polygon of g.polygons)
      for (const ring of polygon) {
        path.moveTo(...ring[0]);
        for (let i = 1; i < ring.length; i++) path.lineTo(...ring[i]);
        path.closePath();
      }
    paths[k] = { path, source: g };
  }
  return paths[k].path;
}
// The frame follows actual outer points, independently of the camera.
// Tween the display only. Intermediate positions are never scored or saved.
function finishMotion() {
  if (!motion) return;
  view = motion.to;
  motion = null;
  scale = (usableWidth() * view.zoom) / view.side;
  scheduleDraw();
}
function scene() {
  if (shaking?.frame && !motionPreference.matches) {
    const { box, poses: preview } = shaking.frame;
    // Allow a little room for the kicks. The solid frame always measures
    // the current sample, while the score card tracks the incumbent.
    const side = Math.max(box.side, view.side * 0.84 + box.side * 0.16);
    view = { cx: box.cx, cy: box.cy, side, zoom: 1 };
    return { box, preview };
  }
  if (!motion) return { box: stats };
  const time = performance.now() - motion.start;
  if (time >= motion.duration || motionPreference.matches) {
    finishMotion();
    return { box: stats };
  }
  const t = Math.max(0, Math.min(1, (time - 65) / (motion.duration - 65)));
  // A small damped overshoot, with bounded travel on very long drags.
  const spring = 1 - Math.exp(-6 * t) * (Math.cos(8 * t) + 0.75 * Math.sin(8 * t));
  const { from, to, offsets } = motion;
  const blend = (a, b) =>
    a + (b - a) * Math.min(spring, 1 + (0.02 * to.side) / Math.max(1, from.side));
  view = {
    cx: blend(from.cx, to.cx),
    cy: blend(from.cy, to.cy),
    side: blend(from.side, to.side),
    zoom: blend(from.zoom, to.zoom),
  };
  const u = Math.min(1, time / 340);
  const remain = (1 - u) ** 3 * (1 + 3 * u);
  let l = Infinity,
    r = -Infinity,
    b = Infinity,
    top = -Infinity;
  const delta = {};
  for (const k of codes) {
    const g = parts[k],
      offset = offsets[k];
    const x = offset ? offset[0] * remain : 0,
      y = offset ? offset[1] * remain : 0;
    if (offset) delta[k] = [x, y];
    l = Math.min(l, g.l + x);
    r = Math.max(r, g.r + x);
    b = Math.min(b, g.b + y);
    top = Math.max(top, g.t + y);
  }
  return {
    box: { cx: (l + r) / 2, cy: (b + top) / 2, side: Math.max(r - l, top - b) },
    delta,
    ghost: motion.before,
    fade: 1 - t,
  };
}
function boxRect(box) {
  const size = box.side * scale;
  const [x, y] = screen([box.cx, box.cy]);
  return [x - size / 2, y - size / 2, size, size];
}
const outline = new Path2D();
for (const polygon of tx.boundary(1))
  for (const ring of polygon) {
    outline.moveTo(...ring[0]);
    for (let i = 1; i < ring.length; i++) outline.lineTo(...ring[i]);
    outline.closePath();
  }
function drawTexas(box, fill) {
  ctx.save();
  const [x, y] = screen([0, 0]);
  ctx.translate(x, y);
  const unit = scale * box.factor;
  ctx.scale(unit, -unit);
  if (fill) ctx.fill(outline, 'evenodd');
  else {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#345fd5';
    ctx.lineWidth = (width < 440 ? 1.6 : 2.25) / unit;
    ctx.stroke(outline);
  }
  ctx.restore();
}
function drawFrame(box, ghost, fade) {
  if (texasMode) return drawTexas(box, false);
  const [x, y, d] = boxRect(box);
  ctx.save();
  if (ghost) {
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(52,95,213,' + fade * 0.6 + ')';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(...boxRect(ghost));
    ctx.setLineDash([]);
  }
  const ink = '#192e3d',
    blue = '#345fd5';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.7;
  ctx.strokeRect(x, y, d, d);
  ctx.strokeStyle = blue;
  ctx.lineWidth = 2.7;
  const arm = Math.min(14, d / 8);
  for (const sx of [1, -1])
    for (const sy of [1, -1]) {
      const a = sx === 1 ? x : x + d,
        b = sy === 1 ? y : y + d;
      ctx.beginPath();
      ctx.moveTo(a + sx * arm, b);
      ctx.lineTo(a, b);
      ctx.lineTo(a, b + sy * arm);
      ctx.stroke();
    }
  if (y >= 16 && y < width && d >= 140) {
    const mid = x + d / 2,
      yText = y * 0.5;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '500 ' + (width < 420 ? 10 : 11) + 'px "Plex Mono",monospace';
    ctx.fillStyle = ink;
    const text = fmt(box.side) + ' km';
    ctx.fillText(text, mid, yText);
    const labelWidth = ctx.measureText(text).width + 20;
    ctx.strokeStyle = '#879399';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const sign of [-1, 1]) {
      const end = mid + (sign * d) / 2;
      ctx.moveTo(mid + (sign * labelWidth) / 2, yText);
      ctx.lineTo(end, yText);
      ctx.moveTo(end, yText - 3);
      ctx.lineTo(end, yText + 3);
    }
    ctx.stroke();
  }
  ctx.restore();
}
function draw() {
  if (!width) return;
  const { box, delta, ghost, fade, preview } = scene();
  scale = (usableWidth() * view.zoom) / view.side;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, width);
  ctx.fillStyle = '#fffdf7';
  if (texasMode) drawTexas(box, true);
  else ctx.fillRect(...boxRect(box));
  const gap = width / 32;
  ctx.fillStyle = '#c6c8bf';
  for (let i = 1; i < 32; i++)
    for (let j = 1; j < 32; j++) {
      if (j * gap < 20) continue;
      ctx.beginPath();
      ctx.arc(gap * i, gap * j, 0.8, 0, 2 * Math.PI);
      ctx.fill();
    }
  const focus = hover || selection;
  const order = codes.filter((k) => k !== selection && k !== focus);
  if (selection && selection !== focus) order.push(selection);
  if (focus) order.push(focus);
  ctx.save();
  ctx.translate(width / 2, width / 2);
  ctx.scale(scale, -scale);
  ctx.translate(-view.cx, -view.cy);
  ctx.lineJoin = 'round';
  for (const k of order) {
    if (preview) {
      // Use a rigid change of basis on each state's full path. Detached
      // polygons and the mainland get exactly the same translation and spin.
      const [x, y, a] = preview[k],
        [u, v, b] = parts[k].pose;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(((a - b) * Math.PI) / 180);
      ctx.translate(-u, -v);
    } else if (delta?.[k]) {
      ctx.save();
      ctx.translate(...delta[k]);
    }
    const path = pathOf(k);
    ctx.fillStyle = colors[k];
    ctx.fill(path, 'evenodd');
    if (k === hover || k === selection) {
      ctx.fillStyle = '#ffffff35';
      ctx.fill(path);
    }
    ctx.strokeStyle = '#26333b';
    ctx.lineWidth = (k === selection || k === hover ? 2.35 : Math.max(0.62, width / 810)) / scale;
    ctx.stroke(path);
    if (preview) ctx.restore();
    else if (delta?.[k]) {
      ctx.strokeStyle = 'rgba(52,95,213,' + fade + ')';
      ctx.lineWidth = 2.4 / scale;
      ctx.stroke(path);
      ctx.restore();
    }
  }
  if (!preview)
    for (const k of bad) {
      ctx.fillStyle = '#fe363661';
      ctx.fill(pathOf(k), 'evenodd');
      ctx.strokeStyle = '#c51914';
      ctx.lineWidth = 2.3 / scale;
      ctx.stroke(pathOf(k));
    }
  ctx.restore();
  if (labels) {
    ctx.fillStyle = '#142837';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const k of codes) {
      const tiny = areas[k] < 30000;
      const size = Math.min(
        tiny ? 12 : 17,
        Math.max(7, width / 52) * Math.sqrt(view.zoom) * (tiny ? 0.76 : 1),
      );
      if (size < 6 || (tiny && size < 7.8 && k !== selection)) continue;
      const [dx, dy] = delta?.[k] || [0, 0];
      const [a, b] = preview ? transform(preview[k])(names[k].label) : parts[k].label;
      const [x, y] = screen([a + dx, b + dy]);
      ctx.font = '750 ' + size + 'px "DM Sans",sans-serif';
      if (tiny || k === 'FL') {
        ctx.lineWidth = 2;
        ctx.strokeStyle = colors[k];
        ctx.strokeText(k, x, y);
      }
      ctx.fillText(k, x, y);
    }
  }
  drawFrame(box, drag?.k && drag.moving ? drag.before : ghost, fade ?? 1);
  $('zoom').textContent = Math.round(view.zoom * 100) + '%';
  $('minus').disabled = !!shaking || view.zoom <= 0.5;
  $('plus').disabled = !!shaking || view.zoom >= 10;
}
function hit(x, y) {
  const [u, v] = world(x, y);
  // The path is in km. Hit-test in its own coordinate system at any zoom.
  ctx.save();
  ctx.resetTransform();
  const k = [selection, ...codes].find(
    (k) =>
      k &&
      parts[k].l <= u &&
      parts[k].r >= u &&
      parts[k].b <= v &&
      parts[k].t >= v &&
      ctx.isPointInPath(pathOf(k), u, v, 'evenodd'),
  );
  ctx.restore();
  return k || '';
}
function controls() {
  $('state').value = selection;
  $('stateArea').textContent = selection ? fmt(areas[selection], 0) + ' km²' : '';
  $('swatch').style.background = colors[selection] || '#e2e5e4';
  $('turn').disabled = !selection;
  const value = selection ? signed(-poses[selection][2]) : 0;
  if (document.activeElement !== $('degrees')) $('degrees').value = Number(value.toFixed(3));
  $('angle').value = value;
}
function update() {
  stats = evaluate(poses);
  bad = new Set(stats.errors.flatMap((pair) => pair.slice(0, 2)));
  $('status').innerHTML = bad.size
    ? stats.errors.some((p) => p[2] === 'outside')
      ? 'Outside'
      : stats.errors.some((p) => p[2])
        ? 'Unverified'
        : 'Overlap'
    : navIcon;
  document.querySelector('.score').classList.toggle('invalid', !!bad.size);
  $('percent').textContent = bad.size ? '—' : fmt(stats.score);
  $('fill').style.width = (stats.score || 0) + '%';
  $('side').textContent = labelFor(stats);
  if (texasMode && document.activeElement !== $('factor'))
    $('factor').value = stats.factor.toFixed(4);
  $('warning').hidden = !bad.size;
  if (bad.size) {
    const [a, b, err] = stats.errors[0];
    $('warning').textContent =
      err === 'outside'
        ? names[a].name + ' extends outside Texas. Move it inward or enlarge the outline.'
        : err
          ? 'Numerical ambiguity. Adjust the placement and verify the JSON.'
          : names[a].name + ' and ' + names[b].name + ' overlap. Move one or undo.';
  }
  $('export').disabled = !!bad.size;
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
  $('original').setAttribute(
    'aria-pressed',
    String(codes.every((k) => same(poses[k], original[k]))),
  );
  $('resume').hidden = !draft || poses === draft;
  controls();
  scheduleDraw();
}
function select(k) {
  selection = k;
  controls();
  scheduleDraw();
}
function record(action = '') {
  const now = performance.now();
  if (!action || action !== lastAction || now - lastEdit > 450) {
    undo.push(poses);
    if (undo.length > 200) undo.shift();
  }
  redo = [];
  lastEdit = now;
  lastAction = action;
}
function feedback(text, tone = '') {
  $('feedback').textContent = text;
  $('feedback').dataset.tone = tone;
}
function showAuto() {
  $('auto').setAttribute('aria-checked', String(autoShake));
  feedback(
    autoShake
      ? 'Release a piece to shake all 48 states.'
      : texasMode
        ? 'Manual placement. Use the arrows to tighten Texas.'
        : 'Manual placement. The square still follows.',
  );
}
function fit() {
  motion = null;
  view = { ...stats, zoom: 1 };
  scale = (usableWidth() * view.zoom) / view.side;
  scheduleDraw();
}
function save() {
  // Previewing a preset or dealing a fresh board must not replace a player's work.
  if (presets.has(poses)) return;
  draft = poses;
  $('resume').hidden = true;
  try {
    localStorage.setItem(draftKey(), JSON.stringify(documentFor(poses)));
  } catch {}
}
function commit(reset = false) {
  finishMotion();
  if (reset || view.zoom === 1) fit();
  else {
    view.zoom = Math.min(10, Math.max(0.5, (view.zoom * stats.side) / view.side));
    view.side = stats.side;
    scheduleDraw();
  }
  save();
}
function settle({ manual = false, previous = null, before = stats, skip = false } = {}) {
  finishMotion();
  const released = poses,
    drop = stats;
  let result = null;
  if (!skip) {
    result = settlePacking({ parts, errors: stats.errors, focus: selection, previous, manual });
  }
  const offsets = {};
  if (result && codes.some((k) => !same(result[k], poses[k]))) {
    // The quick boundary search proposes translations. The full clipping
    // engine must accept them before they enter history or affect a score.
    const candidate = evaluate(result);
    if (candidate.errors.length || (!drop.errors.length && candidate.side > drop.side + 1e-7)) {
      evaluate(released);
    } else {
      if (manual) record();
      for (const k of codes) {
        if (!same(released[k], result[k]))
          offsets[k] = [released[k][0] - result[k][0], released[k][1] - result[k][1]];
      }
      poses = result;
      update();
    }
  }
  const count = Object.keys(offsets).length;
  const gain = drop.side - stats.side;
  const change = stats.side - before.side;
  if (bad.size)
    feedback(
      skip ? 'Overlap. Try Settle now.' : 'No nearby fit. Move a state farther away.',
      'alert',
    );
  else if (count) {
    const label = count === 1 ? '1 state adjusted' : count + ' states adjusted';
    if (gain > 0.005) feedback(label + ' · ' + fmt(gain) + ' km tighter', 'good');
    else if (drop.errors.length) feedback('Overlap cleared · ' + label, 'good');
    else feedback(label, 'good');
  } else if (manual) feedback('No smaller square found nearby.');
  else if (Math.abs(change) < 0.005) feedback('The widest span is unchanged.');
  else
    feedback(
      'Square side ' + (change < 0 ? '−' : '+') + fmt(Math.abs(change)) + ' km',
      change < 0 ? 'good' : '',
    );
  save();
  const to = { cx: stats.cx, cy: stats.cy, side: stats.side, zoom: 1 };
  if (view.zoom !== 1) {
    to.cx = view.cx;
    to.cy = view.cy;
    to.zoom = Math.min(10, Math.max(0.5, (view.zoom * stats.side) / view.side));
  }
  if (
    motionPreference.matches ||
    (!count && view.cx === to.cx && view.cy === to.cy && view.side === to.side)
  ) {
    view = to;
  } else {
    motion = { start: performance.now(), duration: 510, from: view, to, before, offsets };
  }
  scheduleDraw();
}
// The worker runs complete, collision-tested sweeps off the UI thread.
// The main editor keeps its own stable geometry until a run is committed.
function setRunning(active) {
  document.body.classList.toggle('shaking', active);
  $('shake').setAttribute('aria-pressed', String(active));
  $('shake').title = active ? 'Stop and keep the best placement (Esc)' : 'Shake all 48 states';
  $('scoreTitle').textContent = active ? 'Best this run' : 'Packing efficiency';
  for (const k of [
    'state',
    'settle',
    'plus',
    'minus',
    'fit',
    'zoom',
    'import',
    'factor',
    'larger',
    'smaller',
  ])
    $(k).disabled = active;
  if (active) {
    $('turn').disabled = true;
    $('status').textContent = 'Shaking';
    $('export').disabled = true;
    $('warning').hidden = true;
    $('redo').disabled = true;
    $('undo').disabled = false;
    document.querySelector('.score').classList.remove('invalid');
  }
}

function stopShake(reason = 'stopped') {
  const job = shaking;
  if (!job) return;
  shaking = null;
  job.worker.terminate();
  setRunning(false);
  // Recheck the best frame using the independent clipping implementation.
  // Keep an earlier valid checkpoint in case of a numerical disagreement.
  let chosen = null;
  for (const candidate of job.checkpoints) {
    if (texasMode) tx.register(candidate.poses, candidate.box.factor);
    const s = evaluate(candidate.poses, true);
    if (!s.errors.length && (job.start.errors.length || s.side <= job.start.side + 1e-7)) {
      chosen = candidate.poses;
      break;
    }
  }
  if (
    chosen &&
    ((texasMode && tx.factorFor(chosen) !== stats.factor) ||
      codes.some((k) => !same(poses[k], chosen[k])))
  ) {
    if (!job.afterDrag) record();
    poses = chosen;
  }
  update();
  commit(true);
  const gain = job.start.side - stats.side;
  if (reason === 'error') feedback('Search interrupted. Kept the last checked fit.', 'alert');
  else if (bad.size) feedback('No clear starting fit. Separate the red states.', 'alert');
  else if (job.start.errors.length)
    feedback((texasMode ? 'Fit restored · ' : 'Overlap cleared · ') + labelFor(stats), 'good');
  else if (texasMode && gain > 0.0001)
    feedback(
      (reason === 'done' ? 'Settled' : 'Stopped') + ' · Texas shrank to ' + labelFor(stats),
      'good',
    );
  else if (gain > 0.0001)
    feedback(
      (reason === 'done' ? 'Settled' : 'Stopped') +
        ' · ' +
        fmt(gain, gain < 0.1 ? 4 : 2) +
        ' km tighter',
      'good',
    );
  else
    feedback(
      reason === 'done'
        ? 'Settled · No tighter fit found this run.'
        : 'Stopped · Kept the best fit.',
    );
}

function shakeBox({ afterDrag = false, previous = null } = {}) {
  if (shaking || drag) return;
  finishMotion();
  clearHover();
  fit();
  const source = $('rigid-source').textContent + '\n' + $('shake-worker').textContent;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  let worker;
  try {
    worker = new Worker(url);
  } catch {
    feedback('Shake unavailable. Use the inward arrows for a quick fit.', 'alert');
    return;
  } finally {
    URL.revokeObjectURL(url);
  }
  const job = { worker, afterDrag, start: stats, checkpoints: [], frame: null };
  shaking = job;
  setRunning(true);
  feedback(stats.errors.length ? 'Finding a clear starting fit…' : 'Starting all 48 states…');
  worker.onerror = () => {
    if (shaking === job) stopShake('error');
  };
  worker.onmessage = ({ data: sample }) => {
    if (shaking !== job) return;
    if (sample.noFit) {
      stopShake('noFit');
      return;
    }
    job.frame = sample;
    const side = sample.best.box.side;
    if (!job.checkpoints.length || side < job.checkpoints[0].box.side) {
      job.checkpoints.unshift(sample.best);
      if (job.checkpoints.length > 6) job.checkpoints.pop();
      const score = texasMode ? tx.score(sample.best.box.factor) : (engine.total * 100) / side ** 2;
      $('percent').textContent = fmt(score);
      $('fill').style.width = score + '%';
      $('side').textContent = labelFor(sample.best.box);
      if (texasMode) $('factor').value = sample.best.box.factor.toFixed(4);
    }
    if (sample.done) {
      stopShake('done');
      return;
    }
    if (sample.round === 1 || sample.round - job.lastRound >= 5) {
      job.lastRound = sample.round;
      feedback(
        'Round ' + fmt(sample.round, 0) + ' · ' + fmt(sample.attempted, 0) + ' moves tested',
      );
    }
    if (!motionPreference.matches) scheduleDraw();
  };
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  worker.postMessage({
    data,
    input: poses,
    factor: stats.factor,
    errors: stats.errors,
    focus: selection,
    previous,
    seed,
  });
}
$('shake').onclick = () => (shaking ? stopShake() : shakeBox());
window.addEventListener('pagehide', () => stopShake());
function loadLayout(next) {
  if (drag) return;
  stopShake();
  finishMotion();
  showAuto();
  record();
  select('');
  poses = next;
  update();
  commit(true);
}
function historyMove(from, to) {
  if (shaking) {
    const prior = poses,
      automatic = shaking.afterDrag;
    stopShake();
    if (!automatic && prior === poses) return;
  }
  if (!from.length || drag) return;
  finishMotion();
  showAuto();
  to.push(poses);
  poses = from.pop();
  lastAction = '';
  update();
  commit(true);
}
function move(pose) {
  poses = { ...poses, [selection]: pose };
  if (texasMode) tx.register(poses, stats.factor);
  update();
}
function rotate(deg, action = '') {
  if (!selection || drag || shaking || !Number.isFinite(deg)) return;
  const p = parts[selection].label,
    q = transform([0, 0, deg])(names[selection].label);
  finishMotion();
  showAuto();
  record(action);
  move([p[0] - q[0], p[1] - q[1], signed(deg)]);
  commit();
}
function turn(deg) {
  if (selection) rotate(poses[selection][2] + deg, 'turn' + selection);
}
function zoom(factor, x = width / 2, y = width / 2) {
  if (drag || shaking) return;
  finishMotion();
  const [u, v] = world(x, y);
  view.zoom = Math.min(10, Math.max(0.5, view.zoom * factor));
  scale = (usableWidth() * view.zoom) / view.side;
  view.cx = u - (x - width / 2) / scale;
  view.cy = v + (y - width / 2) / scale;
  draw();
}
function clearHover() {
  hover = '';
  $('tip').hidden = true;
  canvas.style.cursor = 'default';
  scheduleDraw();
}
canvas.addEventListener('pointerdown', (e) => {
  if (drag || e.button !== 0) return;
  if (shaking) {
    stopShake();
    return;
  }
  e.preventDefault();
  finishMotion();
  canvas.focus({ preventScroll: true });
  const [x, y] = pointer(e);
  const k = e.shiftKey ? '' : hit(x, y);
  if (!e.shiftKey) select(k);
  clearHover();
  drag = {
    x,
    y,
    k,
    id: e.pointerId,
    pose: poses[k],
    cx: view.cx,
    cy: view.cy,
    camera: { ...view },
    scale,
    before: stats,
  };
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  const [x, y] = pointer(e);
  if (!drag) {
    if (shaking || motion || e.pointerType === 'touch') return;
    const k = hit(x, y);
    if (hover !== k) {
      hover = k;
      scheduleDraw();
    }
    canvas.style.cursor = k ? 'grab' : view.zoom !== 1 ? 'move' : 'default';
    $('tip').hidden = !k;
    if (k) {
      $('tip').textContent = names[k].name;
      $('tip').style.left = Math.max(2, Math.min(width - $('tip').offsetWidth - 2, x + 12)) + 'px';
      $('tip').style.top = (y < 42 ? y + 14 : y - 32) + 'px';
    }
    return;
  }
  if (e.pointerId !== drag.id) return;
  const dx = (x - drag.x) / drag.scale,
    dy = (drag.y - y) / drag.scale;
  if (!drag.moving && Math.hypot(dx, dy) * scale < 2) return;
  if (!drag.moving && drag.k) {
    record();
    feedback(
      autoShake && !e.altKey
        ? 'Release to shake · Hold Alt to skip'
        : 'Release to place without adjustments.',
    );
  }
  drag.moving = true;
  if (!drag.k) {
    view.cx = drag.cx - dx;
    view.cy = drag.cy - dy;
    scheduleDraw();
    return;
  }
  const [a, b, c] = drag.pose;
  let pose = [a + dx, b + dy, c];
  // Reuse an identical transform to make shared boundaries coincide exactly.
  if (!e.altKey) {
    const close = codes.find(
      (k) =>
        k !== selection &&
        poses[k][2] === c &&
        Math.hypot(poses[k][0] - pose[0], poses[k][1] - pose[1]) * scale < 3.5,
    );
    if (close) pose = poses[close];
  }
  move(pose);
  if (texasMode) return;
  // Pointer deltas stay in the original scale even if an outward drag
  // needs a wider view. This prevents feedback between zoom and movement.
  const camera = drag.camera;
  if (camera.zoom === 1) {
    const half = stats.side / 2;
    // Leave the zoom unchanged while the border can grow into the margin.
    // Once that space is used, reveal just enough to keep all corners visible.
    const room = (width - 26) / usableWidth();
    const side = Math.max(camera.side, stats.side / room);
    const slack = (side * room) / 2 - half;
    const center = (c, target) => Math.max(target - slack, Math.min(c, target + slack));
    view = {
      cx: center(camera.cx, stats.cx),
      cy: center(camera.cy, stats.cy + (7 * side) / usableWidth()),
      side,
      zoom: 1,
    };
  }
});
function release(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const finished = drag;
  drag = null;
  if (finished.k && finished.moving) {
    if (autoShake && !e.altKey && e.type !== 'pointercancel') {
      // History was recorded at the first movement. Include all subsequent
      // shaking in the same undo step. Keep new edits isolated from old runs.
      save();
      shakeBox({ afterDrag: true, previous: finished.pose });
    } else if (texasMode) {
      commit();
      feedback(
        bad.size ? 'Check the red pieces.' : 'Use the inward arrows to tighten Texas.',
        bad.size ? 'alert' : '',
      );
    } else settle({ before: finished.before, skip: true });
  }
  clearHover();
}
canvas.addEventListener('lostpointercapture', release);
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => {
  if (!drag) clearHover();
});
canvas.addEventListener(
  'wheel',
  (e) => {
    if (drag || (!e.ctrlKey && !e.metaKey)) return;
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * 0.01), ...pointer(e));
  },
  { passive: false },
);
$('state').onchange = (e) => {
  select(e.target.value);
  if (view.zoom > 1) fit();
  e.target.blur();
};
$('left').onclick = () => turn(5);
$('right').onclick = () => turn(-5);
$('angle').oninput = (e) => rotate(-Number(e.target.value), 'slider' + selection);
$('degrees').onchange = (e) => {
  if (e.target.value !== '') rotate(-Number(e.target.value));
  e.target.blur();
  controls();
};
$('auto').onclick = () => {
  if (shaking) stopShake();
  autoShake = !autoShake;
  showAuto();
  try {
    localStorage.setItem(autoKey, autoShake ? 'on' : 'off');
  } catch {}
};
$('settle').onclick = () => {
  if (drag || shaking) return;
  if (!texasMode) return settle({ manual: true });
  if (bad.size) return feedback('Resolve the red pieces before tightening.', 'alert');
  const next = tx.tighten(poses);
  if (tx.factorFor(next) >= stats.factor || tx.evaluate(next, true).errors.length) {
    update();
    return feedback('No smaller Texas outline found nearby.');
  }
  loadLayout(next);
  feedback('Tightened Texas to ' + labelFor(stats), 'good');
};
function resizeTexas(factor) {
  if (!texasMode || shaking || drag) return;
  if (Number.isFinite(factor) && factor > 0 && factor <= 1e6 && factor !== stats.factor) {
    record('resizeTexas');
    poses = tx.register({ ...poses }, factor);
    update();
    commit(true);
    showAuto();
  }
  $('factor').value = stats.factor.toFixed(4);
}
$('factor').onfocus = (e) => {
  e.target.value = stats.factor;
  e.target.select();
};
$('factor').onblur = (e) => {
  e.target.value = stats.factor.toFixed(4);
};
$('factor').onchange = (e) => resizeTexas(e.target.valueAsNumber);
$('factor').onkeydown = (e) => {
  if (e.key === 'Enter') e.target.blur();
};
$('smaller').onclick = () => resizeTexas(stats.factor - 0.05);
$('larger').onclick = () => resizeTexas(stats.factor + 0.05);
function modeDisplay() {
  document.body.classList.toggle('texas', texasMode);
  $('squareMode').setAttribute('aria-pressed', String(!texasMode));
  $('texasMode').setAttribute('aria-pressed', String(texasMode));
  $('measure').textContent = texasMode ? 'Texas scale' : 'Square side';
  $('settle').title = texasMode
    ? 'Tighten Texas around these pieces'
    : 'Settle now with translations only';
  $('settle').setAttribute('aria-label', texasMode ? 'Tighten Texas' : 'Settle now');
  document.title = (texasMode ? 'Texas · ' : '') + 'The 48 States Packing Challenge';
}
function switchMode(next) {
  if (next === texasMode || drag) return;
  stopShake();
  finishMotion();
  clearHover();
  sessions.set(texasMode, { poses, draft, undo, redo, selection });
  texasMode = next;
  best = references[+next];
  original = geographic[+next];
  ({ poses, draft, undo, redo, selection } = sessions.get(next) ?? {
    poses: freshLayout(),
    draft: readDraft(),
    undo: [],
    redo: [],
    selection: '',
  });
  lastAction = '';
  modeDisplay();
  showAuto();
  update();
  fit();
  const url = new URL(location.href);
  if (next) url.searchParams.set('mode', 'texas');
  else url.searchParams.delete('mode');
  try {
    history.replaceState(null, '', url);
  } catch {
    /* Some local file origins restrict URL changes. */
  }
}
$('squareMode').onclick = () => switchMode(false);
$('texasMode').onclick = () => switchMode(true);
$('labels').onclick = (e) => {
  labels = !labels;
  e.currentTarget.setAttribute('aria-pressed', String(labels));
  scheduleDraw();
};
$('undo').onclick = () => historyMove(undo, redo);
$('redo').onclick = () => historyMove(redo, undo);
$('plus').onclick = () => zoom(1.25);
$('minus').onclick = () => zoom(0.8);
$('zoom').onclick = $('fit').onclick = fit;
$('shuffle').onclick = () => loadLayout(freshLayout());
$('resume').onclick = () => {
  if (draft) loadLayout(draft);
};
$('best').onclick = () => {
  $('rules').close();
  loadLayout(best);
};
$('original').onclick = () => loadLayout(original);
$('how').onclick = () => $('rules').showModal();
$('close').onclick = () => $('rules').close();
$('rules').onclick = (e) => {
  const r = $('rules').getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    $('rules').close();
};
document.addEventListener('keydown', (e) => {
  if ($('rules').open || drag || /INPUT|SELECT/.test(e.target.tagName)) return;
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z') {
      e.preventDefault();
      $(e.shiftKey ? 'redo' : 'undo').click();
    }
    return;
  }
  if (shaking) {
    if (key === 'escape') stopShake();
    return;
  }
  if (key === 'escape') {
    select('');
    clearHover();
  }
  if (key === 'q') turn(5);
  if (key === 'e') turn(-5);
  if (key === '+' || key === '=') zoom(1.25);
  if (key === '-') zoom(0.8);
  const dir = { arrowright: [1, 0], arrowleft: [-1, 0], arrowup: [0, 1], arrowdown: [0, -1] }[key];
  if (dir && selection) {
    e.preventDefault();
    const [x, y, a] = poses[selection],
      step = e.shiftKey ? 10 : 1;
    finishMotion();
    showAuto();
    record('nudge' + selection);
    move([x + step * dir[0], y + step * dir[1], a]);
    commit();
  }
});
$('export').onclick = () => {
  if (shaking || stats.errors.length) return;
  if (texasMode && tx.evaluate(poses, true).errors.length) {
    toast('The Texas boundary check failed. Adjust the scale before export.');
    return;
  }
  const file = new Blob([JSON.stringify(documentFor(poses), null, 2) + '\n'], {
    type: 'application/json',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = texasMode
    ? 'texas-' + stats.factor.toFixed(6) + 'x.json'
    : 'packing-' + stats.side.toFixed(3) + 'km.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  toast('Solution exported as JSON');
};
$('import').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 100000) throw Error('Choose a solution JSON under 100 KB.');
    const raw = await file.text();
    const doc = JSON.parse(raw);
    const isTexas = Object.hasOwn(doc, 'container');
    const next = isTexas ? tx.validate(doc) : engine.validate(doc);
    // A Texas file has three extra keys for the container and its parameters.
    // JSON.parse otherwise silently replaces duplicate keys.
    if ((raw.match(/"(?:[^"\\]|\\.)*"\s*:/g) || []).length !== codes.length + (isTexas ? 5 : 2)) {
      throw Error('The JSON contains duplicate keys.');
    }
    switchMode(isTexas);
    loadLayout(next);
    toast(stats.errors.length ? 'Layout opened. Check the highlighted states.' : 'Solution loaded');
  } catch (err) {
    toast(err instanceof SyntaxError ? 'Invalid JSON file.' : err.message);
  }
};
modeDisplay();
showAuto();
update();
new ResizeObserver(resize).observe(canvas);
document.fonts.ready.then(scheduleDraw);
