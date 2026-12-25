"""Silk market geometry in metres, in three.js coordinates (Y up, +Z towards the street)."""

from functools import lru_cache
from itertools import product
from math import atan2, cos, pi, sin, sqrt, tau
from random import Random

from jade_stall import tile
import bpy
from mathutils import Matrix, Vector as V

X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))
TOP = .93
LAMP = (.98, 1.90, .61)
WOOD, BRASS, MAT, GLAZE, SILK, PAPER = "walnut", "brass", "fibre", "glaze", "canopy", "lamp"
INK, NUT, AMBER, GOLD = 0x482627, 0x764133, 0xA96541, 0xEFB963
JADE, DEEP, IVORY, RED = 0x87C5AD, 0x205555, 0xFFEAC0, 0xC53628


@lru_cache(None)
def rgb(hex_color):
    return V(tuple(((c / 255 + .055) / 1.055) ** 2.4 if c > 10 else c / 3294.6
                   for c in ((hex_color >> shift) & 255 for shift in (16, 8, 0))))


def paint(c):
    return rgb(c) if isinstance(c, int) else c


def mix(a, b, t):
    return paint(a).lerp(paint(b), t)


def rounded(profile, base):
    """Catmull-Rom shoulders, retaining each lip, foot and glaze stop."""
    def tint(row):
        t = row[2] if len(row)>2 else base
        return paint(base)*t if isinstance(t,float) else paint(t)
    result = []
    for i in range(len(profile)-1):
        a,b,c,d = (profile[min(len(profile)-1,max(0,j))] for j in range(i-1,i+3))
        result.append(b)
        vals = [max(min(b[j],c[j]),min(max(b[j],c[j]),(9*b[j]+9*c[j]-a[j]-d[j])/16)) for j in (0,1)]
        result.append((*vals, mix(tint(b),tint(c),.5)))
    return [*result,profile[-1]]


class Part:
    """One mesh at the common floor origin. One primitive per material on export."""

    def __init__(self, name, lod):
        self.name, self.low = name, bool(lod)
        self.printed = None
        self.verts, self.colors, self.faces, self.uvs = [], [], [], []
        self.slots, self.ids, self.smooth = [], [], []

    def n(self, near, far):
        return far if self.low else near

    def point(self, p, color):
        x, y, z = p
        self.verts.append((x, -z, y))
        self.colors.extend((*paint(color), 1.0))
        return len(self.verts) - 1

    def face(self, ids, mat, uv=None, smooth=True):
        if mat not in self.slots:
            self.slots.append(mat)
        self.ids.append(self.slots.index(mat))
        self.smooth.append(smooth)
        self.faces.append(ids)
        for u, v in uv or ((0, 0), (1, 0), (1, 1), (0, 1))[:len(ids)]:
            if mat == MAT:
                x, y, w, h = tile(self.printed or "plain")
                u,v = x + (u if self.printed else .5)*w, y + (v if self.printed else .5)*h
            self.uvs.extend((u, v))

    def mesh(self, materials):
        data = bpy.data.meshes.new("SM_silk_" + self.name)
        data.from_pydata(self.verts, [], self.faces)
        for key in self.slots:
            data.materials.append(materials[key])
        data.polygons.foreach_set("material_index", self.ids)
        data.polygons.foreach_set("use_smooth", self.smooth)
        data.uv_layers.new(name="UVMap").uv.foreach_set("vector", self.uvs)
        color = data.color_attributes.new(name="TintAO", type="BYTE_COLOR", domain="POINT")
        color.data.foreach_set("color", self.colors)
        data.color_attributes.active_color = color
        data.update()
        assert not data.validate(), self.name
        obj = bpy.data.objects.new(self.name, data)
        bpy.context.collection.objects.link(obj)
        obj.select_set(True)
        return obj

    def grid(self, nu, nv, sample, mat=MAT, *, wrap=False, tile=(1, 1), flip=False):
        """(u,v) -> (position, linear colour). Wrap vertex indices but split UVs at U=1."""
        prev = None
        for j in range(nv + 1):
            row = [self.point(*sample(i / nu, j / nv)) for i in range(nu + 1 - wrap)]
            if wrap:
                row.append(row[0])
            if j:
                for i in range(nu):
                    ids = (prev[i], prev[i+1], row[i+1], row[i])
                    uv = [(x * tile[0] / nu, y * tile[1] / nv)
                          for x, y in [(i, j-1), (i+1, j-1), (i+1, j), (i, j)]]
                    self.face(ids[::-1] if flip else ids, mat, uv[::-1] if flip else uv)
            prev = row

    def print_grid(self, name, *args, **kwargs):
        self.printed = name
        self.grid(*args, **kwargs)
        self.printed = None

    def box(self, p, size, c=NUT, mat=WOOD, bevel=0, rot=None):
        # Split each corner along the three face normals: six planes, twelve chamfers,
        # eight mitres. Project the grain along the longest axis of each board face.
        p, half = V(p), V(size) * .5
        rot = rot if rot is not None else Matrix.Identity(3)
        b = 0 if self.low else min(bevel, min(half) * .75)
        vertices = {}
        for sign in product((-1, 1), repeat=3):
            for axis in range(3 if b else 1):
                q = V([s * (h - (b if i != axis else 0)) for i, (s, h) in enumerate(zip(sign, half))])
                pos = p + rot @ q
                shade = (.8 + .2 * (pos.y / .14)) if pos.y < .14 else 1
                vertices[sign, axis] = self.point(pos, paint(c) * shade), q

        def polygon(keys, normal):
            idx, q = zip(*(vertices[s, a if b else 0] for s, a in keys))
            if (q[1] - q[0]).cross(q[2] - q[0]).dot(normal) < 0:
                idx, q = idx[::-1], q[::-1]
            axes = sorted(range(3), key=lambda i: (abs(normal[i]), -size[i]))
            u, v = axes[:2]
            self.face(idx, mat, [(r[u] + p.z, r[v] * 2.5 + p.y + p.x) for r in q], False)

        for a in range(3):
            d, e = (a+1) % 3, (a+2) % 3
            for s in [-1, 1]:
                f = []
                for i, j in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
                    t = [s] * 3
                    t[d], t[e] = i, j
                    f.append((tuple(t), a))
                polygon(f, V([s if i == a else 0 for i in range(3)]))
            if b:
                for i, j in product((-1, 1), repeat=2):
                    t = [0] * 3
                    t[d], t[e] = i, j
                    lo, hi = list(t), list(t)
                    lo[a], hi[a] = -1, 1
                    polygon([(tuple(k), ax) for k, ax in ((lo, d), (lo, e), (hi, e), (hi, d))], V(t))
        if b:
            for s in product((-1, 1), repeat=3):
                polygon([(s, a) for a in range(3)], V(s))

    def lathe(self, p, profile, c, mat=MAT, n=None, *, caps=True, axis=Y, warp=None, print_name=None):
        """Profile rows are (height, radius, optional colour or light multiplier)."""
        n = n or self.n(28, 10)
        if not self.low and mat == GLAZE and len(profile) > 3 and n >= 16:
            n = max(36, n)
            profile = rounded(profile, c)
        p, rows = V(p), len(profile) - 1
        basis = Y.rotation_difference(axis)

        def sample(u, v):
            h, r, *tint = profile[round(v * rows)]
            col = tint[0] if tint else c
            col = paint(c) * col if isinstance(col, float) else paint(col)
            a = u * tau
            if warp:
                h, r, col = warp(a, h, r, col)
            return p + basis @ V((cos(a)*r, h, -sin(a)*r)), col

        base = len(self.verts)
        self.print_grid(print_name, n, rows, sample, mat, wrap=True)
        if caps:
            uv = [(.5 + .5*cos(tau*i/n), .5 + .5*sin(tau*i/n)) for i in range(n)]
            self.face(tuple(reversed(range(base, base+n))), mat, uv[::-1], False)
            self.face(tuple(range(base+n*rows, base+n*(rows+1))), mat, uv, False)

    def pipe(self, path, radius, c, mat=MAT, n=None, *, loop=False):
        path = list(map(V, path))
        n = n or self.n(6, 4)
        # Parallel-transport the section so curved spouts and loops never flip.
        frames = []
        for i, q in enumerate(path):
            a = path[i-1] if loop or i else q
            b = path[(i+1) % len(path)] if loop or i < len(path)-1 else q
            tangent = (b-a).normalized()
            if i == 0:
                side = tangent.orthogonal().normalized()
            else:
                side = (side - tangent * side.dot(tangent)).normalized()
            r = radius[i] if isinstance(radius, (tuple, list)) else radius
            frames.append((side*r, tangent.cross(side)*r))

        def sample(u, v):
            i = round(v * n) % n
            j = round(u * (len(path) - 1 + loop)) % len(path)
            ex, ey = frames[j]
            return path[j] + ex*cos(tau*i/n) + ey*sin(tau*i/n), c

        self.grid(n, len(path)-1+loop, lambda u, v: sample(v, u), mat, wrap=True)

    def ring(self, p, r, thickness, c=GOLD, mat=BRASS, n=None, axis=Y):
        n = n or self.n(20, 10)
        p, q = V(p), Y.rotation_difference(axis)
        pts = [p + q @ V((r*cos(i*tau/n), 0, r*sin(i*tau/n))) for i in range(n)]
        self.pipe(pts, thickness, c, mat, self.n(5, 3), loop=True)


