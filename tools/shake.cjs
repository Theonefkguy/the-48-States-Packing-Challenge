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
const doc = JSON.parse(fs.readFileSync(input, 'utf8'));
const tx = doc.container
  ? require('../web/texas.js')(
      data,
      engine,
      require('polygon-clipping'),
      require('../web/rigid.js')(data),
    )
  : null;
const game = tx || engine;
const poses = game.validate(doc);
if (game.evaluate(poses, true).errors.length) throw Error('Start with a valid layout.');
const run = makeShake(data, poses, +seed, [], '', null, tx?.factorFor(poses));
let frame;
do {
  frame = run.step();
} while (!frame.done);
const best = frame.best.poses;
if (tx) tx.register(best, frame.best.box.factor);
const result = game.evaluate(best, true);
if (result.errors.length) throw Error('Check failed. Output file unchanged.');
const out = tx ? tx.asDocument(best) : { map: data.id, poses: best };
fs.writeFileSync(output, JSON.stringify(out, null, 2) + '\n');
console.log(seed, frame.round, result.factor ?? result.side, result.score);
