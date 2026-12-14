'use strict';

// The same solver runs in a Web Worker and in the regression tests.
// A step is a randomized sweep over every rigid body. Candidates use
// the frozen polygon edges, including all detached components.
function makeShake(data, input, seed = 1, errors = [], focus = '', previous = null, factor = null) {
  const codes = Object.keys(data.states);
  const rad = Math.PI / 180;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const noise = () => 2 * random() - 1;
  const world = (typeof module === 'undefined' ? rigidWorld : require('./rigid.js'))(data);
  const { body, collides } = world;
  const wall = factor ? world.texas(factor) : null;
  const target = factor ? world.texas(factor) : null;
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
  const measure = () => (wall ? wall.box : bounds());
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
      if (wall && !wall.fits(a)) return false;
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
      if (i === j ? wall.fits(byCode[i]) : !collides(byCode[i], byCode[j])) continue;
      const pair = i === j ? [i] : j === focus ? [j, i] : [i, j];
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
  let best = { poses: snapshot(), box: measure() },
    round = 0,
    stale = 0,
    phaseStart = best.box.side;
  let attempted = 0,
    accepted = 0;
  const block = 22;
  function resetBest() {
    restore(best.poses);
    if (wall) wall.resize(best.box.factor);
  }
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
    const x = (wall ? 0 : box.cx) - g.cx,
      y = (wall ? 0 : box.cy) - g.cy,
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
    const energy = (q) =>
      wall ? (group.every(target.fits) ? 0 : length * 2) : q.side + 0.035 * (q.w + q.h);
    let cost = energy(box);
    const baseX = -x,
      baseY = -y;
    const test = (u, v, d) => {
      attempted++;
      const candidate = turn(p, g.cx, g.cy, u, v, d);
      for (const a of group) a.set(candidate);
      if (!free(group)) return;
      const q = measure();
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
    const q = measure();
    if (!blocked && q.side <= ceiling && (!wall || queue.every(wall.fits))) {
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
    if (i === 0) resetBest();
    const cooling = 1 - i / (block - 1);
    const amplitude = [1, 0.45, 0.11, 0.022][stale];
    const stepSize = (0.15 + 24 * cooling ** 1.85) * amplitude;
    const heat = cooling * cooling;
    const wind = [Math.cos(round * 1.65) * 0.9, Math.sin(round * 2.08) * 0.9];
    const ceiling = best.box.side + Math.max(0.1, stepSize * 4);
    if (measure().side > ceiling) resetBest();
    if (wall) {
      // Give the pieces a little room to turn, but never assume that
      // enlargement preserves containment along a concave coast.
      if (i === 0 && stale) {
        wall.resize(best.box.factor + stepSize * 0.0005);
        if (!all.every(wall.fits)) wall.resize(best.box.factor);
      }
      target.resize(Math.max(1e-8, wall.box.factor - stepSize * 0.0013));
    } else
      orient(
        Math.min(1.5, stepSize * 0.08),
        ceiling,
        Math.sin(round * 1.65 + 0.6) * 0.56 * amplitude * heat,
      );
    let box = measure();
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
    if (wall) {
      wall.tighten(order, stepSize * 0.0015, i === block - 1 ? 12 : 4);
      box = measure();
      remember(box);
    }
    round++;
    if (round % block === 0) {
      // Require successively finer unsuccessful passes before stopping.
      const gained = phaseStart - best.box.side;
      stale = gained >= 0.05 ? 0 : stale + 1;
      phaseStart = best.box.side;
    }
    const done = stale === 4;
    if (done) {
      resetBest();
      box = best.box;
    }
    return { round, done, attempted, accepted, poses: snapshot(), box, best };
  }
  return { step };
}
if (typeof module !== 'undefined') module.exports = makeShake;
else {
  self.onmessage = ({ data: m }) => {
    const run = makeShake(m.data, m.input, m.seed, m.errors, m.focus, m.previous, m.factor);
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