def fret(g, x):
    """Pierced lattice doors: cloud corners, floating lozenges and a lotus escutcheon."""
    y = .474
    g.box((x, y, .638), (.754, .61, .028), 0x522F26, bevel=.006)
    g.print_grid("lotus",1,1,lambda u,v: (V((x+(u-.5)*.675,y+(v-.5)*.467,.654)),0xDBA56E))
    for s in [-1, 1]:
        g.box((x+s*.349, y, .694), (.041, .6, .054), NUT, bevel=.006)
        g.box((x, y+s*.274, .694), (.675, .047, .054), AMBER, bevel=.006)
        g.box((x, y+s*.243, .703), (.662, .01, .016), GOLD, BRASS)
        if not g.low:
            for t in [-1, 1]:
                pts = [(x+s*i, y+t*j, .691) for i, j in
                       [(.332,.12), (.25,.12), (.25,.18), (.296,.18), (.296,.152)]]
                g.pipe(pts, .014, AMBER, WOOD, 5)
                g.box((x+s*.18, y+t*.197, .685), (.024,.095,.038), NUT)
                g.box((x+s*.25, y+t*.224, .689), (.146,.022,.04), NUT)
                g.box((x+s*.329, y+t*.243, .722), (.04,.04,.008), GOLD, BRASS,
                      rot=Matrix.Rotation(pi/4, 3, Z))
    for r, z, w, c in [(.314, .689, .025, AMBER), (.225, .696, .012, GOLD)]:
        if g.low and r < .3:
            continue
        for s, t in product((-1, 1), repeat=2):
            h = r * .8
            g.box((x+s*r/2, y+t*h/2, z), (sqrt(h*h+r*r)+.014,w,w*1.36), c,
                  WOOD if c == AMBER else BRASS, rot=Matrix.Rotation(-s*t*atan2(h,r), 3, Z))
    g.box((x, y, .682), (.657,.022,.032), NUT)
    g.box((x, y, .683), (.022,.484,.032), NUT)
    center = V((x, y, .704))
    g.lathe(center, [(-.015,.075),(.01,.075),(.02,.06)], GOLD, BRASS, g.n(64,8), axis=Z,
            warp=lambda a,h,r,c: (h, r*(1+.17*cos(8*a)), c))
    g.lathe(center, [(.019,.045),(.03,.034),(.037,.017)], DEEP, GLAZE, g.n(30,6), axis=Z)
    if not g.low:
        g.ring(center+Z*.027-Y*.056, .045, .007, axis=Z, n=36)


