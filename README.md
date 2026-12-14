# The 48 States Packing Challenge

How tightly can you pack the 48 contiguous U.S. states into a square or into Texas? You can slide and rotate the states. Every coastline, shared border and island travels with its state.

**[Play Square](https://theonefkguy.github.io/the-48-States-Packing-Challenge/)** · **[Play Texas](https://theonefkguy.github.io/the-48-States-Packing-Challenge/?mode=texas)** · [Standard map](data/states.json)

[![A shuffled opening with all 48 states ready to move](docs/challenge.png)](https://theonefkguy.github.io/the-48-States-Packing-Challenge/)

## Play

Each visit starts with a fresh, legal mix of all 48 states, usually around 30% efficiency. **Shuffle** deals a new puzzle. **U.S. map** restores the geographic arrangement. If this browser has a saved edit, **Resume last game** brings it back. Looking at a preset leaves that save intact.

Drag a piece, use the state menu for tiny islands, or use the arrow keys to nudge a selected state. Shift makes each nudge 10 km. Rotate with Q and E, the slider or an exact angle. Hold Alt while dragging to bypass automatic alignment with a matching border.

In **Square**, the blue corners follow the tightest axis-aligned square. A dashed outline marks the previous square during a drag. Moving an interior state can leave the side unchanged when the outermost span stays the same. Zoom changes the view only.

**Auto-shake** starts when you release a piece. All 48 states try translations and rotations. The square can expand temporarily while the search explores new fits. The score tracks the best fit of the run. The search stops after four consecutive cycles that each shorten the square side or Texas bounding span by less than 50 meters. **Stop** or Escape ends a run early and keeps the best checked layout. **Shake box** starts a new run.

Turn off **Auto-shake** to play by hand, or hold Alt on release to skip it once. The switch is saved in your browser. In Square, the inward arrows run **Settle now**, a local search that preserves the angles you chose. If a drop leaves an overlap, the automatic search tries to separate the pieces and can return the dropped state to its previous position. Undo reverses a drag and the whole automatic run together.

Use the upload button to open a placement and **Export solution** to save a valid one. You can also [download the standalone page](https://github.com/Theonefkguy/the-48-States-Packing-Challenge/releases/download/v1.3.0/48-states-packing-challenge.html) and play offline.

## Texas mode

Can Texas hold all 48 states, including itself? The TX piece is the same size as always. Only the blue container scales. The goal is to make that outer copy of Texas as small as possible.

[![A shuffled game inside the blue outline of Texas](docs/texas.png)](https://theonefkguy.github.io/the-48-States-Packing-Challenge/?mode=texas)

- Choose **Texas** at the top. Switch back to **Square** at any time. Each mode has its own board, undo history and saved placement.
- Use the upper-right − and + controls to change the container scale by 0.05×, or type a number. The controls below the board only zoom the camera.
- The inward arrows in Texas try to shrink the outline around the current pieces without moving them. **Shake box** also tries translations and rotations.
- A red piece can be outside the outline, overlapping a neighbor or both. Fix the highlighted states to enable scoring and export. Importing JSON opens the matching mode automatically.

## Best found

<details>
<summary>Reveal the verified Square result</summary>

| Measure | Result |
| --- | ---: |
| Packing efficiency | **82.36487833%** |
| Square side | **3,078.059863 km** |
| Total area of the frozen polygons | 7,803,621.288596 km² |
| Lower bound from area alone | 2,793.496248 km |
| State pairs tested | 1,128 |
| Interior overlaps | 0 |

In the editor, open **How to play** and choose **Reveal our best layout**. The [placement](solutions/best.json) and [verification result](solutions/score.json) are also available as JSON.

The new search broke up a block of 25 states and shortened the square by about 315 meters from the [fixed-block baseline](solutions/core.json). Global optimality is open. [Search method and bound](docs/search.md)

</details>

<details>
<summary>Reveal the verified Texas result</summary>

Our [Texas placement](solutions/texas.json) reaches **69.85639972%** at **4.030448528×** scale. The [judge](solutions/texas-score.json) checked all 48 pieces against the complete outline and all 1,128 pairs against each other. Global optimality is open.

</details>

## Rules and score

- Use all 48 states from [conus-48-v1](data/states.json), exactly once each. Alaska, Hawaii, D.C. and the territories are excluded.
- Translate and rotate each state freely in the plane. Its components form one rigid piece. Mirroring, scaling, deformation and detaching islands are forbidden.
- Boundaries may touch. Interiors must be disjoint. Empty space is allowed. Every point must lie inside or on the chosen container.
- There is no time limit, move limit or restriction on algorithms.

### Square

$$
\eta = \frac{\sum_{i=1}^{48} A_i}{L^2}\times 100\%
$$

Here $A_i$ is the planar area of state $i$ in the standard file. The judge takes the larger of the horizontal and vertical spans of all transformed vertices as $L$. This gives the tightest axis-aligned square for the submitted orientation. To try a tilted square, rotate the entire arrangement by the opposite angle. The judge derives the square itself, so a placement cannot claim a smaller container by clipping an island.

### Texas

$$
\eta = \frac{\sum_{i=1}^{48} A_i}{s^2 A_{\mathrm{TX}}}\times 100\%
$$

Here $s$ is the linear scale of the outer Texas outline. All 32 components of Texas scale together. The TX puzzle piece remains rigid and counts once in the numerator. The area bound is **3.368655×**. Compare entries within the same mode.

The area bound assumes a perfect tiling. Whether the geometry permits that efficiency is a separate question.

## Verify a solution

Use Python 3.12 and run these commands from the repository root.

    python -m venv .venv
    source .venv/bin/activate
    python -m pip install -r requirements.txt
    python tools/verify.py solutions/best.json
    python tools/verify.py solutions/texas.json

Replace either placement path with your exported file. A valid placement prints JSON and exits with status zero. The [judge](tools/verify.py) checks the map hash, rebuilds all 48 shapes, tests every pair for intersecting interiors and recomputes the score. There is no positive overlap allowance. The browser gives live feedback with a different geometry library. The Python judge decides close calls.

To enter a better solution, open a pull request with the JSON file, the judge output and a short account of your method. Keep every digit of the poses. Rounding a contact can turn it into an overlap.

## Build or extend

- [Read the map and solution formats](docs/standard.md) or [reproduce the search](docs/search.md).
- Run the Python tests with `python -m unittest discover -s tests`.
- The checked-in `index.html` works without a server. To rebuild it with Node.js 22, run `npm ci`, `npm run build` and `npm test`. The source lives in [web](web). Fonts, icons, math and polygon operations are bundled locally.

Map derived from the [U.S. Census Bureau's 2024 Cartographic Boundary Files](https://www.census.gov/geographies/mapping-files/2024/geo/carto-boundary-file.html). This is an independent puzzle. [Third-party notices](THIRD-PARTY.md)
