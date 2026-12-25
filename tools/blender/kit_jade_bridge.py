"""渡云桥. Geometry in Three.js metres, +Y up, origin at the centre of the two landings.

Reuse only the shared market mesh primitives. The paifang has its own origin,
collider and animated language selection in props.ts; it is not baked into the bridge.
"""
from math import cos, sin, pi, tau
from random import Random
from mathutils import Vector as V
from kit_silk_stalls import Part, rgb, mix, paint, Y, Z

STONE, RED, BRASS, JADE, SILK, PAPER = "limestone", "cinnabar", "bronze", "jade", "thread", "lanternPaper"
PEARL, ASH, SLATE, INK = 0xDFD9C6, 0xAEB7B2, 0x657779, 0x354A50
GOLD, BRONZE, VERMILION, CORD = 0xE5B45D, 0x996538, 0xA64432, 0xC32F26
CELADON, DEEP = 0x70C8AE, 0x24645E
HALF, RAIL, CROWN = 6.8, 3.065, 2.22
POSTS = [1.62 * i for i in range(-4, 5)]


def walking(x):
    return CROWN * (1 - (x / HALF)**2)**2


class Bridge(Part):
    def __init__(self, lod):
        super().__init__("JadeBridge", lod)
        self.rng = Random(2526)

    def block(self, centre, dims, color, bevel=.014, mat=STONE, transform=None):
        """Chamfer in the flat layout, then bend every corner, not just the pivot."""
        start = len(self.verts)
        self.box(centre, dims, color, mat, bevel)
        for i in range(start, len(self.verts)):
            x, nz, y = self.verts[i]
            if transform:
                x, y, z = transform(x, y, -nz)
            else:
                y, z = y + walking(x), -nz
            self.verts[i] = x, -z, y
            # Remove the stall primitive’s generic floor AO: this object is baked as a whole.
            self.colors[4*i:4*i+3] = paint(color)

    def sweep(self, x0, x1, z, profile, mat, steps):
        # Profiles follow the outside in ascending (dy,dz) angle, around the X axis.
        def sample(u, v):
            x = x0 + v * (x1-x0)
            y, dz, c = profile[round(u*len(profile)) % len(profile)]
            return (x, walking(x)+y, z+dz), c
        self.grid(len(profile), steps, sample, mat, wrap=True, tile=(1, (x1-x0)*.54))

    def dress(self):
        """World-scale stone projection, damp footings, pale rubbed edges and patinated joins."""
        offset = 0
        for ids, m in zip(self.faces, self.ids):
            if self.slots[m] == STONE:
                a,b,c = (V(self.verts[i]) for i in ids[:3])
                n = (b-a).cross(c-a)
                dominant = max(range(3), key=lambda j: abs(n[j]))
                u,v = [j for j in range(3) if j != dominant]
                for j,i in enumerate(ids):
                    p = self.verts[i]
                    self.uvs[offset+2*j:offset+2*j+2] = (p[u]*.69,p[v]*.69)
            offset += len(ids)*2
        for i,(x, nz, y) in enumerate(self.verts):
            color = V(self.colors[4*i:4*i+3])
            wet = min(1, max(0, (-.24-y+.06*sin(7*x+nz))/.68))
            if wet:
                color = color.lerp(rgb(0x3A5548), wet*.68)*(.92-.38*wet)
            elif abs(nz) > 2.48 and -.1 < y-walking(x) < .08:
                color *= 1-.31*min(1, (abs(nz)-2.48)/.43)
            self.colors[4*i:4*i+3] = color