def joinery(g):
    for s in [-1, 1]:
        x = 1.241*s
        for z, top in [(.61, 2.40), (-.65, 2.57)]:
            g.box((x, top/2, z), (.092,top,.092), NUT, bevel=.011)
            g.box((x, .079, z), (.126,.158,.126), INK, bevel=.009)
            g.box((x, .166, z), (.116,.025,.116), GOLD, BRASS, .004)
            for h in ([1.016, top-.205, top-.086] if not g.low else [top-.12]):
                g.box((x,h,z), (.113,.024,.113), 0xCD8D47, BRASS, .004)
            g.box((x,top-.043,z), (.176,.09,.155), AMBER, bevel=.009)
            if not g.low:
                g.box((x, top-.136, z), (.132,.096,.127), INK, bevel=.01)
                g.pipe([(x,top-.36,z), (x,top-.234,z*.75), (x,top-.11,z*.42)],
                       [.036,.03,.04], AMBER, WOOD, 8)
                g.box((x,1.47,z+.046), (.026,.235,.008), AMBER, bevel=.003)
        # Pleated canopy sits on a cambered bent-wood rafter.
        g.pipe([(x,2.365,.66), (x,2.495,.26), (x,2.674,-.333), (x,2.57,-.68)],
               .035, NUT, WOOD, g.n(8,4))
        g.box((s*1.108,.444,.418), (.076,.804,.492), INK, bevel=.012)
        for z in [.191,.677]:
            g.box((s*1.112,.425,z), (.096,.85,.095), NUT, bevel=.009)
            g.box((s*1.112,.044,z), (.102,.088,.101), 0x684138, bevel=.004)
    for h, z in [(2.333,.61), (2.559,-.65), (2.591,-.324)]:
        g.box((0,h,z), (2.686,.074,.075), INK, bevel=.008)
    g.box((0,.459,.174), (2.199,.726,.05), 0x5E322A, bevel=.006)
    for h in [.128, .806]:
        g.box((0,h,.691), (2.27,.077,.077), INK, bevel=.009)
        g.box((0,h,.73), (2.261,.013,.013), 0xD79C50, BRASS)
    for x in [-.38, .38]:
        g.box((x,.472,.69), (.056,.627,.087), NUT, bevel=.005)
    for x in [-.755, 0, .755]:
        fret(g, x)
    g.box((0,.845,.44), (2.294,.046,.596), INK, bevel=.008)
    g.box((0,.897,.44), (2.365,.066,.651), 0xA15B3D, bevel=.012)
    g.box((0,.876,.766), (2.325,.01,.009), GOLD, BRASS, .002)
    if not g.low:
        # Long-collared cloud brackets with pierced returns beneath both eaves.
        for s in (-1,1):
            for z, top in [(.61,2.33),(-.65,2.555)]:
                p = V((1.241*s,top,z))
                for i in (1,-1):
                    curve = []
                    for j in range(27):
                        t = j/26
                        a = t*1.58*pi-.5*pi
                        r = .11-.082*t
                        curve.append(p + V((-s*(.176+r*cos(a)), -.104+r*sin(a),i*.024)))
                    g.pipe([p-X*.012*s-Y*.31+Z*(i*.024),*curve],.015,AMBER,WOOD,7)
                    g.pipe([v+Z*.011 for v in curve],.004,GOLD,BRASS,5)
                g.pipe([p-X*.028*s-Y*.291,p-X*.158*s-Y*.162,p-X*.312*s-Y*.025],.025,NUT,WOOD,10)
                for h in (-.265,-.351):
                    g.box(p+Y*h,(.116,.012,.112),GOLD,BRASS,.003)
            for h in (.204,.237,.981,1.041):
                g.box((s*1.241,h,.61),(.106,.009,.106),0xD5964A,BRASS,.003)
        for s in (-1,1):
            g.box((s*1.154,.889,.44),(.058,.076,.65),0xBD7734,BRASS,.009)
            for j in range(8):
                g.lathe((s*1.153,.927,.16+.08*j),[(0,.008),(.003,.008),(.006,.004)],GOLD,BRASS,10)
        # Brass beads tucked into the raised mortise rail.
        for i in range(-14,15):
            g.lathe((i*.076,.802,.733),[(0,.008),(.008,.01),(.013,.006)],GOLD,BRASS,10,axis=Z)


def fringe(g, x, y, z, k=1, red=RED):
    p = V((x,y,z))
    g.pipe([p,p-Y*.091*k],.004*k,0xD79C39,MAT,5)
    if g.low:
        g.lathe(p,[(-.208*k,.024*k),(-.09*k,.012*k),(-.064*k,.01*k)],red,MAT,5)
        return
    g.lathe(p,[(h*k,r*k) for h,r in [(-.073,.007),(-.066,.015),(-.049,.019),(-.035,.015),(-.03,.007)]],
            JADE,GLAZE,12)
    g.lathe(p,[(h*k,r*k) for h,r in [(-.101,.018),(-.094,.02),(-.088,.014),(-.076,.009),(-.071,.015),(-.067,.014)]],
            GOLD,BRASS,16)
    g.lathe(p,[(-.203*k,.016*k,.55),(-.164*k,.015*k),(-.094*k,.011*k)],red,MAT,13)
    for i in range(14):
        a = tau*i/14
        d = X*cos(a)+Z*sin(a)
        strand = [p + k*(d*(.011+.011*t*t)+X*.009*t*t - Y*(.096+(.112+.007*cos(11*a))*t))
                  for t in (0,.35,.77,1)]
        g.pipe(strand,[k*s for s in (.003,.0045,.004,.0017)],paint(red)*(.64+.35*sin(5*a)**2),MAT,4)


def lantern(g):
    p = V(LAMP)
    g.pipe([p + Y*.18, p + Y*.435], .009, INK, MAT)
    for s in (-1,1):
        g.lathe(p+Y*(s*.182), [(-.019,.061),(-.012,.081),(.013,.081),(.019,.061)],
                INK, WOOD, g.n(20,10))
        g.lathe(p+Y*(s*.182), [(-.005,.082), (.005,.082)], GOLD, BRASS, g.n(20,10), caps=False)
    steps, ribs = g.n(28,6), g.n(12,6)
    rings = []
    for j in range(steps+1):
        a = 1.245*(2*j/steps-1)
        h, r = .182*sin(a), .048+.109*cos(a)+.0014*cos(j*pi)
        rings.append((h,r,mix(0xFFE9AC,0xFF733B,abs(sin(a))**1.5)))
        if not g.low and j in [4, 5, 23, 24]:
            g.lathe(p, [(h-.002,r+.003),(h+.002,r+.003)], 0xC67033, BRASS, 30, caps=False)
    g.lathe(p, rings, IVORY, PAPER, 3*ribs, caps=False)
    for i in range(ribs):
        d = V((cos(i*tau/ribs),0,sin(i*tau/ribs)))
        g.pipe([p+Y*h+d*r for h,r,_ in rings], .003, 0x8B4120, WOOD, g.n(4,3))
    if not g.low:
        for sign in (-1,1):
            g.ring(p+Y*.166*sign,.09,.007,n=40)
            g.ring(p+Y*.195*sign,.077,.004,n=40)
        def mark(u,v):
            a = (u-.5)*.99
            h = (v-.5)*.15
            radius = .051+.109*sqrt(1-(h/.182)**2)
            return p+V((radius*sin(a),h,radius*cos(a))),IVORY
        g.print_grid("lantern",14,9,mark)
    fringe(g, *p-Y*.19, k=1.16)


def awning(g):
    """Woven damask under tension: gathered folds at rafters and seven lotus scallops."""
    cols, rows = g.n(154,35), g.n(22,5)

    def roof(u,v):
        z = .743 - 1.533*v
        # Broken pitch with an upturned corner, a ridge and a slight sag between ties.
        h = 2.411 + min(.405*v, .305-.36*(v-.75)) - .046*sin(1.32*pi*v)**2
        h += .057*(2*u-1)**6 - .042*sin(pi*u)**2 * (.5+.5*sin(pi*v))
        fold = sin(tau*(10*u+.2*sin(pi*v))) + .55*sin(tau*(17*u-.12*v))
        h += .014*fold*(1-.52*sin(pi*v))
        return V(((u-.5)*2.74,h,z)), rgb(0xFAFAFA)*(.94+.042*fold)

    def drop(u,v):
        p, c = roof(u,0)
        fold = .78*sin(tau*14*u+.45*v) + .38*cos(tau*21*u-1.25*v)
        p.y -= v*(.178+.104*sin(pi*7*u)**2+.034*sin(pi*u)**2)
        p.z += v*(.02+.013*fold)
        return p, c*(.79+.18*v+.09*fold)

    g.grid(cols,rows,roof,SILK,tile=(5,3))
    g.grid(cols,g.n(10,2),drop,SILK,tile=(7,.7),flip=True)
    for v, r, color in [(1,.010,GOLD),(.845,.004,IVORY),(0,.009,0xD09146)]:
        if g.low and v == .845:
            continue
        path = [drop(i/cols,v)[0] + Z*.003 for i in range(cols+1)]
        g.pipe(path,r,color,MAT, g.n(5,3))
    # Sew a continuous botanical border onto the *same* folded surface.
    def trim(u,v):
        p,c = drop(u,.824-.615*v)
        return p+Z*.0038,c
    for j in range(7):
        g.print_grid("lotus", g.n(22,5), g.n(7,2), lambda u,v:trim((j+u)/7,v))
    for side in (0,1):
        def skirt(u,v):
            p,c = roof(side,u)
            p.x += (.5-side)*.032*v
            p.y -= (.12+.06*sin(4*pi*u)**2)*v
            return p,c*(1-.17*v)
        g.grid(rows*2,2,skirt,SILK,tile=(3,.36),flip=bool(side))
        g.pipe([skirt(i/(rows*2),1)[0] for i in range(rows*2+1)], .009, GOLD, MAT, g.n(5,3))
    for i in range(7):
        u = (i+.5)/7
        if i in [1,2,3,4,5]:
            fringe(g,*drop(u,1)[0], k=(.78,.62,.93,.62,.78)[i-1], red=0xBA3028)


