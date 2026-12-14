// Stochastic search over rigid clusters. Disk layouts are only candidates.
// Usage: search input.in seed generations > candidate.json
#include <algorithm>
#include <cmath>
#include <deque>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <numeric>
#include <random>
#include <string>
#include <vector>
using namespace std;
using Vec = vector<double>;
struct Disk {
    double x, y, r;
};
struct Group {
    string codes;
    double x, y, scale;
    vector<Disk> local[2], world;
    double l, b, r, t;
};
vector<Group> groups;
double force = 36;
int level = 0;

double loss(const Vec &x, Vec &grad) {
    double L = x.back() * .4;
    double value = L * force;
    fill(grad.begin(), grad.end(), 0);
    grad.back() = force * .4;
    for (int i = 0; i < (int)groups.size(); ++i) {
        Group &a = groups[i];
        double angle = x[3 * i + 2] / a.scale, c = cos(angle), s = sin(angle);
        double X = x[3 * i], Y = x[3 * i + 1];
        a.l = a.b = 1e8;
        a.r = a.t = -1e8;
        a.world.clear();
        for (auto p : a.local[level]) {
            double u = X + c * p.x - s * p.y, v = Y + s * p.x + c * p.y;
            a.world.push_back({u, v, p.r});
            a.l = min(a.l, u - p.r);
            a.r = max(a.r, u + p.r);
            a.b = min(a.b, v - p.r);
            a.t = max(a.t, v + p.r);
            double dx = max(0., abs(u) + p.r - L * .5), dy = max(0., abs(v) + p.r - L * .5);
            if (dx + dy == 0)
                continue;
            value += dx * dx + dy * dy;
            grad.back() -= .4 * (dx + dy);
            dx = copysign(2 * dx, u);
            dy = copysign(2 * dy, v);
            grad[3 * i] += dx;
            grad[3 * i + 1] += dy;
            grad[3 * i + 2] += ((u - X) * dy - (v - Y) * dx) / a.scale;
        }
        for (int j = 0; j < i; ++j) {
            auto &b = groups[j];
            if (a.l > b.r || a.r < b.l || a.b > b.t || a.t < b.b)
                continue;
            for (auto q : b.world) {
                if (q.x + q.r < a.l || q.x - q.r > a.r || q.y + q.r < a.b || q.y - q.r > a.t)
                    continue;
                for (auto p : a.world) {
                    double dx = p.x - q.x, dy = p.y - q.y, r = p.r + q.r, d2 = dx * dx + dy * dy;
                    if (d2 >= r * r)
                        continue;
                    double d = sqrt(d2 + 1.e-22), pen = r - d;
                    value += pen * pen;
                    dx *= -2 * pen / d;
                    dy *= -2 * pen / d;
                    grad[3 * i] += dx;
                    grad[3 * i + 1] += dy;
                    grad[3 * i + 2] += ((p.x - X) * dy - (p.y - Y) * dx) / a.scale;
                    grad[3 * j] -= dx;
                    grad[3 * j + 1] -= dy;
                    grad[3 * j + 2] -=
                        ((q.x - x[3 * j]) * dy - (q.y - x[3 * j + 1]) * dx) / b.scale;
                }
            }
        }
    }
    return value;
}

double dot(const Vec &a, const Vec &b) { return inner_product(a.begin(), a.end(), b.begin(), 0.); }
void add(Vec &a, double k, const Vec &b) {
    for (size_t i = 0; i < a.size(); i++)
        a[i] += k * b[i];
}
struct Step {
    Vec dx, dg;
    double rho, alpha;
};

