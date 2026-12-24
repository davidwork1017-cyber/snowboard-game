"""最小例子：读一份动作，算出某一帧右手和右掌心的位置，和答案核对。只用 Python 自带的库，UE 编辑器里的 Python 也能跑。
用法：python3 example.py            核对 example.json 里的全部答案
坐标换算对不上时，先看「网页坐标」那几行对不对，再看「UE 坐标」。"""
import gzip, json, os
HERE = os.path.dirname(os.path.abspath(__file__))
def read(name):
    p = os.path.join(HERE, name)
    with (gzip.open if p.endswith('.gz') else open)(p, 'rt', encoding='utf-8') as f: return json.load(f)

# 四元数是 [x, y, z, w]，右手系，单位米
def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return [aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx, aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz]
def qrot(q, v):
    x, y, z, w = q
    t = [2*(y*v[2] - z*v[1]), 2*(z*v[0] - x*v[2]), 2*(x*v[1] - y*v[0])]
    return [v[0] + w*t[0] + y*t[2] - z*t[1], v[1] + w*t[1] + z*t[0] - x*t[2], v[2] + w*t[2] + x*t[1] - y*t[0]]
def add(a, b): return [a[i] + b[i] for i in range(3)]
def at(track, n, i):                       # 整段不变的轨道只存了一个值
    return track if len(track) == n else track[i*n:i*n + n]

def pose(skel, var, i):
    """第 i 帧每根骨头相对根的位置和旋转。父骨总排在子骨前面，从头到尾乘一遍就行"""
    pos, rot = [], []
    for b in skel['bones']:
        t = var['bones'][b['name']]
        lp, lq = at(t['pos'], 3, i) if 'pos' in t else b['pos'], at(t['rot'], 4, i)
        p = b['parent']
        if p < 0: pos.append(lp); rot.append(lq)
        else: pos.append(add(pos[p], qrot(rot[p], lp))); rot.append(qmul(rot[p], lq))
    return pos, rot

def to_ue_pos(p): return [-p[2]*100, p[0]*100, p[1]*100]
def to_ue_quat(q): return [q[2], -q[0], -q[1], q[3]]

def solve(skel, move, key, i):
    var = move['variants'][key]; names = [b['name'] for b in skel['bones']]; pos, rot = pose(skel, var, i)
    h = names.index('handR'); hand = pos[h]; palm = add(hand, qrot(rot[h], skel['points']['palmR']))
    rp, rq = at(var['path']['pos'], 3, i), at(var['path']['rot'], 4, i)      # 根在世界里的位置和朝向
    world = add(rp, qrot(rq, hand))
    return {'handR': hand, 'handR_quat': rot[h], 'palmR': palm, 'handR_world': world, 'handR_ue_cm': to_ue_pos(hand), 'handR_quat_ue': to_ue_quat(rot[h]), 'handR_world_ue_cm': to_ue_pos(world)}

if __name__ == '__main__':
    skel, ex, bad = read('skeleton.json'), read('example.json'), 0
    for c in ex['cases']:
        got = solve(skel, read('moves/%s.json.gz' % c['move']), c['variant'], c['frame'])
        print('%s %s 第 %d 帧（s = %s）' % (c['move'], c['variant'], c['frame'], c['s']))
        for k, want in c['answer'].items():
            g = got[k]
            if len(g) == 4 and sum(a*b for a, b in zip(g, want)) < 0: g = [-x for x in g]   # q 和 -q 是同一个朝向
            e = max(abs(a - b) for a, b in zip(g, want)); tol = 0.05 if k.endswith('cm') else 0.0005; bad += e > tol
            print('  %-18s %s  差 %.6f %s' % (k, [round(x, 5) for x in g], e, '对' if e <= tol else '不对，应为 %s' % want))
    print('全部对上' if not bad else '有 %d 项对不上' % bad); raise SystemExit(1 if bad else 0)
