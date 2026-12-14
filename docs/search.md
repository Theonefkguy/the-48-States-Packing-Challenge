# How the reference packing was found

The geographic arrangement starts at 36.68% efficiency. Its widest span runs east to west. Moving the eastern states into the open spaces above and below the western states saves width while keeping long shared borders intact.

## Search

1. **Group neighboring states.** Five partitions in [groups.py](../tools/groups.py) keep a large western block and vary the eastern groups. A shared pose keeps the geographic boundaries of each group together. The rules allow any group to be separated later.
2. **Search quickly with disks.** Approximate each group using disks centered on an approximate medial axis and outlying boundary samples. [search.cpp](../tools/search.cpp) tries random placements, swaps, rotations and relocations. A limited-memory BFGS optimizer trades off square size against squared penetrations between disks and through walls. A second pass uses finer disks. These candidates can still overlap.
3. **Refine with polygons.** [refine.py](../tools/refine.py) builds local linear constraints from extreme hull points and near contacts. A shrinking limit on translation and rotation keeps each linear approximation local. The optimizer aims for 15 meters of clearance between separate groups. Only layouts passing the independent full-polygon judge are retained.
4. **Reconsider the groups.** Partition 4 and random seed 209 led to a 3,097.536389 km square after refinement. Moving Massachusetts, New Jersey, Vermont, Delaware and Maryland away from their original groups freed space near Texas and Michigan. Testing small rotations and fitting Maryland into the northwest corner allowed the main block to turn a little farther. The last refinement reached 3,078.374691 km.

The final placement is [best.json](../solutions/best.json). The stored [seed](../solutions/seed.jsonl) captures the arrangement after the regrouping decisions and before the last refinement. With the dependencies in [requirements.txt](../requirements.txt), run the following from the repository root.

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

The following 25 states share one rigid transform in this solution.

    AR AZ CA CO IA ID IL KS LA MN MO MS MT ND NE NM NV OK OR SD TX UT WA WI

Let the block rotate freely while preserving these relative positions. For each angle, project its convex hull onto two perpendicular axes. The square side is at least the larger projection span. Over a quarter turn, the vertices attaining the extrema change only when an axis is perpendicular to a hull edge.

Between consecutive changes, each span has the form $a\cos t+b\sin t$. Its second derivative is the negative of the span, so each positive span is concave. Divide the interval at any point where the two spans are equal. On each resulting interval the larger span is one concave function and reaches its minimum at an endpoint.

[core_bound.py](../tools/core_bound.py) evaluates the hull events and these crossings. The numerical minimum is **3,078.374691 km** at a clockwise rotation of about **0.994718°**. The entire reference solution fits in a square of that side to the stated precision. This bound applies only while these 25 states retain their relative positions. For the unrestricted challenge, the area bound is **2,793.496248 km** and global optimality remains open.