def frame(g):
    joinery(g)
    start = len(g.verts)
    awning(g)
    # Fit the cloth including piping, leaving the timber, countertop and light untouched.
    cloth = g.verts[start:]
    xs, ys, _ = zip(*cloth)
    cx, cy = (min(xs)+max(xs))/2, (min(ys)+max(ys))/2
    sx, sy = 2.74/(max(xs)-min(xs)), 1.58/(max(ys)-min(ys))
    g.verts[start:] = [((x-cx)*sx, (y-cy)*sy, z) for x,y,z in cloth]
    lantern(g)


def signboard(g):
    """Double cord, scalloped lintel, inset Kai calligraphy and silk pendant."""
    p = V((-.976,1.855,.61))
    for s in [-1,1]:
        g.pipe([p+X*(s*.087)+Y*.217,p+X*(s*.096)+Y*.506],.005,0xBC7833,MAT,6)
    g.box(p,(.282,.449,.05),0x652F20,WOOD,.016)
    def inset(u,v):
        return p+V(((u-.5)*.263,(v-.5)*.41,.027)),0xFFFFFF
    g.print_grid(g.name,g.n(9,4),g.n(14,5),inset)
    for s in [-1,1]:
        g.box(p+X*(s*.132)+Z*.028,(.009,.418,.012),GOLD,BRASS,.003)
        g.box(p+Y*(s*.216)+Z*.017,(.304,.02,.044),0xCC8541,BRASS,.005)
        if not g.low:
            for i in range(2):
                path = [p+Y*(s*(.218+.039*(1-(j/12)**2)**2+.015*sin(j*.5)**2))+X*(j*.0125)+Z*(.006+i*.013) for j in range(-12,13)]
                g.pipe(path,.012 if not i else .004,GOLD if i else AMBER, BRASS if i else WOOD,6)
            for t in [-1,1]:
                g.lathe(p+V((.13*t,.214*s,.032)),[(0,.01),(.007,.009),(.01,.004)],GOLD,BRASS,10,axis=Z)
    fringe(g, *p-Y*.251, k=.68)


def blade(g, origin, end, width, color, arch=.02, normal=Y, cup=.22):
    origin, end = V(origin), V(end)
    line = end-origin
    across = line.cross(normal).normalized()
    up = across.cross(line).normalized()
    def sample(u,v):
        w = (.03+.97*sin(pi*v)**.72) * width
        s = 2*u-1
        pos = origin + v*line + across*w*s + up*(arch*sin(pi*v)+cup*w*s*s)
        return pos, mix(color,0xFFEDB1,.03*v)*(.53+.48*v+.12*(1-abs(s)))
    g.grid(g.n(2,1),g.n(4,2),sample)


def leaf(g, base, tip, width, color, arch=.03, twist=0, curl=.025):
    """Folded, tapering leaf; the stitched midrib and lateral veins carry relief."""
    base, tip = V(base), V(tip)
    line = tip-base
    across = line.cross(Y).normalized()
    if across.length<.1: across=X
    up = across.cross(line).normalized()
    def sample(u,v):
        s = 2*u-1
        t = v
        width_t = width*sin(pi*t)**.64*(.76+.24*t)*(1+.11*sin(7*pi*t+twist)*abs(s))
        bend = across*(twist*.018*sin(pi*t)) + up*(arch*sin(pi*t)-curl*t*t)
        vein = max(0,1-abs(s)*2.8)**2
        side = (.93+.17*sin(11*pi*t+abs(s)*4.3))
        edge = 1-.25*abs(s)**2.3
        shade = (.67+.33*t+.19*vein+.07*sin(2*pi*t))*edge*side
        col = mix(color,0xA7C770,.08+.22*vein) * shade
        return base+line*t+bend+across*width_t*s+up*(-.23*width*s*s), col
    g.print_grid("leaf",g.n(4,2),g.n(8,4),sample,MAT)
    if not g.low:
        # Warm ribs track the same fold and twist as the lamina.
        vein = [sample(.5,t)[0]+up*.0007 for t in (.025,.125,.25,.375,.5,.625,.75,.875,.96)]
        g.pipe(vein,[.0015*(1-.10*i) for i in range(9)],mix(color,0xD8D291,.36),MAT,3)


def petal(g, p, normal, size, color, cup=.45, phase=0):
    """One curved silk-like petal, textured and shaded from base to rolled lip."""
    p = V(p); normal=V(normal).normalized()
    across = normal.cross(Y).normalized()
    if across.length<.1: across=X
    up = across.cross(normal).normalized()
    for i in range(3):
        a = (i-1)*.82+phase
        d = across*cos(a)+up*sin(a)
        def sample(u,v):
            s = 2*u-1
            w = size*(.16+.84*sin(pi*v)**.65)*(.72+.28*(i==1))
            center = p + d*size*(.06+.78*v) + normal*(size*(.23*sin(pi*v)-cup*.28*v*v))
            shade = (.62+.46*v)*(1-.16*abs(s)**1.6)
            return center + across*size*.25*sin(a)*(2*u-1)*.6 + across*w*s*.36 + normal*(size*.2*s*s), mix(color,0xFFF8ED,.17+.2*v)*shade
        g.print_grid("peach",g.n(3,1),g.n(6,3),sample,MAT)
    g.lathe(p,[(0,size*.12),(size*.12,size*.16),(size*.19,size*.075)],0xFFC458,MAT,8)


