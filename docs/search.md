# How the reference packings were found

In Square, the geographic arrangement starts at 36.68% efficiency. Its widest span runs east to west. Moving the eastern states into the open spaces above and below the western states saves width while keeping long shared borders intact.

## Building the baseline

1. **Group neighboring states.** Five partitions in [groups.py](../tools/groups.py) keep a large western block and vary the eastern groups. A shared pose keeps the geographic boundaries of each group together. The rules allow any group to be separated later.
2. **Search quickly with disks.** Approximate each group using disks centered on an approximate medial axis and outlying boundary samples. [search.cpp](../tools/search.cpp) tries random placements, swaps, rotations and relocations. A limited-memory BFGS optimizer trades off square size against squared penetrations between disks and through walls. A second pass uses finer disks. These candidates can still overlap.
3. **Refine with polygons.** [refine.py](../tools/refine.py) builds local linear constraints from extreme hull points and near contacts. A shrinking limit on translation and rotation keeps each linear approximation local. The optimizer aims for 15 meters of clearance between separate groups. Only layouts passing the independent full-polygon judge are retained.
4. **Reconsider the groups.** Partition 4 and random seed 209 led to a 3,097.536389 km square after refinement. Moving Massachusetts, New Jersey, Vermont, Delaware and Maryland away from their original groups freed space near Texas and Michigan. Testing small rotations and fitting Maryland into the northwest corner allowed the main block to turn a little farther. The last refinement reached 3,078.374691 km.

This produced [core.json](../solutions/core.json), the baseline for the next search. The stored [seed](../solutions/seed.jsonl) captures the arrangement after the regrouping decisions and before the last refinement. With the dependencies in [requirements.txt](../requirements.txt), run the following from the repository root.

    mkdir -p work
    python tools/refine.py solutions/seed.jsonl work/replay.json
    python tools/verify.py work/replay.json
    python tools/core_bound.py

To explore other layouts, compile the C++17 solver. Each line of its output contains one candidate pose dictionary. The integer arguments below select a random seed and a search budget. This exploratory run covers the first three stages. Different compilers and numerical libraries can produce different local optima.

    mkdir -p work
    python tools/groups.py work
    c++ -O3 -std=c++17 tools/search.cpp -o work/search
    work/search work/4.in 209 16000 > work/candidates.jsonl
    python tools/refine.py work/candidates.jsonl work/candidate.json
    python tools/verify.py work/candidate.json

## A lower bound under one restriction

The following 25 states share one rigid transform in the baseline.

    AR AZ CA CO IA ID IL KS LA MN MO MS MT ND NE NM NV OK OR SD TX UT WA WI

Let the block rotate freely while preserving these relative positions. For each angle, project its convex hull onto two perpendicular axes. The square side is at least the larger projection span. Over a quarter turn, the vertices attaining the extrema change only when an axis is perpendicular to a hull edge.

Between consecutive changes, each span has the form $a\cos t+b\sin t$. Its second derivative is the negative of the span, so each positive span is concave. Divide the interval at any point where the two spans are equal. On each resulting interval the larger span is one concave function and reaches its minimum at an endpoint.

[core_bound.py](../tools/core_bound.py) evaluates the hull events and these crossings. The numerical minimum is **3,078.374691 km** at a clockwise rotation of about **0.994718°**. The entire baseline fits in a square of that side to the stated precision. This bound applies only while these 25 states retain their relative positions. For the unrestricted challenge, the area bound is **2,793.496248 km** and global optimality remains open.

## Shaking the box

The [browser solver](../web/shake.js) tries every state in a new random order on each sweep. It combines small translations and rotations with a pull toward the center. It can rotate the whole arrangement, move states sharing a pose as a group and carry neighboring pieces along when they block a move. Each state keeps its islands. A hierarchy of bounding boxes speeds up edge and containment tests.

A cycle has 22 sweeps. The initial kicks can temporarily increase the square side. They get smaller throughout the cycle. Each cycle restarts at the smallest square seen so far. Four consecutive cycles that each gain less than 0.05 km end the search. This is a practical stopping rule. A new seed or a different starting layout can improve the result.

The worker sends previews to the editor, which checks the best candidates with polygon clipping before committing a move. The Python judge independently verifies exported files. To replay the best of 36 runs from the baseline (seed 42 and seeds 50 through 84), install the Node dependencies with `npm ci` and run the following commands.

    mkdir -p work
    node tools/shake.cjs solutions/core.json 50 work/shaken.json
    python tools/verify.py work/shaken.json

Seed 50 separated part of the 25-state block. The [result](../solutions/best.json) measures **3,078.059863 km** at **82.36487833%** efficiency. This beats the restricted bound by about 315 meters because the states can now move independently. The [verification result](../solutions/score.json) covers all 1,128 pairs. Small floating-point differences between JavaScript engines can change a run.

## Fitting the states inside Texas

The outer wall is a second copy of the complete TX multipolygon. The exploratory search used groups of neighbors and disk approximations as in Square. A sampled signed distance field of the Texas mainland replaced the four straight walls for this rough search. The best candidates then went through a polygon refinement against **all 32 components** of the wall. Separating Virginia from the group with Tennessee and North Carolina allowed another small improvement.

The [stored seed](../solutions/texas-seed.json) captures the arrangement immediately before the final refinement. Its size field is a starting estimate and the seed can contain overlaps. [texas_refine.py](../tools/texas_refine.py) treats the region outside Texas as an obstacle. It uses local linear approximations for translation, rotation and uniform scaling of the container. A 25-meter separation target helps keep independently moving groups apart. The official judge accepts boundary contact.

    mkdir -p work
    python tools/texas_refine.py solutions/texas-seed.json work/replay-texas.json
    python tools/verify.py work/replay-texas.json

The [verified placement](../solutions/texas.json) uses a scale of **4.030448528×** and achieves **69.85639972%**. The area bound is **3.368655×**. The gap remains open.

The in-browser worker uses the complete outline. It tests pieces against both the current wall and a proposed smaller wall. Each accepted scale must contain every component. An edge index accelerates intersection checks, and a point from every component catches pieces entirely outside the wall. The editor rechecks candidates with polygon difference before accepting the result. The command below tries an additional run from a Texas file.

    node tools/shake.cjs solutions/texas.json 17 work/another-texas.json
    python tools/verify.py work/another-texas.json
