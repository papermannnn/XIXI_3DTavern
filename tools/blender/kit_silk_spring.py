"""Moon spring, metres, Y up, +Z facing the pool. No external geometry or textures."""
from math import sin, cos, pi, tau, exp, floor
from mathutils import Vector

STONE, BRONZE, PAPER, LEAF, MOUNTAIN = 'schist', 'bronze', 'paper', 'fern', 'ridge'

def sat(x):
    return min(1., max(0., x))

def ramp(a, b, x):
    q = sat((x-a)/(b-a))
    return q*q*(3.-2.*q)

def mix(a,b,t):
    return tuple(x+(y-x)*t for x,y in zip(a,b))

def tint(c,g):
    return tuple(sat(x*g) for x in c)

def hash2(x,y):
    q = (x*1619 + y*31337 + 6971) & 0xffffffff
    q = ((q ^ (q >> 16)) * 0x7feb352d) & 0xffffffff
    q = ((q ^ (q >> 15)) * 0x846ca68b) & 0xffffffff
    return ((q ^ (q >> 16)) & 65535) / 32767.5 - 1.

def noise(x,y):
    i,j = floor(x),floor(y)
    u,v = ramp(0,1,x-i),ramp(0,1,y-j)
    return ((1-u)*hash2(i,j)+u*hash2(i+1,j))*(1-v)+((1-u)*hash2(i,j+1)+u*hash2(i+1,j+1))*v

def schist(x,y):
    # Bedding, transverse joints and runoff use different frequencies. Return relief and linear RGB.
    a = noise(x*.49,y*.42)
    b = noise(x*.86+5,y*.94-.14*x)
    w = y-.135*x+.33*a+.08*b
    bed = noise(.54*x,1.75*w)
    crack = 1-ramp(.005,.15,abs(noise(x*1.27+.07*w,w*.48+7)))
    fissure = 1-ramp(.02,.17,abs(noise(.42*x+11,1.32*w)))
    groove = max(.87*crack,fissure)
    relief = .34*a+.175*b+.16*bed-.15*groove+.052*noise(2.3*x,w*3.6)
    rock = mix((.30,.38,.40),(.69,.72,.68),sat(.47+.25*bed+.35*a+.25*b))
    moss = ramp(.19,.7,.7*noise(x*.68-3,y*.7)+.3*bed+.22*noise(x*2,y*3))
    rock = mix(rock,(.37,.55,.32),moss*.88)
    return relief,tint(rock,(1-.33*groove)*(.72+.28*ramp(-.1,1.5,y)))

def portal(u,v):
    # Sweep a continuous tunnel lip. The same parametric surface is sampled at both tiers.
    leg = .16
    h = min(1.,u/leg,(1-u)/leg)
    angle = pi*sat((u-leg)/(1.-2*leg))
    dx,dy = -cos(angle),sin(angle)
    s = sat((v-.28)/.72)
    rx = 1.95 + 12.15*s**1.18
    ry = 2.12 + 5.80*s**1.12
    x = -.16+rx*dx + .17*sin(h*4.8+1.8*angle)
    y = -.38+2.83*h+ry*dy
    d,c = schist(x+.46*(1-v),y)
    seam = .16*sin(6*u*tau+1.2)+.09*sin(u*13*tau)
    rim = (.33*(1-ramp(0,.27,v))-.02+seam+.68*d)*(1-ramp(.28,.67,v))
    x += rim*dx
    y += rim*dy + (.12*sin(1.4*x)+.24*d)*h
    z = -9.55+2.39*ramp(0,.32,v)+.16*sin(1.27*x+.65*y)+.84*d
    z = min(-6.63,z)
    return (x,y,z),tint(c,.59+.41*ramp(0,.37,v))

def sidewall(side,u,v):
    z = -9.4+21.3*u
    y = -.5+v*(8.9+.74*sin(1.11*z+side)+.62*noise(z*.38,side))
    d,c = schist(z+side*24,y)
    x = 11.72-.41*sin(.67*z+side)-.75*d+.34*v
    return (side*max(11.06,x),y,z),c

def ridge(layer,u,v):
    # Three overlapping reliefs in local space, receding behind the portal.
    x=(u-.5)*(32+16*layer)
    f=x/(1+.42*layer)
    z0=(-10.15,-12.85,-16.1)[layer]
    spine=(.49+.32*noise(f*.55+layer*8,12)+.15*noise(f*1.42,layer+9)+.08*noise(f*3.5,4))
    peaks=((-3.3,2.6,1.32),(1.5,2.5,.97),(4.1,3.6,1.2),(-6,3,1.28))
    amp=max(hi*exp(-((f-px+layer*.47)/r)**2) for px,hi,r in peaks)
    h=(.33+layer*.71+spine*(1.55+layer*.75)+amp*(.64+layer*.29))
    h+=1.6*ramp(4.,9.,abs(f))
    y=-4+(h+4)*v
    notch=noise(f*2.3+.22*y,layer+.69*y)
    z=z0+(1.-v)*2.3+noise(f*.85,layer+v)*.75+.19*notch
    haze=(.58,.72,.715)
    base=((.14,.285,.29),(.24,.41,.42),(.43,.565,.57))[layer]
    col=mix(base,haze,.68*(1-ramp(-1.,h*.91,y)))
    return (x,y,z),tint(col,1+.17*notch+.09*sin(f*8.6-.33*y))

