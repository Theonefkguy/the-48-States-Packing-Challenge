"""Smallest enclosing square of the fixed 25-state block, to floating precision."""

import itertools
import math

import numpy as np
import shapely as sh
from verify import read_map

CORE = [
    "AR",
    "AZ",
    "CA",
    "CO",
    "IA",
    "ID",
    "IL",
    "KS",
    "LA",
    "MN",
    "MO",
    "MS",
    "MT",
    "ND",
    "NE",
    "NM",
    "NV",
    "OK",
    "OR",
    "SD",
    "TX",
    "UT",
    "WA",
    "WI",
]


def minimum_square(vertices):
    # Rotating the axes by t is equivalent to rotating the map by -t.
    # Support vertices change only at edge-normal directions, modulo 90°.
    half_pi = math.pi / 2
    edges = np.roll(vertices, -1, axis=0) - vertices
    events = {0.0, half_pi}
    for x, y in edges:
        events.add(math.atan2(y, x) % half_pi)
    events = sorted(events)
    candidates = list(events)

    def axes(t):
        c, s = math.cos(t), math.sin(t)
        return np.array([[c, -s], [s, c]])

    for lo, hi in itertools.pairwise(events):
        projection = vertices @ axes((lo + hi) / 2)
        dx, dy = vertices[projection.argmax(0)] - vertices[projection.argmin(0)]
        # Each positive span is concave within the interval. Their maximum
        # can minimize only at an endpoint or where the two spans cross.
        a, b = dx[0] - dy[1], dx[1] + dy[0]
        root = math.atan2(-a, b) % math.pi
        if lo < root < hi:
            candidates.append(root)
    return min(
        (float(np.ptp(vertices @ axes(t), axis=0).max()), -math.degrees(t))
        for t in candidates
    )


def core_bound():
    states = read_map()
    hull = sh.union_all([states[k] for k in CORE]).convex_hull
    return minimum_square(sh.get_coordinates(hull)[:-1])


if __name__ == "__main__":
    side, angle = core_bound()
    print(f"Fixed block only: {side:.9f} km at {angle:.9f} degrees")