def road(g):
    # Recessed mortar bed, capped by individual offset slabs; outer curbs hide the ends.
    g.sweep(-HALF, HALF, 0, [(-.022,3.37,SLATE),(-.208,3.37,INK),
            (-.208,-3.37,INK),(-.022,-3.37,SLATE)], STONE, 80)
    count = g.n(40, 32)
    step = 2*HALF/count
    for i in range(count):
        x = -HALF+(i+.5)*step
        cuts = [-2.91,-1.88,-.69,.69,1.88,2.91] if i%2 else [-2.91,-2.31,-1.17,0,1.17,2.31,2.91]
        if g.low:
            cuts = [-2.91, 0, 2.91]
        for a,b in zip(cuts,cuts[1:]):
            c = mix(0xA8B3AE,0xD2CCB9,g.rng.random())
            g.block((x,-.042,(a+b)*.5),(step-.005,.084,b-a-.007),c,.007)
        for s in [-1,1]:
            g.block((x,-.105,3.18*s),(step-.009,.204,.54),g.rng.choice([ASH,0xC0C2B4,0xB6B5A5]),.012)
    for s in [-1,1]:
        z = RAIL*s
        # Dark drip moulding and two courses of coping stone.
        for i in range(24):
            x = -HALF+(i+.5)*HALF/12
            g.block((x,.075,z),(HALF/12-.007,.17,.342),SLATE,.014)
            g.block((x,.18,z),(HALF/12-.005,.074,.294),0xDBD4BE,.011)
        g.sweep(-HALF,HALF,3.32*s,[(.043*cos(tau*i/8)-.23,.057*sin(tau*i/8),
                mix(SLATE,INK,.5-.48*cos(tau*i/8))) for i in range(8)],STONE,g.n(72,32))


def vault(g):
    """Full-width radial voussoirs. The smaller front courses project beyond the spandrels."""
    # Keep the underside clear of the watercraft and the outer curve below the walking bed.
    def ellipse(t, r, z):
        return (4.65+r)*sin(t), -1.16+(2.72+r)*cos(t), z
    n = 35
    for i in range(n):
        a = pi*((i+.5)/n-.5)
        keystone = i == n//2
        col = mix(0xAAB4B1,0xE0D7BC,g.rng.random()) if not keystone else PEARL
        # Work in scaled angle so that a 12mm chamfer remains physically small.
        def polar(x,y,z):
            return ellipse(a+x/4,y,z)
        for s in [-1,1]:
            g.block((0,.148,s*(3.205+.026*keystone)),(4*pi/n-.011,.326,.32),col,.013,transform=polar)
        # Stagger the radial joints across the barrel, with a deep shadow at the centre.
        rows = g.n(5,1)
        for j in range(rows):
            z = ((j+.5)/rows-.5)*6.12
            shade = (.40+.43*(abs(z)/3)**1.7)*g.rng.uniform(.89,1.07)
            g.block((0,.087,z),(4*pi/n-.005,.168,6.12/rows-.005),rgb(ASH)*shade,.008,transform=polar)
    # Backing for the thin mortar lines, plus a solid spandrel between arch and road.
    def lining(u,v):
        return ellipse((u-.5)*pi,.042,6.56*v-3.28), INK
    g.grid(n*2,1,lining,STONE)
    for s in [-1,1]:
        def cheek(u,v):
            x,y,_ = ellipse((u-.5)*pi,.18,0)
            return (x,y+(walking(x)-.144-y)*v,3.22*s), mix(INK,SLATE,1-v)
        g.grid(n*2,2,cheek,STONE,flip=s<0)
        for sign in [-1,1]:
            for j in range(5):
                a,b = 4.8+j*.4, 5.2+j*.4
                x = sign*(a+b)/2
                h = walking(x)-.174
                for k in range(4):
                    g.block((x,-1.31+(h+1.31)*(k+.5)/4,3.147*s),(.39,(h+1.31)/4-.008,.32),
                            g.rng.choice([0x839090,0x9D9F92,0x768782]),.009,transform=lambda *p:p)
        # A raised carved fillet follows the arch, not the flatter deck curve.
        g.pipe([ellipse((i/70-.5)*pi,.012,s*3.36) for i in range(71)],.026,SLATE,STONE,g.n(7,4))
    for sign in [-1,1]:
        for k in range(3):
            g.block((sign*5.805,-1.08+k*.346,0),(1.99,.34,6.29),SLATE,.014,transform=lambda *p:p)
        g.block((sign*5.824,-.63,0),(1.952,.112,6.76),ASH,.013,transform=lambda *p:p)
        # Close the springer to the first course below the spandrel.
        g.block((sign*5.80,-.23,0),(2.0,.23,6.36),INK,.008,transform=lambda *p:p)


