/* 键盘是开关量，这里把它变成一条合理的转向曲线；手柄等模拟量基本直通。
   轻点（约 0.1 s）只给一点修正，按住先快后稳地压到底；反向时先迅速回中，再压另一侧。
   判断方法：input.analog 为 true，或转向值不是 0 / ±1，就当模拟量。 */
import { clamp, smooth } from './vec.js';

export function shape(P, S, i, dt, top = 1, flat = 1) { // top：这一档按键最多给到几成舵（写实档没有模拟量可用，压满就滑倒）
  const K = flat > 0.5 ? P.keys : P.keysWall, s = i.steer, digital = !i.analog && (s === 0 || Math.abs(s) === 1);
  if (!digital) { S.key += (s - S.key) * (1 - Math.exp(-dt * K.analog)); S.keyT = Math.abs(s) > 0.6 ? S.keyT + dt : 0; S.keyD = Math.sign(s); }
  else if (s === 0) { S.keyD = 0; S.keyT = Math.max(0, S.keyT - 4 * dt); S.key -= clamp(S.key, -K.release * dt, K.release * dt); }
  else {
    if (s !== S.keyD) { if (S.key * s >= 0) S.key = s * Math.max(Math.abs(S.key), K.kick * top); S.keyD = s; S.keyT = S.key * s < -0.3 ? 0.12 : 0; } S.keyT += dt; // 从另一侧换过来时，身体已经在动了，起步快一点
    const goal = s * top * (K.first + (1 - K.first) * smooth(0.25, K.full, S.keyT)), back = S.key * s < 0, rate = (back ? K.cross : K.start + (K.fast - K.start) * smooth(0, 0.3, S.keyT)) * top;
    S.key += clamp(goal - S.key, -rate * dt, rate * dt);
  }
  return S.key;
}
