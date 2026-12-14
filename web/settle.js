'use strict';

// This function is shared by the offline page and the Node test suite.
// Only translations are searched. The user's angles stay fixed.
function settlePacking({ parts, errors, focus, previous, manual = false }) {
  const keys = Object.keys(parts);
  const poses = Object.fromEntries(keys.map((k) => [k, parts[k].pose]));
  const initial = { ...poses };
  const conflicts = new Set(errors.flatMap(([a, b]) => [a + b, b + a]));
  const trees = {};
  const limit = manual ? 155 : 90; // km from the released pose
  const directions = Array.from({ length: manual ? 32 : 20 }, (_, i) => {
    const angle = (2 * Math.PI * i) / (manual ? 32 : 20);
    return [Math.cos(angle), Math.sin(angle)];
  });
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const shift = (p, x, y) => [p[0] + x, p[1] + y, p[2]];
  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

  // Consecutive boundary segments tend to be close. Bounding boxes let us
  // reject whole sections of a coastline without testing individual edges.
  function tree(k) {
    if (trees[k]) return trees[k];
    const edges = [];
    for (const poly of parts[k].polygons)
      for (const ring of poly)
        for (let j = 1; j < ring.length; j++) edges.push([ring[j - 1], ring[j]]);
    function build(i, j) {
      if (j === i + 1) {
        const [[x, y], [u, v]] = edges[i];
        return {
          x,
          y,
          u,
          v,
          l: Math.min(x, u),
          r: Math.max(x, u),
          b: Math.min(y, v),
          t: Math.max(y, v),
        };
      }
      const m = (i + j) >> 1,
        a = build(i, m),
        b = build(m, j);
      return {
        left: a,
        right: b,
        l: Math.min(a.l, b.l),
        r: Math.max(a.r, b.r),
        b: Math.min(a.b, b.b),
        t: Math.max(a.t, b.t),
      };
    }
    return (trees[k] = build(0, edges.length));
  }
  function inside(node, x, y) {
    if (node.r < x || node.t <= y || node.b > y) return false;
    if (node.left) return inside(node.left, x, y) !== inside(node.right, x, y);
    return node.x + ((node.u - node.x) * (y - node.y)) / (node.v - node.y) > x;
  }
  function meets(a, b, dx, dy) {
    if (a.r + dx < b.l || a.l + dx > b.r || a.t + dy < b.b || a.b + dy > b.t) return false;
    if (a.left && (!b.left || a.r - a.l + a.t - a.b > b.r - b.l + b.t - b.b))
      return meets(a.left, b, dx, dy) || meets(a.right, b, dx, dy);
    if (b.left) return meets(a, b.left, dx, dy) || meets(a, b.right, dx, dy);
    const x = a.x + dx,
      y = a.y + dy,
      u = a.u + dx,
      v = a.v + dy;
    // Treat ambiguous touches conservatively during search. Exact matches
    // along the original state borders are handled separately.
    const cross = (x1, y1, x2, y2, px, py) => (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
    return (
      cross(x, y, u, v, b.x, b.y) * cross(x, y, u, v, b.u, b.v) <= 0 &&
      cross(b.x, b.y, b.u, b.v, x, y) * cross(b.x, b.y, b.u, b.v, u, v) <= 0
    );
  }
  function collides(i, p, j, q) {
    if (same(p, q)) return false;
    const a = parts[i],
      b = parts[j];
    const dx = p[0] - a.pose[0] - (q[0] - b.pose[0]);
    const dy = p[1] - a.pose[1] - (q[1] - b.pose[1]);
    if (dx === 0 && dy === 0) return conflicts.has(i + j);
    if (a.r + dx <= b.l || a.l + dx >= b.r || a.t + dy <= b.b || a.b + dy >= b.t) return false;
    const A = tree(i),
      B = tree(j);
    if (meets(A, B, dx, dy)) return true;
    // With no crossing, test one point of every component, including islands.
    for (const poly of a.polygons) {
      const [x, y] = poly[0][0];
      if (inside(B, x + dx, y + dy)) return true;
    }
    for (const poly of b.polygons) {
      const [x, y] = poly[0][0];
      if (inside(A, x - dx, y - dy)) return true;
    }
    return false;
  }
  function clear(k, p, skip) {
    if (distance(p, initial[k]) > limit + 1e-7 || Math.abs(p[0]) > 1e6 || Math.abs(p[1]) > 1e6)
      return false;
    for (const j of keys) if (k !== j && j !== skip && collides(k, p, j, poses[j])) return false;
    return true;
  }
  function bounds() {
    let l = Infinity,
      b = Infinity,
      r = -Infinity,
      t = -Infinity;
    for (const k of keys) {
      const g = parts[k],
        x = poses[k][0] - g.pose[0],
        y = poses[k][1] - g.pose[1];
      l = Math.min(l, g.l + x);
      r = Math.max(r, g.r + x);
      b = Math.min(b, g.b + y);
      t = Math.max(t, g.t + y);
    }
    return { l, b, r, t, side: Math.max(r - l, t - b), sum: r - l + t - b };
  }
  const start = bounds();
  const unresolved = () => errors.filter(([a, b]) => collides(a, poses[a], b, poses[b]));

  // Prefer a short correction near the drop. Moving a neighboring state is
  // an option, but expanding the outer square or moving more pieces costs more.
  function repair(pairs) {
    let cost = Infinity,
      choice;
    function consider(moves) {
      const saved = {};
      let penalty = 0;
      for (const [k, p] of moves) {
        saved[k] = poses[k];
        poses[k] = p;
        penalty += distance(p, saved[k]) * (k === focus ? 1 : 1.15);
      }
      penalty += 1.8 * Math.max(0, bounds().side - start.side);
      if (penalty < cost) {
        cost = penalty;
        choice = Object.fromEntries(moves);
      }
      Object.assign(poses, saved);
    }
    // If the layout has many unrelated conflicts, start with the affected
    // neighbors of one pair. Each completed pass removes at least one pair.
    const involved = new Set(pairs.flatMap(([a, b]) => [a, b]));
    for (const k of involved) {
      const base = poses[k];
      const targets = Object.values(poses);
      if (k === focus && previous) targets.push(previous);
      for (const p of targets)
        if (p[2] === base[2] && !same(p, base) && clear(k, p)) consider([[k, p]]);
      for (const [x, y] of directions) {
        let lo = 0;
        for (const step of [1, 3, 7, 14, 24, 38, 55, 72, limit]) {
          if (lo >= cost) break;
          const at = (d) => shift(base, d * x, d * y);
          if (!clear(k, at(step))) {
            lo = step;
            continue;
          }
          let hi = step;
          for (let n = 0; n < 11; n++) {
            const m = (lo + hi) / 2;
            if (clear(k, at(m))) hi = m;
            else lo = m;
          }
          const p = at(hi + 0.012);
          consider([[k, clear(k, p) ? p : at(hi)]]);
          break;
        }
      }
    }
    if (!choice) {
      // A pair can separate even when neither piece has room on its own.
      for (const [i, j] of pairs)
        for (const [x, y] of directions) {
          for (const d of [2, 5, 10, 20, 35, 55, limit]) {
            if (d * 2 >= cost) break;
            const a = shift(poses[i], x * d, y * d),
              b = shift(poses[j], -x * d, -y * d);
            if (!collides(i, a, j, b) && clear(i, a, j) && clear(j, b, i)) {
              consider([
                [i, a],
                [j, b],
              ]);
              break;
            }
          }
        }
    }
    if (!choice) return false;
    Object.assign(poses, choice);
    return true;
  }
  let pending = unresolved();
  for (let pass = 0; pending.length && pass < 6; pass++) {
    const neighborhood = pending.filter(([a, b]) => a === focus || b === focus);
    if (!repair(neighborhood.length ? neighborhood.slice(0, 6) : pending.slice(0, 6))) return null;
    pending = unresolved();
  }
  if (pending.length) return null;

  // Sweep inwards from the active sides. A smaller secondary span helps
  // unlock tied horizontal and vertical constraints on the following sweep.
  const repaired = { ...poses };
  const before = bounds();
  let best = before;
  for (const step of manual ? [70, 40, 22, 12, 6, 3, 1, 0.25] : [35, 20, 12, 6, 3, 1, 0.25]) {
    for (const k of keys) {
      const g = parts[k],
        base = poses[k],
        dx = base[0] - g.pose[0],
        dy = base[1] - g.pose[1];
      const sx = Number(g.l + dx <= best.l + 0.001) - Number(g.r + dx >= best.r - 0.001);
      const sy = Number(g.b + dy <= best.b + 0.001) - Number(g.t + dy >= best.t - 0.001);
      if (!sx && !sy) continue;
      let chosen = base;
      for (const [x, y] of directions) {
        if (x * sx + y * sy < 0.3) continue;
        const p = shift(base, x * step, y * step);
        if (!clear(k, p)) continue;
        poses[k] = p;
        const s = bounds();
        if (
          s.side < best.side - 1e-7 ||
          (Math.abs(s.side - best.side) < 1e-7 && s.sum < best.sum - 1e-7)
        ) {
          best = s;
          chosen = p;
        }
      }
      poses[k] = chosen;
    }
  }
  return best.side < before.side - 0.001 ? poses : repaired;
}
if (typeof module !== 'undefined') module.exports = settlePacking;
