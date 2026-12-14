# Map and placement standard v1

Every entry uses the exact bytes of [states.json](../data/states.json). Its SHA-256 is
`1af84d1ca2ff8812494351c1be8bf3ff55c72e4a2a11ec8fa79b680aa30ff717`.

## Geometry

The source is the [Census Bureau's 2024 state boundary archive](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_500k.zip) at 1:500,000. Its SHA-256 is
`3e81cbb6cf5f60d9b01ef3e730afa14d61ce5f784252a0b33a696135e71447bc`.

The [cartographic files](https://www.census.gov/programs-surveys/geography/technical-documentation/naming-convention/cartographic-boundary-file.html) follow the generalized national outline. This avoids large offshore jurisdiction polygons and the state divisions across the open Great Lakes. Inland water within the source outlines remains. Islands already omitted at the source scale cannot be recovered. The challenge area therefore differs from published land-only statistics.

1. Keep the 48 contiguous states. Project NAD83 longitude and latitude (EPSG:4269) into NAD83 / Conus Albers (EPSG:5070). Convert meters to kilometers and round to six decimal places in kilometers.
2. Validate all polygons as one edge-matched coverage. Apply [coverage simplification](https://shapely.readthedocs.io/en/2.1.2/reference/shapely.coverage_simplify.html) once to the entire coverage with a tolerance of 1 km, including outer coasts. This is a Visvalingam–Whyatt area-based tolerance. Individual vertex displacements can exceed 1 km.
3. Require valid edge-matched coverage again, the same component count in each state and the same pairs sharing line boundaries. All **830 components** and **105 shared-border pairs** survive. The file has 22,800 coordinate pairs including closing points.
4. Freeze the result. The hash guards against local edits, source revisions and differences between geometry library builds. A future change in shape requires a new map ID and a separate leaderboard.

To audit the pipeline, use Python 3.12 with the pinned dependencies, then run the following from the repository root. Rebuilding is optional. The generator refuses to replace the frozen file if the result differs.

    mkdir -p work
    curl -fL https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_500k.zip -o work/states.zip
    python tools/build_data.py work/states.zip
    shasum -a 256 -c data/states.sha256

## Data layout

The file is projected planar JSON. The top-level states object is keyed by two-letter postal code. Each entry stores a display name, an interior label point and an array of polygons. The nesting is state → polygons → rings → points → [x, y]. The first ring is the exterior. Further rings, if present, are holes. Rings close by repeating the first point. Labels never contribute to area or collision tests.

## Placements

[best.json](../solutions/best.json) is a complete Square example. Its only two top-level keys are **map**, equal to **conus-48-v1**, and **poses**, an object with all 48 state codes. Each value is an array of three numbers in the order horizontal translation in km, vertical translation in km, and counterclockwise angle in degrees. The origin is the common projected coordinate origin. The editor displays clockwise angles and rotates around each label, then converts that motion to this convention on export.

For a pose $(d_x,d_y,\theta)$ apply the same transform to every point in every ring of that state.

$$
x' = x\cos\theta - y\sin\theta + d_x,\qquad
y' = x\sin\theta + y\cos\theta + d_y
$$

Use finite JSON numbers. For numerical stability the judge accepts magnitudes up to one million for each field. Reduce angles modulo 360° and recenter the whole packing before export if necessary. Duplicate keys, missing states and extra fields are invalid.

## Texas container

A [Texas placement](../solutions/texas.json) has the same map identifier and the same 48 poses, including TX. It adds exactly one top-level key named `container`. This object contains exactly `"shape": "TX"` and `"scale": s`, with a finite positive numeric scale up to one million. The absence of the container key selects Square.

To construct the wall, apply the following transform to **every** original vertex of the Texas multipolygon. Coordinates are in kilometers.

$$
x_{\text{wall}}=s(x+300),\qquad y_{\text{wall}}=s(y-940)
$$

This anchors the source point $(-300,940)$ at the origin. The wall has a fixed orientation. Translating or rotating all pieces together allows any relative position and orientation. The Texas piece inside uses an ordinary rigid pose, independent of the wall. The container includes all its disconnected islands. The gaps between them remain outside the wall.

The judge requires the scaled multipolygon to cover each entire transformed piece. Touching the boundary is legal. The denominator for efficiency is $s^2 A_{\mathrm{TX}}$. The judge scores the exact scale in the file. With a nonconvex coast, increasing the scale about the anchor can also shift an indentation into a piece. Every scale must pass the coverage checks on its own.

## Numerical checks

The reference implementation uses double precision and GEOS through Shapely 2.1.2. It rejects a pair whenever the interior–interior entry of the DE-9IM matrix is nonempty. A shared edge or a corner alone is legal. Use identical triples for states sharing their geographic borders so that matching vertices undergo identical arithmetic. Leave a small clearance when positioning independent pieces near one another.

In Square, the judge returns the four extrema in the order minimum x, minimum y, maximum x, maximum y. Place the lower left corner of the enclosing square at the two minima. Compare unrounded side lengths on this same map. Display rounding has no effect on the score.