def sprig(g, p, a, high, color, width=.031):
    p=V(p); d=V((cos(a)*.37,0,sin(a)*.27))
    stem = [p, p+d*.055+Y*(high*.25), p+d*.12+Y*(high*.63), p+d*.18+Y*high]
    g.pipe(stem,[.005,.0045,.0034,.002],0x6A7042,MAT,g.n(5,3))
    leaf(g,stem[1],stem[1]+d*.13+Y*(high*.35+.05),width,color,.028,a*.9)
    leaf(g,stem[2],stem[2]-d*.09+Y*(high*.48+.02),width*.78,color,.021,a+1.7)
    if not g.low:
        leaf(g,stem[2],stem[2]+V((-d.z,0,d.x))*.085+Y*.072,width*.66,0x7EA657,.02,a-.8)
        leaf(g,stem[0]+Y*.02,stem[0]+d*.085+Y*(high*.64),width*.60,0x5F8D3F,.022,a+2.3)


def basket(g, p):
    p=V(p)
    # Nested split-rattan ribbons: over-under weft, continuous spokes and a bound lip.
    g.lathe(p,[(0,.208,.42),(.013,.213),(.03,.213),(.058,.225),(.101,.242),(.148,.259),(.157,.263)],
            0x8B5228,MAT, g.n(40,14), print_name="plain")
    bands, spokes = g.n(10,4), g.n(48,22)
    for j in range(bands):
        def weft(u,v):
            a = u*tau
            t = (j+.08+.84*v)/bands
            wobble = cos(pi*(spokes*u+j))
            r = .212+.062*t+.006*wobble
            return p+V((r*cos(a),.013+.146*t+.002*wobble,-r*sin(a))), mix(0x965B30,0xE7B477,.46+.34*wobble+.16*v)*(.73+.27*t)
        g.grid(2*spokes,1,weft,MAT,wrap=True)
    for i in range(spokes):
        a=i*tau/spokes; d=V((cos(a),0,-sin(a))); tang=V((-d.z,0,d.x))
        def warp(u,v):
            t=v
            r=.214+.060*t+.005*sin(pi*bands*t+i*pi)
            return p+d*r+tang*(.010*(2*u-1)*(.5+.5*t))+Y*(.012+.153*t), 0xC99158
        g.grid(1,g.n(20,4),warp,flip=True)
    g.ring(p+Y*.161,.27,.013,0xE2AF69,MAT,n=g.n(72,28))
    g.ring(p+Y*.171,.268,.005,0xF1C982,MAT,n=g.n(48,18))
    if not g.low:
        g.ring(p+Y*.02,.218,.009,0xAE7137,MAT,n=56)
        for i in range(24):
            a=i*tau/24; d=V((cos(a),0,sin(a)))
            g.pipe([p+d*r+Y*h for r,h in [(.286,.149),(.285,.164),(.272,.177),(.258,.17),(.255,.147)]],
                   .0045,0x4B3328,MAT,4)
        for i in range(14):
            a=i*tau/14; d=V((cos(a),0,sin(a)))
            g.lathe(p+d*.271+Y*.163,[(-.007,.006),(0,.008),(.007,.006)],GOLD,BRASS,8,axis=d)
    for s in [-1,1]:
        for j in (-1,0,1):
            g.pipe([p+V((s*r,h,z+j*.01)) for r,h,z in [(.258,.133,-.063),(.293,.194,-.047),(.303,.218,0),
                     (.293,.194,.047),(.258,.133,.063)]],.011 if j==0 else .006,0xB67D45 if j else 0xD6A064,MAT,g.n(8,4))



def runner(g):
    """Hand-stitched brocade; bake basket contact on the correct trade surface."""
    def cloth(u,v):
        x,z = (u-.5)*2.208, .149+v*.584
        fold = .0016*sin(tau*10*u+2*v)+.001*sin(tau*11*v+3*u)
        h = TOP+.003+fold*(.62+.38*sin(pi*v))
        near = min((x-bx)**2+(z-bz)**2 for bx,bz in BASKETS)
        shade = .32+.68*min(1,max(0,(near-.037)/.035))
        return V((x,h,z)),paint(0x943E32)*(shade*(.84+.15*sin(tau*12*u)**2))
    cols = g.n(72,24)
    g.grid(cols,g.n(18,6),cloth,MAT,flip=True)
    for v in (.026,.052,.948,.974):
        g.pipe([cloth(i/cols,v)[0]+Y*.001 for i in range(cols+1)],.0018,0xDFB77E,MAT,g.n(4,3))
    for edge in (0,1):
        g.pipe([cloth(edge,i/14)[0] for i in range(15)],.0025,0xDEAE6A,MAT,4)


BASKETS = ((-.753,.442),(-.028,.405),(.729,.458))


def fruit(g):
    runner(g)
    signboard(g)
    rng = Random(813)
    profiles = [[(-.88,.24),(-.72,.66),(-.38,.93),(.12,1),(.52,.83),(.85,.4),(1.06,.10)],
                [(-.78,.22),(-.72,.56),(-.45,.89),(0,1),(.52,.88),(.78,.44),(.69,.13)],
                [(-.97,.31),(-.82,.68),(-.46,.94),(-.04,.91),(.47,.61),(1.10,.385),(1.27,.14)]]
    skins = [(0xFFC486,0xE63750),(0xFF852A,0xFFD451),(0x79AC38,0xE7EF7E)]
    cells = ("peach","orange","pear")
    for k, (x,z) in enumerate(BASKETS):
        base = V((x,TOP,z))
        basket(g,base)
        # Overlapping mound: an irregular lower ring, tilted shoulders and a small crown.
        layers = [(8,.168,.038,.071),(6,.127,.134,.073),(3,.078,.232,.074)]
        for layer,(count,rho,y0,r0) in enumerate(layers):
            for i in range(count):
                if g.low and layer==0 and i%2: continue
                a = tau*i/count + x*.7 + layer*.46 + rng.uniform(-.14,.14)
                rr = rho*(1+.09*sin(i*2.7+k)) + rng.uniform(-.008,.008)
                r = (r0 + rng.uniform(-.006,.008))*(.95 if k==2 else 1)
                shape = profiles[k]
                if g.low: shape = shape[::2]
                low = shape[0][0]
                p = base+V((cos(a)*rr, y0-low*r+.011*sin(i+k), sin(a)*rr))
                axis = V((rng.uniform(-.32,.32),1,rng.uniform(-.36,.36))).normalized()
                amt = rng.uniform(.87,1.05)
                phase = rng.uniform(0,tau)
                def skin(t,h,radius,c):
                    s = cos(t+phase)
                    dent = max(0,s)**12*(.15 if k==0 else .025)
                    b = .48+.38*h+.14*s
                    radius *= 1+(.031+.01*(k==1))*cos((5+k)*t+phase)-dent
                    return r*(h+.018*s), r*radius, mix(*skins[k],b)*amt*(.95+.27*h-1.04*dent)
                if not g.low: shape = rounded(shape, IVORY)
                g.lathe(p,shape,IVORY,MAT,g.n(26,8),axis=axis,warp=skin,print_name=cells[k])
                tip = p+axis*(shape[-1][0]*r)
                d = V((cos(phase),0,sin(phase)))
                if k!=0 or layer>0:
                    g.pipe([tip-axis*.008,tip+axis*.012,tip+axis*.031+d*.007],[.005,.004,.0025],0x5C4C32,MAT,5)
                if layer==2 or (not g.low and i%3==0):
                    leaf(g,tip+axis*.015,tip+d*.088+Y*.035,.028,0x6B9B43,.036,phase)
                if not g.low and layer==1 and i%2==0:
                    g.pipe([tip+axis*.018,tip+axis*.055+d*.022,tip+axis*.07+d*.052],[.0028,.002,.0014],0x63843B,MAT,4)
                    leaf(g,tip+axis*.055+d*.022,tip+axis*.08+d*.1,.021,0x87A850,.025,phase+1)
                if not g.low and layer==2 and i%2==1:
                    g.lathe(p+axis*(r*.45)+Z*(r*(.82 if k<2 else .60)),[(0,.004),(.004,.005),(.007,.002)],0xEEF6D1,GLAZE,10,axis=Z)
        # Upright sprigs gathered under the back rim give a leafy silhouette.
        for j in range(g.n(5,2)):
            a = pi*1.02+j*(pi*.96/max(1,g.n(5,2)-1))
            q = base+V((cos(a)*.207,.151,sin(a)*.207))
            sprig(g,q,a,rng.uniform(.095,.175),0x6B9C44 if j%3 else 0x547D37)
        # A leaf and two loose petals resting on the silk, not floating above it.
        if not g.low:
            sign = (-1)**k
            q = V((x+.267*sign,TOP+.008,z+.211))
            leaf(g,q,q+V((.105*sign,.001,-.052)),.024,0x67813B,.013,.5,.001)
            for j in (0,1):
                c = q + V((.054*j*sign,0,.028+.022*j))
                blade(g,c,c+V((-.043*sign,.002,.013*j)),.012,0xFFC0AD,.006,cup=.17)


