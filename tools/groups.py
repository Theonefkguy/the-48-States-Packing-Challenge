"""Prepare a multiresolution disk cover for the exploratory solver."""

import sys

import numpy as np
import shapely as sh
from scipy.spatial import Voronoi
from verify import read_map

WEST = [
    "WA",
    "OR",
    "ID",
    "MT",
    "WY",
    "CA",
    "NV",
    "UT",
    "AZ",
    "CO",
    "NM",
    "ND",
    "SD",
    "NE",
    "KS",
    "OK",
    "TX",
    "MN",
    "IA",
    "MO",
    "AR",
    "LA",
]
EAST = [
    "MI",
    "IN OH",
    "KY WV",
    "TN",
    "AL GA SC FL",
    "NC VA",
    "PA NY NJ MD DE",
    "CT MA RI VT NH ME",
]
GROUPS = [
    [WEST + ["MS", "IL", "WI"], *EAST],
    [
        WEST + ["MS"],
        "IL WI MI IN",
        "OH KY WV",
        "TN",
        "AL GA SC FL",
        "VA NC",
        "PA NY NJ MD DE CT MA RI",
        "ME VT NH",
    ],
    [
        WEST,
        "MS AL GA SC FL",
        "IL WI MI IN OH",
        "TN KY WV VA",
        "NC",
        "PA NY NJ MD DE",
        "CT MA RI VT NH ME",
    ],
    [
        WEST + ["IL", "WI", "MS"],
        "MI",
        "IN OH KY WV",
        "TN",
        "AL GA SC FL",
        "VA NC",
        "PA NY NJ MD DE CT MA RI",
        "ME VT NH",
    ],
    [
        WEST + ["IL", "WI", "MS"],
        "MI",
        "IN OH KY WV VA MD DE",
        "TN NC",
        "AL GA SC FL",
        "PA NY NJ CT MA RI",
        "ME VT NH",
    ],
]


def disks(g, eps):
    # Candidate centers on an approximate medial axis and on outlying islands.
    hull = sh.simplify(g, eps * 0.35)
    xy = np.unique(sh.get_coordinates(sh.segmentize(hull, eps * 0.75)), axis=0)
    vertices = Voronoi(xy).vertices
    sh.prepare(g)
    inside = vertices[sh.contains_xy(g, *vertices.T)]
    radius = sh.distance(sh.points(inside), hull.boundary)
    keep = radius > eps * 0.35
    centers = np.vstack([inside[keep], xy])
    radii = np.r_[radius[keep], np.zeros(len(xy))]
    # Greedily cover the skeleton and the boundary, favoring large disks.
    remaining = np.full(len(centers), 1e6)
    result = []
    while True:
        uncovered = remaining > eps * 0.92
        if not uncovered.any():
            break
        i = np.argmax(np.where(uncovered, remaining + radii * 0.4, -np.inf))
        d = np.linalg.norm(centers - centers[i], axis=1) - radii
        j = np.argmax(np.where(d < eps * 0.86, radii - 0.7 * d, -np.inf))
        c = centers[j]
        r = radii[j]
        result.append([*c, r + eps * 0.49])
        remaining = np.minimum(remaining, np.linalg.norm(centers - c, axis=1) - r)
    return result


def setup(groups, filename):
    states = read_map()
    groups = [k.split() if isinstance(k, str) else k for k in groups]
    if sorted(k for group in groups for k in group) != sorted(states):
        raise ValueError("Groups must partition the 48 states")
    with open(filename, "w") as f:
        print(len(groups), file=f)
        for codes in groups:
            g = sh.union_all([states[k] for k in codes])
            center = g.centroid
            print("".join(codes), center.x, center.y, np.sqrt(g.area) * 0.48, file=f)
            for eps in (45, 14):
                a = disks(g, eps)
                print(len(a), file=f)
                for row in a:
                    print(*row, file=f)


if __name__ == "__main__":
    for i, groups in enumerate(GROUPS):
        setup(groups, f"{sys.argv[1]}/{i}.in")
