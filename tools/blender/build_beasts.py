"""构建灵兽 .glb 资产 + assets/manifest-beasts.json。

用法（无头）：
  blender --background --factory-startup --python tools/blender/build_beasts.py -- --out assets/gltf

产物：
  assets/gltf/SM_beast_quad_L0.glb   四足灵兽（狐/犬形）总高 0.75 总长 1.15
  assets/gltf/SM_beast_bird_L0.glb   禽类灵兽（鹤形）总高 1.05
  assets/manifest-beasts.json        资产清单（结构与 assets/manifest.json 一致，scene_id=beast）

脚本幂等：--factory-startup + reset_scene() 每次清场，重复执行产物一致。
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

from lib_build import (  # noqa: E402
    Manifest, bounds, export_glb, join, out_dir, reset_scene, set_origin_floor, tri_count,
)
import kit_beasts as B  # noqa: E402


# key, 构建函数, 备注, (三角面下限, 三角面上限)
ASSETS = [
    ("SM_beast_quad_L0", B.build_quad,
     "四足灵兽 狐/犬形 总高0.75 总长1.15 体宽0.34 四脚着地", (600, 1000)),
    ("SM_beast_bird_L0", B.build_bird,
     "禽类灵兽 鹤形 总高1.05 体长0.55 两脚着地", (500, 900)),
]


def verify(ob, key, tri_range):
    """打印三角面 / 包围盒 / 材质槽，并硬校验落地与材质槽非空。"""
    vs = ob.data.vertices
    xs = [v.co.x for v in vs]
    ys = [v.co.z for v in vs]          # Blender Z = three Y（高度）
    zs = [v.co.y for v in vs]          # Blender Y = -three Z（进深）
    tris = tri_count(ob)
    size = bounds(ob)                  # [x, 高度, 进深]
    slots = [m.name if m else "<empty>" for m in ob.data.materials]
    per_slot = {}
    for poly in ob.data.polygons:
        per_slot[poly.material_index] = per_slot.get(poly.material_index, 0) + 1

    print("[check] %-20s tris=%-4d verts=%-4d size=%s" % (key, tris, len(vs), size))
    print("        x=[%.3f,%.3f] y(高)=[%.3f,%.3f] z(深)=[%.3f,%.3f]"
          % (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)))
    for i, name in enumerate(slots):
        n = per_slot.get(i, 0)
        print("        slot %d %-12s polys=%-3d %s"
              % (i, name, n, "OK" if n > 0 else "EMPTY!"))

    lo, hi = tri_range
    if not lo <= tris <= hi:
        raise RuntimeError("%s 三角面 %d 超出预算 %d~%d" % (key, tris, lo, hi))
    if slots != B.MATERIALS:
        raise RuntimeError("%s 材质槽 %s != %s" % (key, slots, B.MATERIALS))
    empty = [slots[i] for i in range(len(slots)) if per_slot.get(i, 0) == 0]
    if empty:
        raise RuntimeError("%s 材质槽没有实体几何: %s" % (key, empty))
    if abs(min(ys)) > 1e-6:
        raise RuntimeError("%s min.y = %.6f != 0（原点没落在脚底）" % (key, min(ys)))
    return tris, size, slots


def export_beast(parts, key, manifest, out, note, tri_range):
    """join -> 固定材质槽序 -> 原点归地 -> 校验 -> 导出 -> 记 manifest -> 清场。"""
    ob = join(parts, key)
    B.order_materials(ob)
    set_origin_floor(ob, ground=True, center=True)
    verify(ob, key, tri_range)
    path = os.path.join(out, key + ".glb")
    export_glb([ob], path)
    manifest.add(ob, key, note=note)
    print("[glb]   %-20s %d bytes -> %s" % (key, os.path.getsize(path), path))
    bpy.data.objects.remove(ob, do_unlink=True)


def main():
    out = out_dir()
    reset_scene()
    m = Manifest("beast")
    for key, build, note, tri_range in ASSETS:
        export_beast(build(), key, m, out, note, tri_range)
    manifest_path = os.path.join(os.path.dirname(out), "manifest-beasts.json")
    m.write(manifest_path)
    print("[done] glb -> %s" % out)


if __name__ == "__main__":
    main()
