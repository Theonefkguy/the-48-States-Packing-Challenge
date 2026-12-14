'use strict';

function packingEngine(data, clipping) {
  const codes = Object.keys(data.states);
  const same = (a, b) => a.every((x, i) => x === b[i]);
  const area = (polygon) =>
    polygon.reduce((sum, ring, i) => {
      let twice = 0;
      for (let j = 1; j < ring.length; j++) {
        const [x, y] = ring[j - 1],
          [u, v] = ring[j];
        twice += x * v - u * y;
      }
      return sum + ((i === 0 ? 1 : -1) * Math.abs(twice)) / 2;
    }, 0);
  const areas = Object.fromEntries(
    codes.map((k) => [k, data.states[k].polygons.reduce((sum, p) => sum + area(p), 0)]),
  );
  const total = Object.values(areas).reduce((a, b) => a + b, 0);

  function validate(doc) {
    if (
      !doc ||
      doc.map !== data.id ||
      !doc.poses ||
      Object.keys(doc).length !== 2 ||
      Object.keys(doc.poses).length !== codes.length ||
      !codes.every(
        (k) =>
          Array.isArray(doc.poses[k]) &&
          doc.poses[k].length === 3 &&
          doc.poses[k].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6),
      )
    ) {
      throw Error('Use a conus-48-v1 file with exactly 48 rigid poses.');
    }
    return doc.poses;
  }

  function transform([dx, dy, angle]) {
    const a = ((angle % 360) + 360) % 360;
    const r = (a * Math.PI) / 180;
    let c = Math.cos(r),
      s = Math.sin(r);
    if (a % 90 === 0) {
      c = Math.round(c);
      s = Math.round(s);
    }
    return ([x, y]) => [x * c - y * s + dx, x * s + y * c + dy];
  }

  function geometry(k, pose) {
    const apply = transform(pose);
    const label = apply(data.states[k].label);
    let l = Infinity,
      b = Infinity,
      r = -Infinity,
      t = -Infinity;
    const polygons = data.states[k].polygons.map((poly) =>
      poly.map((ring) =>
        ring.map((pt) => {
          const [x, y] = apply(pt);
          l = Math.min(l, x);
          b = Math.min(b, y);
          r = Math.max(r, x);
          t = Math.max(t, y);
          return [x, y];
        }),
      ),
    );
    return { polygons, label, l, b, r, t, pose };
  }

  // States in an identical pose retain the certified source topology.
  function overlap(a, b) {
    if (a.l >= b.r || a.r <= b.l || a.b >= b.t || a.t <= b.b || same(a.pose, b.pose)) return false;
    return clipping.intersection(a.polygons, b.polygons).length > 0;
  }

  const parts = {},
    conflicts = new Map();
  function evaluate(poses) {
    const changed = new Set(codes.filter((k) => !parts[k] || !same(parts[k].pose, poses[k])));
    for (const k of changed) parts[k] = geometry(k, poses[k]);
    for (let i = 0; i < codes.length; ++i)
      for (let j = 0; j < i; ++j) {
        const a = codes[i],
          b = codes[j],
          key = a + b;
        if (!changed.has(a) && !changed.has(b)) continue;
        conflicts.delete(key);
        try {
          if (overlap(parts[a], parts[b])) conflicts.set(key, [a, b]);
        } catch {
          // Ambiguous geometry must never produce a certified score.
          conflicts.set(key, [a, b, 'uncertain']);
        }
      }
    const p = Object.values(parts);
    const l = Math.min(...p.map((g) => g.l)),
      b = Math.min(...p.map((g) => g.b));
    const r = Math.max(...p.map((g) => g.r)),
      t = Math.max(...p.map((g) => g.t));
    const side = Math.max(r - l, t - b);
    return {
      cx: (l + r) / 2,
      cy: (t + b) / 2,
      side,
      score: conflicts.size ? null : (total * 100) / side ** 2,
      errors: [...conflicts.values()],
    };
  }
  return { parts, codes, same, validate, areas, total, evaluate, transform, overlap };
}
if (typeof module !== 'undefined') module.exports = packingEngine;
