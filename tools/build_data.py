"""Rebuild the frozen map from the Census Bureau's 2024 state archive."""

import hashlib
import json
import sys
from pathlib import Path

import pyproj
import shapefile
import shapely as sh
from shapely.geometry import shape
from verify import SHA256

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_500k.zip"
DIGEST = "3e81cbb6cf5f60d9b01ef3e730afa14d61ce5f784252a0b33a696135e71447bc"
PROJECT = pyproj.Transformer.from_crs(4269, 5070, always_xy=True)


def check(geometries):
    if not sh.is_valid(geometries).all() or not sh.coverage_is_valid(geometries):
        raise ValueError("Invalid polygon or mismatched edge in the coverage")


def build(archive):
    if hashlib.sha256(archive.read_bytes()).hexdigest() != DIGEST:
        raise ValueError(f"Expected the original ZIP from {SOURCE}")
    records = {}
    with shapefile.Reader(str(archive)) as source:
        for feature in source.iterShapeRecords():
            row = feature.record
            if int(row.STATEFP) > 56 or row.STUSPS in ("AK", "HI", "DC"):
                continue
            g = shape(feature.shape.__geo_interface__)
            g = sh.transform(g, PROJECT.transform, interleaved=False)
            g = sh.transform(g, lambda xy: (xy / 1000).round(6))
            records[row.STUSPS] = (row.NAME, g)
    codes = sorted(records)
    if len(codes) != 48:
        raise ValueError("Expected 48 states")
    before = [records[k][1] for k in codes]
    check(before)
    after = sh.coverage_simplify(before, tolerance=1.0)
    check(after)
    if (sh.get_num_geometries(before) != sh.get_num_geometries(after)).any():
        raise ValueError("A component was lost")
    # Require every original shared edge to remain an edge, not just a point.
    edges = 0
    for i in range(48):
        for j in range(i):
            was_shared = sh.relate_pattern(before[i], before[j], "F***1****")
            if was_shared != sh.relate_pattern(after[i], after[j], "F***1****"):
                raise ValueError(f"Adjacency changed for {codes[i]}, {codes[j]}")
            edges += int(was_shared)
    data = {
        "id": "conus-48-v1",
        "source": SOURCE,
        "sourceSha256": DIGEST,
        "projection": "EPSG:5070",
        "units": "km",
        "toleranceKm": 1,
        "sharedBorders": edges,
        "states": {},
    }
    for code, g in zip(codes, after):
        parts = sh.get_parts(g)
        label = sh.maximum_inscribed_circle(
            max(parts, key=lambda p: p.area), tolerance=0.5
        )
        data["states"][code] = {
            "name": records[code][0],
            "label": [round(c, 3) for c in label.coords[0]],
            "polygons": [p.__geo_interface__["coordinates"] for p in parts],
        }
    raw = (json.dumps(data, separators=(",", ":")) + "\n").encode()
    dest = ROOT / "data/states.json"
    digest = hashlib.sha256(raw).hexdigest()
    if digest != SHA256:
        raise ValueError(
            f"Rebuild hash {digest} differs from v1. Frozen data unchanged."
        )
    dest.write_bytes(raw)
    dest.with_suffix(".sha256").write_text(f"{digest}  data/states.json\n")
    print(
        digest,
        edges,
        "shared borders,",
        sum(sh.get_num_geometries(after)),
        "pieces of land,",
        sum(sh.area(after)),
        "square kilometers",
    )


if __name__ == "__main__":
    build(Path(sys.argv[1]))