def lotus(g, x, z, large):
    """A turned neck with overlapping, fluted lotus petals wrapped around a pointed bud."""
    p = V((x,walking(x)+1.207+large*.164,z))
    k = 1.22 if large else 1
    n = g.n(24,10)
    g.lathe(p,[(0,.124*k,.72),(.032,.135*k),(.075,.081*k,.66),(.101,.10*k)],PEARL,STONE,n,caps=False)
    g.lathe(p+Y*.052,[(0,.095*k),(.014,.098*k),(.025,.085*k)],GOLD,BRASS,g.n(16,8),caps=False)
    def bud(a,h,r,c):
        ridge = .5+.5*cos(6*a+h*5)
        return h*k,r*k*(.91+.09*ridge),c*(.79+.21*ridge)
    rows = [(.072,.082,.69),(.123,.112),(.17,.122),(.201,.109),(.247,.067),(.308,.014),(.313,.005)]
    g.lathe(p,rows if not g.low else [rows[j] for j in (0,2,4,6)],PEARL,STONE,n,warp=bud)
    if not g.low:
        for j in range(6):
            def petal(u,v):
                ang = (j+(u-.5)*1.04*(1-.94*v**2))*tau/6
                r = k*(.086+.043*sin(v*2.01)+.009*sin(u*pi))
                return p+V((r*cos(ang),k*(.084+.135*v),-r*sin(ang))),mix(0x939F92,PEARL,.18+.69*v+.12*sin(pi*u))
            g.grid(4,4,petal,STONE)


def post(g,x,s):
    end = abs(x)>6
    z,h = s*RAIL,walking(x)
    w = .25 if end else .196
    def level(px,y,pz):
        return px,y+h,pz
    g.block((x,.718,z),(w,1.12+.18*end,w),PEARL,.023,transform=level)
    for y,width,height,tone in [(.262,.31,.105,ASH),(.328,.265,.045,PEARL),(1.17+.164*end,.30,.102,PEARL)]:
        g.block((x,y,z),(width,height,width),tone,.012,transform=level)
    g.block((x,1.126+.164*end,z),(.29,.032,.29),GOLD,.006,BRASS,level)
    for face in [-1,1]:
        dz = z+face*w*.5
        g.block((x,.727,dz),(.113,.591,.013),SLATE,.006,transform=level)
        if not g.low:
            g.block((x,.727,dz+face*.007),(.088,.559,.013),ASH,.005,transform=level)
            g.lathe((x,h+.805,dz+face*.012),[(0,.049),(.012,.046),(.024,.026)],GOLD,BRASS,12,axis=face*Z,
                    warp=lambda a,y,r,c:(y,r*(1+.13*cos(6*a)),c))
    lotus(g,x,z,end)


def pierced(g, x, z):
    """Two opposing ruyi heads, open scrolling tails and a small central jade eye."""
    def p(u,y,dz=0):
        return V((x+u,walking(x+u)+y,z+dz))
    def scroll(path, r, tone, mat, section):
        g.pipe([p(u,v) for u,v in path],r,tone,mat,section)
    for sign in [-1,1]:
        # Broad S profile from the lower rail into a tightly curled cloud tip.
        pts = [(sign*u,v) for u,v in [(0,.274),(.155,.33),(.28,.437),(.38,.526),(.498,.561),(.581,.545),(.634,.49),(.64,.417),(.60,.364),(.537,.347),(.487,.37),(.475,.414),(.512,.447)]]
        scroll(pts if not g.low else pts[::2],.043,PEARL,STONE,g.n(7,4))
        pts = [(sign*u,v) for u,v in [(.72,.886),(.593,.861),(.485,.812),(.369,.716),(.284,.628),(.197,.597),(.125,.612),(.082,.657),(.074,.714),(.096,.775),(.152,.808),(.211,.798),(.241,.757),(.226,.711),(.183,.706)]]
        scroll(pts if not g.low else pts[::2],.045,PEARL,STONE,g.n(7,4))
        if not g.low:
            scroll([(sign*u,v) for u,v in [(.43,.533),(.44,.637),(.483,.686),(.55,.702),(.608,.677),(.669,.62),(.73,.608)]],.031,ASH,STONE,7)
            scroll([(sign*u,v) for u,v in [(.256,.43),(.216,.487),(.169,.52),(.135,.521)]],.026,ASH,STONE,6)
    g.ring(p(0,.479),.117,.034,DEEP,JADE,g.n(22,10),axis=Z)
    for y in [.346,.61]:
        g.lathe(p(0,y),[(-.027,.042),(.027,.042)],GOLD,BRASS,g.n(9,5))
    g.block((x,.785,z),(.077,.464,.094),ASH,.01)


