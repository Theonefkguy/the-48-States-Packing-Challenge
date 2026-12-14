const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const data = require('../data/states.json');
const best = require('../solutions/best.json');
const score = require('../solutions/score.json');
const engine = require('../web/geometry.js')(data, require('polygon-clipping'));

test('the bundled offline map and solution match the standalone files', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  for (const [id, doc] of [
    ['map-data', data],
    ['solution-data', best],
  ]) {
    assert.deepEqual(
      JSON.parse(html.split('id="' + id + '" type="application/json">')[1].split('</script>')[0]),
      doc,
    );
  }
});
test('the editor matches the independent judge', () => {
  const stats = engine.evaluate(engine.validate(best));
  assert.deepEqual(stats.errors, []);
  assert.ok(Math.abs(stats.side - score.sideKm) < 1e-7);
  assert.ok(Math.abs(stats.score - score.efficiencyPercent) < 1e-7);
  assert.ok(Math.abs(engine.total - score.areaKm2) < 1e-6);
});
test('shared borders, overlaps and recovery', () => {
  const us = Object.fromEntries(engine.codes.map((k) => [k, [0, 0, 0]]));
  assert.deepEqual(engine.evaluate(us).errors, []);
  const bad = engine.evaluate({ ...us, CO: [0.01, 0, 0] });
  assert.equal(bad.score, null);
  assert.ok(bad.errors.length);
  assert.deepEqual(engine.evaluate(us).errors, []);
});
test('reject malformed poses and extra states', () => {
  for (const pose of [[], [NaN, 0, 0], [false, 1, 2], [0, 0, 0, 1]]) {
    assert.throws(() => engine.validate({ ...best, poses: { ...best.poses, NY: pose } }));
  }
  assert.throws(() => engine.validate({ ...best, poses: { ...best.poses, DC: [0, 0, 0] } }));
});
