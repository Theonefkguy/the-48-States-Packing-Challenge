const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../data/states.json');
const best = require('../solutions/best.json').poses;
const engine = require('../web/geometry.js')(data, require('polygon-clipping'));
const settle = require('../web/settle.js');

function tryMove(layout, focus, dx, dy, manual = false) {
  const [x, y, a] = layout[focus];
  const dropped = { ...layout, [focus]: [x + dx, y + dy, a] };
  const original = JSON.stringify(dropped);
  const before = engine.evaluate(dropped);
  const result = settle({
    parts: engine.parts,
    errors: before.errors,
    focus,
    previous: layout[focus],
    manual,
  });
  assert.equal(JSON.stringify(dropped), original);
  if (!result) return { before };
  for (const k of engine.codes) {
    const p = result[k],
      q = dropped[k];
    assert.equal(p[2], q[2], k + ' changed angle');
    assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) <= (manual ? 155 : 90) + 1e-6);
  }
  const after = engine.evaluate(result);
  assert.deepEqual(after.errors, []);
  if (before.score !== null) assert.ok(after.side <= before.side + 1e-7);
  return { result, before, after };
}

test('a small overlap can settle back onto exact shared edges', () => {
  const { before, result } = tryMove(best, 'CO', 45, 0);
  assert.ok(before.errors.length);
  assert.deepEqual(result, best);
});
test('a distant outer state moves inward without changing its islands or rotation', () => {
  const { before, after } = tryMove(best, 'WA', 0, 210);
  assert.equal(before.errors.length, 0);
  assert.ok(after.side < before.side - 10);
  assert.ok(after.score > before.score);
  assert.equal(engine.parts.WA.polygons.length, data.states.WA.polygons.length);
});
test('a distant drop stays unresolved instead of jumping across the map', () => {
  const { before, result } = tryMove(best, 'CO', 180, 135);
  assert.ok(before.errors.length);
  assert.equal(result, undefined);
});
test('manual settling searches a larger neighborhood', () => {
  const us = Object.fromEntries(engine.codes.map((k) => [k, [0, 0, 0]]));
  const local = tryMove(us, 'CA', -250, 0),
    wide = tryMove(us, 'CA', -250, 0, true);
  assert.ok(wide.after.side < local.after.side);
});
test('no drift when the current placement cannot be tightened', () => {
  const { result } = tryMove(best, 'CO', 0, 0, true);
  assert.deepEqual(result, best);
});
