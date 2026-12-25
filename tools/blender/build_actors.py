"""构建冒险者角色 .glb 资产 + assets/manifest-actors.json（精细重做版）。

用法（无头）：
  blender --background --factory-startup --python tools/blender/build_actors.py -- --out assets/gltf

产物：
  assets/gltf/SM_adventurer_male_seated_L0.glb      坐姿男（原点在坐面着地点）
  assets/gltf/SM_adventurer_female_seated_L0.glb    坐姿女（高发髻 + 四绺披发 + 步摇）
  assets/gltf/SM_adventurer_male_stand_L0.glb       站姿男 高 1.7000
  assets/gltf/SM_adventurer_female_stand_L0.glb     站姿女 高 1.6200
  assets/manifest-actors.json                       资产清单（结构与 manifest.json 一致）

校验分两段：
  1) 导出前：三角面预算 / 包围盒锚点（站姿脚底 0 + 头顶总高，坐姿 -0.46 / +0.70）/
     7 个材质槽都有实体几何 + 逐槽三角面分布。
  2) 导出后：把 .glb 重新导入，逐三角面比对「角法线 vs 面法线」验 flat shading，
     并按材质定位眼睛 / 靴尖 / 鼻尖，验正面朝 three.js -Z。

脚本幂等：--factory-startup + reset_scene() 每次清场，重复执行产物一致。
"""

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import bmesh  # noqa: E402

from lib_build import (  # noqa: E402
    Manifest, export_glb, join, out_dir, reset_scene, set_origin_floor, tri_count,
)
import kit_actors as A  # noqa: E402


# key, 性别, 姿态, 备注, 三角面预算, 期望高度, 期望 min.y, 期望 max.y
ASSETS = [
    ("SM_adventurer_male_seated_L0", "male", "seated",
     "男性坐姿 头顶1.16 椅面0.46 原点在坐面 双手搭膝", (1400, 2800), 1.16, -0.46, 0.70),
    ("SM_adventurer_female_seated_L0", "female", "seated",
     "女性坐姿 高发髻 四绺披发 步摇 双手搭膝", (1400, 2800), 1.16, -0.46, 0.70),
    ("SM_adventurer_male_stand_L0", "male", "stand",
     "男性站姿 高1.7000 束发冠+两条垂发 丁字步", (1400, 2800), 1.70, 0.0, 1.70),
    ("SM_adventurer_female_stand_L0", "female", "stand",
     "女性站姿 高1.6200 高发髻 四绺披发 步摇", (1400, 2800), 1.62, 0.0, 1.62),
]

TOL = 1e-4


def strip_uvs(ob):
    """纯色材质不需要 UV：删掉 UV 层（glTF 不再写 TEXCOORD_0）。

    倒角修改器插值出来的 UV 在多次运行间不稳定，会让 .glb 字节漂移；
    资产本来无贴图，去掉后既省体积又让脚本产物字节级幂等。
    """
    me = ob.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])


def canonical_order(ob):
    """按（材质槽, 面心, 面法线）给多边形做确定性重排。

    join / 倒角之后顶点顺序是稳定的，但「面的顺序」在多次运行间会漂移，
    导出的 .glb 索引缓冲随之字节不同（几何完全一样）。排序后脚本产物字节级幂等。
    只重排元素顺序，不动任何顶点坐标与材质归属。
    """
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bm.faces.index_update()

    def face_key(face):
        c = face.calc_center_median()
        n = face.normal
        return (face.material_index,
                round(c.x, 6), round(c.y, 6), round(c.z, 6),
                round(n.x, 5), round(n.y, 5), round(n.z, 5))

    order = sorted(range(len(bm.faces)), key=lambda i: face_key(bm.faces[i]))
    rank = [0] * len(order)
    for r, fi in enumerate(order):
        rank[fi] = r
    bm.faces.sort(key=lambda f: rank[f.index])
    bm.to_mesh(me)
    bm.free()


def axis_ranges(ob):
    """已烘平 -> 局部即世界。返回 three 语义的 (x, 高度 y, 进深 z) 三轴范围。"""
    xs = [v.co.x for v in ob.data.vertices]
    hs = [v.co.z for v in ob.data.vertices]
    ds = [-v.co.y for v in ob.data.vertices]      # three z = -blender y
    return (min(xs), max(xs)), (min(hs), max(hs)), (min(ds), max(ds))