// Limited-memory BFGS with a backtracking line search.
double relax(Vec &x, int iters) {
    Vec g(x.size()), y(x), h(g), p(g);
    double f = loss(x, g), scale = .02;
    deque<Step> steps;
    for (int it = 0; it < iters; it++) {
        p = g;
        for (auto i = steps.rbegin(); i != steps.rend(); i++) {
            i->alpha = dot(i->dx, p) * i->rho;
            add(p, -i->alpha, i->dg);
        }
        for (auto &t : p)
            t *= scale;
        for (auto &i : steps)
            add(p, i.alpha - dot(i.dg, p) * i.rho, i.dx);
        double d = dot(g, p);
        if (d < 1e-6)
            break;
        double rate = 1, fy;
        do {
            y = x;
            add(y, -rate, p);
            fy = loss(y, h);
            if (fy <= f - .0001 * rate * d)
                break;
            rate *= .5;
        } while (rate > 1e-9);
        if (fy >= f)
            break;
        Vec dx = y, dg = h;
        add(dx, -1, x);
        add(dg, -1, g);
        double z = dot(dx, dg);
        if (z > 1e-14) {
            scale = z / dot(dg, dg);
            steps.push_back({dx, dg, 1 / z, 0});
            if (steps.size() > 10)
                steps.pop_front();
        }
        x = y;
        g = h;
        f = fy;
    }
    return f / force;
}
mt19937 rng;
double randomReal(double a, double b) { return uniform_real_distribution<double>(a, b)(rng); }
int indexOther() { return 1 + rng() % (groups.size() - 1); }
void relocate(Vec &x, int i) {
    double a = randomReal(-1500, 1500), b = (rng() % 2 ? 1 : -1) * randomReal(1100, 1540);
    if (rng() % 3 == 0)
        swap(a, b);
    x[3 * i] = a;
    x[3 * i + 1] = b;
    x[3 * i + 2] = randomReal(-M_PI, M_PI) * groups[i].scale;
}
using Record = pair<double, Vec>;
vector<Record> pool;
void insertCandidate(double score, const Vec &x) {
    for (auto it = pool.begin(); it != pool.end(); it++) {
        if (abs(it->first - score) < .3) {
            if (it->first <= score)
                return;
            pool.erase(it);
            break;
        }
    }
    pool.emplace_back(score, x);
    sort(pool.begin(), pool.end());
    if (pool.size() > 32)
        pool.pop_back();
}
void report(const Vec &x) {
    cout << setprecision(16) << "{";
    for (int i = 0; i < (int)groups.size(); i++) {
        auto &g = groups[i];
        double a = x[i * 3 + 2] / g.scale, c = cos(a), s = sin(a);
        double u = x[i * 3] - g.x * c + g.y * s + x.back() * .2,
               v = x[i * 3 + 1] - g.y * c - g.x * s + x.back() * .2;
        for (size_t j = 0; j < g.codes.size(); j += 2) {
            if (i || j)
                cout << ",";
            cout << "\"" << g.codes.substr(j, 2) << "\":[" << u << "," << v << "," << a * 180 / M_PI
                 << "]";
        }
    }
    cout << "}" << endl;
}
int main(int argc, char **argv) {
    if (argc != 4)
        return 2;
    ifstream in(argv[1]);
    int n = 0;
    in >> n;
    if (n < 2)
        return 2;
    groups.resize(n);
    for (auto &g : groups) {
        in >> g.codes >> g.x >> g.y >> g.scale;
        for (auto &disks : g.local) {
            int count;
            in >> count;
            disks.resize(count);
            for (auto &p : disks) {
                in >> p.x >> p.y >> p.r;
                p.x -= g.x;
                p.y -= g.y;
            }
        }
    }
    rng.seed(stoul(argv[2]));
    int rounds = stoi(argv[3]);
    for (level = 0; level <= 1; level++) {
        force = level ? 9 : 42;
        auto old = pool;
        pool.clear();
        for (auto rec : old) {
            double f = relax(rec.second, 230);
            insertCandidate(f, rec.second);
        }
        int count = level ? rounds / 10 : rounds;
        for (int k = 0; k < count; k++) {
            Vec x(n * 3 + 1, 0.);
            if (pool.empty() || (!level && (k < 40 || rng() % 20 == 0))) {
                x[0] = randomReal(-350, 150);
                x[1] = randomReal(-200, 300);
                x[2] = randomReal(-.15, .15) * groups[0].scale;
                x.back() = 3300 / .4;
                for (int i = 1; i < n; i++)
                    relocate(x, i);
            } else {
                x = pool[int(pow(randomReal(0, 1), 2) * pool.size())].second;
                int moves = 1 + rng() % 3;
                for (int m = 0; m < moves; m++) {
                    int i = indexOther(), j = indexOther();
                    switch (rng() % 5) {
                    case 0:
                    case 1:
                        relocate(x, i);
                        break;
                    case 2:
                        swap(x[i * 3], x[j * 3]);
                        swap(x[i * 3 + 1], x[j * 3 + 1]);
                        break;
                    case 3:
                        x[i * 3 + 2] += randomReal(-3.15, 3.15) * groups[i].scale;
                        break;
                    default:
                        for (int h = 1; h < n; h++)
                            if (rng() % 2)
                                x[h * 3 + 2] += randomReal(-.45, .45) * groups[h].scale;
                    }
                }
            }
            double f = relax(x, level ? 170 : 110);
            if (pool.empty() || f < pool.back().first || pool.size() < 32)
                insertCandidate(f, x);
        }
        cerr << level << " best estimate " << pool.front().first << endl;
    }
    for (auto &rec : pool)
        report(rec.second);
}
