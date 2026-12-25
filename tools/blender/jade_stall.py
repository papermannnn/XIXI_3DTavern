"""Painted inlays, embroidery, fruit skins and foliage for the market kit.

The single shared atlas is generated in memory in Blender. Colour is modulated
by the baked point tint; the first cell is neutral for unprinted fibres.
"""

import os
from pathlib import Path

import blf
import imbuf
import numpy as np

CELLS = ("plain", "peach", "orange", "pear",
         "leaf", "lotus", "weave", "porcelain",
         "fruit", "tea", "wine", "books",
         "flowers", "seal", "page", "lantern")
LABELS = {"fruit":"仙桃灵果", "tea":"云岫春茶", "wine":"杏花仙酿",
          "books":"松风书肆", "flowers":"花间小筑", "seal":"酒", "lantern":"福"}


def tile(name):
    y, x = divmod(CELLS.index(name), 4)
    return (x+.018)/4, (y+.018)/4, .964/4, .964/4


def brush_font():
    paths = [os.getenv("SILK_FONT"), "C:/Windows/Fonts/simkai.ttf",
             "/System/Library/Fonts/STHeiti Light.ttc",
             "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc"]
    for path in paths:
        if path and Path(path).is_file():
            return blf.load(path)
    raise RuntimeError("Set SILK_FONT to a Chinese typeface (e.g. KaiTi)")


def lettering(font, text, size):
    # Draw each glyph separately, crop overshoots and centre by actual ink bounds.
    result = np.zeros((size, size), dtype=float)
    for i, char in enumerate(text):
        s = size if len(text)==1 else int(size*.44)
        buf = imbuf.new((s*2, s*2))
        with buf.with_buffer(write=True) as data:
            np.asarray(data)[:] = 0
        with blf.bind_imbuf(font, buf):
            blf.size(font, s)
            blf.color(font, 1,1,1,1)
            blf.position(font, s*.5, s*.6, 0)
            blf.draw_buffer(font, char)
        with buf.with_buffer() as data:
            mask = np.asarray(data)[:,:,3].copy()/255
        y,x = np.where(mask>0)
        mask = mask[y.min():y.max()+1, x.min():x.max()+1]
        mask = np.maximum.reduce([mask, np.roll(mask,1,0), np.roll(mask,1,1)])
        center = (.5,.5) if len(text)==1 else (.5+(.201 if i<2 else -.201), .5+(.201 if i%2==0 else -.201))
        h,w = mask.shape
        scale = min(size*(.76 if len(text)==1 else .40)/h, size*(.75 if len(text)==1 else .323)/w)
        h,w = max(1,round(h*scale*(1 if len(text)==1 else .88))), max(1,round(w*scale))
        x,y = round(center[0]*size-w/2), round(center[1]*size-h/2)
        result[y:y+h,x:x+w] = mask[np.linspace(0,len(mask)-1,h).astype(int)[:,None],
                                   np.linspace(0,mask.shape[1]-1,w).astype(int)]
    return result