def slot_histogram(ob):
    """逐材质槽统计（面 / 三角面）。"""
    ob.data.calc_loop_triangles()
    polys = {}
    tris = {}
    for poly in ob.data.polygons:
        polys[poly.material_index] = polys.get(poly.material_index, 0) + 1
    for lt in ob.data.loop_triangles:
        tris[lt.material_index] = tris.get(lt.material_index, 0) + 1
    return polys, tris


def verify_geometry(ob, key, tri_range, height, min_y, max_y):
    """导出前硬校验：三角面预算 / 包围盒锚点 / 材质槽齐全且有实体几何。"""
    tris = tri_count(ob)
    slots = [m.name if m else "<empty>" for m in ob.data.materials]
    polys, slot_tris = slot_histogram(ob)
    (x0, x1), (y0, y1), (z0, z1) = axis_ranges(ob)

    lo, hi = tri_range
    if not lo <= tris <= hi:
        raise RuntimeError("%s 三角面 %d 超出预算 %d~%d" % (key, tris, lo, hi))
    if slots != A.MATERIALS:
        raise RuntimeError("%s 材质槽 %s != %s" % (key, slots, A.MATERIALS))
    empty = [slots[i] for i in range(len(slots)) if slot_tris.get(i, 0) == 0]
    if empty:
        raise RuntimeError("%s 材质槽没有实体几何: %s" % (key, empty))
    if abs(y0 - min_y) > TOL or abs(y1 - max_y) > TOL:
        raise RuntimeError("%s 高度锚点 %.5f / %.5f != %.5f / %.5f" % (key, y0, y1, min_y, max_y))
    if abs((y1 - y0) - height) > TOL:
        raise RuntimeError("%s 总高 %.5f != %.5f" % (key, y1 - y0, height))

    print("[check] %-32s tris=%-4d verts=%-4d size=[%.4f, %.4f, %.4f]"
          % (key, tris, len(ob.data.vertices), x1 - x0, y1 - y0, z1 - z0))
    print("        three x=[%.4f, %.4f] y(高)=[%.4f, %.4f] z(进深)=[%.4f, %.4f]"
          % (x0, x1, y0, y1, z0, z1))
    for i, name in enumerate(slots):
        print("        slot %d %-11s polys=%-4d tris=%-4d %s"
              % (i, name, polys.get(i, 0), slot_tris.get(i, 0), "OK" if slot_tris.get(i, 0) else "EMPTY!"))
    return tris, slot_tris


def export_actor(parts, key, gender, pose, manifest, out, note, tri_range, height, min_y, max_y):
    """join -> 固定材质槽序 -> 原点保持设计值 -> 校验 -> 导出 -> 记 manifest -> 清场。"""
    ob = join(parts, key)
    A.order_materials(ob)
    strip_uvs(ob)
    canonical_order(ob)
    set_origin_floor(ob, ground=False, center=False)
    verify_geometry(ob, key, tri_range, height, min_y, max_y)
    path = os.path.join(out, key + ".glb")
    export_glb([ob], path)
    manifest.add(ob, key, note=note)
    print("[glb]   %-32s %d bytes -> %s" % (key, os.path.getsize(path), path))
    bpy.data.objects.remove(ob, do_unlink=True)


# ---------------------------------------------------------------- 导出后回读校验
def corner_normals(me):
    """角法线（4.1+ 用 corner_normals，旧版退回 calc_normals_split）。"""
    try:
        return [n.vector.copy() for n in me.corner_normals]
    except Exception:
        pass
    try:
        me.calc_normals_split()
        return [loop.normal.copy() for loop in me.loops]
    except Exception:
        return None


def collect_mesh(objs):
    """把导入的网格摊平成（世界坐标顶点, 材质名 -> 顶点, 三角面数, 平滑不一致三角面数）。"""
    pts = []
    per_mat = {}
    tri_total = 0
    smooth_bad = 0
    for ob in objs:
        me = ob.data
        me.calc_loop_triangles()
        mw = ob.matrix_world
        mats = [m.name if m else "<none>" for m in me.materials]
        normals = corner_normals(me)
        world = [mw @ v.co for v in me.vertices]
        pts.extend(world)
        for poly in me.polygons:
            name = mats[poly.material_index] if poly.material_index < len(mats) else "<none>"
            bucket = per_mat.setdefault(name, [])
            for vi in poly.vertices:
                bucket.append(world[vi])
        tri_total += len(me.loop_triangles)
        if normals:
            for poly in me.polygons:
                fn = poly.normal
                for li in poly.loop_indices:
                    if normals[li].dot(fn) < 0.999:
                        smooth_bad += 1
                        break
    return pts, per_mat, tri_total, smooth_bad


