/* E 这个键现在管什么。画面上同一时刻只写一处 E，按下去做的就是写的那件事：动作提示 > 邀请（缆车、教练、活动）> 成绩卡上的「再来一次」。
   画的人（hud）和按的人（index）都问这里，免得各说各的。纯逻辑，可在 Node 里测 */
/* 能不能重来：空中、摔倒、缆车上、换地方的路上都不行 */
export const canRetry = (mode, moving) => !moving && !['air', 'crash', 'getup', 'lift'].includes(mode);
/* 成绩卡上的 E 亮不亮：慢下来（2 米/秒以下）、身边没有邀请才亮；亮了以后到 2.6 才灭，速度在门槛上晃也不闪 */
export const retryKey = ({ card, offer, mode, moving, speed, was }) => !!card && !offer && canRetry(mode, moving) && speed < (was ? 2.6 : 2);
/* 三样分别是：画面上亮着的 E 动作提示、亮着的邀请、亮着的「再来一次」 */
export const eDoes = ({ prompt, offer, retry }) => (prompt ? 'trick' : offer ? 'offer' : retry ? 'retry' : '');