def tray(g, x, z=.44):
    p = V((x, TOP, z))
    g.box(p+Y*.022, (.683,.044,.539), INK, WOOD, .009)
    g.box(p+Y*.044, (.641,.009,.494), 0xC68A4D, MAT, .004)
    for s in [-1,1]:
        g.box(p+Y*.05+X*(s*.328), (.03,.033,.529), NUT, WOOD, .005)
        g.box(p+Y*.05+Z*(s*.253), (.66,.033,.03), NUT, WOOD, .006)
        if not g.low:
            g.box(p+Y*.034+Z*(s*.27), (.656,.006,.004), GOLD, BRASS)
    if not g.low:
        g.print_grid("lotus",g.n(20,10),1,lambda u,v:(p+V(((u-.5)*.55,.0495,(v-.5)*.40)),0xFFE4B1))
    return p+Y*.048


def cup(g, p, color, liquid):
    profile = [(0,.033,.64),(.011,.033),(.019,.043),(.026,.048),(.066,.062),
               (.074,.066,IVORY),(.076,.06,IVORY),(.054,.053,IVORY),(.023,.031,0xB69363)]
    g.lathe(p,profile,color,GLAZE,g.n(28,12))
    if not g.low:
        g.ring(p+Y*.073,.064,.003,n=28)
        g.lathe(p,[(.008,.034),(.014,.034)],GOLD,BRASS,24,caps=False)
    g.lathe(p,[(.049,.051),(.053,.053)],liquid,GLAZE,g.n(20,8))
    if not g.low:
        g.lathe(p+Z*.012,[(0,.004),(.002,.005),(.004,.002)],0xF9E5AF,GLAZE,8)


def tag(g, p, text, tilt):
    rot = Matrix.Rotation(tilt,3,Z)
    g.box(p,(.083,.089,.006),GOLD,BRASS,.002,rot)
    g.print_grid(text,1,1,lambda u,v:(p+rot@V(((u-.5)*.079,(v-.5)*.084,.004)),IVORY))


def tea(g):
    signboard(g)
    for i, x in enumerate([-.74,0,.74]):
        c = (JADE,0xA3442E,0xEFE4BF)[i]
        trim = (DEEP,INK,0x2C6080)[i]
        base = tray(g,x)
        p = base-Z*.064
        belly = (.149,.17,.156)[i]
        height = (.240,.201,.25)[i]
        profile = [(0,.082,.54),(.016,.089,.7),(.021,.092),(.036,belly*.79),
                   (.068,belly*.935),(.101,belly),(.132,belly*.989),
                   (.17,belly*.91),(height-.02,.099),(height-.012,.089),
                   (height-.004,.091),(height,.094)]
        if g.low: profile = [profile[j] for j in (0,2,3,5,7,9,11)]
        g.lathe(p,profile,c,GLAZE,g.n(40,16))
        lid = p+Y*height
        g.lathe(lid, [(0,.098),(.011,.099),(.018,.089),(.032,.054),(.035,.022)],c,GLAZE)
        g.lathe(lid, [(.029,.019),(.047,.014),(.057,.025),(.067,.022),(.074,.01)],trim,GLAZE,g.n(20,8))
        g.ring(lid+Y*.007,.099,.004)
        if not g.low:
            g.ring(p+Y*.101,belly,.003,trim,GLAZE,40)
            g.ring(p+Y*.12,belly,.002,GOLD,BRASS,40)
            for j in range(10):
                a = tau*j/10
                d = V((cos(a),0,sin(a)))
                g.lathe(p+Y*.133+d*(belly*.982), [(-.003,.008),(.003,.009),(.006,.005)],
                        GOLD,BRASS,8,axis=d)
            # Lotus collar and an openwork medallion on the shoulder.
            for j in range(10):
                a=tau*j/10; d=V((cos(a),0,sin(a)))
                q=p+d*belly*.95+Y*(.073+.009*sin(j*pi))
                g.lathe(q,[(0,.017),(.006,.023),(.011,.013)],c,GLAZE,10,axis=d)
        d = V((1,0,(i-1)*.26)).normalized()
        spout = [p+d*r+Y*h for r,h in [(.112,.084),(.16,.101),(.193,.129),(.212,.167),
                 (.232,height-.027),(.26,height-.01),(.277,height-.007)]]
        g.pipe(spout,[.049,.042,.032,.024,.019,.018,.021],c,GLAZE,g.n(20,9))
        axis = (spout[-1]-spout[-2]).normalized()
        g.lathe(spout[-1],[(-.006,.022),(.003,.022),(.004,.014),(-.004,.014,INK)],
                GOLD,BRASS,g.n(20,9),axis=axis)
        if i==1:
            arc = [p+Z*(.146*cos(pi*j/20))+Y*(.129+.268*sin(pi*j/20)) for j in range(21)]
            g.pipe(arc,.014,INK,WOOD,10)
            g.pipe(arc[6:15],.018,0xCB9055,MAT,10)
            g.pipe([arc[0]+Y*.006,arc[0]+Y*.036],.015,0xCB9055,MAT,8)
            g.pipe([arc[-1]+Y*.006,arc[-1]+Y*.036],.015,0xCB9055,MAT,8)
        else:
            arc = [p-d*(.13+.119*sin(pi*j/14))+Y*(.128-.086*cos(pi*j/14)) for j in range(15)]
            arc[0] += d*.018; arc[-1] += d*.021
            g.pipe(arc,.017,trim,GLAZE,g.n(14,7))
        for offset in (-.195,0,.195):
            cup(g,base+X*offset+Z*.155,c if offset else trim,0xBA6A20)
        if not g.low:
            # Loose twisted tea leaves beside the tray and an upright leaf-tag.
            for j in range(12):
                a=rng_angle(j*2.4+i); q=base+V((.265*cos(a),.008, .185*sin(a)-.012))
                g.lathe(q,[(0,.004),(.008,.006),(.02,.002)],0x637B40,MAT,5,axis=V((cos(a),.2,sin(a))),print_name="leaf")
            tag(g, base+V((.278,.05,-.17)), "tea", -.09)


