'use strict';

// Shared edge indexes for the editor, the shuffle generator and the worker.
function rigidWorld(data) {
  const rad = Math.PI / 180;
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
      set(p, factor = 1) {
        if (this.pose === p) return;
        this.pose = p;
        const a = (((p[2] % 360) + 360) % 360) * rad;
        let c = Math.cos(a),
          s = Math.sin(a);
        if (p[2] % 90 === 0) {
          c = Math.round(c);
          s = Math.round(s);
        }
        c *= factor;
        s *= factor;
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

  // Track the full Texas multipolygon, including its outlying components.
  // Scaling is confined to this extra copy. The TX piece is a normal body.
  function texas(factor) {
    const shell = body('TX');
    let box;
    function resize(s) {
      if (s === box?.factor) return;
      if (!Number.isFinite(s) || s <= 0 || s > 1e6) throw Error('Invalid Texas scale.');
      shell.set([300 * s, -940 * s, 0], s);
      const { l, b, r, t } = shell.root;
      box = {
        factor: s,
        cx: (r + l) / 2,
        cy: (t + b) / 2,
        side: Math.max(r - l, t - b),
        w: r - l,
        h: t - b,
      };
    }
    resize(factor);
    function fits(a) {
      const g = a.root,
        r = shell.root;
      if (g.l < r.l || g.r > r.r || g.b < r.b || g.t > r.t) return false;
      // The certified TX map has no interior holes. With no edge crossings,
      // one point per connected component suffices. Treat contact as blocked
      // here and let the editor's polygon difference decide boundary ties.
      for (const i of a.starts) if (!inside(shell, r, a.xy[i], a.xy[i + 1])) return false;
      return !crosses(a, g, shell, r);
    }
    // A concave outline need not be nested under scaling. Only retain
    // scales that were actually checked, including the last refinement.
    function tighten(bodies, step, tries = 12) {
      let current = box.factor;
      for (let i = 0; i < tries && step > 1e-8; i++) {
        const next = current - step;
        if (next > 0) resize(next);
        if (next > 0 && bodies.every(fits)) current = next;
        else step *= 0.5;
      }
      resize(current);
      return current;
    }
    return {
      get box() {
        return box;
      },
      resize,
      fits,
      tighten,
    };
  }
  return { body, collides, texas };
}
if (typeof module !== 'undefined') module.exports = rigidWorld;
