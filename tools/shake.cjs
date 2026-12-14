// Replay the in-browser search with a specified integer seed. Run verify.py
// separately to certify the resulting JSON against the frozen map.
const fs = require('node:fs');
const makeShake = require('../web/shake.js');
const data = require('../data/states.json');
const engine = require('../web/geometry.js')(data, require('polygon-clipping'));
const [input, seed, output] = process.argv.slice(2);
if (!input || !output || !Number.isSafeInteger(+seed)) {
  throw Error('Usage: node tools/shake.cjs input.json seed output.json');
}
const poses = engine.validate(JSON.parse(fs.readFileSync(input, 'utf8')));
if (engine.evaluate(poses).errors.length) throw Error('Start with a valid layout.');
const run = makeShake(data, poses, +seed);
let frame;
do {
  frame = run.step();
} while (!frame.done);
const result = engine.evaluate(frame.best.poses);
if (result.errors.length) throw Error('Check failed. Output file unchanged.');
fs.writeFileSync(output, JSON.stringify({ map: data.id, poses: frame.best.poses }, null, 2) + '\n');
console.log(seed, frame.round, result.side, result.score);
