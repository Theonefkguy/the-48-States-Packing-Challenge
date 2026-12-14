'use strict';

// The same solver runs in a Web Worker and in the regression tests.
// A step is a randomized sweep over every rigid body. Candidates use
// the frozen polygon edges, including all detached components.
function makeShake(data, input, seed = 1, errors = [], focus = '', previous = null) {
  const codes = Object.keys(data.states);
  const rad = Math.PI / 180;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const noise = () => 2 * random() - 1;
  const same = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2];
  const outside = (a, b) => a.r < b.l || b.r < a.l || a.t < b.b || b.t < a.b;

  // Consecutive edge ranges form a bounding volume hierarchy. Refit it
  // in place after rotation. Trials require no polygon reconstruction.
  function body(code) {
    const raw = [],
      next = [],
      starts = [];
    for (const poly of data.states[code].polygons) {
      starts.push(raw.length);
      for (const ring of poly) {
        const start = raw.length;
        for (let j = 0; j < ring.length - 1; j++) {
          raw.push(...ring[j]);
          next.push(j === ring.length - 2 ? start : raw.length);
        }
      }
    }
    const source = new Float64Array(raw);
    const xy = new Float64Array(raw.length);
    const tree = (lo, hi) => {
      const a = { lo, hi, l: 0, b: 0, r: 0, t: 0 };
      if (hi - lo > 12) {
        const m = ((lo + hi) >> 2) * 2;
        a.left = tree(lo, m);
        a.right = tree(m, hi);
      }
      return a;
    };
    const root = tree(0, raw.length);
    function refit(a) {
      if (a.left) {
        const x = a.left,
          y = a.right;
        refit(x);
        refit(y);
        a.l = Math.min(x.l, y.l);
        a.b = Math.min(x.b, y.b);
        a.r = Math.max(x.r, y.r);
        a.t = Math.max(x.t, y.t);
      } else {
        let l = Infinity,
          b = Infinity,
          r = -Infinity,
          t = -Infinity;
        for (let i = a.lo; i < a.hi; i += 2) {
          const j = next[i >> 1];
          l = Math.min(l, xy[i], xy[j]);
          r = Math.max(r, xy[i], xy[j]);
          b = Math.min(b, xy[i + 1], xy[j + 1]);
          t = Math.max(t, xy[i + 1], xy[j + 1]);
        }
        a.l = l;
        a.b = b;
        a.r = r;
        a.t = t;
      }
    }
    return {
      code,
      root,
      xy,
      next,
      starts,
      pose: null,
      set(p) {
        if (this.pose === p) return;
        this.pose = p;
        const a = (((p[2] % 360) + 360) % 360) * rad;
        let c = Math.cos(a),
          s = Math.sin(a);
        if (p[2] % 90 === 0) {
          c = Math.round(c);
          s = Math.round(s);
        }
        for (let i = 0; i < xy.length; i += 2) {
          xy[i] = source[i] * c - source[i + 1] * s + p[0];
          xy[i + 1] = source[i] * s + source[i + 1] * c + p[1];
        }
        refit(root);
      },
    };
  }

  function inside(shape, node, x, y) {
    if (node.r < x || node.t <= y || node.b > y) return false;
    if (node.left) return inside(shape, node.left, x, y) !== inside(shape, node.right, x, y);
    const p = shape.xy;
    let parity = false;
    for (let i = node.lo; i < node.hi; i += 2) {
      const j = shape.next[i >> 1];
      if (
        p[i + 1] > y !== p[j + 1] > y &&
        p[i] + ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) > x
      )
        parity = !parity;
    }
    return parity;
  }
  function crosses(A, a, B, b) {
    if (outside(a, b)) return false;
    if (a.left && (!b.left || a.hi - a.lo > b.hi - b.lo))
      return crosses(A, a.left, B, b) || crosses(A, a.right, B, b);
    if (b.left) return crosses(A, a, B, b.left) || crosses(A, a, B, b.right);
    const p = A.xy,
      q = B.xy;
    for (let i = a.lo; i < a.hi; i += 2) {
      const u = A.next[i >> 1],
        x = p[i],
        y = p[i + 1],
        dx = p[u] - x,
        dy = p[u + 1] - y;
      const l = Math.min(x, p[u]),
        r = Math.max(x, p[u]),
        t = Math.max(y, p[u + 1]),
        bottom = Math.min(y, p[u + 1]);
      for (let j = b.lo; j < b.hi; j += 2) {
        const v = B.next[j >> 1],
          X = q[j],
          Y = q[j + 1],
          U = q[v],
          V = q[v + 1];
        if (
          l > Math.max(X, U) ||
          r < Math.min(X, U) ||
          bottom > Math.max(Y, V) ||
          t < Math.min(Y, V)
        )
          continue;
        const f = dx * (Y - y) - dy * (X - x),
          g = dx * (V - y) - dy * (U - x);
        if (f * g > 0) continue;
        const h = (U - X) * (y - Y) - (V - Y) * (x - X);
        const k = (U - X) * (p[u + 1] - Y) - (V - Y) * (p[u] - X);
        if (h * k <= 0) return true;
      }
    }
    return false;
  }
  function collides(a, b) {
    if (outside(a.root, b.root) || same(a.pose, b.pose)) return false;
    if (crosses(a, a.root, b, b.root)) return true;
    for (const i of a.starts) if (inside(b, b.root, a.xy[i], a.xy[i + 1])) return true;
    for (const i of b.starts) if (inside(a, a.root, b.xy[i], b.xy[i + 1])) return true;
    return false;
  }
  const all = codes.map(body);
  const order = all.slice();
  function snapshot() {
    return Object.fromEntries(all.map((a) => [a.code, a.pose]));
  }
  function restore(poses) {
    for (const a of all) a.set(poses[a.code]);
  }
  function bounds(group = all) {
    let l = Infinity,
      b = Infinity,
      r = -Infinity,
      t = -Infinity;
    for (const a of group) {
      const g = a.root;
      l = Math.min(l, g.l);
      r = Math.max(r, g.r);
      b = Math.min(b, g.b);
      t = Math.max(t, g.t);
    }
    return { cx: (l + r) / 2, cy: (b + t) / 2, side: Math.max(r - l, t - b), w: r - l, h: t - b };
  }
  function turn(p, cx, cy, dx, dy, degrees) {
    const theta = degrees * rad,
      c = Math.cos(theta),
      s = Math.sin(theta);
    const x = p[0] - cx,
      y = p[1] - cy;
    return [cx + dx + x * c - y * s, cy + dy + x * s + y * c, (p[2] + degrees) % 360];
  }
  function free(group) {
    for (const a of group) {
      if (Math.abs(a.pose[0]) > 1e6 || Math.abs(a.pose[1]) > 1e6) return false;
      for (const b of all) if (!group.includes(b) && collides(a, b)) return false;
    }
    return true;
  }
  // If a drop cut across a neighbor, first find a feasible starting point.
  // Keep the last legal pose as a candidate for a deeply buried piece.
  function recover() {
    const byCode = Object.fromEntries(all.map((a) => [a.code, a]));
    const pending = errors.slice();
    for (const [i, j] of pending) {
      if (!collides(byCode[i], byCode[j])) continue;
      const pair = j === focus ? [j, i] : [i, j];
      let chosen = null;
      for (const name of pair) {
        const a = byCode[name],
          start = a.pose,
          g = bounds([a]);
        const tryPose = (p, dist) => {
          if ((!chosen || dist < chosen.cost) && p) {
            a.set(p);
            if (free([a])) chosen = { a, p, cost: dist };
          }
        };
        if (name === focus && previous)
          tryPose(previous, Math.hypot(previous[0] - start[0], previous[1] - start[1]));
        for (const other of all)
          if (other !== a && other.pose[2] === start[2])
            tryPose(other.pose, Math.hypot(other.pose[0] - start[0], other.pose[1] - start[1]));
        const radius = Math.max(90, Math.min(420, g.side * 0.72));
        for (let d = 3; d <= radius; d = d * 1.35 + 3) {
          if (chosen && d >= chosen.cost) break;
          for (let n = 0; n < 20; n++) {
            const t = (n * Math.PI) / 10;
            for (const r of [0, 5, -5]) {
              tryPose(
                turn(start, g.cx, g.cy, d * Math.cos(t), d * Math.sin(t), r),
                d + Math.abs(r) * g.side * rad * 0.5,
              );
            }
          }
        }
        a.set(start);
      }
      if (!chosen) return false;
      chosen.a.set(chosen.p);
    }
    return true;
  }
  restore(input);
  if (errors.length && !recover()) return null;
  let best = { poses: snapshot(), box: bounds() },
    round = 0,
    stale = 0,
    phaseStart = best.box.side;
  let attempted = 0,
    accepted = 0;
  const block = 22;
  const remember = (box) => {
    if (box.side < best.box.side - 1e-7) {
      best = { poses: snapshot(), box };
    }
  };

  // A coherent rotation carries an interlocked set through a narrow
  // orientation without having to pull its common borders apart first.
  function orient(angle, allowance, impulse) {
    const base = snapshot(),
      p = bounds();
    let chosen = base,
      smallest = p;
    for (const d of [angle, -angle]) {
      for (const a of all) a.set(turn(base[a.code], p.cx, p.cy, 0, 0, d));
      const q = bounds();
      if (
        q.side < smallest.side - 1e-7 &&
        all.every((a) => Math.max(Math.abs(a.pose[0]), Math.abs(a.pose[1])) <= 1e6)
      ) {
        chosen = snapshot();
        smallest = q;
      }
    }
    restore(chosen);
    remember(smallest);
    if (chosen === base && impulse !== 0) {
      for (const a of all) a.set(turn(base[a.code], p.cx, p.cy, 0, 0, impulse));
      if (
        bounds().side > allowance ||
        all.some((a) => Math.max(Math.abs(a.pose[0]), Math.abs(a.pose[1])) > 1e6)
      )
        restore(base);
    }
  }

  // Trials rotate about the moving group's center. Pressure on extremal
  // sides competes with a lateral impulse that fades over each cycle.
  function sweepGroup(group, box, step, heat, wind, ceiling) {
    const g = bounds(group),
      p = group[0].pose;
    const x = box.cx - g.cx,
      y = box.cy - g.cy,
      dist = Math.hypot(x, y) || 1;
    const nx = x / dist,
      ny = y / dist;
    const size = Math.max(1, g.side);
    const angular = Math.min(7, (step * 95) / size);
    const length = Math.min(step, size * 0.16);
    const dx = length * (nx * 0.55 + heat * (wind[0] + noise() * 0.85));
    const dy = length * (ny * 0.55 + heat * (wind[1] + noise() * 0.85));
    const z = angular * (0.35 + 0.65 * random());
    let choice = p,
      result = box;
    const energy = (q) => q.side + 0.035 * (q.w + q.h);
    let cost = energy(box);
    const baseX = g.cx - box.cx,
      baseY = g.cy - box.cy;
    const test = (u, v, d) => {
      attempted++;
      const candidate = turn(p, g.cx, g.cy, u, v, d);
      for (const a of group) a.set(candidate);
      if (!free(group)) return;
      const q = bounds();
      if (q.side > ceiling) return;
      remember(q);
      const compression = Math.hypot(baseX + u, baseY + v) - dist;
      const value = energy(q) + 0.075 * compression + heat * length * 0.7 * noise();
      if (value < cost) {
        cost = value;
        choice = candidate;
        result = q;
      }
    };
    test(dx, dy, z);
    test(dx, dy, -z);
    test(length * nx, length * ny, 0);
    test(0, 0, z);
    test(0, 0, -z);
    if (heat > 0.1) test(length * noise(), length * noise(), angular * noise());
    for (const a of group) a.set(choice);
    if (choice !== p) accepted += group.length;
    return result;
  }

  // A piece can carry neighbors that block its path. Propagate a common
  // rigid impulse through those contacts, then check the new outer boundary.
  function push(first, box, length, heat, ceiling) {
    const g = bounds([first]);
    const angle = random() * 2 * Math.PI;
    const dx = length * Math.cos(angle),
      dy = length * Math.sin(angle);
    const turnBy = noise() * Math.min(2.5, length * 0.08);
    const moved = new Map(),
      queue = [first];
    function carry(a) {
      moved.set(a, a.pose);
      a.set(turn(a.pose, g.cx, g.cy, dx, dy, turnBy));
    }
    carry(first);
    let blocked = false;
    for (const a of queue) {
      if (
        moved.size > all.length * 0.65 ||
        Math.max(Math.abs(a.pose[0]), Math.abs(a.pose[1])) > 1e6
      ) {
        blocked = true;
        break;
      }
      for (const b of all)
        if (!moved.has(b) && collides(a, b)) {
          queue.push(b);
          carry(b);
        }
    }
    const q = bounds();
    if (!blocked && q.side <= ceiling) {
      remember(q);
      if (q.side < box.side || (q.side - box.side < length * heat && random() < heat * 0.6)) {
        accepted += queue.length;
        return q;
      }
    }
    for (const [a, pose] of moved) a.set(pose);
    return box;
  }

  function step() {
    const i = round % block;
    if (i === 0) restore(best.poses);
    const cooling = 1 - i / (block - 1);
    const amplitude = [1, 0.45, 0.11, 0.022][stale];
    const stepSize = (0.15 + 24 * cooling ** 1.85) * amplitude;
    const heat = cooling * cooling;
    const wind = [Math.cos(round * 1.65) * 0.9, Math.sin(round * 2.08) * 0.9];
    const ceiling = best.box.side + Math.max(0.1, stepSize * 4);
    if (bounds().side > ceiling) restore(best.poses);
    orient(
      Math.min(1.5, stepSize * 0.08),
      ceiling,
      Math.sin(round * 1.65 + 0.6) * 0.56 * amplitude * heat,
    );
    let box = bounds();
    for (let n = order.length - 1; n > 0; n--) {
      const j = Math.floor(random() * (n + 1));
      [order[n], order[j]] = [order[j], order[n]];
    }
    for (const a of order) box = sweepGroup([a], box, stepSize, heat, wind, ceiling);
    if (i % 3 === 1) {
      const groups = new Map();
      for (const a of all) {
        const id = a.pose.join(',');
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(a);
      }
      for (const group of groups.values())
        if (group.length > 1 && group.length < all.length)
          box = sweepGroup(group, box, stepSize, heat, wind, ceiling);
    }
    for (let j = 0; j < 4; j++) box = push(order[j], box, stepSize, heat, ceiling);
    round++;
    if (round % block === 0) {
      // Require successively finer unsuccessful passes before stopping.
      const gained = phaseStart - best.box.side;
      stale = gained >= 0.05 ? 0 : stale + 1;
      phaseStart = best.box.side;
    }
    const done = stale === 4;
    if (done) {
      restore(best.poses);
      box = best.box;
    }
    return { round, done, attempted, accepted, poses: snapshot(), box, best };
  }
  return { step };
}
if (typeof module !== 'undefined') module.exports = makeShake;
else {
  self.onmessage = ({ data: m }) => {
    const run = makeShake(m.data, m.input, m.seed, m.errors, m.focus, m.previous);
    if (!run) {
      self.postMessage({ noFit: true });
      return;
    }
    function batch() {
      const start = performance.now();
      let frame = run.step();
      // Show each early kick. Later, spend most of the time refining.
      while (frame.round > 95 && !frame.done && performance.now() - start < 15) frame = run.step();
      self.postMessage(frame);
      if (!frame.done)
        setTimeout(batch, Math.max(0, (frame.round < 96 ? 32 : 17) - (performance.now() - start)));
    }
    batch();
  };
}
