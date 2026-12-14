"""Sequential linear programming on actual polygon boundaries."""

import json
import math
import sys
from pathlib import Path

import numpy as np
import shapely as sh
from scipy.optimize import linprog
from verify import judge, place, read_map


def group_map(poses, states):
    keys = sorted(set(map(tuple, poses.values())))
    groups = [[k for k in poses if tuple(poses[k]) == key] for key in keys]
    shapes = [sh.union_all([states[k] for k in group]) for group in groups]
    return groups, shapes, np.array(keys, dtype=float)


def contacts(i, j, gs, points, trees, gap):
    # Linearize point-to-segment clearance, using the outward direction for
    # a vertex already inside a neighbor. Check both directions at every step.
    g, h = gs[i], gs[j]
    if not sh.dwithin(g, h, gap):
        return
    idx = trees[i].query(h.boundary, predicate="dwithin", distance=gap)
    if not len(idx):
        return
    p = points[i][idx]
    lines = sh.shortest_line(p, h.boundary)
    a, b = sh.get_coordinates(lines).reshape((-1, 2, 2)).transpose((1, 0, 2))
    d = np.linalg.norm(a - b, axis=1)
    d[sh.contains(h, p)] *= -1
    for m in np.argsort(d)[:100]:
        if abs(d[m]) > 1.0e-10:
            yield a[m], b[m], (a[m] - b[m]) / d[m], d[m]


def step(gs, trust):
    n = len(gs)
    centers = sh.get_coordinates(sh.centroid(gs))
    scale = np.sqrt(sh.area(gs))
    rows, rhs = [], []
    points, trees = [], []
    for i, g in enumerate(gs):
        sh.prepare(g)
        # Densify only long edges, to catch edge crossings in the initial fit.
        p = sh.points(sh.get_coordinates(sh.segmentize(g.boundary, 6.0)))
        points.append(p)
        trees.append(sh.STRtree(p))
        hull = sh.get_coordinates(g.convex_hull)
        for a in hull:
            for k, sign in ((0, -1), (0, 1), (1, -1), (1, 1)):
                row = np.zeros(n * 3 + 1)
                row[3 * i + k] = sign
                row[3 * i + 2] = (
                    sign * (a[1 - k] - centers[i, 1 - k]) * (2 * k - 1) / scale[i]
                )
                if sign == 1:
                    row[-1] = -1
                rows.append(row)
                rhs.append(-sign * a[k])
    for i in range(n):
        for j in range(n):
            if i == j:
                continue
            for a, b, normal, distance in contacts(
                i, j, gs, points, trees, 2.5 * trust + 1
            ):
                x, y = normal
                row = np.zeros(n * 3 + 1)
                for k, p, sign in ((i, a, -1), (j, b, 1)):
                    u, v = p - centers[k]
                    row[k * 3 : k * 3 + 3] = sign * np.array(
                        [x, y, (u * y - v * x) / scale[k]]
                    )
                rows.append(row)
                rhs.append(distance - 0.015)
    cost = np.zeros(3 * n + 1)
    cost[-1] = 1.0
    result = linprog(
        cost,
        A_ub=rows,
        b_ub=rhs,
        bounds=[(-trust, trust)] * (3 * n) + [(0, None)],
        method="highs",
    )
    if not result.success:
        return None
    delta = result.x[:-1].reshape((-1, 3))
    delta[:, 2] /= scale
    return centers, delta


def refine(poses, steps=26):
    states = read_map()
    groups, shapes, x = group_map(poses, states)
    best = math.inf
    for t in range(steps + 1):
        gs = [place(g, p.tolist()) for g, p in zip(shapes, x)]
        l, b, r, h = sh.total_bounds(gs)
        size = max(r - l, h - b)
        if size < best:
            sol = {
                "map": "conus-48-v1",
                "poses": {
                    k: [float(u - l), float(v - b), float(a % 360)]
                    for codes, (u, v, a) in zip(groups, x)
                    for k in codes
                },
            }
            try:
                score = judge(sol)
            except ValueError:
                pass
            else:
                best = score["sideKm"]
                yield best, sol
        if t == steps:
            break
        trust = max(0.002, 12 * 0.7 ** max(0, t - 5))
        update = step(gs, trust)
        if update is None:
            break
        centers, delta = update
        for pose, center, (u, v, a) in zip(x, centers, delta):
            c, s = math.cos(a), math.sin(a)
            pose[:2] = (
                center + [u, v] + np.array([[c, -s], [s, c]]) @ (pose[:2] - center)
            )
            pose[2] += math.degrees(a)


if __name__ == "__main__":
    dest = Path(sys.argv[2])
    lowest = math.inf
    for line in Path(sys.argv[1]).read_text().splitlines():
        for length, sol in refine(json.loads(line)):
            if length < lowest:
                lowest = length
                dest.write_text(json.dumps(sol, indent=2, sort_keys=True) + "\n")
                print(f"{length:.6f} km", flush=True)
    if not math.isfinite(lowest):
        sys.exit("No valid placement found")
