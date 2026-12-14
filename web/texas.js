'use strict';

function texasGame(data, engine, clipping, world) {
  const { codes, transform, areas, total } = engine;
  const shapes = codes.map(world.body);
  const scales = new WeakMap();
  const score = (factor) => (100 * total) / (areas.TX * factor * factor);
  const wall = world.texas(1);
  function register(poses, factor) {
    if (!Number.isFinite(factor) || factor <= 0 || factor > 1e6)
      throw Error('Invalid Texas scale.');
    scales.set(poses, factor);
    return poses;
  }
  function factorFor(poses) {
    return scales.get(poses);
  }
  function validate(doc) {
    const spec = doc?.container;
    if (!spec || Object.keys(spec).length !== 2 || spec.shape !== 'TX')
      throw Error('Use a Texas container with a scale.');
    const { container, ...rest } = doc;
    return register(engine.validate(rest), container.scale);
  }
  function asDocument(poses) {
    return { map: data.id, container: { shape: 'TX', scale: factorFor(poses) }, poses };
  }
  function boundary(s) {
    return data.states.TX.polygons.map((poly) =>
      poly.map((r) => r.map(([x, y]) => [x * s + 300 * s, y * s - 940 * s])),
    );
  }
  function evaluate(poses, strict = false) {
    const stats = engine.evaluate(poses);
    const factor = factorFor(poses);
    wall.resize(factor);
    let outer;
    for (const a of shapes) {
      a.set(poses[a.code]);
      if (!strict && wall.fits(a)) continue;
      outer ??= boundary(factor);
      try {
        if (clipping.difference(engine.parts[a.code].polygons, outer).length)
          stats.errors.push([a.code, a.code, 'outside']);
      } catch {
        stats.errors.push([a.code, a.code, 'uncertain']);
      }
    }
    return { ...wall.box, errors: stats.errors, score: stats.errors.length ? null : score(factor) };
  }
  function tighten(poses) {
    for (const a of shapes) a.set(poses[a.code]);
    const initial = factorFor(poses);
    wall.resize(initial);
    const factor = wall.tighten(shapes, initial * 0.03, 48);
    return register({ ...poses }, factor);
  }
  function shuffle(random = Math.random) {
    // Prioritize large pieces, then sample the actual nonconvex region.
    const sorted = shapes
      .map((a) => ({ a, rank: areas[a.code] * (0.8 + 0.4 * random()) }))
      .sort((u, v) => v.rank - u.rank);
    const factor = 6.1;
    wall.resize(factor);
    const { cx, cy, w, h } = wall.box;
    const poses = {},
      placed = [];
    for (const { a } of sorted) {
      const k = a.code;
      let ok = false;
      for (let i = 0; i < 1200; i++) {
        const angle = 360 * random() - 180;
        const [x, y] = transform([0, 0, angle])(data.states[k].label);
        const p = [cx + (random() - 0.5) * w - x, cy + (random() - 0.5) * h - y, angle];
        a.set(p);
        if (!wall.fits(a) || placed.some((b) => world.collides(a, b))) continue;
        poses[k] = p;
        placed.push(a);
        ok = true;
        break;
      }
      if (!ok) return geographic();
    }
    return register(poses, factor);
  }
  function geographic() {
    const pose = [170, -1540, 0];
    const poses = Object.fromEntries(codes.map((k) => [k, pose]));
    for (const a of shapes) a.set(pose);
    wall.resize(12);
    while (!shapes.every(wall.fits)) wall.resize(wall.box.factor * 1.2);
    return register(poses, wall.tighten(shapes, 0.3, 48));
  }
  return {
    score,
    register,
    factorFor,
    validate,
    asDocument,
    boundary,
    evaluate,
    tighten,
    shuffle,
    geographic,
  };
}
if (typeof module !== 'undefined') module.exports = texasGame;