def tassel(g, p, sign):
    # Tangled bundle, drawn under a silk knot rather than an inverted cone.
    def fringe(a,y,r,c):
        f = .5+.5*sin(12*a+2*y)
        return y+.016*f*(1-y/.214),r*(.95+.07*f),c*(.73+.27*f)
    g.lathe(p-Y*.234,[(0,.059,.71),(.072,.048),(.17,.034),(.214,.025)],CORD,SILK,g.n(24,7),warp=fringe)
    g.lathe(p,[(-.04,.03),(-.007,.042),(.017,.029)],GOLD,BRASS,g.n(12,6))
    g.lathe(p,[(.017,.02),(.046,.041),(.08,.02)],CELADON,JADE,g.n(12,6))
    if not g.low:
        for i in range(5):
            dx = .02*(i-2)
            g.pipe([p+V((dx*.37,-.03,sign*.02)),p+V((dx*.8,-.14,sign*.034)),
                    p+V((dx+.009,-.237-.018*sin(i*2),sign*.039))],.005,0xE45835,SILK,4)


def pendant(g, x, s):
    # Rings on the outer face stay entirely out of the pedestrian envelope.
    p = V((x,walking(x)+.842,s*(RAIL+.193)))
    g.pipe([p+V((0,.221,-s*.15)),p+Y*.221,p+Y*.116],.021,BRONZE,BRASS,g.n(8,5))
    g.ring(p,.127,.033,CELADON,JADE,g.n(28,12),axis=Z)
    if not g.low:
        g.ring(p,.089,.008,GOLD,BRASS,24,axis=Z)
    g.pipe([p-Y*.111,p-Y*.205],.014,CORD,SILK,6)
    tassel(g,p-Y*.227,s)


def lamp(g,x,s):
    p = V((x,walking(x)+.931,s*3.553))
    g.block((x,1.318,s*3.335),(.076,.076,.61),BRONZE,.013,BRASS)
    g.lathe(p,[(.163,.015),(.39,.015)],GOLD,BRASS,8)
    profile = [(-.185,.087,.61),(-.151,.139),(-.091,.17),(0,.18),(.091,.17),(.151,.139),(.185,.087,.61)]
    g.lathe(p,profile,0xF5A143,PAPER,g.n(20,10))
    for k in [-1,1]:
        g.lathe(p+Y*(k*.19),[(-.025,.084),(0,.098),(.025,.084)],BRONZE,BRASS,g.n(14,7))
    if not g.low:
        for i in range(8):
            a = i*tau/8
            g.pipe([p+V((cos(a)*row[1],row[0],sin(a)*row[1])) for row in profile],.006,0x643326,SILK,4)
        g.ring(p,.18,.006,BRONZE,BRASS,20)
    tassel(g,p-Y*.275,s)


def rail(g):
    for s in [-1,1]:
        z = s*RAIL
        for x in POSTS:
            post(g,x,s)
            if abs(x)>6:
                lamp(g,x,s)
            elif x==0 or abs(x)>3:
                pendant(g,x,s)
        for a,b in zip(POSTS,POSTS[1:]):
            pierced(g,(a+b)/2,z)
            for y,r,col,mat in [(1.046,.092,VERMILION,RED),(.917,.043,0x6A2B22,RED),(.253,.046,ASH,STONE)]:
                n = g.n(14,7) if r>.08 else g.n(8,5)
                def section(t):
                    c = mix(col,0xCE7849,.24*max(0,cos(t))**3) if mat==RED else rgb(col)
                    return y+r*cos(t),r*1.1*sin(t),c*(.81+.19*cos(t))
                g.sweep(a+.066,b-.066,z,[section(i*tau/n) for i in range(n)],mat,g.n(8,4))
            if not g.low:
                for x in [a+.158,b-.158]:
                    g.sweep(x-.031,x+.031,z,[(1.046+.098*cos(i*tau/14),.107*sin(i*tau/14),GOLD) for i in range(14)],BRASS,1)


def make(lod):
    g = Bridge(lod)
    for fn in (road,vault,rail):
        start = len(g.faces)
        fn(g)
        print(fn.__name__,sum(len(face)-2 for face in g.faces[start:]))
    g.dress()
    return g
