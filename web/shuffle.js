'use strict';

// Pack conservative envelopes so a fresh puzzle is always legal, including
// islands. Only the starting positions and angles change, never the scale.
function shufflePacking(data, transform, random = Math.random) {
  const pieces = Object.entries(data.states).map(([code, state]) => {
    const angle = random() * 360 - 180;
    const rotate = transform([0, 0, angle]);
    let l = Infinity,
      b = Infinity,
      r = -Infinity,
      t = -Infinity;
    for (const poly of state.polygons)
      for (const ring of poly)
        for (const pt of ring) {
          const [x, y] = rotate(pt);
          l = Math.min(l, x);
          b = Math.min(b, y);
          r = Math.max(r, x);
          t = Math.max(t, y);
        }
    const padding = 64 + random() * 50;
    const w = r - l + padding,
      h = t - b + padding;
    return { code, angle, l, b, w, h, padding, priority: random() };
  });
  pieces.sort((a, b) => b.priority - a.priority);

  // Drop each envelope into a low gap along either side of a previous one.
  // Jitter within the padding to keep the layout loose and irregular.
  const width = 5120;
  const boxes = [],
    poses = {};
  for (const { code, angle, l, b, w, h, padding } of pieces) {
    const slots = [0, width - w];
    for (const box of boxes) slots.push(box.right, box.left - w);
    let x = 0,
      y = 0,
      lowest = Infinity;
    for (const left of slots) {
      if (left < 0 || left + w > width) continue;
      let bottom = 0;
      for (const box of boxes) {
        if (left < box.right - 1e-7 && left + w > box.left + 1e-7)
          bottom = Math.max(bottom, box.top);
      }
      const rank = bottom + 110 * random();
      if (rank < lowest) {
        x = left;
        y = bottom;
        lowest = rank;
      }
    }
    boxes.push({ left: x, right: x + w, top: y + h });
    const offset = () => padding * (0.2 + 0.6 * random());
    poses[code] = [x - l + offset(), y - b + offset(), angle];
  }
  return poses;
}
if (typeof module !== 'undefined') module.exports = shufflePacking;
