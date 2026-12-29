/* 由 tools/sim/rulegen.mjs 生成，不要手改。 */
#include "sbcore/school.h"

namespace sbcore {
namespace {
const CourseStep kBasic[] = {
  {SchoolText::B1, false, false, {-1954.3034172955013, 220.25150189973232, 1.28977558607032, 4.0}, 170.0, 5, 0.0, false, false, false},
  {SchoolText::B2, false, false, {-1895.6181871618787, 200.3079198996318, 1.210847800767489, 7.0}, 150.0, 5, 0.0, false, false, false},
  {SchoolText::B3, false, false, {-1849.6088800910347, 180.754550370686, 1.1474855710911829, 7.0}, 150.0, 5, 0.0, false, false, false},
  {SchoolText::B4, true, true, {-1804.9393794939851, 158.30853222974207, 1.0802493779679836, 7.0}, 140.0, 5, 0.0, false, false, false},
  {SchoolText::B5, true, false, {-1718.4324851786926, 104.37947104320564, 0.9470946105679942, 9.5}, 185.0, 3, 0.0, false, false, true},
  {SchoolText::B6, false, false, {-1591.5569892251283, -5.362272112909632, 0.7641247773733771, 3.0}, 220.0, 1, 22.0, true, false, false},
};
const CourseStep kPark[] = {
  {SchoolText::P1, false, true, {-1502.26050311477, -113.04847035285412, 0.6354529928240105, 9.5}, 120.0, 5, 0.0, false, false, true},
  {SchoolText::P2, true, false, {-1502.26050311477, -113.04847035285412, 0.6354529928240105, 9.5}, 120.0, 5, 0.0, false, true, true},
  {SchoolText::P3, true, false, {-1405.735289662954, -252.97317470131256, 0.6017758372281713, 9.5}, 185.0, 5, 0.0, false, false, true},
};
const CourseStep kCarve[] = {
  {SchoolText::C1, false, false, {-1913.6053588839377, -40.498568364269644, 0.5166951387622774, 6.0}, 220.0, 5, 0.0, false, false, false},
  {SchoolText::C2, true, false, {-1868.6540053150254, -116.13991746125579, 0.5606869949828135, 9.0}, 300.0, 5, 0.0, false, false, false},
  {SchoolText::C3, false, true, {-1829.5925000361442, -174.21405167303752, 0.6156198894291053, 9.0}, 320.0, 5, 0.0, false, false, false},
};
const CourseStep kFlat[] = {
  {SchoolText::F1, true, false, {-1775.5514657631084, -592.4427368189858, 1.4402302319952747, 5.0}, 170.0, 5, 0.0, false, false, false},
  {SchoolText::F2, false, true, {-1727.9733219179602, -598.7896312439248, 1.4303136984044993, 5.5}, 170.0, 5, 0.0, false, false, false},
  {SchoolText::F3, true, true, {-1698.3268481139432, -603.3794992947162, 1.41056564251683, 5.5}, 200.0, 5, 0.0, false, false, false},
};
} // namespace

const CourseDef kCourses[kCourseCount] = {
  {"basic", -1, 6, kBasic},
  {"park", 3, 3, kPark},
  {"carve", 1, 3, kCarve},
  {"flat", 2, 3, kFlat},
};
const CoachDef kCoaches[kCoachCount] = {
  {"coach-park", Course::Park, -1535.481404195595, -57.643898400405014, 0.6794138054078447},
  {"coach-carve", Course::Carve, -1914.4094380230083, -22.67718496929384, 0.5032744312547213},
  {"coach-flat", Course::Flat, -1790.4512335857087, -583.0218162465029, 1.4402302319952747},
};
} // namespace sbcore
