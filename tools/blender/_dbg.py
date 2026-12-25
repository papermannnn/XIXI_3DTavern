import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Matrix
from lib_build import P, reset_scene, bounds
import kit_hall as K
import build_hall as B

reset_scene()
groups = {
  "floor": K.build_floor(),
  "back": B.placed(K.build_wall_back(), 0, 0, -7.4, 0.0),
  "sideL": B.placed(K.build_wall_side(), -12.8, 0, 1.5, math.pi / 2),
  "front": B.placed(K.build_wall_front(), 0, 0, 10.4, math.pi),
  "ceil": K.build_ceiling(),
  "door": B.placed(K.build_door(), 0, 0, 10.38, math.pi),
  "win": B.placed(K.build_window(), -12.74, 1.55, 2.6, -math.pi / 2),
}
for name, objs in groups.items():
    mn = [1e9]*3; mx = [-1e9]*3
    for ob in objs:
        for v in ob.data.vertices:
            w = ob.matrix_world @ v.co
            for i in range(3):
                mn[i] = min(mn[i], w[i]); mx[i] = max(mx[i], w[i])
    print(name, "x[%.2f,%.2f] y[%.2f,%.2f] z[%.2f,%.2f]" % (mn[0], mx[0], mn[1], mx[1], mn[2], mx[2]))