def atlas(lod):
    n = 96 if lod else 320
    font = brush_font()
    rng = np.random.default_rng(7106)
    v,u = (np.indices((n,n))+.5)/n
    x,y = 2*u-1, 2*v-1
    tau = np.pi*2
    noise = rng.normal(0,1,x.shape)
    cloud = np.sin(tau*(u*4+v*3))*.4 + np.sin(tau*(u*7-v*3))*.32 + np.sin(tau*(u*13+v*11))*.28
    r,a = np.hypot(x,y),np.arctan2(y,x)
    canvas = np.ones((4*n,4*n,3),dtype=np.float32)

    def stroke(distance, weight=.018):
        return np.exp(-(distance/weight)**2)

    def save(name, values):
        j,i = divmod(CELLS.index(name),4)
        if values.ndim==2:
            values = values[:,:,None]
        canvas[j*n:(j+1)*n,i*n:(i+1)*n] = np.clip(values,0,1)

    # Water-colour blush, tiny freckles and a sheen at the shoulders.
    for name, tint in [("peach",(.25,.62,.53)),("orange",(.26,.34,.49)),("pear",(.46,.35,.58))]:
        value = .91+.05*cloud+.025*noise
        spots = rng.random(x.shape) > (.994 if name=="peach" else .982)
        freckles = spots.astype(float)
        for axis in (0,1):
            freckles += .26*(np.roll(freckles,1,axis)+np.roll(freckles,-1,axis))
        blush = .16*np.sin(tau*(2*u+.24*np.sin(5*v)))**6 + .37*freckles
        if name=="peach":
            blush += .42*stroke((u-.5)*2,.041)+.11*stroke(y+.21*cloud,.27)
        save(name,(value-.47*blush).clip(.68,1.0))

    vein = stroke(x,.034) + .65*stroke(np.sin((v-.25*abs(x)**.75)*21),.14)*(1-abs(x))**.4
    save("leaf",(.83+.13*(1-abs(x))+.035*cloud+.025*noise+.16*vein).clip(0,1))
    weave = .83+.11*np.cos(15*tau*v+.18*cloud)+.065*np.sin(28*tau*u)*np.sin(15*tau*v)+.02*noise
    save("weave",weave)
    # Continuous scrolling stems, layered lotus leaves and a gold rice-stitch hem.
    vine = stroke(y-.28*np.sin(tau*u),.032)+stroke(y+.28*np.sin(tau*u),.032)
    for s in (-1,1):
        vine += stroke(np.hypot(x-.60*s,(y-.08)*.92)-.186,.027)*(s*x>.53)
        vine += stroke(np.hypot(x-.58*s,y-.075)-.09,.027)*(s*x<.6)
    petals = np.zeros_like(x)
    for j in range(-2,3):
        dx,dy = x, y+.34
        c,s = np.cos(.56*j),np.sin(.56*j)
        across,along = dx*c-dy*s,dx*s+dy*c
        petals += stroke(abs(across)-.116*np.maximum(0,np.sin(np.pi*along/.82))**.76,.024)*(along>0)*(along<.82)
    gold = np.clip(.95*petals + .74*vine + stroke(abs(y)-.88,.024),0,1)
    linen = (.91+.03*noise+.023*np.cos(72*tau*u)*np.cos(65*tau*v))[:,:,None]
    save("lotus",linen*((1-gold[:,:,None])*(.19,.29,.25)+gold[:,:,None]*(1,.82,.47)))
    dragon = stroke(y-.26*np.sin(3*tau*u),.042) + stroke(y+.26*np.sin(3*tau*u),.042)
    dragon += stroke(abs(y)-.74,.06)+stroke(abs(y)-.89,.04)
    save("porcelain",np.clip(dragon,0,1)[:,:,None]*(.13,.26,.31) + (1-np.clip(dragon,0,1))[:,:,None]*(.89,.935,.91))
    for name, label in LABELS.items():
        mask = lettering(font,label,n)
        # Brocade wine seals, blackwood signs with a raised brush edge.
        shade = .87+.037*noise+.055*np.cos(7*tau*v+.37*cloud)
        field = (.66,.082,.047) if name=="seal" else (.20,.094,.067)
        if name=="lantern":
            field=(1,.8,.5)
        edge = np.maximum(abs(x),abs(y))
        border = stroke(edge-.919,.015)+.6*stroke(edge-.881,.012)
        if len(label)>1:
            border += stroke(np.hypot(abs(x)-.805,abs(y)-.712)-.067,.013)
        ink = np.clip(mask+border,0,1)[:,:,None]
        base = shade[:,:,None]*field
        foil = (.53,.14,.043) if name=="lantern" else (1,.839,.511)
        save(name,base*(1-ink)+ink*foil*(.94+.05*np.sin(11*v)+.024*noise)[:,:,None])
    paper = (.94+.015*noise+.036*cloud)[:,:,None]*(1,.932,.77)
    for i, row in enumerate(["松风听雨", "云水无心", "花间一壶", "仙桃灵果"]):
        block = lettering(font,row,n)
        paper[:,i*n//4:(i+1)*n//4] *= 1-.73*block[:,::4,None]
    save("page",paper)
    return canvas