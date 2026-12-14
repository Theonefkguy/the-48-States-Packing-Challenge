"""Independent full-polygon judge. Usage: python tools/verify.py solution.json"""

import hashlib
import json
import math
import sys
from itertools import combinations
from pathlib import Path

import shapely as sh
from shapely.geometry import MultiPolygon, Polygon

ROOT = Path(__file__).resolve().parents[1]
SHA256 = "1af84d1ca2ff8812494351c1be8bf3ff55c72e4a2a11ec8fa79b680aa30ff717"


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate key {key}")
        result[key] = value
    return result


def read_map():
    raw = (ROOT / "data/states.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise ValueError("Map checksum mismatch")
    data = json.loads(raw)
    return {
        k: MultiPolygon([Polygon(p[0], p[1:]) for p in v["polygons"]])
        for k, v in data["states"].items()
    }


def place(g, pose):
    if (
        not isinstance(pose, list)
        or len(pose) != 3
        or not all(type(n) in (int, float) and abs(n) <= 1e6 for n in pose)
    ):
        raise ValueError(
            "Expected three finite numbers [dx, dy, degrees] within ±1,000,000"
        )
    x, y, a = pose
    r = math.radians(a % 360)
    c, s = math.cos(r), math.sin(r)
    if a % 90 == 0:
        c, s = round(c), round(s)
    return sh.affinity.affine_transform(g, [c, -s, s, c, x, y])


def judge(solution):
    states = read_map()
    if (
        not isinstance(solution, dict)
        or set(solution) != {"map", "poses"}
        or solution["map"] != "conus-48-v1"
    ):
        raise ValueError("Expected map conus-48-v1 and poses")
    poses = solution["poses"]
    if not isinstance(poses, dict) or poses.keys() != states.keys():
        raise ValueError("Expected every state exactly once")
    pieces = {k: place(g, poses[k]) for k, g in states.items()}
    items = list(pieces.values())
    if not sh.is_valid(items).all():
        raise ValueError("Invalid transformed geometry")
    pairs = 0
    for i, j in combinations(pieces, 2):
        pairs += 1
        if sh.relate_pattern(pieces[i], pieces[j], "T********"):
            raise ValueError(f"Interior overlap between {i} and {j}")
    l, b, r, t = sh.total_bounds(items)
    side = max(r - l, t - b)
    area = math.fsum(g.area for g in states.values())
    return {
        "valid": True,
        "states": len(items),
        "pairs": pairs,
        "boundsKm": [l, b, r, t],
        "sideKm": side,
        "areaKm2": area,
        "areaBoundKm": math.sqrt(area),
        "efficiencyPercent": 100 * area / side**2,
    }


if __name__ == "__main__":
    try:
        print(
            json.dumps(
                judge(
                    json.loads(Path(sys.argv[1]).read_text(), object_pairs_hook=unique)
                ),
                indent=2,
            )
        )
    except (IndexError, OSError, ValueError) as error:
        sys.exit(f"Rejected: {error}")
