# The 48 States Packing Challenge

How small a square can hold all 48 contiguous U.S. states? You can slide and rotate the states. Every coastline, shared border and island travels with its state.

**[Play in your browser](https://theonefkguy.github.io/the-48-States-Packing-Challenge/)** · [Standard map](data/states.json) · [Best placement](solutions/best.json) · [Verification result](solutions/score.json)

[![A square packed with 48 colored state outlines and a score of 82.35 percent](docs/challenge.png)](https://theonefkguy.github.io/the-48-States-Packing-Challenge/)

## Best found

| Measure | Result |
| --- | ---: |
| Packing efficiency | **82.34803210%** |
| Square side | **3,078.374691 km** |
| Total area of the frozen polygons | 7,803,621.288596 km² |
| Lower bound from area alone | 2,793.496248 km |
| State pairs tested | 1,128 |
| Interior overlaps | 0 |

The global optimum is open. This placement keeps 25 western and central states in their original relative positions. The smallest square enclosing that block alone matches the side length above to six decimal places. All 23 remaining states fit in the space around it. To improve this result, try breaking up that particular block. [Search method and bound](docs/search.md)

## Play

The editor opens on **Best found**. Select **U.S. map** to start from the geographic arrangement. Drag a piece, use the state menu for tiny islands, or use the arrow keys to nudge a selected state. Shift makes each nudge 10 km. Rotate with Q and E, the slider or an exact angle. Hold Alt while dragging to bypass automatic alignment with a matching border.

The blue corners follow the tightest axis-aligned square. A dashed outline marks the previous square during a drag. Moving an interior state can leave the side unchanged when the outermost span stays the same. Zoom changes the view only.

**Auto-settle** is on by default. Release a state to try a small adjustment that clears overlaps and brings the outer edges inward. The setting persists in this browser. Hold Alt as you release to bypass it once. Undo reverses the drag and its automatic adjustments together.

**Settle now** tries a wider search, even if automatic adjustments are off. It can help after a rotation or a keyboard nudge. Both searches keep all angles fixed. A state can shift up to 90 km during one automatic pass or 155 km after a manual request. These are editor settings. They impose no restrictions on entries. If the search fails, the editor keeps your placement and highlights any remaining overlaps.

Use the upload button to open a placement and **Export solution** to save a valid one. The editor keeps the most recent layout in local browser storage when available. You can also [download the standalone page](https://github.com/Theonefkguy/the-48-States-Packing-Challenge/releases/download/v1.1.0/48-states-packing-challenge.html) and play offline.

## Rules and score

- Use all 48 states from [conus-48-v1](data/states.json), exactly once each. Alaska, Hawaii, D.C. and the territories are excluded.
- Translate and rotate each state freely in the plane. Its components form one rigid piece. Mirroring, scaling, deformation and detaching islands are forbidden.
- Boundaries may touch. Interiors must be disjoint. Empty space is allowed. Every point must lie in the square.
- There is no time limit, move limit or restriction on algorithms.

$$
\eta = \frac{\sum_{i=1}^{48} A_i}{L^2}\times 100\%
$$

Here $A_i$ is the planar area of state $i$ in the standard file. The judge takes the larger of the horizontal and vertical spans of all transformed vertices as $L$. This gives the tightest axis-aligned square for the submitted orientation. To try a tilted square, rotate the entire arrangement by the opposite angle. The judge derives the square itself, so a placement cannot claim a smaller container by clipping an island.

The area bound assumes a perfect tiling. Whether the geometry permits that efficiency is a separate question.

## Verify a solution

Use Python 3.12 and run these commands from the repository root.

    python -m venv .venv
    source .venv/bin/activate
    python -m pip install -r requirements.txt
    python tools/verify.py solutions/best.json

Replace the last path with your exported file. A valid placement prints JSON and exits with status zero. The [judge](tools/verify.py) checks the map hash, rebuilds all 48 shapes, tests every pair for intersecting interiors and recomputes the score. There is no positive overlap allowance. The browser gives live feedback with a different geometry library. The Python judge decides close calls.

To enter a better solution, open a pull request with the JSON file, the judge output and a short account of your method. Keep every digit of the poses. Rounding a contact can turn it into an overlap.

## Build or extend

- [Read the map and solution formats](docs/standard.md) or [reproduce the search](docs/search.md).
- Run the Python tests with `python -m unittest discover -s tests`.
- The checked-in `index.html` works without a server. To rebuild it with Node.js 22, run `npm ci`, `npm run build` and `npm test`. The source lives in [web](web). Fonts, icons, math and polygon operations are bundled locally.

Map derived from the [U.S. Census Bureau's 2024 Cartographic Boundary Files](https://www.census.gov/geographies/mapping-files/2024/geo/carto-boundary-file.html). This is an independent puzzle. [Third-party notices](THIRD-PARTY.md)
