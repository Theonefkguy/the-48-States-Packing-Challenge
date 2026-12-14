const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const data = require('../data/states.json');
const best = require('../solutions/texas.json');
const score = require('../solutions/texas-score.json');
const clip = require('polygon-clipping');
const engine = require('../web/geometry.js')(data, clip);
const world = require('../web/rigid.js')(data);
const tx = require('../web/texas.js')(data, engine, clip, world);
const shake = require('../web/shake.js');

test('Texas includes all 48 rigid pieces and the full frozen TX container', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.deepEqual(
    JSON.parse(html.split('id="texas-data" type="application/json">')[1].split('</script>')[0]),
    best,
  );
  for (const path of ['web/rigid.js', 'web/texas.js'])
    assert.ok(html.includes(fs.readFileSync(path, 'utf8')));
  const poses = tx.validate(best);
  const s = tx.evaluate(poses, true);
  assert.deepEqual(s.errors, []);
  assert.equal(Object.keys(poses).length, 48);
  assert.ok(Math.abs(s.score - score.efficiencyPercent) < 1e-7);
  assert.equal(s.factor, score.scale);
  assert.equal(tx.boundary(s.factor).length, 32);
  assert.ok(data.states.TX.polygons.every((poly) => poly.length === 1));
  assert.equal(engine.parts.TX.polygons.length, 32);
  assert.deepEqual(tx.asDocument(poses), best);
});
test('the Texas wall rejects outside states independently of state collisions', () => {
  const poses = tx.validate(best);
  const tooSmall = tx.register({ ...poses }, best.container.scale * 0.94);
  const s = tx.evaluate(tooSmall);
  assert.equal(s.score, null);
  assert.ok(s.errors.some((e) => e[2] === 'outside'));
  assert.ok(s.errors.every((e) => e[2] === 'outside'));
  assert.deepEqual(tx.evaluate(poses).errors, []);
  for (const container of [
    { shape: 'TX', scale: NaN },
    { shape: 'TX', scale: -1 },
    { shape: 'TX', scale: true },
    { shape: 'TX', scale: 4, dx: 0 },
    { shape: 'CA', scale: 5 },
    null,
  ]) {
    assert.throws(() => tx.validate({ ...best, container }));
  }
  assert.throws(() => engine.validate(best));
});
test('shuffle and tighten preserve the complete Texas wall and rigid poses', () => {
  let seed = 20;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const a = tx.shuffle(next),
    b = tx.shuffle(next);
  assert.notDeepEqual(a, b);
  for (const poses of [a, b, tx.geographic()]) {
    const start = tx.evaluate(poses, true);
    assert.deepEqual(start.errors, []);
    assert.ok(start.score > 20 && start.score < 40);
    const tight = tx.tighten(poses);
    assert.deepEqual(tight, poses);
    const end = tx.evaluate(tight, true);
    assert.deepEqual(end.errors, []);
    assert.ok(end.factor <= start.factor);
  }
});
test('a Texas shake recovers an outside drop, stays inside and keeps the best scale', () => {
  const us = tx.geographic();
  const factor = tx.factorFor(us);
  const drop = tx.register({ ...us, TX: [15000, 0, 20] }, factor);
  const s = tx.evaluate(drop);
  assert.deepEqual(s.errors, [['TX', 'TX', 'outside']]);
  const run = shake(data, drop, 15, s.errors, 'TX', us.TX, factor);
  let previous = factor;
  for (let i = 0; i < 30; i++) {
    const frame = run.step();
    assert.ok(frame.best.box.factor <= previous);
    previous = frame.best.box.factor;
    if (i === 0 || i === 29) {
      const sample = tx.register(frame.poses, frame.box.factor);
      assert.deepEqual(tx.evaluate(sample, true).errors, []);
    }
  }
  assert.ok(previous < factor);
});