def rng_angle(a):
    from math import sin as _s
    return a+.29*_s(a*3.1)


def wine(g):
    signboard(g)
    for i, x in enumerate((-.86,-.445,0,.445,.86)):
        c = (0x704037,0x24534F,0x813D24,0x294154,0x9A672E)[i]
        p = V((x,TOP,.38+(.041 if i%2 else 0)))
        if i%2:
            profile = [(0,.076,.54),(.015,.086),(.044,.112),(.114,.142),(.165,.14),
                       (.223,.12),(.267,.075),(.284,.066),(.316,.078),(.356,.099),
                       (.41,.095),(.464,.053),(.505,.035),(.518,.043),(.53,.043)]
            g.lathe(p,profile[::2] if g.low else profile,c,GLAZE,g.n(36,14))
            g.lathe(p,[(.524,.037),(.551,.039),(.558,.032)],AMBER,WOOD,g.n(18,8))
            g.ring(p+Y*.518,.044,.005)
            g.ring(p+Y*.28,.071,.013,RED,MAT)
            if not g.low:
                g.ring(p+Y*.295,.076,.008,GOLD,MAT)
                # Twisted wrist cord and its silk knot.
                g.pipe([p+Y*.285+Z*.069,p+Y*.259+Z*.113,p+Y*.222+Z*.14],.006,RED,MAT,8)
                for a in (0,1.25,2.5):
                    d=V((cos(a),0,sin(a)))
                    g.pipe([p+Y*.28+d*.071,p+Y*.286+d*.105-Y*.012,p+Y*.272+d*.122-Y*.032],.005,RED,MAT,5)
            fringe(g,*p+Y*.223+Z*.151,k=.79)
            cup(g,p+Z*.229,c,0xCB8927)



            continue
        k = 1.19 if not x else 1
        profile = [(0,.101,.61),(.014,.111,.65),(.026,.11),(.048,.128),(.128,.17),(.198,.182),
                   (.24,.181),(.282,.163),(.328,.121),(.348,.083),(.379,.076),(.4,.088),(.415,.087)]
        g.lathe(p, [(y*k,r*k,*t) for y,r,*t in (profile[::2] if g.low else profile)],
                c,GLAZE,g.n(40,16))
        g.ring(p+Y*(.136*k),.173*k,.005,GOLD,BRASS,40 if not g.low else 12)
        def cap(a,h,r,color):
            f = .5+.5*cos(10*a)
            return k*(h+(.023*f if h<.36 else 0)), k*r*(1+.085*f),color*(.68+.32*f)
        g.lathe(p,[(.32,.13,.78),(.36,.087),(.376,.081),(.411,.094),(.43,.079),(.438,.04)],
                RED,MAT,g.n(60,18),warp=cap)
        g.ring(p+Y*(k*.376),k*.089,.008,GOLD,MAT)
        if not g.low:
            g.ring(p+Y*(k*.363),k*.091,.006,AMBER,MAT)
            # Four rag-wrapped carrying loops, drawn around the shoulder.
            for s in (-1,1):
                for j in (-1,1):
                    g.pipe([p+V((s*.15*j,.17,.13*j)),p+V((s*.155*j,.225,.13*j)),p+V((s*.127*j,.263,.105*j)),
                            p+V((s*.112*j,.276,.08*j))],.013,0xD1A36A,MAT,6)
        q = p+V((0,.219,.182))*k
        for j, col in enumerate([GOLD, RED]):
            w = (.111-.014*j)*k
            g.box(q+Z*(j*.005), (w,w,.009), col, MAT, .002, Matrix.Rotation(pi/4,3,Z))
        g.ring(q+Z*.011,.028*k,.004,GOLD,BRASS,g.n(20,8),axis=Z)
        if not g.low:
            g.lathe(q+Z*.009,[(0,.015),(.005,.013)],GOLD,BRASS,12,axis=Z,
                    warp=lambda a,h,r,c:(h,r*(1+.3*cos(6*a)),c))
            # Hanging calligraphy seal (individual label painted into the atlas).
            g.box(q+Y*(.133*k)+Z*.018,(.092,.113,.006),0xA63826,MAT,.003)
            g.print_grid("seal",1,1,lambda u,v:(q+V(((u-.5)*.080,.133*k+(v-.5)*.096,.023)),0xFFF0C8))
            for j in range(2):
                g.pipe([q+V(((.04-j*.07),.1*k,.02)),q+V(((.04-j*.07),.144*k,.016)),q+V(((.035-j*.07),.166*k,.011))],.003,0xE4C08A,MAT,4)
        cup(g,p+Z*.247,c,0xCB8927)
    if not g.low:
        # A shallow bamboo tasting ladle with its long, tapered handle.
        q = V((-.28,TOP,.68))
        g.lathe(q,[(0,.033),(.008,.05),(.042,.064),(.045,.058),(.01,.036)],0xAC6940,WOOD,26)
        g.pipe([q+X*.047+Y*.03,q+X*.103+Y*.022,q+X*.249+Y*.011],[.013,.009,.011],0xC29157,WOOD,10)