def body(g):
    g.grid(g.n(128,76),g.n(42,25),portal,STONE,tile=(11.,5.))
    for s in (-1,1):
        g.grid(g.n(62,37),g.n(28,17),lambda u,v: sidewall(s,u,v),STONE,tile=(8.,3.3),flip=s<0)

def peaks(g):
    for k in range(3):
        g.grid(g.n(72,48),g.n(24,14),lambda u,v:ridge(k,u,v),MOUNTAIN,tile=(9.,3.))

def entry_rock(g):
    """A cleft, a lower shoulder and a buried toe, seen obliquely from the entrance."""
    # Along the face, towards the path, above the paving. Each tier shares the same
    # seven fracture lines; L0 adds a split half-way along each face.
    def world(t, d, h):
        return (.69*t + .724*d, h, -.724*t + .69*d)
    outline = [(1.,.23), (.63,-.78), (-.17,-1.), (-.87,-.59), (-1.,.32), (-.45,.94), (.49,.79)]
    n = g.n(14,7)
    def slab(rows, tilt, seed):
        # Rows: height, lateral offset, depth, half-width, half-depth, cavity light.
        def sample(u,v):
            j = round(v*(len(rows)-1))
            h,t,d,w,b,light = rows[j]
            a = round(u*n)*7/n
            i = int(a)
            x,z = mix(outline[i], outline[(i+1)%7], a-i)
            vein = noise(i*1.7+seed, h*1.4)
            bulge = 1 + .08*vein + (.055*sin(i*7.8+seed) if a!=i else 0.)
            t += w*x*bulge
            d += b*z*bulge
            if j:
                h += tilt*x + .035*z + .038*vein
            stone = mix((.265,.315,.32),(.60,.626,.56),sat(.45+.38*vein+.16*z))
            # The exposed shelf catches lichen, the foot and underside stay dark.
            cover = ramp(-.15,.56, noise(4.3*t+seed,3.6*d+h)+.32*z)
            if j == len(rows)-1 or h < .42:
                cover = .50 + .50*cover
            color = mix(stone,(.24,.405,.116),cover*.85)
            return world(t,d,h), tint(color,light)
        base = len(g.verts)
        g.grid(n,len(rows)-1,sample,STONE,wrap=True,tile=(2.55,rows[-1][0]*1.14))
        # Fan the uneven summit in plan space; the bottom is buried below ground.
        h,t,d,w,b,_ = rows[-1]
        top = g.point(world(t,d,h+.018),(.255,.365,.155))
        rim = base+n*(len(rows)-1)
        for i in range(n):
            j = (i+1)%n
            uv = [(g.verts[k][0],-g.verts[k][1]) for k in (top,rim+i,rim+j)]
            g.face((top,rim+i,rim+j),STONE,uv)

    slab([(-.04,-.06,-.03,.50,.40,.48), (.19,-.07,-.025,.53,.42,.83),
          (.66,-.14,-.05,.40,.38,.98), (.92,-.17,-.062,.355,.33,.78),
          (1.27,-.115,-.045,.37,.345,1.02), (1.35,-.12,-.06,.36,.323,1.06),
          (1.394,-.15,-.077,.292,.274,.47), (1.455,-.16,-.055,.337,.307,.81),
          (1.88,-.09,-.068,.39,.31,.95), (2.145,-.015,-.069,.316,.258,1.07),
          (2.222,-.02,-.089,.25,.216,1.10)], .108, 3)
    slab([(-.045,.227,.087,.311,.305,.40), (.29,.232,.112,.328,.33,.80),
          (.75,.30,.105,.242,.28,.95), (1.065,.323,.077,.216,.252,.90),
          (1.165,.309,.086,.19,.224,1.06), (1.208,.318,.067,.15,.183,.96)], -.077, 9)
    slab([(-.035,-.16,.249,.327,.235,.46), (.155,-.146,.285,.327,.236,.89),
          (.419,-.235,.283,.25,.186,1.), (.493,-.25,.266,.17,.133,.95)], .069, 19)

    def spray(t,d,h,length,angle,count):
        # A central rib and lighter margins give each curling blade a readable fold.
        for i in range(count):
            f = i/(count-1)
            a = angle + (f-.5)*2.65
            size = length*(.86+.14*sin(11*i+h))
            def blade(u,v):
                side = (2*u-1)*(.003+.042*sin(pi*v)**.82)
                r = size*(v*.77+.06*sin(pi*v))
                x = t+cos(a)*r-sin(a)*side
                z = d+sin(a)*r+cos(a)*side
                y = h+size*(.69*sin(2.74*v)+(.18*sin(6.7*i+h)-.18)*v)-abs(side)*.43
                color = mix((.036,.112,.043),(.35,.572,.13),v**.72)
                return world(x,z,y), tint(color,(1.24 if u==.5 else .84)*(.86+.14*cos(i*7.9)))
            g.grid(2,g.n(4,3),blade,LEAF)
    spray(.215,.203,1.178,.332,1.98,g.n(6,4))
    spray(-.35,.165,1.302,.265,2.39,g.n(4,3))
    spray(-.118,.312,.427,.237,1.04,g.n(4,2))


