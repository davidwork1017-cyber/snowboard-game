/* 独立测试：sbtest math <样本> ；sbtest terrain <world.bin> <样本>
   样本由 tools/sim/coresample.mjs 生成。逐位比较，全同才返回 0。 */
#include "sbcore/rules.h"
#include "sbcore/terrain.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
using namespace sbcore;

static std::vector<double> readAll(const char* path) {
  std::vector<double> v; FILE* f = std::fopen(path, "rb"); if (!f) { std::printf("cannot open %s\n", path); return v; }
#ifdef _MSC_VER
  _fseeki64(f, 0, SEEK_END); const long long n = _ftelli64(f); _fseeki64(f, 0, SEEK_SET);
#else
  std::fseek(f, 0, SEEK_END); const long long n = std::ftell(f); std::fseek(f, 0, SEEK_SET);
#endif
  v.resize(static_cast<size_t>((n + 7) / 8)); const size_t got = std::fread(v.data(), 1, static_cast<size_t>(n), f); std::fclose(f); if (got != static_cast<size_t>(n)) v.clear(); return v;
}
static bool same(double a, double b) { return (a != a && b != b) || std::memcmp(&a, &b, 8) == 0; }
struct Tally { const char* name; long n = 0, bad = 0; double worst = 0; void add(double got, double want) { n++; if (!same(got, want)) { bad++; const double d = std::fabs(got - want); if (d > worst || d != d) worst = d; } } };
static int report(Tally* t, int n) { long bad = 0; for (int i = 0; i < n; i++) { std::printf("  %-12s %9ld  differ %ld  worst %.3g\n", t[i].name, t[i].n, t[i].bad, t[i].worst); bad += t[i].bad; } std::printf(bad ? "FAIL\n" : "OK, all bits equal\n"); return bad ? 1 : 0; }

static int testMath(const char* path) {
  const std::vector<double> v = readAll(path); if (v.empty()) return 2;
  Tally t[14] = {{"sin"}, {"cos"}, {"tan"}, {"atan"}, {"atan2"}, {"exp"}, {"log"}, {"log10"}, {"asin"}, {"acos"}, {"hypot2"}, {"hypot3"}, {"hypot4"}, {"pow"}};
  for (size_t i = 0; i + 6 <= v.size(); i += 6) {
    const int k = static_cast<int>(v[i]); const double a = v[i + 1], b = v[i + 2], c = v[i + 3], d = v[i + 4]; double r = 0;
    switch (k) { case 0: r = jsin(a); break; case 1: r = jcos(a); break; case 2: r = jtan(a); break; case 3: r = jatan(a); break; case 4: r = jatan2(a, b); break; case 5: r = jexp(a); break; case 6: r = jlog(a); break;
      case 7: r = jlog10(a); break; case 8: r = jasin(a); break; case 9: r = jacos(a); break; case 10: r = jhypot(a, b); break; case 11: r = jhypot(a, b, c); break; case 12: r = jhypot(a, b, c, d); break; default: r = jpow(a, b); }
    t[k].add(r, v[i + 5]);
  }
  return report(t, 14);
}
static int testTerrain(const char* world, const char* path) {
  const std::vector<double> w = readAll(world), v = readAll(path); if (w.empty() || v.empty()) return 2;
  Terrain T; const char* why = ""; if (!T.attach(w.data(), w.size() * 8, &why)) { std::printf("world: %s\n", why); return 2; }
  Tally t[] = {{"height"}, {"gradX"}, {"gradZ"}, {"kind"}, {"depth"}, {"hardness"}, {"region"}, {"slope"}, {"fallX"}, {"fallZ"}, {"inPipe"}, {"colliderN"}, {"colliders"}}; std::vector<Collider> c(4096);
  for (size_t i = 0; i + 16 <= v.size(); i += 16) {
    const double* q = &v[i]; const double x = q[0], z = q[1]; HeightGrad o; T.sample(x, z, o); Surface s; T.surface(x, z, s); Region g; T.region(x, z, g); double fx, fz; T.fall(x, z, fx, fz);
    const bool in = std::fabs(x) < 3072 && std::fabs(z) < 3072; const int32_t n = in ? T.colliders(x, z, q[13], c.data(), 4096) : 0; double k = 0;
    for (int32_t j = 0; j < n; j++) { const Collider& e = c[static_cast<size_t>(j)]; k = k * 0.75 + e.x + e.z * 2 + e.r * 3 + e.top * 5 + e.h * 7 + (e.kind == ColliderKind::Tree ? 1 : 2) + (e.log ? 11 : 0); }
    const double got[] = {o.h, o.gx, o.gz, static_cast<double>(s.kind), s.depth, s.hardness, static_cast<double>(g.id), T.slope(x, z), fx, fz, T.inPipe(x, z) ? 1.0 : 0.0, static_cast<double>(n), k}, want[] = {q[2], q[3], q[4], q[5], q[6], q[7], q[8], q[9], q[10], q[11], q[12], q[14], q[15]};
    for (int j = 0; j < 13; j++) t[j].add(got[j], want[j]);
  }
  return report(t, 13);
}
int replaySchema(); int replay(const World& W); int testSelf(const World& W);
static int withWorld(const char* world, int (*fn)(const World&)) { static std::vector<double> w; w = readAll(world); static Terrain T; const char* why = ""; if (w.empty() || !T.attach(w.data(), w.size() * 8, &why)) { std::printf("world: %s\n", why); return 2; } return fn(T); }
int main(int n, char** a) {
  if (n == 2 && !std::strcmp(a[1], "schema")) return replaySchema();
  if (n == 2 && !std::strcmp(a[1], "medals")) { for (int i = 0; i < sbcore::kActivityCount; i++) { std::printf("%s", sbcore::kActivities[i].id); for (int k = 0; k <= 40; k++) std::printf(" %d", sbcore::medalCap(sbcore::kActivities[i], k)); std::printf("\n"); } return 0; }
  if (n == 3 && !std::strcmp(a[1], "replay")) return withWorld(a[2], replay);
  if (n == 3 && !std::strcmp(a[1], "self")) return withWorld(a[2], testSelf);
  if (n == 3 && !std::strcmp(a[1], "math")) return testMath(a[2]);
  if (n == 4 && !std::strcmp(a[1], "terrain")) return testTerrain(a[2], a[3]);
  std::printf("sbtest math <samples> | terrain <world.bin> <samples> | self <world.bin> | schema | replay <world.bin> < stream\n"); return 2;
}
