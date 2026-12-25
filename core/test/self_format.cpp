/* 存档格式有没有偷偷变：把源码里「存档格式开始」到「存档格式结束」之间的定义去掉注释和空白，连同结构大小、动作活动线路课程的编号顺序一起算校验值，和下面记的对。
   校验值变了：版本号加一，再把打出来的新值填到 kKnown。只是换了写法、布局和含义都没变，也可以只改校验值，要在提交说明里写清楚。 */
#include "sbcore/rules.h"
#include "sbcore/school.h"
#include <cstdio>
#include <cstring>
#include <memory>
#include <string>
#include <vector>
using namespace sbcore;
namespace {
struct Known { const char* name; int32_t version; unsigned long long hash; };
const Known kKnown[4] = {{"Snapshot", 3, 0x818ce6e8815f457full}, {"Rules", 1, 0x1b928cca96054b25ull}, {"School", 1, 0x63ef018b6049df21ull}, {"Lessons", 1, 0xda90b73407bb3632ull}};
struct Sum { unsigned long long h = 14695981039346656037ull; void add(const std::string& s) { for (const char c : s) h = (h ^ static_cast<unsigned char>(c)) * 1099511628211ull; h = (h ^ 255) * 1099511628211ull; } void add(size_t n) { add(std::to_string(n)); } };
/* 取出一个文件里的第 only 段（-1 是全部），去掉注释和空白。读不到返回假 */
bool pull(Sum& sum, const std::string& file, int only = -1) {
  std::FILE* f = std::fopen(file.c_str(), "rb"); if (!f) { std::printf("     cannot read %s\n", file.c_str()); return false; } std::string s; char b[4096]; for (size_t n; (n = std::fread(b, 1, sizeof b, f)) > 0;) s.append(b, n); std::fclose(f);
  const std::string on = "/* 存档格式开始 */", off = "/* 存档格式结束 */"; int k = 0; for (size_t p = 0; (p = s.find(on, p)) != std::string::npos; k++) {
    const size_t a = p + on.size(), e = s.find(off, a); if (e == std::string::npos) return false; p = e; if (only >= 0 && k != only) continue; std::string t; for (size_t i = a; i < e; i++) { if (s[i] == '/' && s[i + 1] == '*') { i = s.find("*/", i) + 1; continue; } if (s[i] == '/' && s[i + 1] == '/') { i = s.find('\n', i); continue; } if (s[i] > ' ' || s[i] < 0) t += s[i]; } sum.add(t); }
  return only < 0 ? k > 0 : k > only;
}
} // namespace
int selfFormat(const World& W) {
  int fails = 0; const auto expect = [&](bool ok, const char* what) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what); fails += !ok; };
#ifdef SBCORE_DIR
  const std::string inc = std::string(SBCORE_DIR) + "/include/sbcore/", src = std::string(SBCORE_DIR) + "/src/"; Sum s[4]; const Rules r(W); bool read = true; const auto moves = [](Sum& q) { for (const MoveDef& m : kMoves) q.add(m.id); };
  for (const char* f : {"state.h", "types.h", "vec.h", "world.h"}) read = pull(s[0], inc + f) && read; s[0].add(sizeof(Snapshot)); moves(s[0]);
  read = pull(s[1], inc + "rules.h") && pull(s[1], src + "rules.cpp") && read; s[1].add(r.stateSize()); moves(s[1]); for (int32_t i = 0; i < kActivityCount; i++) s[1].add(kActivities[i].id); for (int32_t i = 0; i < kLineCount; i++) s[1].add(kLines[i].id);
  read = pull(s[2], inc + "school.h", 0) && pull(s[3], inc + "school.h", 1) && read; s[2].add(sizeof(SchoolState)); for (const CourseDef& c : kCourses) { s[2].add(c.id); s[2].add(static_cast<size_t>(c.n)); } s[3].add(sizeof(LessonsState)); for (const char* k : kLessonKey) s[3].add(k);
  expect(read, "format sources can be read"); const int32_t now[4] = {kSnapshotVersion, kRulesVersion, kSchoolVersion, kLessonsVersion}; bool same = true;
  for (int i = 0; i < 4 && read; i++) if (s[i].h != kKnown[i].hash || now[i] != kKnown[i].version) { same = false; std::printf("     %s: format is 0x%llxull at version %d, recorded 0x%llxull at version %d. %s\n", kKnown[i].name, s[i].h, now[i], kKnown[i].hash, kKnown[i].version, now[i] == kKnown[i].version ? "The format changed: raise the version, then record it here" : "Record the new value here"); }
  expect(same, "saved formats match the recorded versions");
#else
  std::printf("skip saved formats: SBCORE_DIR is not set\n");
#endif
  { std::unique_ptr<Snapshot> a(new Snapshot), b(new Snapshot), c(new Snapshot); Sim s(W); s.reset(0, 0, 4.0); s.start(4); Input in; for (int i = 0; i < 480; i++) s.step(in); s.save(*a); for (int i = 0; i < 240; i++) s.step(in); s.save(*b); bool ok = true; for (const int32_t v : {kSnapshotVersion + 1, kSnapshotVersion - 1, 0}) { a->version = v; ok = ok && !s.load(*a); s.save(*c); ok = ok && c->S.tick == b->S.tick && c->S.p.x == b->S.p.x && c->S.p.z == b->S.p.z; } a->version = kSnapshotVersion; ok = ok && s.load(*a) && s.state().tick == 480; expect(ok, "a snapshot of another version is refused and nothing changes"); }
  { Rules q(W); q.setBest(3, true, 50, 0, 2); std::vector<unsigned char> m(q.stateSize()), k(q.stateSize()); q.save(m.data()); q.setBest(3, true, 40, 0, 1); double t = 0, sc = 0, mi = 0; int32_t v = kRulesVersion + 1; k = m; std::memcpy(k.data(), &v, 4); bool ok = !q.load(k.data(), k.size()) && !q.load(m.data(), m.size() - 1) && !q.load(nullptr, m.size()) && q.best(3, t, sc, mi) && t == 40 && mi == 1; ok = ok && q.load(m.data(), m.size()) && q.best(3, t, sc, mi) && t == 50 && !q.best(4, t, sc, mi); expect(ok, "rules data of another version or size is refused and nothing changes"); }
  { School a, b; a.start(Course::Carve, 1); SchoolState s; a.save(s); s.version++; const bool no = !b.load(s) && !b.on(); s.version--; const bool yes = b.load(s) && b.state().i == 1; Lessons x, y; x.mark(Lesson::Map, true); LessonsState l; x.save(l); l.version++; const bool n2 = !y.load(l) && !y.done(Lesson::Map); l.version--; expect(no && yes && n2 && y.load(l) && y.done(Lesson::Map), "school and lesson data of another version is refused"); }
  return fails;
}