def verify_glb(key, path, tri_range, height, min_y, max_y, band):
    """把 .glb 重新导入：flat shading（0 个不一致三角面）+ 朝向（鼻尖 / 靴尖在 -Z 侧）+ 尺寸。"""
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.data.objects if o.type == "MESH"]
    if not objs:
        raise RuntimeError("%s 回读失败：glb 里没有网格" % key)

    pts, per_mat, tri_total, smooth_bad = collect_mesh(objs)
    slots = [m.name for o in objs for m in o.data.materials if m]

    # Blender 坐标回读：X = three x；Y = -three z（正面 -Z -> +Y）；Z = three y（高度）
    ys = [p.z for p in pts]
    zs = [-p.y for p in pts]
    h_min, h_max = min(ys), max(ys)
    band_pts = [p for p in pts if band[0] <= p.z <= band[1]]
    eyes = per_mat.get("M_eye", [])
    boots = per_mat.get("M_boot", [])
    skin_band = [p for p in per_mat.get("M_skin", []) if band[0] <= p.z <= band[1]]

    eye_front = (sum(p.y for p in eyes) / len(eyes)) if eyes else None
    toe_front = max((p.y for p in boots), default=None)
    nose_front = max((p.y for p in skin_band), default=None)

    lo, hi = tri_range
    problems = []
    if not lo <= tri_total <= hi:
        problems.append("三角面 %d 超出预算" % tri_total)
    if smooth_bad:
        problems.append("flat shading 不一致三角面 %d" % smooth_bad)
    if abs(h_min - min_y) > 1e-3 or abs(h_max - max_y) > 1e-3:
        problems.append("高度 %.4f~%.4f != %.4f~%.4f" % (h_min, h_max, min_y, max_y))
    if sorted(set(slots)) != sorted(A.MATERIALS):
        problems.append("材质槽 %s" % sorted(set(slots)))
    if eye_front is None or eye_front <= 0.02:
        problems.append("眼睛不在 -Z 侧 (%s)" % eye_front)
    if toe_front is None or toe_front <= 0.02:
        problems.append("靴尖不在 -Z 侧 (%s)" % toe_front)
    if nose_front is None or nose_front <= 0.02:
        problems.append("鼻尖不在 -Z 侧 (%s)" % nose_front)
    if not band_pts:
        problems.append("头部高度区间没有几何")

    print("[glb-check] %-32s tris=%-4d flat_bad=%-2d h=[%.4f, %.4f] (总高 %.4f)"
          % (key, tri_total, smooth_bad, h_min, h_max, h_max - h_min))
    print("            front(-Z): 眼睛 y=%+.3f  靴尖 y=%+.3f  鼻尖 y=%+.3f  (Blender +Y = three -Z)"
          % (eye_front if eye_front is not None else 0.0,
             toe_front if toe_front is not None else 0.0,
             nose_front if nose_front is not None else 0.0))
    print("            materials: %s" % slots)
    if problems:
        raise RuntimeError("%s 回读校验失败: %s" % (key, "; ".join(problems)))
    return tri_total, smooth_bad


def main():
    out = out_dir()
    reset_scene()
    m = Manifest("tavern_hall")
    built = []
    for key, gender, pose, note, tri_range, height, min_y, max_y in ASSETS:
        export_actor(A.build_adventurer(gender, pose), key, gender, pose, m, out, note,
                     tri_range, height, min_y, max_y)
        built.append((key, gender, pose, tri_range, height, min_y, max_y))
    manifest_path = os.path.join(os.path.dirname(out), "manifest-actors.json")
    m.write(manifest_path)

    print("")
    print("[roundtrip] 重新导入 .glb 校验 flat shading 与朝向（three.js 正面 = -Z）")
    for key, gender, pose, tri_range, height, min_y, max_y in built:
        verify_glb(key, os.path.join(out, key + ".glb"), tri_range, height, min_y, max_y,
                   A.head_band(gender, pose))

    print("")
    print("[summary]")
    for item in m.items:
        print("  %-32s tris=%-4d verts=%-4d size=%s slots=%d"
              % (item["asset_key"], item["triangles"], item["vertices"],
                 item["size_m"], len(item["material_slots"])))
    print("[done] glb -> %s" % out)


if __name__ == "__main__":
    main()
