"""Polish a grouped candidate against the Texas boundary and verify the result."""

import json
import math
import sys
from pathlib import Path

import numpy as np
import shapely as sh
from refine import contacts, group_map
from scipy.optimize import linprog
from verify import judge, place, read_map, texas_wall


def step(pieces, wall, factor, trust):
    n = len(pieces)
    centers = sh.get_coordinates(sh.centroid(pieces))
    scales = np.sqrt(sh.area(pieces))
    # The complementary region moves only by uniform dilation about (0, 0).
    gs = pieces + [sh.box(-12000, -12000, 12000, 12000).difference(wall)]
    points = []
    trees = []
    for g in gs:
        sh.prepare(g)
        p = sh.points(sh.get_coordinates(sh.segmentize(g.boundary, 6)))
        points.append(p)
        trees.append(sh.STRtree(p))
    rows, rhs = [], []
    for i in range(n + 1):
        for j in range(n + 1):
            if i == j:
                continue
            for a, b, normal, distance in contacts(
                i, j, gs, points, trees, 2.5 * trust + 1
            ):
                x, y = normal
                row = np.zeros(3 * n + 1)
                for k, p, sign in ((i, a, -1), (j, b, 1)):
                    if k == n:
                        row[-1] = sign * np.dot(normal, p) / (1000 * factor)
                    else:
                        u, v = p - centers[k]
                        row[3 * k : 3 * k + 3] = sign * np.array(
                            [x, y, (u * y - v * x) / scales[k]]
                        )
                rows.append(row)
                rhs.append(distance - 0.025)
    cost = np.zeros(3 * n + 1)
    cost[-1] = 1
    res = linprog(
        cost,
        A_ub=rows,
        b_ub=rhs,
        bounds=[(-trust, trust)] * (3 * n) + [(-trust, trust * 4)],
        method="highs",
    )
    if not res.success:
        return None
    dp = res.x[:-1].reshape(-1, 3)
    dp[:, 2] /= scales
    return centers, dp, float(factor + res.x[-1] * 0.001)


def refine(seed):
    states = read_map()
    groups, shapes, poses = group_map(seed["poses"], states)
    factor = seed["size"]
    best = math.inf
    for t in range(22):
        gs = [place(g, p.tolist()) for g, p in zip(shapes, poses)]
        if factor < best:
            sol = {
                "map": "conus-48-v1",
                "container": {"shape": "TX", "scale": factor},
                "poses": {
                    k: [float(x), float(y), float(a % 360)]
                    for codes, (x, y, a) in zip(groups, poses)
                    for k in codes
                },
            }
            try:
                judge(sol)
            except ValueError:
                pass
            else:
                best = factor
                yield sol
        update = step(
            gs,
            texas_wall(states["TX"], factor),
            factor,
            max(0.008, 14 * 0.64 ** max(0, t - 3)),
        )
        if update is None:
            break
        centers, dp, factor = update
        if np.max(np.abs(dp)) < 1e-7:
            break
        for pose, center, (u, v, a) in zip(poses, centers, dp):
            c, s = math.cos(a), math.sin(a)
            pose[:2] = (
                center + [u, v] + np.array([[c, -s], [s, c]]) @ (pose[:2] - center)
            )
            pose[2] += math.degrees(a)


if __name__ == "__main__":
    best = None
    for sol in refine(json.loads(Path(sys.argv[1]).read_text())):
        best = sol
    if best is None:
        sys.exit("No verified Texas layout found")
    Path(sys.argv[2]).write_text(json.dumps(best, indent=2, sort_keys=True) + "\n")
    print(json.dumps(judge(best), indent=2))
