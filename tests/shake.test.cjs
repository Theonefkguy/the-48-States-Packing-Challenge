const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const data = require('../data/states.json');
const { poses: core } = require('../solutions/core.json');
const makeShake = require('../web/shake.js');
const shuffle = require('../web/shuffle.js');
const engine = require('../web/geometry.js')(data, require('polygon-clipping'));
const { codes, evaluate, transform } = engine;

test('the offline page includes the tested worker and starting layout generator', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.ok(
    html.includes(
      '<script id="shake-worker" type="text/plain">' +
        fs.readFileSync('web/shake.js', 'utf8') +
        '</script>',
    ),
  );
  assert.ok(html.includes(fs.readFileSync('web/shuffle.js', 'utf8')));
});

test('fresh deals start well below the reference score with all islands clear', () => {
  let seed = 123;
  function next() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const starts = new Set();
  for (let i = 0; i < 30; i++) {
    const poses = shuffle(data, transform, next);
    const stats = evaluate(engine.validate({ map: data.id, poses }));
    assert.deepEqual(stats.errors, []);
    assert.ok(stats.score > 15 && stats.score < 40);
    assert.equal(new Set(codes.map((k) => poses[k][2])).size, 48);
    starts.add(stats.side);
  }
  assert.equal(starts.size, 30);
});

test('a shake turns and moves all states, then restores the tightest legal square', () => {
  const original = structuredClone(core);
  const moved = new Set(),
    rotated = new Set();
  let side = evaluate(core).side;
  const run = makeShake(data, core, 42);
  let frame;
  do {
    frame = run.step();
    assert.ok(frame.best.box.side <= side);
    side = frame.best.box.side;
    for (const k of codes) {
      const [x, y, a] = frame.poses[k];
      if (Math.hypot(x - core[k][0], y - core[k][1]) > 1e-5) moved.add(k);
      if (Math.abs(a - core[k][2]) > 1e-5) rotated.add(k);
    }
    if (frame.round === 1 || frame.round === 40 || frame.done) {
      const stats = evaluate(frame.poses);
      assert.deepEqual(stats.errors, []);
      assert.ok(Math.abs(stats.side - frame.box.side) < 1e-7);
    }
    assert.ok(frame.round < 1500);
  } while (!frame.done);
  assert.equal(moved.size, 48);
  assert.equal(rotated.size, 48);
  assert.ok(frame.round >= 88);
  assert.deepEqual(frame.poses, frame.best.poses);
  assert.deepEqual(core, original);
});

test('shake improves a loose arrangement and can recover a deeply overlapping drop', () => {
  const us = Object.fromEntries(codes.map((k) => [k, [0, 0, 0]]));
  const start = evaluate(us);
  const run = makeShake(data, us, 5);
  let frame;
  for (let n = 0; n < 25; n++) frame = run.step();
  const result = evaluate(frame.best.poses);
  assert.deepEqual(result.errors, []);
  assert.ok(result.side < start.side);
  const drop = { ...us, CO: [180, 135, 0] };
  const { errors } = evaluate(drop);
  assert.ok(errors.length);
  const restored = makeShake(data, drop, 35, errors, 'CO', us.CO).step();
  assert.deepEqual(evaluate(restored.best.poses).errors, []);
});
