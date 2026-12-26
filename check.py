"""核对 C++ 核心：python check.py <sbtest 的路径>
解开 samples/ 和 data/world.bin.xz，挨个跑，全部逐位一致才算过。只用 Python 自带的库。"""
import hashlib, lzma, os, shutil, subprocess, sys, time

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'out')


def unpack(src):
    """按压缩包的 sha256 认新旧：换了样本就重新解，免得拿旧样本核对出假的全过。"""
    src = os.path.join(ROOT, src)
    dst = os.path.join(OUT, os.path.basename(src)[:-3])
    h = hashlib.sha256()
    with open(src, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    try:
        with open(dst + '.sha256') as f:
            old = f.read()
    except OSError:
        old = ''
    if old != h.hexdigest() or not os.path.exists(dst):
        with lzma.open(src) as a, open(dst + '.part', 'wb') as b:
            shutil.copyfileobj(a, b, 1 << 20)
        os.replace(dst + '.part', dst)
        with open(dst + '.sha256', 'w') as f:
            f.write(h.hexdigest())
    return dst


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    exe = os.path.abspath(sys.argv[1])
    os.makedirs(OUT, exist_ok=True)
    world = unpack('data/world.bin.xz')
    jobs = [('self', [exe, 'self', world], None),
            ('math', [exe, 'math', unpack('samples/math.bin.xz')], None),
            ('terrain', [exe, 'terrain', world, unpack('samples/terrain.bin.xz')], None)]
    jobs += [(k, [exe, 'replay', world], unpack('samples/%s.bin.xz' % k)) for k in ('ride', 'moves', 'combo', 'pilot', 'rules', 'school')]
    bad = []
    for name, cmd, feed in jobs:
        t = time.time()
        f = open(feed, 'rb') if feed else subprocess.DEVNULL
        r = subprocess.run(cmd, stdin=f, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if feed:
            f.close()
        text = r.stdout.decode('utf-8', 'replace').strip()
        print('==== %s: %s, %.1f s' % (name, 'OK' if r.returncode == 0 else 'FAILED (%d)' % r.returncode, time.time() - t))
        print(text)
        if r.returncode:
            bad.append(name)
    print('ALL OK' if not bad else 'FAILED: ' + ', '.join(bad))
    sys.exit(1 if bad else 0)


main()
