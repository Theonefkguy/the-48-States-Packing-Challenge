"""Regression checks for the map, verifier, and fixed-block bound."""

import json
import sys
import unittest
from copy import deepcopy
from itertools import combinations
from pathlib import Path

import numpy as np
import shapely as sh

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from core_bound import CORE, core_bound, minimum_square
from verify import judge, place, read_map, unique


class ChallengeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.states = read_map()
        cls.best = json.loads(
            (ROOT / "solutions/best.json").read_text(), object_pairs_hook=unique
        )

        cls.core = json.loads(
            (ROOT / "solutions/core.json").read_text(), object_pairs_hook=unique
        )

    def test_coverage(self):
        gs = list(self.states.values())
        self.assertEqual(len(gs), 48)
        self.assertFalse(set(self.states).intersection({"DC", "AK", "HI"}))
        self.assertTrue(sh.is_valid(gs).all())
        self.assertTrue(sh.coverage_is_valid(gs))
        self.assertEqual(sum(sh.get_num_geometries(gs)), 830)
        self.assertEqual(
            sum(sh.relate_pattern(a, b, "F***1****") for a, b in combinations(gs, 2)),
            105,
        )

    def test_rigid_map_and_shared_edges(self):
        sol = {
            "map": "conus-48-v1",
            "poses": {key: [-1000, 500, 37] for key in self.states},
        }
        result = judge(sol)
        self.assertTrue(result["valid"])
        self.assertEqual(result["pairs"], 1128)
        g = self.states["MI"]
        moved = place(g, sol["poses"]["MI"])
        self.assertEqual(len(g.geoms), len(moved.geoms))
        self.assertAlmostEqual(g.area, moved.area, places=6)

    def test_reference(self):
        result = judge(self.best)
        recorded = json.loads((ROOT / "solutions/score.json").read_text())
        for k in ("sideKm", "areaKm2", "areaBoundKm", "efficiencyPercent"):
            self.assertAlmostEqual(result[k], recorded[k], places=6)
        ps = self.best["poses"]
        gs = [place(g, ps[k]) for k, g in self.states.items()]
        self.assertAlmostEqual(sh.union_all(gs).area, result["areaKm2"], places=5)
        fixed = judge(self.core)
        self.assertEqual(len({tuple(self.core["poses"][k]) for k in CORE}), 1)
        self.assertAlmostEqual(fixed["sideKm"], core_bound()[0], places=6)
        self.assertGreater(len({tuple(ps[k]) for k in CORE}), 1)
        self.assertLess(result["sideKm"], fixed["sideKm"])

    def test_texas(self):
        doc = json.loads(
            (ROOT / "solutions/texas.json").read_text(), object_pairs_hook=unique
        )
        result = judge(doc)
        stored = json.loads((ROOT / "solutions/texas-score.json").read_text())
        self.assertEqual(result["container"], "TX")
        self.assertEqual(result["containmentChecks"], 48)
        self.assertEqual(result["pairs"], 1128)
        self.assertEqual(len(self.states["TX"].geoms), 32)
        for field in (
            "scale",
            "areaBoundScale",
            "areaKm2",
            "containerAreaKm2",
            "efficiencyPercent",
        ):
            self.assertAlmostEqual(result[field], stored[field], places=6)
        self.assertAlmostEqual(
            result["containerAreaKm2"],
            self.states["TX"].area * result["scale"] ** 2,
            places=6,
        )
        self.assertGreater(result["scale"], result["areaBoundScale"])
        doc["container"]["scale"] *= 0.99
        with self.assertRaisesRegex(ValueError, "outside"):
            judge(doc)
        for spec in (
            None,
            {"shape": "TX", "scale": True},
            {"shape": "TX", "scale": 0},
            {"shape": "TX", "scale": float("inf")},
            {"shape": "CA", "scale": 5},
            {"shape": "TX", "scale": 5, "rotation": 1},
        ):
            with self.assertRaises(ValueError):
                judge(dict(doc, container=spec))
        del doc["poses"]["TX"]
        with self.assertRaisesRegex(ValueError, "every state"):
            judge(doc)

    def test_bound_with_intersection_of_spans(self):
        # A long narrow rectangle prefers its diagonal orientation.
        rectangle = np.array([[0, 0], [10, 0], [10, 1], [0, 1]])
        self.assertAlmostEqual(minimum_square(rectangle)[0], 11 / np.sqrt(2))
        self.assertAlmostEqual(minimum_square(rectangle * [0.1, 1])[0], 1)

    def test_overlap_and_wrong_map(self):
        doc = deepcopy(self.core)
        doc["poses"]["CO"][0] += 0.01
        with self.assertRaisesRegex(ValueError, "overlap"):
            judge(doc)
        with self.assertRaises(ValueError):
            judge(dict(self.best, map="unknown"))

    def test_malformed(self):
        for pose in (
            None,
            [0, 0, 0, 1],
            [True, 0, 0],
            [0, 0, float("nan")],
            [0, 0, float("inf")],
            [0, 0, 1e7],
            {"scale": 2},
        ):
            doc = deepcopy(self.best)
            doc["poses"]["NY"] = pose
            with self.assertRaises(ValueError):
                judge(doc)
        doc = deepcopy(self.best)
        del doc["poses"]["TX"]
        with self.assertRaises(ValueError):
            judge(doc)
        with self.assertRaises(ValueError):
            json.loads('{"TX":[0,0,0],"TX":[1,1,1]}', object_pairs_hook=unique)


if __name__ == "__main__":
    unittest.main()
