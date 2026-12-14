'use strict';

const $ = (id) => document.getElementById(id);
const data = JSON.parse($('map-data').textContent);
const engine = packingEngine(data, polygonClipping);
const { codes, parts, evaluate, transform, areas, same, validate } = engine;
const best = validate(JSON.parse($('solution-data').textContent));
const original = Object.fromEntries(codes.map((k) => [k, [0, 0, 0]]));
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

let poses = best;
try {
  const draft = localStorage.getItem(storageKey);
  if (draft) poses = validate(JSON.parse(draft));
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
const documentFor = (poses) => ({ map: data.id, poses });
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
function draw() {
  scale = (width * view.zoom) / view.side;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, width);
  ctx.fillStyle = '#fffdf7';
  ctx.fillRect(0, 0, width, width);
  const gap = width / 32;
  ctx.fillStyle = '#c6c8bf';
  for (let i = 1; i < 32; i++)
    for (let j = 1; j < 32; j++) {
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
  if (view.zoom < 1 || stats.side !== view.side || view.cx !== stats.cx || view.cy !== stats.cy) {
    ctx.strokeStyle = '#69757c';
    ctx.lineWidth = 1.5 / scale;
    ctx.setLineDash([5 / scale, 4 / scale]);
    ctx.strokeRect(stats.cx - stats.side / 2, stats.cy - stats.side / 2, stats.side, stats.side);
    ctx.setLineDash([]);
  }
  for (const k of order) {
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
  }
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
      const [x, y] = screen(parts[k].label);
      ctx.font = '750 ' + size + 'px "DM Sans",sans-serif';
      if (tiny || k === 'FL') {
        ctx.lineWidth = 2;
        ctx.strokeStyle = colors[k];
        ctx.strokeText(k, x, y);
      }
      ctx.fillText(k, x, y);
    }
  }
  $('zoom').textContent = Math.round(view.zoom * 100) + '%';
  $('minus').disabled = view.zoom <= 0.5;
  $('plus').disabled = view.zoom >= 10;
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
    ? stats.errors.some((p) => p[2])
      ? 'Unverified'
      : 'Overlap'
    : navIcon;
  document.querySelector('.score').classList.toggle('invalid', !!bad.size);
  $('percent').textContent = bad.size ? '—' : fmt(stats.score);
  $('fill').style.width = (stats.score || 0) + '%';
  $('side').textContent = fmt(stats.side) + ' km';
  $('warning').hidden = !bad.size;
  if (bad.size) {
    const [a, b, err] = stats.errors[0];
    $('warning').textContent = err
      ? 'Numerical ambiguity. Adjust the placement and verify the JSON.'
      : names[a].name + ' and ' + names[b].name + ' overlap. Move one or undo.';
  }
  $('export').disabled = !!bad.size;
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
  for (const [key, target] of [
    ['best', best],
    ['original', original],
  ]) {
    $(key).setAttribute('aria-pressed', String(codes.every((k) => same(poses[k], target[k]))));
  }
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
function fit() {
  view = { ...stats, zoom: 1 };
  scheduleDraw();
}
function commit(reset = false) {
  if (reset || view.zoom === 1) fit();
  else {
    // Keep the magnified work area fixed after a small move.
    view.zoom = Math.min(10, Math.max(0.5, (view.zoom * stats.side) / view.side));
    view.side = stats.side;
    scheduleDraw();
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(documentFor(poses)));
  } catch {}
}
function loadLayout(next) {
  record();
  select('');
  poses = next;
  update();
  commit(true);
}
function historyMove(from, to) {
  if (!from.length || drag) return;
  to.push(poses);
  poses = from.pop();
  lastAction = '';
  update();
  commit(true);
}
function move(pose) {
  poses = { ...poses, [selection]: pose };
  update();
}
function rotate(deg, action = '') {
  if (!selection || drag || !Number.isFinite(deg)) return;
  const p = parts[selection].label,
    q = transform([0, 0, deg])(names[selection].label);
  record(action);
  move([p[0] - q[0], p[1] - q[1], signed(deg)]);
  commit();
}
function turn(deg) {
  if (selection) rotate(poses[selection][2] + deg, 'turn' + selection);
}
function zoom(factor, x = width / 2, y = width / 2) {
  const [u, v] = world(x, y);
  view.zoom = Math.min(10, Math.max(0.5, view.zoom * factor));
  scale = (width * view.zoom) / view.side;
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
  e.preventDefault();
  canvas.focus({ preventScroll: true });
  const [x, y] = pointer(e);
  const k = e.shiftKey ? '' : hit(x, y);
  if (!e.shiftKey) select(k);
  clearHover();
  drag = { x, y, k, id: e.pointerId, pose: poses[k], cx: view.cx, cy: view.cy };
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  const [x, y] = pointer(e);
  if (!drag) {
    if (e.pointerType === 'touch') return;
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
  const dx = (x - drag.x) / scale,
    dy = (drag.y - y) / scale;
  if (!drag.moving && Math.hypot(dx, dy) * scale < 2) return;
  if (!drag.moving && drag.k) record();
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
});
function release(e) {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.k && drag.moving) commit();
  drag = null;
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
$('best').onclick = () => loadLayout(best);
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
    record('nudge' + selection);
    move([x + step * dir[0], y + step * dir[1], a]);
    commit();
  }
});
$('export').onclick = () => {
  if (stats.errors.length) return;
  const file = new Blob([JSON.stringify(documentFor(poses), null, 2) + '\n'], {
    type: 'application/json',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'packing-' + stats.side.toFixed(3) + 'km.json';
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
    const next = validate(JSON.parse(raw));
    // A valid file has exactly two top-level keys and 48 state keys.
    // JSON.parse otherwise silently replaces duplicate keys.
    if ((raw.match(/"(?:[^"\\]|\\.)*"\s*:/g) || []).length !== codes.length + 2) {
      throw Error('The JSON contains duplicate keys.');
    }
    loadLayout(next);
    toast(stats.errors.length ? 'Layout opened. Check the highlighted states.' : 'Solution loaded');
  } catch (err) {
    toast(err instanceof SyntaxError ? 'Invalid JSON file.' : err.message);
  }
};
update();
new ResizeObserver(resize).observe(canvas);
document.fonts.ready.then(scheduleDraw);
