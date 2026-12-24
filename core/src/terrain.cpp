/* 地形：高度 = 2 m 主网格（三次 B 样条）+ 0.5 m 细节 × 遮罩 + 跳台、半管补丁 + 可选附加层；靠近地图边过渡到 12 m 远景网格。
   公式和运算顺序照 src/world/terrain.js、patch.js。 */
#include "sbcore/terrain.h"
#include <cstring>

namespace sbcore {
namespace {
constexpr int32_t NH = 3072, NM = 1536, NC = 96, FAR_N = 2048;
constexpr double HALF = 3072, CELL = 2, MCELL = 4, FAR_CELL = 12, FAR_HALF = 12288, DET_CELL = 0.5, EDGE0 = 2944, EDGE1 = 3048, PATCH_CELL = 0.25, BLK = 64;

inline int32_t clampi(int32_t v, int32_t a, int32_t b) { return v < a ? a : v > b ? b : v; }

void weights(double t, double* w, double* d) {
  const double t2 = t * t, t3 = t2 * t, s = 1 - t;
  w[0] = s * s * s / 6; w[1] = (3 * t3 - 6 * t2 + 4) / 6; w[2] = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6; w[3] = t3 / 6;
  d[0] = -s * s / 2; d[1] = (3 * t2 - 4 * t) / 2; d[2] = (-3 * t2 + 2 * t + 1) / 2; d[3] = t2 / 2;
}
void spline(const float* a, int32_t n, double fx, double fz, double inv, HeightGrad& o) {
  double wx[4], wy[4], dx[4], dy[4];
  const double qx = std::floor(fx), qz = std::floor(fz); weights(fx - qx, wx, dx); weights(fz - qz, wy, dy);
  const int32_t ix = static_cast<int32_t>(clampv(qx, -8, n + 8)), iz = static_cast<int32_t>(clampv(qz, -8, n + 8));
  double v = 0, gx = 0, gz = 0;
  for (int32_t j = 0; j < 4; j++) {
    const int32_t r = clampi(iz - 1 + j, 0, n - 1) * n; double p = 0, q = 0;
    for (int32_t i = 0; i < 4; i++) { const double c = a[r + clampi(ix - 1 + i, 0, n - 1)]; p += c * wx[i]; q += c * dx[i]; }
    v += p * wy[j]; gx += q * wy[j]; gz += p * dy[j];
  }
  o.h = v; o.gx = gx * inv; o.gz = gz * inv;
}
void detail(const float* a, double x, double z, double* D) {
  double wx[4], wy[4], dx[4], dy[4];
  const double fx = x / DET_CELL, fz = z / DET_CELL, qx = std::floor(fx), qz = std::floor(fz); weights(fx - qx, wx, dx); weights(fz - qz, wy, dy);
  const int64_t ix = static_cast<int64_t>(qx), iz = static_cast<int64_t>(qz);
  for (int32_t i = 0; i < 9; i++) D[i] = 0;
  for (int32_t j = 0; j < 4; j++) for (int32_t i = 0; i < 4; i++) {
    const size_t k = static_cast<size_t>((((iz - 1 + j) & 511) * 512 + ((ix - 1 + i) & 511)) * 4);
    const double w = wx[i] * wy[j], u = dx[i] * wy[j] / DET_CELL, t = wx[i] * dy[j] / DET_CELL;
    for (int32_t c = 0; c < 3; c++) { const double q = a[k + static_cast<size_t>(c)]; D[c] += q * w; D[c + 3] += q * u; D[c + 6] += q * t; }
  }
}
struct Cell { size_t p; double u, v; };
Cell maskCell(int32_t k, double x, double z) {
  const double fx = clampv((x + HALF) / MCELL - 0.5, 0, NM - 1.001), fz = clampv((z + HALF) / MCELL - 0.5, 0, NM - 1.001), i = std::floor(fx), j = std::floor(fz);
  return {(static_cast<size_t>(j) * NM + static_cast<size_t>(i)) * 4 + static_cast<size_t>(k & 3), fx - i, fz - j};
}
/* 遮罩的值和导数 */
HeightGrad maskGrad(const uint8_t* M, int32_t k, double x, double z) {
  const Cell c = maskCell(k, x, z); const double u = c.u, v = c.v, a = M[c.p], b = M[c.p + 4], d = M[c.p + NM * 4], e = M[c.p + NM * 4 + 4]; HeightGrad o;
  o.h = ((a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v) / 255; o.gx = ((b - a) * (1 - v) + (e - d) * v) / 255 / MCELL; o.gz = ((d - a) * (1 - u) + (e - b) * u) / 255 / MCELL; return o;
}
double smoothJs(double a, double b, double v) { const double t = mn(1, mx(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }
} // namespace

double World::fall(double x, double z, double& fx, double& fz) const {
  const double e = 10, a = height(x + e, z) - height(x - e, z), b = height(x, z + e) - height(x, z - e); double l = jhypot(a, b); if (!(l != 0)) l = 1;
  fx = -a / l; fz = -b / l; return jatan(l / (2 * e));
}
bool World::inPipe(double x, double z) const {
  const Pipe* g = pipe(); if (!g) return false; const double X = x - g->x, Z = z - g->z, s = X * g->dx + Z * g->dz, t = std::fabs(-X * g->dz + Z * g->dx); const auto& W = g->paint; const int32_t e = g->paintN - 1;
  if (s < W[0][0] || s > W[e][0]) return false; int32_t i = 0; while (i < e - 1 && s > W[i + 1][0]) i++;
  const double w = W[i][1] + (W[i + 1][1] - W[i][1]) * smoothJs(W[i][0], W[i + 1][0], s);
  return smoothJs(w + 2.5, w - 2.5, t) * smoothJs(W[0][0], W[0][0] + 8, s) * smoothJs(W[e][0], W[e][0] - 8, s) > 0.3;
}

bool Terrain::attach(const void* data, size_t bytes, const char** why) {
  const auto bad = [&](const char* m) { if (why) *why = m; return false; };
  const uint8_t* b = static_cast<const uint8_t*>(data); struct Entry { char name[8]; uint64_t off, n; };
  if (!data || bytes < 16 || reinterpret_cast<uintptr_t>(data) % 8) return bad("data is empty or not 8-byte aligned");
  if (std::memcmp(b, "SBWORLD1", 8)) return bad("bad header"); uint64_t cnt; std::memcpy(&cnt, b + 8, 8); if (cnt > 64 || 16 + cnt * sizeof(Entry) > bytes) return bad("bad table");
  const auto find = [&](const char* name, size_t want, size_t& n) -> const uint8_t* {
    char key[8] = {}; for (int32_t i = 0; i < 8 && name[i]; i++) key[i] = name[i];
    for (uint64_t i = 0; i < cnt; i++) { Entry e; std::memcpy(&e, b + 16 + i * sizeof(Entry), sizeof e); if (!std::memcmp(e.name, key, 8)) { if (e.off % 8 || e.off > bytes || e.n > bytes - e.off || (want && e.n != want)) return nullptr; n = static_cast<size_t>(e.n); return b + e.off; } }
    return nullptr;
  };
  size_t n = 0; const uint8_t* q;
  if (!(q = find("H", sizeof(float) * NH * NH, n))) return bad("H"); H_ = reinterpret_cast<const float*>(q);
  if (!(q = find("F", sizeof(float) * FAR_N * FAR_N, n))) return bad("F"); F_ = reinterpret_cast<const float*>(q);
  if (!(q = find("D", sizeof(float) * 512 * 512 * 4, n))) return bad("D"); D_ = reinterpret_cast<const float*>(q);
  if (!(M_[0] = find("M0", NM * NM * 4, n)) || !(M_[1] = find("M1", NM * NM * 4, n))) return bad("M");
  if (!(R_ = find("R", 8 * 96 * 96, n))) return bad("R");
  if (!(q = find("LAKE", 0, n))) return bad("LAKE"); lake_ = reinterpret_cast<const Lake*>(q); lakeN_ = static_cast<int32_t>(n / sizeof(Lake));
  if (!(q = find("PATCH", 0, n))) return bad("PATCH"); P_ = reinterpret_cast<const float*>(q); const size_t pn = n / sizeof(float);
  if (!(q = find("GRID", 0, n))) return bad("GRID"); grid_ = reinterpret_cast<const Grid*>(q); gridN_ = static_cast<int32_t>(n / sizeof(Grid));
  for (int32_t i = 0; i < gridN_; i++) if (grid_[i].off + grid_[i].w * grid_[i].l > static_cast<double>(pn)) return bad("GRID size");
  if (!(q = find("BOX", 4 * sizeof(double), n))) return bad("BOX"); box_ = reinterpret_cast<const double*>(q);
  if (!(q = find("KICK", 0, n))) return bad("KICK"); kick_ = reinterpret_cast<const Kicker*>(q); kickN_ = static_cast<int32_t>(n / sizeof(Kicker));
  pipe_ = (q = find("PIPE", sizeof(Pipe), n)) ? reinterpret_cast<const Pipe*>(q) : nullptr;
  if (!(q = find("CELL", sizeof(int32_t) * (NC * NC + 1), n))) return bad("CELL"); cell0_ = reinterpret_cast<const int32_t*>(q);
  if (!(q = find("COL", 0, n)) || static_cast<size_t>(cell0_[NC * NC]) * sizeof(Collider) != n) return bad("COL"); col0_ = reinterpret_cast<const Collider*>(q);
  setColliders(nullptr, nullptr); return true;
}
void Terrain::setColliders(const Collider* list, const int32_t* cell) { const bool own = list && cell; col_ = own ? list : col0_; cell_ = own ? cell : cell0_; }

void Terrain::patch(double x, double z, HeightGrad& o) const {
  if (x < box_[0] || z < box_[1] || x > box_[2] || z > box_[3]) return;
  for (int32_t g = 0; g < gridN_; g++) {
    const Grid& p = grid_[g]; const double dx = p.dx, dz = p.dz, X = x - p.x, Z = z - p.z, u = (-X * dz + Z * dx - p.t0) / PATCH_CELL, v = (X * dx + Z * dz - p.s0) / p.cs; if (u < 1 || v < 1 || u >= p.w - 2 || v >= p.l - 2) continue;
    const double i = std::floor(u), j = std::floor(v); double w4[4], a4[4], v4[4], b4[4]; weights(u - i, w4, a4); weights(v - j, v4, b4); double h = 0, gt = 0, gs = 0;
    const size_t W = static_cast<size_t>(p.w), at = static_cast<size_t>(p.off) + (static_cast<size_t>(j) - 1) * W + static_cast<size_t>(i) - 1;
    for (size_t b = 0; b < 4; b++) { const float* row = P_ + at + b * W; double q = 0, d = 0; for (size_t a = 0; a < 4; a++) { const double c = row[a]; q += c * w4[a]; d += c * a4[a]; } h += q * v4[b]; gt += d * v4[b]; gs += q * b4[b]; }
    gt /= PATCH_CELL; gs /= p.cs; o.h += h; o.gx += gs * dx - gt * dz; o.gz += gs * dz + gt * dx;
  }
}
void Terrain::sample(double x, double z, HeightGrad& o) const {
  const double e = mx(std::fabs(x), std::fabs(z)); double h = 0, gx = 0, gz = 0, w = 0, wg = 0; HeightGrad S;
  if (e > EDGE0) { const double t = clampv((e - EDGE0) / (EDGE1 - EDGE0), 0, 1); w = t * t * (3 - 2 * t); wg = 6 * t * (1 - t) / (EDGE1 - EDGE0); }
  if (w < 1) {
    double D[9]; spline(H_, NH, (x + HALF) / CELL - 0.5, (z + HALF) / CELL - 0.5, 1 / CELL, S); h = S.h; gx = S.gx; gz = S.gz; detail(D_, x, z, D);
    const HeightGrad a0 = maskGrad(M_[0], 2, x, z), a1 = maskGrad(M_[1], 6, x, z), a2 = maskGrad(M_[0], 3, x, z), a3 = maskGrad(M_[1], 4, x, z);
    for (int32_t c = 0; c < 3; c++) {
      const double m = c == 0 ? 1.6 * a0.h + 0.35 * a1.h : c == 1 ? 1.5 * a2.h : a3.h, px = c == 0 ? 1.6 * a0.gx + 0.35 * a1.gx : c == 1 ? 1.5 * a2.gx : a3.gx, pz = c == 0 ? 1.6 * a0.gz + 0.35 * a1.gz : c == 1 ? 1.5 * a2.gz : a3.gz;
      h += m * D[c]; gx += m * D[c + 3] + px * D[c]; gz += m * D[c + 6] + pz * D[c];
    }
  }
  if (w > 0) {
    spline(F_, FAR_N, (x + FAR_HALF) / FAR_CELL - 0.5, (z + FAR_HALF) / FAR_CELL - 0.5, 1 / FAR_CELL, S); const bool ox = std::fabs(x) >= std::fabs(z); const double d = S.h - h;
    gx = gx * (1 - w) + S.gx * w + (ox ? d * wg * sgn(x) : 0); gz = gz * (1 - w) + S.gz * w + (ox ? 0 : d * wg * sgn(z)); h = h * (1 - w) + S.h * w;
  }
  o.h = h; o.gx = gx; o.gz = gz; if (patchOn_) patch(x, z, o); if (layer_) layer_->add(x, z, o);
}
double Terrain::mask(int32_t k, double x, double z) const {
  const uint8_t* M = M_[k >> 2]; const Cell c = maskCell(k, x, z); const double u = c.u, v = c.v; const size_t p = c.p, q = p + NM * 4;
  return ((M[p] * (1 - u) + M[p + 4] * u) * (1 - v) + (M[q] * (1 - u) + M[q + 4] * u) * v) / 255;
}
bool Terrain::lakeAt(double x, double z) const {
  for (int32_t n = 0; n < lakeN_; n++) { const Lake& l = lake_[n]; if (x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1) {
    const size_t i = static_cast<size_t>(clampv(std::floor((x + HALF) / CELL), 0, NH - 1)), j = static_cast<size_t>(clampv(std::floor((z + HALF) / CELL), 0, NH - 1)); if (std::fabs(H_[j * NH + i] - l.level) < 0.03) return true; } }
  return false;
}
void Terrain::surface(double x, double z, Surface& o) const {
  const double g = mask(0, x, z), ice = mask(1, x, z), wind = mask(2, x, z), pow = mask(3, x, z) * 1.5, rock = mask(4, x, z), crust = mask(6, x, z); const bool lake = lakeAt(x, z);
  o.groomed = g; o.ice = ice; o.windpack = wind; o.rock = rock; o.crust = crust; o.lake = lake;
  o.kind = lake && ice > 0.35 ? SurfKind::Lake : rock > 0.55 ? SurfKind::Rock : ice > 0.5 ? SurfKind::Ice : g > 0.5 ? SurfKind::Groomed : wind > 0.45 ? SurfKind::Windpack : crust > 0.45 ? SurfKind::Crust : SurfKind::Powder;
  double hd = 0.12 + 0.12 * (1 - mn(1, pow / 0.6)); hd = lerp(hd, 0.55, crust); hd = lerp(hd, 0.62, wind); hd = lerp(hd, 0.6, g); hd = lerp(hd, 0.95, ice); hd = lerp(hd, 1, rock);
  o.depth = pow * (1 - g) * (1 - ice) * (1 - rock) + 0.025 * g; o.hardness = hd;
}
void Terrain::region(double x, double z, Region& o) const {
  const double fx = clampv((x + HALF) / 64 - 0.5, 0, 94.999), fz = clampv((z + HALF) / 64 - 0.5, 0, 94.999), i = std::floor(fx), j = std::floor(fz), u = fx - i, v = fz - j; double s = 0; int32_t b = 0; double* w = o.weight;
  const size_t p = static_cast<size_t>(j) * 96 + static_cast<size_t>(i);
  for (int32_t k = 0; k < 8; k++) { const uint8_t* R = R_ + k * 9216; w[k] = (R[p] * (1 - u) + R[p + 1] * u) * (1 - v) + (R[p + 96] * (1 - u) + R[p + 97] * u) * v; s += w[k]; }
  for (int32_t k = 0; k < 8; k++) { w[k] /= s != 0 ? s : 1; if (w[k] > w[b]) b = k; } o.id = b;
}
int32_t Terrain::colliders(double x, double z, double r, Collider* out, int32_t cap) const {
  const auto a = [](double v) { return static_cast<int32_t>(clampv(std::floor((v + HALF) / BLK), -1, NC)); }; const double m = r + 3; int32_t n = 0;
  for (int32_t j = a(z - m); j <= a(z + m); j++) for (int32_t i = a(x - m); i <= a(x + m); i++) {
    if (i < 0 || j < 0 || i >= NC || j >= NC) continue; const int32_t k = j * NC + i;
    for (int32_t q = cell_[k]; q < cell_[k + 1]; q++) { const Collider& c = col_[q]; if (jhypot(c.x - x, c.z - z) < r + c.r) { if (n >= cap) return n; out[n++] = c; } }
  }
  return n;
}
Bounds Terrain::bounds() const { return {-HALF, HALF, -HALF, HALF, HALF, HALF - 90}; }
const Kicker* Terrain::kickers(int32_t& n) const { n = kickN_; return kick_; }
} // namespace sbcore
