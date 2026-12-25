import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Matrix
from lib_build import P, reset_scene
import kit_hall as K
import build_hall as B

reset_scene()
objs = K.build_window()
def span(tag):
    mn=[1e9]*3; mx=[-1e9]*3
    for ob in objs:
        for v in ob.data.vertices:
            w = ob.matrix_world @ v.co
            for i in range(3):
                mn[i]=min(mn[i],w[i]); mx[i]=max(mx[i],w[i])
    print(tag, ["%.2f..%.2f"%(mn[i],mx[i]) for i in range(3)])
span("local")
o = objs[0]
print("matrix", [[round(x,3) for x in row] for row in o.matrix_world])
B.placed(objs, 0, 0, 0, -math.pi/2)
span("rotated")
print("matrix2", [[round(x,3) for x in row] for row in o.matrix_world])