def lantern(g):
    """Weathered stone pedestal, eight open paper windows and a lobed roof. Core y = 1.37."""
    def flutes(a,h,r,c):
        return h,r*(1+.052*cos(8*a)*(ramp(.20,.24,h)*(1-ramp(.25,.30,h))+ramp(.83,.90,h)*(1-ramp(.92,.96,h)))),c
    g.lathe((0,0,0),[(0,.385,.70),(.035,.432,.94),(.115,.422,.97),(.158,.35,.88),(.218,.29,.78),
                    (.252,.25,.94),(.27,.205,.91),(.31,.173,.83),(.38,.16,.9),(.52,.149,.96),(.68,.139,.86),
                    (.82,.136,.96),(.88,.16,.93),(.925,.19,.97),(.97,.204,.82),(1.025,.20,.87),
                    (1.06,.285,.95),(1.105,.289,.98),(1.135,.24,.78)],Vector((.38,.46,.41)),STONE,g.n(16,8),warp=flutes)
    # Fine incised lines on the stem, visible when the camera passes the lantern.
    for i in range(8 if not g.low else 0):
        a=i*pi/4+.12
        g.pipe([(.158*cos(a),.33,.158*sin(a)),(.146*cos(a),.51,.146*sin(a)),(.141*cos(a),.69,.141*sin(a))],.009,(.36,.46,.37),STONE,5)
    g.lathe((0,0,0),[(1.18,.229,.93),(1.21,.239,.86),(1.53,.239,.95),(1.56,.245,.82)],Vector((.94,.74,.45)),PAPER,g.n(16,8),caps=False)
    for i in range(8):
        a=i*pi/4
        pts=[(.24*cos(a),1.14,.24*sin(a)),(.243*cos(a),1.27,.243*sin(a)),(.242*cos(a),1.43,.242*sin(a)),(.24*cos(a),1.56,.24*sin(a))]
        g.pipe(pts,[.024,.019,.019,.023],(.27,.34,.31),STONE,g.n(6,4))
    g.lathe((0,0,0),[(1.127,.242),(1.15,.261),(1.187,.252)],Vector((.32,.39,.36)),STONE,g.n(16,8))
    g.ring((0,1.22,0),.242,.012,(.50,.37,.20),BRONZE,g.n(32,12))
    g.ring((0,1.49,0),.243,.014,(.32,.38,.32),STONE,g.n(32,12))
    def eave(a,h,r,c):
        flare=cos(8*a)
        lift=max(0.,1.-abs(h-1.67)/.095)
        return h+lift*(.023+.043*flare),r*(1+.036*flare*(1-ramp(1.69,1.85,h))),c
    g.lathe((0,0,0),[(1.56,.26,.76),(1.598,.368,.9),(1.638,.46,.97),(1.68,.49,1.04),
                    (1.712,.452,.9),(1.76,.30,.83),(1.815,.19,.9),(1.86,.111,.92)],Vector((.32,.39,.36)),STONE,g.n(24,12),warp=eave)
    g.lathe((0,0,0),[(1.858,.105,.95),(1.889,.096,.85),(1.92,.142,.95),(1.953,.142,.9),(1.98,.083,.82),
                    (2.035,.10,.94),(2.085,.067,.9),(2.113,.03,.88),(2.13,.004,.9)],Vector((.67,.49,.25)),BRONZE,g.n(16,8))
    # Five curled fern fronds emerge behind the plinth and stay below the light chamber.
    for i in range(5):
        a=.7+i*1.16
        reach=.45+(i%2)*.065
        def frond(u,v,a=a,reach=reach):
            t=v; w=u-.5
            across=w*(.128*sin(pi*t)+.009)
            r=.265+(reach-.265)*t
            x=cos(a)*r-sin(a)*across; z=sin(a)*r+cos(a)*across
            y=.071+.162*sin(pi*t)*(1-.28*t)+.038*t
            return (x,y,z),(.15+.14*t,.31+.24*t,.135+.075*t)
        g.grid(g.n(4,2),g.n(8,4),frond,LEAF,tile=(.7,1.5))