def books(g):
    signboard(g)
    rng = Random(12)
    for i, (x,count) in enumerate([(-.815,6),(-.274,3),(.292,5),(.833,4)]):
        y = TOP
        for j in range(count):
            h = rng.uniform(.046,.067)
            p = V((x+rng.uniform(-.017,.017),y+h/2,.417+rng.uniform(-.02,.025)))
            rot = Matrix.Rotation(rng.uniform(-.14,.14),3,Y)
            c = (0x386A78,0x30426B,0x973E31,0x406454,0xA06932)[(j+3*i)%5]
            g.box(p,(.409,h-.009,.346),0xE7CC98,MAT,.002,rot)
            for s in [-1,1]:
                g.box(p+Y*(s*(h-.005)/2),(.429,.005,.362),c,MAT,.002,rot)
            g.box(p+rot@V((0,0,.177)), (.426,h-.006,.009), c,MAT,.002,rot)
            if not g.low:
                for s in (-1,1):
                    g.box(p+rot@V((.205*s,0,0)), (.002,.003,.34),0xBE985F,MAT,rot=rot)
                g.box(p+rot@V((0,h/2,.148)),(.355,.003,.004),IVORY,MAT,rot=rot)
            for b in (-.17,-.055,.055,.17):
                if g.low and abs(b)<.1: continue
                path = [p+rot@V((b,dy,dz)) for dy,dz in [(-h/2+.004,.146),(-h/2+.004,.184),(h/2,.184),(h/2,.146)]]
                g.pipe(path,.0035,IVORY,MAT,g.n(6,3))
            y += h+.001
        top = V((x,y,.421))
        if i in (0,3):
            for j in range(3):
                q = top+Y*(.056 if j<2 else .154)+Z*((j-.5)*.114 if j<2 else 0)
                g.lathe(q,[(-.171,.053),(-.158,.056),(.155,.056),(.171,.053)],
                        (IVORY,0xE0B46D,0xA85238)[j],MAT,g.n(26,10),axis=X,print_name="page")
                g.lathe(q,[(-.211,.021),(.211,.021)], INK,WOOD,g.n(16,7),axis=X)
                for s in [-1,1]:
                    g.lathe(q+X*(s*.184),[(-.008,.029),(.008,.029)],GOLD,BRASS,g.n(18,7),axis=X)
                    g.lathe(q+X*(s*.069),[(-.01,.058),(.01,.058)],DEEP,MAT,g.n(22,8),axis=X)
        elif i==1:
            for s in [-1,1]:
                for j in range(g.n(9,3)):
                    def page(u,v):
                        dy = .003+j*.0024 + (.019+j*.006)*sin(pi*u)**.78+.03*u
                        return top+V((s*.247*u,dy,.366*v-.183)), mix(0xCCAB76,IVORY,u**.5)
                    g.print_grid("page" if j==g.n(8,2) else None,g.n(14,7),1,page,MAT,flip=s==1)
            g.pipe([top+Y*.022-Z*.169,top+Y*.022+Z*.189,top+Y*.004+Z*.218,top-Y*.113+Z*.224],.007,RED,MAT,5)
            if not g.low:
                for j in range(4):
                    g.lathe(top+V((-.18+j*.012,.032,-.12)),[(-.04,.004),(.04,.004)],0x443B32,WOOD,5,axis=X)
        else:
            g.box(top+V((.129,.001,-.035)), (.068,.003,.208),IVORY,MAT,.001)
            g.box(top+V((.129,.003,.04)), (.03,.003,.03),RED,MAT,rot=Matrix.Rotation(pi/4,3,Y))
        if not g.low:
            # Cloth ribbon bookmark draped over the stack.
            path=[top+V((-.1,.005,.10)),top+V((-.07,.02,.165)),top+V((-.03,.008,.19)),top+V((.005,-.03,.197))]
            g.pipe(path,.009,0xB4432C,MAT,6)
    if not g.low:
        # Carved bamboo scroll rack across the rear with three rolled classics.
        for j in range(3):
            q=V((-.55+j*.55,TOP+.028,.68))
            g.lathe(q,[(-.23,.024),(-.215,.028),(.215,.028),(.23,.024)],(0xD9BE86,0xB46F42,0xE1D2A9)[j],MAT,20,axis=X,print_name="page")
            for s in (-1,1):
                g.lathe(q+X*(s*.23),[(-.012,.028),(.012,.028)],INK,WOOD,10,axis=X)
        for x in (-.285,.285):
            g.box(V((x,TOP+.042,.68)),(.034,.084,.086),0x55352A,WOOD,.007)


def blossom(g, p, normal, size, color, petals):
    p=V(p); normal=V(normal).normalized()
    for row in range(g.n(2,1)):
        for i in range(petals):
            a = tau*(i+.5*row)/petals
            across = normal.cross(Y).normalized()
            if across.length<.1: across=X
            up = across.cross(normal).normalized()
            d = across*cos(a)+up*sin(a)
            tip = p + size*(d*(1-.35*row)+normal*(.38+.34*row))
            blade(g,p,tip,size*(.42-.12*row),mix(color,IVORY,.16*row),-size*.135,normal,.48)
    g.lathe(p, [(0,size*.18),(size*.23,size*.238),(size*.327,size*.12)],0xFFC248,MAT,g.n(12,6),axis=normal)


def flowers(g):
    signboard(g)
    rng = Random(621)
    for i, x in enumerate((-.81,-.292,.284,.802)):
        p = V((x,TOP,.445+.04*cos(i*pi)))
        c = (JADE,0x395774,0xEADBB6,0x3A8274)[i]
        h = (.29,.346,.28,.31)[i]
        profile = [(0,.072,.6),(.014,.079),(.021,.08),(.049,.117),(.11,.146),
                   (.163,.138),(.207,.104),(.24,.062),(h-.017,.054),(h,.073),
                   (h+.005,.061),(h-.025,.046,INK),(h-.042,.046,INK)]
        g.lathe(p, profile[::2] if g.low else profile, c,GLAZE,g.n(42,16),
                warp=lambda a,y,r,c: (y,r,c*(.92+.08*cos(8*a))))
        g.ring(p+Y*h,.067,.006)
        if not g.low:
            g.ring(p+Y*.11,.146,.004)
            g.ring(p+Y*.163,.138,.003)
            g.ring(p+Y*.049,.115,.002,GOLD,BRASS)
            for j in range(10):
                a=tau*j/10; d=V((cos(a),0,sin(a)))
                g.lathe(p+d*.142+Y*.114,[(0,.013),(.008,.019),(.013,.009)],c,GLAZE,10,axis=d)
        for j in range(g.n(8,5)):
            a = j*tau/6 + i*.65
            spread = .017 if j==6 else rng.uniform(.15,.225)
            d = V((spread*cos(a),0,spread*sin(a)))
            high = rng.uniform(.145,.29) if j<6 else .35
            if abs(x)>.6: high *= .74
            neck = p+Y*h
            stem = [neck+d*.09-Y*.032,neck+d*.18+Y*(high*.38),neck+d*.64+Y*(high*.7),neck+d+Y*high]
            g.pipe(stem,[.006,.005,.004,.003],0x45662B,MAT,g.n(7,4))
            for t in range(g.n(4,2)):
                q = stem[1+(t%2)]
                b = a+t*2.2
                tip = q+V((.115*cos(b),.032+.024*t,.105*sin(b)))
                leaf(g,q,tip,.032,0x378054 if t==0 else 0x65953B,.032,b)
            normal = V((d.x*4,.52+.18*cos(a),.62+3*d.z)).normalized()
            color = (0xFF7285,0xFFF0C6,0xE64156,0xFFAA4F)[i]
            blossom(g,stem[-1],normal,.068+.013*cos(a),mix(color,0xFFF8ED,.19*(1+cos(j))),5+i%3)
        if not g.low:
            for j in range(5):
                a=rng.uniform(0,tau); q=p+V((.24*cos(a),.037,.19*sin(a)))
                petal(g,q,V((cos(a)*.5,1,sin(a)*.5)),.047,(0xFF9CA8,0xFFE8BB,0xF46C76,0xFFC77C)[i])


PARTS = (frame, fruit, tea, wine, books, flowers)
