"""用模型和 JSON 合成带动画的 glb。只用 Python 自带的库，不需要网页版的仓库。
python3 make_glb.py moves|base|variants|poses [--mesh glb/rider_mesh_lod2.glb] [--out 文件] [--only id,id…]
  moves     48 个动作和 5 个附带动作，每个取第一个版本，动画名是动作 id
  base      45 段基础片段
  variants  全部版本，动画名是 动作__版本
  poses     全部关键姿势，每个一帧
每段动画同时带：root 的运动、75 根骨头、板和 17 节板骨、固定器、布料和板形的变形目标。"""
import array, glob, gzip, json, math, os, struct, sys
HERE = os.path.dirname(os.path.abspath(__file__)); STYLES = ['carve', 'flat', 'park']   # 板形变形目标的顺序，free 是原形
def read(name):
    with gzip.open(os.path.join(HERE, name), 'rt', encoding='utf-8') as f: return json.load(f)
def unit(q):                                # 文件里的小数截短过，写进 glb 前归一化
    o = array.array('f')
    for i in range(0, len(q), 4):
        x, y, z, w = q[i:i + 4]; n = 1 / math.sqrt(x*x + y*y + z*z + w*w); o.extend((x*n, y*n, z*n, w*n))
    return o
class Glb:
    def __init__(self, path):
        with open(path, 'rb') as f: b = f.read()
        n = struct.unpack_from('<I', b, 12)[0]; self.J = json.loads(b[20:20 + n]); self.b = [b[28 + n:28 + n + self.J['buffers'][0]['byteLength']]]; self.n = len(self.b[0]); self.J['animations'] = []; self.times = {}; self.node = {q['name']: i for i, q in enumerate(self.J['nodes'])}
    def acc(self, data, kind, lim=False):
        d = data if isinstance(data, array.array) else array.array('f', data); k = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[kind]; raw = d.tobytes(); self.J['bufferViews'].append({'buffer': 0, 'byteOffset': self.n, 'byteLength': len(raw)}); self.b.append(raw); self.n += len(raw)
        a = {'bufferView': len(self.J['bufferViews']) - 1, 'componentType': 5126, 'count': len(d) // k, 'type': kind}
        if lim: a['min'] = [min(d)]; a['max'] = [max(d)]
        self.J['accessors'].append(a); return len(self.J['accessors']) - 1
    def time(self, n):
        if n not in self.times: self.times[n] = self.acc([i / 60 for i in range(n)], 'SCALAR', True)
        return self.times[n]
    def anim(self, name, v, style, extras):  # 不变的轨道只写一个关键帧
        A = {'name': name, 'channels': [], 'samplers': [], 'extras': extras}
        def ch(node, path, d, k):
            A['samplers'].append({'input': self.time(len(d) // k), 'output': self.acc(d, 'SCALAR' if path == 'weights' else 'VEC4' if k == 4 else 'VEC3'), 'interpolation': 'LINEAR'}); A['channels'].append({'sampler': len(A['samplers']) - 1, 'target': {'node': self.node[node], 'path': path}})
        def tr(node, t):
            if 'rot' in t: ch(node, 'rotation', unit(t['rot']), 4)
            if 'pos' in t: ch(node, 'translation', t['pos'], 3)
        if v.get('path'): tr('root', v['path'])
        for b, t in v['bones'].items(): tr(b, t)
        for b in ('board', 'bindingF', 'bindingR'): tr(b, v[b])
        f = v['board']['flex']
        for s in range(17):                  # 板弯公式见 skeleton.json 的 boardDeform
            z = -.8 + .1 * s; n = max(0, -z - .42); t = max(0, z - .42); q, p = [], []
            for i in range(0, len(f), 4):
                bend, twist, nose, tail = f[i:i + 4]; rx = -math.atan(bend*z - 2*nose*n + 2*tail*t) / 2; rz = twist * z / 1.2; sx, cx, sz, cz = math.sin(rx), math.cos(rx), math.sin(rz), math.cos(rz)
                q += [sx*cz, -sx*sz, cx*sz, cx*cz]; p += [0, .5*bend*z*z + nose*n*n + tail*t*t, z]
            tr('board_%02d' % s, {'rot': q, 'pos': p})
        if v.get('cloth'): ch('mesh_cloth', 'weights', v['cloth'], 8)
        ch('mesh_board', 'weights', [float(s == style) for s in STYLES], 3); self.J['animations'].append(A)
    def write(self, path):
        self.J['buffers'] = [{'byteLength': self.n}]; j = json.dumps(self.J, ensure_ascii=False, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
        with open(path, 'wb') as f: f.write(struct.pack('<4sIIII', b'glTF', 2, 28 + len(j) + self.n, len(j), 0x4E4F534A) + j + struct.pack('<II', self.n, 0x004E4942)); f.writelines(self.b)
def files(d): return [read(d + '/' + os.path.basename(p)) for p in sorted(glob.glob(os.path.join(HERE, d, '*.json.gz')))]
def clips(what):                             # 动画名、流派、数据、附注
    if what == 'base':
        for B in files('base'): yield B['id'], B['style'], B, {'style': B['style'], 'loop': B['loop'], 'name_zh': B['what_zh']}
    elif what == 'poses':
        J = read('poses.json.gz')
        for P, w in ((J['styles'], ''), (J['switch'], 'sw_')):
            for s in P:
                for k, v in P[s].items(): yield 'pose_%s%s_%s' % (w, s, k.replace('ride_', 'v').replace('_-', '_n').replace('.', 'p')), s, v, {'style': s, 'switch': bool(w), 'speed': v.get('speed'), 'edge': v.get('edge')}
    else:
        for M in files('moves'):
            for k, v in M['variants'].items():
                if what == 'moves' and k == M['first']: yield M['id'], M['style'], v, {'style': M['style'], 'variant': k, 'name_zh': M['name']['zh'], 'stages': v['stages']}
                if what == 'variants': yield M['id'] + '__' + k.replace('.', '_'), M['style'], v, {'style': M['style'], 'move': M['id'], 'variant': k}
if __name__ == '__main__':
    a = sys.argv[1:]; opt = lambda k, d: a[a.index(k) + 1] if k in a else d
    if not a or a[0] not in ('moves', 'base', 'variants', 'poses'): sys.exit(__doc__)
    names = {'moves': 'rider_moves', 'base': 'rider_base', 'variants': 'rider_moves_variants', 'poses': 'rider_poses'}; out = opt('--out', os.path.join(HERE, 'glb', names[a[0]] + '.glb')); g = Glb(opt('--mesh', os.path.join(HERE, 'glb', 'rider_mesh_lod2.glb'))); only = opt('--only', None)
    for name, style, v, extras in clips(a[0]):
        if not only or name in only.split(','): g.anim(name, v, style, extras)
    g.write(out); print(os.path.basename(out), len(g.J['animations']), '段动画', round(os.path.getsize(out) / 1048576, 1), 'MB')
