"""五景美术精修 · 专属低模套件（Blender 5.3 程序化建模）.

与现有 kit_hall / kit_venue 同一条管线：纯色 Principled 材质、flat shading、低模大色块。
输出到 assets/gltf + assets/manifest-refine.json；由 build_refine.py 无头执行。
"""
import math
import random

import bmesh
import bpy
from mathutils import Vector

import lib_build
from lib_build import (
    P, beam_between, box, cyl, lathe, sphere, _finish, rnd, reseed,
)

# 新增色板：青绿山居 / 灯火有戏（全部纯色，无贴图）
EXTRA = {
    "tile_teal":   ("#285a60", 0.82, 0.00, 0.0),
    "tile_dark":   ("#17383e", 0.84, 0.00, 0.0),
    "jade_deep":   ("#246c69", 0.66, 0.02, 0.0),
    "jade_soft":   ("#79b8a4", 0.62, 0.00, 0.0),
    "moss":        ("#4e7153", 0.96, 0.00, 0.0),
    "moss_dark":   ("#334d40", 0.96, 0.00, 0.0),
    "paper_cool":  ("#d8e7df", 0.93, 0.00, 0.0),
    "paper_warm2": ("#ead8ae", 0.92, 0.00, 0.0),
    "indigo":      ("#263d69", 0.93, 0.00, 0.0),
    "indigo_deep": ("#182b4d", 0.94, 0.00, 0.0),
    "cinnabar":    ("#a64232", 0.80, 0.00, 0.0),
    "brass":       ("#c29a4c", 0.36, 0.62, 0.0),
    "brass_dark":  ("#7a5e2e", 0.50, 0.55, 0.0),
    "rock_blue":   ("#465962", 0.95, 0.00, 0.0),
    "rock_light":  ("#74858a", 0.95, 0.00, 0.0),
    "wet_stone":   ("#394d53", 0.42, 0.04, 0.0),
    "cloud":       ("#dbe8e5", 0.96, 0.00, 0.0),
    "cloud_shade": ("#9ab9b7", 0.96, 0.00, 0.0),
    "glow_amber":  ("#ffd38a", 0.60, 0.00, 2.0),
    "glow_teal":   ("#7ee6d0", 0.52, 0.00, 1.3),
    "glow_red":    ("#ff6b3c", 0.60, 0.00, 2.5),
    "glow_jade":   ("#a9f2dd", 0.48, 0.00, 1.1),
    "glow_indigo": ("#6e8ee8", 0.62, 0.00, 1.1),
    "earth":       ("#66543d", 0.94, 0.00, 0.0),
    "earth_dark":  ("#3b332c", 0.96, 0.00, 0.0),
}
lib_build.PALETTE.update(EXTRA)


def _scale_apply(ob, scale):
    ob.scale = scale
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return ob


def rock(name, size, loc, material="rock_blue", detail=1, seed=1, rot=(0, 0, 0)):
    """低模景观岩：icosphere 顶点确定性抖动，压平底部。size=(x,y,z) three 尺寸。"""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=1.0, location=P(*loc))
    ob = bpy.context.object
    rr = random.Random(seed * 977 + 31)
    for v in ob.data.vertices:
        k = 1.0 + 0.15 * (rr.random() - 0.5) * 2.0
        v.co.x *= k; v.co.y *= k; v.co.z *= k
    _scale_apply(ob, (size[0] * 0.5, size[2] * 0.5, size[1] * 0.5))
    # 底部略压平，避免悬浮感
    minz = min(v.co.z for v in ob.data.vertices)
    if minz < 0:
        for v in ob.data.vertices:
            if v.co.z < 0: v.co.z *= 0.82
    ob.rotation_euler = (rot[0], -rot[2], rot[1])
    return _finish(ob, name, material, 0.0)


def ring(name, r_out, r_in, thick, loc, material, segments=16, rot=(math.pi / 2, 0, 0)):
    """闭合圆环（窗框/月洞）。"""
    prof = [(r_out, -thick / 2), (r_out, thick / 2), (r_in, thick / 2), (r_in, -thick / 2), (r_out, -thick / 2)]
    ob = lathe(name, prof, loc, material, segments=segments, bevel=0.0)
    # lathe 轴为竖直轴；按 three 欧拉旋转，让圆环立在窗/墙平面内
    ob.rotation_euler = (rot[0], -rot[2], rot[1])
    return ob


def rotated_box(name, size, loc, material, rot=(0, 0, 0), bevel=0.006):
    return box(name, size, loc, material, rot=rot, bevel=bevel)


def glyph_row(prefix, x, y, z, count, step, w=0.16, h=0.2, material="gold", axis="x"):
    out = []
    for i in range(count):
        if axis == "x":
            out.append(box("%s_%d" % (prefix, i), (w, h, 0.035), (x + i * step, y, z), material, bevel=0.004))
            out.append(box("%s_bar_%d" % (prefix, i), (w * 0.55, h * 0.18, 0.045), (x + i * step, y, z - 0.02), "dark", bevel=0.0))
        else:
            out.append(box("%s_%d" % (prefix, i), (0.035, h, w), (x, y, z + i * step), material, bevel=0.004))
    return out


def paper_lantern(prefix, x, y_top, z, size=1.0, cloth="paper_warm2", frame="dark", emissive=True):
    """自发光纸灯笼（挂点 top=0，向下延伸）。y_top 为世界挂点，生成几何的顶在 y_top。"""
    h = 0.58 * size; r = 0.20 * size
    out = []
    out.append(cyl(prefix + "_cord", 0.018 * size, 0.018 * size, 0.22 * size, (x, y_top - 0.11 * size, z), "iron", segments=6))
    prof = [(r * 0.72, -h / 2), (r, -h * 0.28), (r, h * 0.28), (r * 0.72, h / 2)]
    out.append(lathe(prefix + "_body", prof, (x, y_top - 0.22 * size - h / 2, z), "glow_amber" if emissive else cloth, segments=8))
    out.append(cyl(prefix + "_cap_t", r * 0.8, r * 0.8, 0.05 * size, (x, y_top - 0.20 * size, z), frame, segments=8))
    out.append(cyl(prefix + "_cap_b", r * 0.75, r * 0.75, 0.045 * size, (x, y_top - 0.22 * size - h, z), frame, segments=8))
    out.append(cyl(prefix + "_tassel", 0.028 * size, 0.01 * size, 0.20 * size, (x, y_top - 0.35 * size - h, z), "cinnabar", segments=5))
    return out


def floor_slab(name, top_material="stone_dark", tile_material="wet_stone", tile_size=(2.3, 2.3), gap=0.024, accent=None, seed=3):
    """场地底板：27.6×19.8，砖面顶 y=0.20（buildScene 下移 0.2 后就是地面 y=0）。
    砖块顶面严格落在 0.20，垫层顶面压到 0.17：砖缝露出 3cm 深的暗色垫层，
    不再出现薄薄 2mm 的共面 / 近共面 z-fighting 闪面。"""
    rr = random.Random(seed)
    out = [box(name + "_base", (27.6, 0.17, 19.8), (0, 0.085, 0), top_material, bevel=0.0)]
    rows = 8; cols = 11
    sx = 27.4 / cols; sz = 19.6 / rows
    for iz in range(rows):
        for ix in range(cols):
            cx = -13.7 + sx * (ix + 0.5); cz = -9.8 + sz * (iz + 0.5)
            tone = tile_material
            if accent and (ix + iz * 3) % 11 == 0: tone = accent
            if rr.random() < 0.22: tone = top_material
            out.append(box("%s_t_%d_%d" % (name, ix, iz), (sx - gap, 0.05, sz - gap), (cx, 0.175, cz), tone, bevel=0.0))
    return out


# ================================================================ 大堂
def build_hall_column():
    out = []
    # 朱漆立柱：石础 + 柱身 + 铜箍 + 斗拱托
    out.append(box("hc_base", (0.72, 0.22, 0.72), (0, 0.11, 0), "stone_dark", bevel=0.025))
    out.append(box("hc_base2", (0.56, 0.12, 0.56), (0, 0.27, 0), "stone", bevel=0.02))
    out.append(cyl("hc_shaft", 0.24, 0.20, 3.95, (0, 2.30, 0), "lacquer", segments=8))
    for y in (0.55, 2.3, 3.95):
        out.append(cyl("hc_band_%d" % int(y * 10), 0.265, 0.265, 0.10, (0, y, 0), "brass", segments=8))
    out.append(box("hc_cap", (0.82, 0.22, 0.72), (0, 4.36, 0), "dark", bevel=0.02))
    for sx in (-1, 1):
        out.append(box("hc_bracket_%d" % sx, (0.64, 0.16, 0.34), (sx * 0.42, 4.18, 0), "wood", bevel=0.012))
    return out


def build_hall_entry_beam():
    out = []
    # 挂点局部 y=0，向上生长；摆放时抬到 4.1
    out.append(box("heb_beam", (10.8, 0.34, 0.38), (0, 0.17, 0), "dark", bevel=0.02))
    out.append(box("heb_trim", (10.3, 0.10, 0.42), (0, -0.02, 0), "brass_dark", bevel=0.01))
    for i, x in enumerate((-4.6, -2.3, 0.0, 2.3, 4.6)):
        out.append(box("heb_bracket_%d" % i, (0.42, 0.42, 0.46), (x, 0.38, 0), "wood", bevel=0.015))
    # 中央匾额 + 三个金符文块
    out.append(box("heb_plaque", (2.7, 0.56, 0.10), (0, 0.55, 0.25), "lacquer", bevel=0.02))
    out += glyph_row("heb_glyph", -0.62, 0.55, 0.31, 5, 0.31, 0.18, 0.26, "gold")
    return out


def build_hall_bar_canopy():
    out = []
    # 吧台上方的木格雨棚与三盏吊灯；局部 y=0 是吊架顶，向下有 0.9m
    out.append(box("hbc_top", (8.4, 0.18, 1.35), (0, -0.09, 0), "dark", bevel=0.02))
    out.append(box("hbc_beam", (8.8, 0.26, 0.22), (0, -0.28, 0), "wood", bevel=0.02))
    for x in (-3.9, -2.0, 0.0, 2.0, 3.9):
        out.append(box("hbc_rib_%d" % int(x * 10), (0.14, 0.28, 1.55), (x, -0.42, 0), "wood", bevel=0.01))
    for x in (-2.6, 0.0, 2.6):
        out += paper_lantern("hbc_lantern_%d" % int(x * 10), x, -0.52, 0, 1.12)
    for x in (-3.7, 3.7):
        out.append(cyl("hbc_chain_%d" % int(x * 10), 0.03, 0.03, 1.50, (x, 0.75, 0), "iron", segments=6))
    return out


def build_hall_runner():
    out = []
    out.append(box("hr_cloth", (3.1, 0.025, 7.4), (0, 0.012, 0), "indigo_deep", bevel=0.0))
    out.append(box("hr_border_l", (0.11, 0.03, 7.4), (-1.48, 0.018, 0), "brass_dark", bevel=0.0))
    out.append(box("hr_border_r", (0.11, 0.03, 7.4), (1.48, 0.018, 0), "brass_dark", bevel=0.0))
    for i, z in enumerate((-3.0, -1.5, 0.0, 1.5, 3.0)):
        out.append(box("hr_diamond_%d" % i, (0.45, 0.03, 0.45), (0, 0.02, z), "jade_deep", rot=(0, math.pi / 4, 0), bevel=0.0))
    return out


def build_hall_banner():
    out = []
    out.append(cyl("hb_rod", 0.045, 0.045, 1.25, (0, -0.02, 0), "brass", segments=8, rot=(0, 0, math.pi / 2)))
    out.append(box("hb_cloth", (1.12, 2.9, 0.035), (0, -1.48, 0), "jade_deep", bevel=0.0))
    out.append(box("hb_edge_t", (1.16, 0.12, 0.05), (0, -0.12, 0), "brass", bevel=0.008))
    out.append(box("hb_edge_b", (1.16, 0.14, 0.05), (0, -2.92, 0), "brass", bevel=0.008))
    out.append(ring("hb_emblem", 0.32, 0.23, 0.04, (0, -1.15, 0.04), "gold", segments=12))
    out.append(box("hb_stem", (0.08, 0.95, 0.05), (0, -2.1, 0.03), "gold", bevel=0.004))
    return out


def build_hall_kettle_bench():
    out = []
    out.append(box("hkb_top", (1.0, 0.10, 0.62), (0, 0.48, 0), "wood", bevel=0.012))
    for sx in (-1, 1):
        out.append(box("hkb_leg_%d" % sx, (0.12, 0.46, 0.48), (sx * 0.38, 0.23, 0), "dark", bevel=0.008))
    out.append(box("hkb_shelf", (0.82, 0.05, 0.42), (0, 0.20, 0), "wood_light", bevel=0.006))
    # 铁壶、温酒小坛、两只杯
    out.append(lathe("hkb_kettle", [(0.13, 0), (0.18, 0.04), (0.17, 0.20), (0.10, 0.27), (0.06, 0.30)], (-0.20, 0.53, 0), "iron", segments=9))
    out.append(cyl("hkb_kettle_lid", 0.065, 0.05, 0.04, (-0.20, 0.85, 0), "brass", segments=8))
    out.append(beam_between("hkb_spout", (-0.05, 0.66, 0), (0.10, 0.74, 0), 0.035, "iron", 0.008))
    out.append(lathe("hkb_winepot", [(0.08, 0), (0.13, 0.05), (0.12, 0.18), (0.07, 0.23), (0.05, 0.28)], (0.25, 0.53, 0.02), "terracotta", segments=8))
    out.append(cyl("hkb_winepot_lid", 0.065, 0.055, 0.035, (0.25, 0.825, 0.02), "cinnabar", segments=8))
    out.append(lathe("hkb_cup0", [(0.03, 0), (0.055, 0.02), (0.06, 0.08), (0.05, 0.09)], (0.12, 0.53, 0.16), "paper", segments=8))
    out.append(lathe("hkb_cup1", [(0.03, 0), (0.055, 0.02), (0.06, 0.08), (0.05, 0.09)], (-0.08, 0.53, 0.16), "paper", segments=8))
    return out


def build_hall_firewood():
    out = []
    for row in range(3):
        for i in range(4 - row):
            x = -0.42 + i * 0.28 + row * 0.14; y = 0.15 + row * 0.25
            out.append(cyl("hfw_log_%d_%d" % (row, i), 0.12, 0.12, 0.74, (x, y, 0), "wood", segments=7, rot=(0, 0, math.pi / 2)))
            out.append(cyl("hfw_end_%d_%d" % (row, i), 0.10, 0.10, 0.03, (x - 0.37, y, 0), "wood_light", segments=7, rot=(0, 0, math.pi / 2)))
    out.append(box("hfw_rail", (1.35, 0.08, 0.08), (0, 0.06, -0.40), "dark", bevel=0.008))
    out.append(box("hfw_rail2", (1.35, 0.08, 0.08), (0, 0.06, 0.40), "dark", bevel=0.008))
    return out


def flat_poly(name, pts, thickness, z, material):
    """竖直的剪影多边形（x,y 平面，朝 -Z 可见），用于远山/云片/圆盘。"""
    bm = bmesh.new()
    f = [bm.verts.new(P(x, y, z - thickness / 2)) for x, y in pts]
    b = [bm.verts.new(P(x, y, z + thickness / 2)) for x, y in pts]
    bm.faces.new(f)
    bm.faces.new(tuple(reversed(b)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((f[i], f[j], b[j], b[i]))
    return _new_mesh_simple(name, bm, material)


def _new_mesh_simple(name, bm, material):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return _finish(ob, name, material, 0.0)


def disc(name, radius, segments, loc, material, thickness=0.04, rot=(math.pi / 2, 0, 0)):
    pts = [(radius * math.cos(2 * math.pi * i / segments), radius * math.sin(2 * math.pi * i / segments)) for i in range(segments)]
    ob = flat_poly(name, pts, thickness, 0.0, material)
    # flat_poly 在 x,y 平面；这里旋转到 x,z 平放时用 cyl 更简单
    bpy.data.objects.remove(ob, do_unlink=True)
    return cyl(name, radius, radius, thickness, loc, material, segments=segments, rot=rot, bevel=0.0)


# ================================================================ 茶舍 · 云梦茶寮
def build_floor_tea():
    out = floor_slab("ft", "earth_dark", "earth", accent="moss_dark", seed=21)
    # 三条浅青石走道：入口到中庭、通往窗边茶席（叠在砖面上，整体抬高 1.5cm，避免与垫层共面）
    out.append(box("ft_axis", (2.7, 0.018, 15.2), (0, 0.206, 1.4), "stone", bevel=0.0))
    for i in range(8):
        out.append(box("ft_axis_line_%d" % i, (2.2, 0.008, 0.06), (0, 0.2185, -5.0 + i * 1.8), "paper_warm", bevel=0.0))
    return out


def build_tea_house_shell():
    out = []
    # 侧墙、后墙、前墙：灰泥 + 木骨 + 纸窗
    for s in (-1, 1):
        out.append(box("ths_side_%d" % s, (0.24, 4.6, 17.7), (s * 12.70, 2.30, 1.45), "plaster", bevel=0.0))
        out.append(box("ths_wains_%d" % s, (0.28, 0.72, 17.7), (s * 12.57, 0.36, 1.45), "wood", bevel=0.008))
        out.append(box("ths_rail_%d" % s, (0.32, 0.16, 17.8), (s * 12.54, 4.55, 1.45), "dark", bevel=0.01))
        for z in (-6.7, -3.7, -0.5, 2.7, 5.9, 9.6):
            out.append(box("ths_post_%d_%d" % (s, int(z * 10)), (0.34, 4.65, 0.32), (s * 12.48, 2.32, z), "wood", bevel=0.012))
            out.append(box("ths_post_base_%d_%d" % (s, int(z * 10)), (0.44, 0.42, 0.42), (s * 12.42, 0.21, z), "stone", bevel=0.015))
        for wi, wz in enumerate((-2.2, 2.6, 7.2)):
            # 纸窗：内嵌发光纸面 + 格栅
            out.append(box("ths_winpaper_%d_%d" % (s, wi), (0.06, 2.35, 2.25), (s * 12.52, 2.65, wz), "paper_cool", bevel=0.0))
            for k in range(4):
                out.append(box("ths_winv_%d_%d_%d" % (s, wi, k), (0.09, 2.40, 0.07), (s * 12.46, 2.65, wz - 0.88 + k * 0.59), "dark", bevel=0.0))
            for k in range(3):
                out.append(box("ths_winh_%d_%d_%d" % (s, wi, k), (0.09, 0.07, 2.30), (s * 12.46, 1.95 + k * 0.68, wz), "dark", bevel=0.0))
        out.append(box("ths_eave_%d" % s, (0.34, 0.28, 18.2), (s * 12.62, 4.85, 1.45), "dark", bevel=0.012))
    # 后墙：中间是 10.2m 宽的大观景窗，下墙 1.05m 高
    out.append(box("ths_back_low", (10.2, 1.05, 0.30), (0, 0.525, -7.18), "wood", bevel=0.0))
    out.append(box("ths_back_sill", (10.6, 0.18, 0.55), (0, 1.08, -7.02), "dark", bevel=0.02))
    for s in (-1, 1):
        # 后墙两翼补满到侧墙：原先只宽 2.45（到 x=±7.6），在 x 7.6~12.6 之间留出两个透出背景色的大洞
        out.append(box("ths_back_side_%d" % s, (7.53, 4.4, 0.30), (s * 8.935, 2.20, -7.18), "plaster", bevel=0.0))
        out.append(box("ths_back_wains_%d" % s, (7.41, 0.72, 0.32), (s * 8.875, 0.36, -7.08), "wood", bevel=0.008))
        out.append(box("ths_back_post_%d" % s, (0.32, 4.45, 0.44), (s * 5.08, 2.22, -7.10), "dark", bevel=0.014))
        out.append(box("ths_back_trim_%d" % s, (0.16, 3.4, 0.40), (s * 7.0, 2.65, -7.02), "wood", bevel=0.01))
        # 纸格窗：与侧墙 / 前墙同款，给后墙两翼补上开口与层次
        wx, wy = s * 8.95, 2.62
        out.append(box("ths_back_winpaper_%d" % s, (2.0, 1.7, 0.06), (wx, wy, -7.01), "paper_cool", bevel=0.0))
        for k in range(4):
            out.append(box("ths_back_winv_%d_%d" % (s, k), (0.07, 1.76, 0.09), (wx - 0.75 + k * 0.5, wy, -6.96), "dark", bevel=0.0))
        for k in range(3):
            out.append(box("ths_back_winh_%d_%d" % (s, k), (2.06, 0.07, 0.09), (wx, wy - 0.425 + k * 0.425, -6.96), "dark", bevel=0.0))
        out.append(box("ths_back_winf_t_%d" % s, (2.24, 0.12, 0.12), (wx, wy + 0.91, -6.95), "wood", bevel=0.01))
        out.append(box("ths_back_winf_b_%d" % s, (2.24, 0.12, 0.12), (wx, wy - 0.91, -6.95), "wood", bevel=0.01))
        for e in (-1, 1):
            out.append(box("ths_back_winf_s_%d_%d" % (s, e), (0.12, 1.94, 0.12), (wx + e * 1.06, wy, -6.95), "wood", bevel=0.01))
    out.append(box("ths_back_top", (25.4, 1.05, 0.30), (0, 4.925, -7.18), "plaster", bevel=0.0))
    # 山墙封板：前后墙顶到屋顶底面之间原本是空的，室内仰视会透出背景色
    gable = [(-12.8, 4.58), (12.8, 4.58), (12.8, 4.72), (0, 6.54), (-12.8, 4.72)]
    out.append(flat_poly("ths_gable_front", gable, 0.20, 10.24, "plaster"))
    out.append(flat_poly("ths_gable_back", [(-8.0, 5.42), (8.0, 5.42), (0, 6.62)], 0.20, -7.18, "plaster"))
    out.append(box("ths_back_lintel", (10.6, 0.24, 0.42), (0, 4.42, -7.08), "wood", bevel=0.014))
    # 前墙（门洞 x ±2.2）
    for s in (-1, 1):
        out.append(box("ths_front_%d" % s, (10.43, 4.65, 0.28), (s * 7.42, 2.32, 10.24), "plaster", bevel=0.0))
        out.append(box("ths_front_wains_%d" % s, (10.35, 0.72, 0.32), (s * 7.38, 0.36, 10.14), "wood", bevel=0.008))
        out.append(box("ths_front_post_%d" % s, (0.34, 4.7, 0.44), (s * 2.2, 2.35, 10.16), "dark", bevel=0.012))
        out.append(box("ths_front_win_%d" % s, (3.0, 2.3, 0.05), (s * 7.2, 2.55, 10.08), "paper_cool", bevel=0.0))
        for k in range(4):
            out.append(box("ths_front_winv_%d_%d" % (s, k), (0.07, 2.35, 0.08), (s * 7.2 - 1.1 + k * 0.73, 2.55, 10.03), "dark", bevel=0.0))
        for k in range(3):
            out.append(box("ths_front_winh_%d_%d" % (s, k), (3.0, 0.07, 0.08), (s * 7.2, 1.85 + k * 0.7, 10.03), "dark", bevel=0.0))
    out.append(box("ths_front_lintel", (4.75, 1.15, 0.30), (0, 4.15, 10.24), "plaster", bevel=0.0))
    out.append(box("ths_front_beam", (5.0, 0.24, 0.42), (0, 3.62, 10.15), "wood", bevel=0.012))
    # 屋架：双坡屋顶 + 檐口 + 椽条 + 檩条 + 大梁
    half = 13.0; rise = 1.85; ang = math.atan2(rise, half); span = math.hypot(half, rise)
    for s in (-1, 1):
        out.append(box("ths_roof_%d" % s, (span + 0.25, 0.18, 18.9), (s * half / 2, 5.68, 1.45), "tile_teal", rot=(0, 0, -s * ang), bevel=0.0))
        out.append(box("ths_eave_fascia_%d" % s, (0.28, 0.34, 19.1), (s * 12.92, 4.86, 1.45), "wood", bevel=0.012))
        for i in range(17):
            z = -7.6 + i * 1.12
            out.append(box("ths_tile_%d_%d" % (s, i), (span, 0.08, 0.11), (s * half / 2, 5.82, z), "tile_dark", rot=(0, 0, -s * ang), bevel=0.0))
        for i in range(12):
            z = -6.9 + i * 1.5
            out.append(box("ths_rafter_%d_%d" % (s, i), (span - 0.5, 0.11, 0.10), (s * half / 2, 5.47, z), "wood", rot=(0, 0, -s * ang), bevel=0.0))
    out.append(box("ths_ridge", (0.34, 0.30, 19.2), (0, 6.62, 1.45), "dark", bevel=0.02))
    for s in (-1, 1):
        out.append(box("ths_ridge_tip_%d" % s, (0.24, 0.56, 0.62), (0, 6.82, s * 8.8 + 1.45), "brass_dark", rot=(s * 0.35, 0, 0), bevel=0.012))
    for x in (-9.5, -6.3, -3.2, 0, 3.2, 6.3, 9.5):
        y = 6.55 - abs(x) * rise / half - 0.22
        out.append(box("ths_purlin_%d" % int(x * 10), (0.13, 0.13, 18.1), (x, y, 1.45), "dark", bevel=0.0))
    for i, z in enumerate((-5.4, -0.1, 5.2, 9.7)):
        out.append(box("ths_tiebeam_%d" % i, (25.1, 0.26, 0.24), (0, 4.48, z), "wood", bevel=0.014))
        for s in (-1, 1):
            out.append(box("ths_brace_%d_%d" % (i, s), (0.18, 1.05, 0.20), (s * 4.8, 4.93, z), "dark", rot=(0, 0, -s * 0.55), bevel=0.008))
    # 侧列柱（靠墙，不占通道）
    for s in (-1, 1):
        for z in (-6.3, -0.6, 5.0, 9.3):
            out.append(cyl("ths_col_%d_%d" % (s, int(z * 10)), 0.23, 0.19, 4.5, (s * 11.75, 2.25, z), "wood", segments=8))
            out.append(box("ths_colbase_%d_%d" % (s, int(z * 10)), (0.56, 0.28, 0.56), (s * 11.75, 0.14, z), "stone", bevel=0.02))
    # 后窗下沿的木槛与花槽
    out.append(box("ths_back_shelf", (9.4, 0.10, 0.34), (0, 1.18, -7.20), "dark", bevel=0.012))
    return out


def build_tea_backdrop():
    out = []
    far = [(-6.2, 0), (6.2, 0), (6.2, 0.9), (4.6, 1.5), (3.6, 2.3), (2.8, 1.8), (1.7, 3.4), (0.6, 2.5), (-0.7, 3.7), (-1.8, 2.4), (-3.1, 2.8), (-4.4, 1.7), (-6.2, 2.0)]
    mid = [(-6.2, 0), (6.2, 0), (6.2, 0.7), (4.8, 1.35), (3.6, 1.0), (2.3, 2.35), (1.2, 1.45), (0.1, 2.05), (-1.1, 1.15), (-2.5, 2.3), (-3.8, 1.1), (-5.0, 1.5), (-6.2, 0.8)]
    near = [(-6.2, 0), (6.2, 0), (6.2, 0.45), (4.2, 0.9), (2.9, 0.55), (1.2, 1.35), (-0.3, 0.72), (-1.8, 1.3), (-3.4, 0.65), (-5.0, 0.95), (-6.2, 0.45)]
    out.append(flat_poly("tb_far", far, 0.08, -0.40, "cloud_shade"))
    out.append(flat_poly("tb_mid", mid, 0.10, -0.12, "jade_soft"))
    out.append(flat_poly("tb_near", near, 0.12, 0.16, "jade_deep"))
    # 雾带与水面碎光
    for i, (y, w) in enumerate(((1.1, 11.6), (1.65, 9.0), (0.55, 12.0))):
        out.append(box("tb_mist_%d" % i, (w, 0.16, 0.10), (0.2 - i * 0.4, y, -0.22 + i * 0.10), "cloud", bevel=0.0))
    out.append(box("tb_water", (12.4, 0.48, 0.12), (0, 0.22, 0.36), "jade_deep", bevel=0.0))
    for i in range(7):
        out.append(box("tb_glint_%d" % i, (0.9 + (i % 3) * 0.5, 0.035, 0.08), (-4.0 + i * 1.4, 0.25 + (i % 2) * 0.14, 0.44), "jade_soft", bevel=0.0))
    # 暖日/月轮
    pts = [(2.9 + 0.5 * math.cos(i * math.pi / 6), 3.25 + 0.5 * math.sin(i * math.pi / 6)) for i in range(12)]
    out.append(flat_poly("tb_sun", pts, 0.06, -0.44, "glow_amber"))
    # 近景松枝剪影（低模折线）
    out.append(beam_between("tb_branch", (-6.0, 3.8, 0.40), (-3.6, 3.2, 0.40), 0.09, "earth_dark", 0.0))
    for i, (bx, by) in enumerate(((-5.3, 3.58), (-4.8, 3.46), (-4.2, 3.33), (-3.8, 3.23))):
        out.append(flat_poly("tb_needles_%d" % i, [(bx - 0.38, by), (bx + 0.05, by + 0.38), (bx + 0.42, by + 0.08), (bx + 0.05, by - 0.14)], 0.04, 0.42, "moss_dark"))
    return out


def build_tea_front_scene():
    """茶寮门外庭院远景（局部原点 = 门洞地面中心，+z 朝门外）：
    补缝石槛 + 前院地面 + 石径/石灯 + 竹丛远树 + 层叠远山与雾带，填实门洞外景。"""
    out = []
    # 门槛石：盖住地板端头（本地 z≈-0.34）到前墙之间的缝，比室内地面高 6mm
    out.append(box("tfs_threshold", (4.7, 0.036, 0.86), (0, -0.012, 0.04), "stone_dark", bevel=0.02))
    # 前院地面：顶面 y=-0.004，略低于室内地面，避免与砖面共面
    out.append(box("tfs_ground", (32.0, 0.10, 8.4), (0, -0.054, 3.8), "earth", bevel=0.0))
    # 门前青石步道 + 错缝石板 + 路沿
    out.append(box("tfs_path", (3.2, 0.022, 7.6), (0, -0.008, 4.0), "stone", bevel=0.0))
    for i in range(5):
        out.append(box("tfs_paver_%d" % i, (2.2, 0.012, 0.5), (0, 0.003, 1.3 + i * 1.4), "stone_dark" if i % 2 else "wet_stone", bevel=0.0))
    for sx in (-1, 1):
        out.append(box("tfs_curb_%d" % sx, (0.16, 0.05, 7.6), (sx * 1.68, -0.014, 4.0), "stone_dark", bevel=0.012))
    # 门前石灯一对
    for sx in (-1, 1):
        lx, lz = sx * 2.95, 2.4
        out.append(box("tfs_lantern_base_%d" % sx, (0.46, 0.18, 0.46), (lx, 0.086, lz), "stone_dark", bevel=0.03))
        out.append(box("tfs_lantern_post_%d" % sx, (0.22, 0.66, 0.22), (lx, 0.5, lz), "stone", bevel=0.02))
        out.append(box("tfs_lantern_box_%d" % sx, (0.34, 0.30, 0.34), (lx, 0.99, lz), "paper_warm2", bevel=0.02))
        out.append(box("tfs_lantern_cap_%d" % sx, (0.56, 0.14, 0.56), (lx, 1.20, lz), "stone_dark", bevel=0.03))
        out.append(box("tfs_lantern_top_%d" % sx, (0.18, 0.10, 0.18), (lx, 1.32, lz), "stone_dark", bevel=0.02))
    # 院中灌木 / 苔石
    for i, (rx, rz, rw, rh, mat) in enumerate(((-3.9, 2.9, 1.5, 0.9, "moss_dark"), (3.7, 3.3, 1.7, 1.0, "moss"),
                                               (-5.8, 4.7, 2.0, 1.2, "moss_dark"), (5.3, 4.3, 1.9, 1.1, "moss"),
                                               (-2.6, 4.9, 1.1, 0.6, "moss"), (2.9, 5.3, 1.2, 0.65, "moss_dark"))):
        out.append(rock("tfs_shrub_%d" % i, (rw, rh, rw * 0.85), (rx, rh * 0.41 - 0.004, rz), mat, detail=1, seed=710 + i))
    # 竹丛（两侧框景）
    def bamboo(prefix, bx, bz, n, top, mat="moss_dark"):
        for i in range(n):
            x = bx + (i - (n - 1) / 2.0) * 0.42
            h = top - (i % 3) * 0.45
            out.append(box("%s_stalk_%d" % (prefix, i), (0.07, h, 0.07), (x, h / 2 - 0.004, bz + (i % 2) * 0.16), "moss", bevel=0.0))
            for k in range(3):
                ly = h * (0.58 + 0.14 * k)
                side = 1 if (i + k) % 2 else -1
                out.append(flat_poly("%s_leaf_%d_%d" % (prefix, i, k),
                                     [(x, ly), (x + side * 0.95, ly + 0.28), (x + side * 0.55, ly - 0.06), (x + side * 0.08, ly - 0.16)],
                                     0.04, bz + 0.22, mat))
    bamboo("tfs_bamboo_l", -5.2, 5.0, 5, 4.7)
    bamboo("tfs_bamboo_r", 5.4, 5.2, 5, 4.9)
    # 老树两株：干 + 层叠树冠剪影
    def tree(prefix, tx, tz, th, cw, ch, mat="jade_deep"):
        out.append(box(prefix + "_trunk", (0.24, th, 0.24), (tx, th / 2 - 0.004, tz), "earth_dark", bevel=0.02))
        for k, (dy, w, h) in enumerate(((0.0, cw, ch), (0.30, cw * 0.78, ch * 0.8), (-0.24, cw * 0.66, ch * 0.66))):
            cy = th + dy * ch - 0.004
            pts = [(tx - w * 0.5, cy), (tx - w * 0.28, cy + h * 0.52), (tx - w * 0.06, cy + h * 0.8), (tx + w * 0.16, cy + h * 0.55),
                   (tx + w * 0.36, cy + h * 0.72), (tx + w * 0.5, cy + h * 0.28), (tx + w * 0.34, cy), (tx + w * 0.1, cy + h * 0.14), (tx - w * 0.2, cy + h * 0.05)]
            out.append(flat_poly("%s_canopy_%d" % (prefix, k), pts, 0.26, tz, mat if k != 1 else "moss_dark"))
    tree("tfs_tree_l", -7.4, 5.9, 1.9, 3.3, 2.3)
    tree("tfs_tree_r", 7.3, 6.2, 2.1, 3.5, 2.4)
    # 远山剪影（三层，宽幅覆盖所有室内站位透过门洞看出去的范围）
    far = [(-16.0, 0), (16.0, 0), (16.0, 1.9), (12.4, 3.1), (9.4, 2.2), (7.0, 4.0), (4.6, 2.7), (2.2, 4.7), (-0.4, 3.1), (-2.8, 4.2), (-5.2, 2.8), (-7.8, 3.4), (-10.6, 2.3), (-13.0, 2.9), (-16.0, 2.0)]
    mid = [(-16.0, 0), (16.0, 0), (16.0, 1.2), (12.6, 2.2), (9.6, 1.5), (6.8, 3.0), (4.0, 1.9), (1.6, 2.6), (-0.8, 1.7), (-3.4, 2.7), (-6.0, 1.6), (-8.8, 2.3), (-11.4, 1.4), (-13.6, 1.9), (-16.0, 1.3)]
    near = [(-16.0, 0), (16.0, 0), (16.0, 0.8), (12.2, 1.35), (9.0, 0.9), (6.2, 1.6), (3.6, 0.85), (1.2, 1.15), (-1.2, 0.8), (-3.8, 1.4), (-6.4, 0.9), (-9.2, 1.25), (-11.8, 0.85), (-14.0, 1.0), (-16.0, 0.85)]
    out.append(flat_poly("tfs_far", far, 0.10, 7.55, "cloud_shade"))
    out.append(flat_poly("tfs_mid", mid, 0.12, 7.35, "jade_soft"))
    out.append(flat_poly("tfs_near", near, 0.14, 7.15, "jade_deep"))
    # 雾带与暖日
    for i, (y, w, z) in enumerate(((0.95, 22.0, 6.95), (1.55, 17.0, 7.05), (2.15, 12.0, 7.2))):
        out.append(box("tfs_mist_%d" % i, (w, 0.16, 0.10), (0.5 - i * 0.4, y, z), "cloud", bevel=0.0))
    sun = [(-5.2 + 0.66 * math.cos(i * math.pi / 6), 4.25 + 0.66 * math.sin(i * math.pi / 6)) for i in range(12)]
    out.append(flat_poly("tfs_sun", sun, 0.06, 7.62, "glow_amber"))
    # 近景松枝（右上角探入，呼应后窗构图）
    out.append(beam_between("tfs_branch", (4.0, 3.85, 6.4), (2.4, 3.35, 6.4), 0.10, "earth_dark", 0.0))
    for i, (bx, by) in enumerate(((3.5, 3.68), (3.1, 3.54), (2.7, 3.44), (2.35, 3.34))):
        out.append(flat_poly("tfs_needles_%d" % i, [(bx - 0.4, by), (bx + 0.05, by + 0.4), (bx + 0.44, by + 0.09), (bx + 0.05, by - 0.15)], 0.04, 6.5, "moss_dark"))
    return out


def build_tea_moon_window():
    out = []
    out.append(ring("tmw_outer", 1.56, 1.34, 0.16, (0, 0, 0), "dark", segments=20))
    out.append(ring("tmw_inner", 1.35, 1.29, 0.07, (0, 0, 0.04), "brass_dark", segments=20))
    for x in (-0.66, 0.0, 0.66):
        out.append(box("tmw_v_%d" % int(x * 10), (0.055, 2.4 - abs(x) * 0.8, 0.05), (x, 0, 0.05), "dark", bevel=0.0))
    for y in (-0.55, 0.0, 0.55):
        w = 2 * math.sqrt(max(0.01, 1.32 ** 2 - y ** 2))
        out.append(box("tmw_h_%d" % int(y * 10), (w, 0.055, 0.05), (0, y, 0.05), "dark", bevel=0.0))
    return out


def build_tea_window_bench():
    out = []
    out.append(box("twb_base", (3.6, 0.30, 0.72), (0, 0.22, 0), "dark", bevel=0.02))
    for sx in (-1.45, 1.45):
        out.append(box("twb_leg_%d" % int(sx), (0.22, 0.25, 0.60), (sx, 0.125, 0), "wood", bevel=0.01))
    out.append(box("twb_cushion", (3.18, 0.14, 0.64), (0, 0.44, 0.0), "jade_deep", bevel=0.04))
    out.append(box("twb_back", (3.4, 1.02, 0.12), (0, 0.78, -0.34), "wood", bevel=0.02))
    out.append(box("twb_back_cush", (2.6, 0.55, 0.10), (0, 0.80, -0.25), "paper_cool", bevel=0.03))
    for sx in (-1, 1):
        out.append(box("twb_arm_%d" % sx, (0.16, 0.65, 0.72), (sx * 1.68, 0.53, 0), "dark", bevel=0.018))
    # 靠枕、茶盘、翻开的话本
    out.append(box("twb_pillow_l", (0.48, 0.26, 0.46), (-1.05, 0.62, -0.10), "cinnabar", rot=(0, 0, 0.15), bevel=0.05))
    out.append(box("twb_pillow_r", (0.44, 0.24, 0.42), (1.06, 0.61, -0.08), "paper_warm2", rot=(0, 0, -0.18), bevel=0.05))
    out.append(lathe("twb_tray", [(0.28, 0), (0.33, 0.03), (0.30, 0.06)], (0.12, 0.51, 0.05), "dark", segments=12))
    out.append(lathe("twb_pot", [(0.07, 0), (0.13, 0.05), (0.12, 0.17), (0.07, 0.22), (0.05, 0.26)], (0.12, 0.57, 0.05), "jade", segments=9))
    out.append(lathe("twb_cup0", [(0.035, 0), (0.06, 0.02), (0.065, 0.09), (0.055, 0.10)], (-0.12, 0.57, 0.05), "paper", segments=8))
    out.append(lathe("twb_cup1", [(0.035, 0), (0.06, 0.02), (0.065, 0.09), (0.055, 0.10)], (0.36, 0.57, 0.05), "paper", segments=8))
    out.append(box("twb_book_l", (0.36, 0.035, 0.27), (-0.38, 0.535, 0.14), "paper", rot=(0, 0.08, 0), bevel=0.0))
    out.append(box("twb_book_r", (0.36, 0.035, 0.27), (-0.02, 0.535, 0.14), "paper", rot=(0, -0.08, 0), bevel=0.0))
    out.append(box("twb_book_ink", (0.22, 0.015, 0.035), (-0.38, 0.56, 0.12), "ink", rot=(0, 0.08, 0), bevel=0.0))
    out.append(box("twb_book_ink2", (0.20, 0.015, 0.035), (-0.02, 0.56, 0.12), "ink", rot=(0, -0.08, 0), bevel=0.0))
    return out


def build_tea_counter():
    out = []
    out.append(box("tc_body", (3.4, 0.92, 0.72), (0, 0.46, 0), "wood", bevel=0.02))
    out.append(box("tc_top", (3.55, 0.12, 0.88), (0, 0.98, 0.02), "dark", bevel=0.02))
    out.append(box("tc_front_panel", (2.9, 0.52, 0.04), (0, 0.53, 0.38), "jade_deep", bevel=0.012))
    out.append(box("tc_front_trim_t", (3.0, 0.08, 0.06), (0, 0.82, 0.40), "brass_dark", bevel=0.006))
    out.append(box("tc_front_trim_b", (3.0, 0.08, 0.06), (0, 0.22, 0.40), "brass_dark", bevel=0.006))
    for i, x in enumerate((-1.15, -0.58, 0.0, 0.58, 1.15)):
        out.append(box("tc_front_v_%d" % i, (0.07, 0.58, 0.06), (x, 0.52, 0.41), "dark", bevel=0.0))
    # 后柜茶罐与壶架
    for sx in (-1, 1):
        out.append(box("tc_back_post_%d" % sx, (0.12, 2.35, 0.18), (sx * 1.62, 1.18, -0.48), "dark", bevel=0.01))
    for i, y in enumerate((0.95, 1.48, 1.98, 2.32)):
        out.append(box("tc_shelf_%d" % i, (3.36, 0.09, 0.36), (0, y, -0.48), "wood", bevel=0.01))
    out.append(box("tc_backboard", (3.24, 1.35, 0.08), (0, 1.66, -0.66), "plaster", bevel=0.0))
    # 罐/瓶/茶饼
    for i, (x, y, mat) in enumerate(((-1.15, 1.03, "jade"), (-0.70, 1.03, "terracotta"), (-0.15, 1.03, "jade_deep"), (0.50, 1.03, "paper_warm"), (1.08, 1.03, "terracotta"))):
        out.append(lathe("tc_jar_%d" % i, [(0.075, 0), (0.12, 0.05), (0.13, 0.20), (0.075, 0.27), (0.06, 0.30)], (x, y, -0.42), mat, segments=8))
        out.append(cyl("tc_jar_lid_%d" % i, 0.075, 0.065, 0.035, (x, y + 0.32, -0.42), "dark", segments=8))
    for i, (x, y) in enumerate(((-1.0, 1.57), (-0.25, 1.57), (0.55, 1.57), (1.12, 2.05))):
        out.append(lathe("tc_teapot_%d" % i, [(0.07, 0), (0.13, 0.04), (0.14, 0.15), (0.09, 0.21), (0.06, 0.24)], (x, y, -0.42), "jade" if i % 2 else "bronze", segments=8))
    # 台面：大铜壶 + 小炉 + 茶具
    out.append(lathe("tc_kettle", [(0.16, 0), (0.23, 0.05), (0.22, 0.25), (0.13, 0.34), (0.08, 0.38)], (-0.85, 1.04, 0.0), "bronze", segments=10))
    out.append(cyl("tc_kettle_lid", 0.09, 0.07, 0.05, (-0.85, 1.45, 0.0), "dark", segments=8))
    out.append(beam_between("tc_kettle_spout", (-0.63, 1.22, 0), (-0.43, 1.34, 0), 0.04, "bronze", 0.008))
    out.append(lathe("tc_brazier", [(0.17, 0), (0.22, 0.06), (0.20, 0.16), (0.14, 0.19)], (0.72, 1.04, 0.0), "iron", segments=9))
    out.append(cyl("tc_ember", 0.14, 0.14, 0.04, (0.72, 1.22, 0), "ember", segments=8))
    out.append(lathe("tc_smallpot", [(0.08, 0), (0.14, 0.04), (0.14, 0.14), (0.08, 0.2), (0.05, 0.24)], (0.72, 1.25, 0), "terracotta", segments=9))
    for i, x in enumerate((0.12, 0.35, 0.50)):
        out.append(lathe("tc_cup_%d" % i, [(0.035, 0), (0.06, 0.02), (0.065, 0.08), (0.055, 0.09)], (x, 1.05, 0.12 + (i % 2) * 0.10), "paper", segments=8))
    # 茶牌小匾
    out.append(box("tc_sign", (1.1, 0.36, 0.08), (0, 2.05, -0.26), "lacquer", bevel=0.012))
    out += glyph_row("tc_glyph", -0.30, 2.05, -0.21, 3, 0.30, 0.18, 0.22, "gold")
    return out


def build_tea_rill_basin():
    out = []
    # 9.2m 长水渠：三面石沿、底板、跨石、荷叶
    out.append(box("trb_bottom", (1.64, 0.12, 8.76), (0, 0.08, 0), "wet_stone", bevel=0.0))
    for sx in (-1, 1):
        out.append(box("trb_side_%d" % sx, (0.24, 0.30, 9.2), (sx * 0.93, 0.15, 0), "stone_dark", bevel=0.02))
        out.append(box("trb_cap_%d" % sx, (0.32, 0.09, 9.3), (sx * 0.93, 0.32, 0), "stone", bevel=0.02))
    for sz in (-1, 1):
        out.append(box("trb_end_%d" % sz, (2.1, 0.30, 0.24), (0, 0.15, sz * 4.5), "stone_dark", bevel=0.02))
        out.append(box("trb_endcap_%d" % sz, (2.18, 0.09, 0.32), (0, 0.32, sz * 4.5), "stone", bevel=0.02))
    # 跨水石墩（只做布景，水渠整体是碰撞体）
    for i, z in enumerate((-2.1, 1.6, 3.7)):
        out.append(box("trb_step_%d" % i, (1.38, 0.16, 0.62), (0, 0.31, z), "stone", rot=(0, 0, 0.04 * (i - 1)), bevel=0.04))
        out.append(box("trb_step_moss_%d" % i, (0.44, 0.04, 0.30), (-0.35 + i * 0.2, 0.40, z + 0.08), "moss", bevel=0.02))
    # 荷叶与花苞
    for i, (x, z, r) in enumerate(((0.34, -3.1, 0.27), (-0.28, -0.3, 0.31), (0.22, 0.6, 0.22), (-0.25, 2.6, 0.28), (0.32, 4.0, 0.20))):
        out.append(cyl("trb_lily_%d" % i, r, r, 0.035, (x, 0.22, z), "jade", segments=8, bevel=0.01))
        out.append(box("trb_lilycut_%d" % i, (r * 0.75, 0.04, 0.07), (x + r * 0.45, 0.22, z), "moss_dark", bevel=0.0))
    for i, (x, z) in enumerate(((-0.30, -1.6), (0.28, 2.0))):
        for k in range(5):
            a = k * math.pi * 2 / 5
            out.append(box("trb_petal_%d_%d" % (i, k), (0.10, 0.24, 0.05), (x + math.cos(a) * 0.08, 0.30, z + math.sin(a) * 0.08), "paper_cool", rot=(math.cos(a) * 0.35, 0, -math.sin(a) * 0.35), bevel=0.02))
    # 沿岸苔石
    for i, z in enumerate((-4.0, -3.0, -0.8, 0.9, 2.9, 4.0)):
        out.append(rock("trb_rock_%d" % i, (0.44 + (i % 3) * 0.12, 0.30 + (i % 2) * 0.1, 0.52), (0.94 * (1 if i % 2 else -1), 0.28, z), "moss" if i % 3 == 0 else "stone", detail=1, seed=50 + i))
    return out


def build_tea_table_round():
    out = []
    out.append(cyl("ttr_top", 0.62, 0.58, 0.09, (0, 0.515, 0), "wood", segments=12, bevel=0.02))
    out.append(cyl("ttr_inlay", 0.43, 0.43, 0.018, (0, 0.565, 0), "jade_deep", segments=12))
    out.append(cyl("ttr_inlay2", 0.29, 0.29, 0.02, (0, 0.57, 0), "wood_light", segments=12))
    out.append(lathe("ttr_pedestal", [(0.24, 0), (0.28, 0.06), (0.16, 0.12), (0.13, 0.40), (0.22, 0.46)], (0, 0, 0), "dark", segments=8))
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        out.append(box("ttr_foot_%d" % i, (0.44, 0.10, 0.14), (math.cos(a) * 0.34, 0.05, math.sin(a) * 0.34), "wood", rot=(0, -a, 0), bevel=0.015))
    return out


def build_tea_table_long():
    out = []
    W, H, D = 1.38, 0.55, 0.80
    out.append(box("ttl_top", (W, 0.07, D), (0, H - 0.035, 0), "wood", bevel=0.015))
    out.append(box("ttl_runner", (0.42, 0.025, D + 0.04), (0, H + 0.01, 0), "jade_deep", bevel=0.0))
    for sx in (-1, 1):
        for sz in (-1, 1):
            out.append(beam_between("ttl_leg_%d_%d" % (sx, sz), (sx * 0.56, 0, sz * 0.31), (sx * 0.56, H - 0.07, sz * 0.31), 0.065, "dark", 0.006))
    out.append(box("ttl_apron_f", (1.15, 0.09, 0.055), (0, H - 0.12, 0.33), "dark", bevel=0.006))
    out.append(box("ttl_apron_b", (1.15, 0.09, 0.055), (0, H - 0.12, -0.33), "dark", bevel=0.006))
    out.append(beam_between("ttl_stretcher", (-0.56, 0.16, 0), (0.56, 0.16, 0), 0.05, "dark", 0.004))
    return out


def build_tea_screen_jade():
    out = []
    H = 2.45
    for i, cx in enumerate((-0.88, 0.0, 0.88)):
        yaw = 0.10 if i % 2 == 0 else -0.10
        c, s = math.cos(yaw), math.sin(yaw)
        def place(lx, ly, lz):
            return (cx + lx * c + lz * s, ly, -lx * s + lz * c)
        for sx in (-1, 1):
            out.append(box("tsj_stile_%d_%d" % (i, sx), (0.075, H, 0.08), place(sx * 0.39, H / 2, 0), "dark", rot=(0, yaw, 0), bevel=0.008))
        for y in (0.06, 0.95, 1.83, H - 0.06):
            out.append(box("tsj_rail_%d_%d" % (i, int(y * 10)), (0.84, 0.075, 0.08), place(0, y, 0), "wood", rot=(0, yaw, 0), bevel=0.008))
        out.append(box("tsj_paper_%d" % i, (0.72, H - 0.24, 0.035), place(0, H / 2, 0), "paper_cool", rot=(0, yaw, 0), bevel=0.0))
        out.append(box("tsj_inset_%d" % i, (0.47, 0.64, 0.045), place(0, 1.38, 0.03), "jade_soft", rot=(0, yaw, 0), bevel=0.02))
        for k in range(2):
            out.append(box("tsj_bar_%d_%d" % (i, k), (0.035, 0.60, 0.055), place(-0.15 + k * 0.30, 1.38, 0.05), "dark", rot=(0, yaw, 0), bevel=0.0))
        out.append(cyl("tsj_foot_%d" % i, 0.08, 0.08, 0.08, place(0, 0.04, 0), "brass_dark", segments=8))
    return out


def build_tea_lantern():
    return paper_lantern("tl", 0, 0, 0, 1.0)


def build_tea_blind():
    out = []
    out.append(cyl("tbl_rod", 0.035, 0.035, 2.85, (0, -0.02, 0), "dark", segments=8, rot=(0, 0, math.pi / 2)))
    for i in range(10):
        y = -0.10 - i * 0.155
        out.append(box("tbl_slat_%d" % i, (2.68, 0.10, 0.035), (0, y, 0), "wood_light" if i % 3 else "straw", bevel=0.004))
    for x in (-1.1, 0, 1.1):
        out.append(cyl("tbl_cord_%d" % int(x * 10), 0.013, 0.013, 1.70, (x, -0.86, 0.04), "dark", segments=5))
    out.append(box("tbl_hem", (2.74, 0.16, 0.045), (0, -1.62, 0), "jade_deep", bevel=0.006))
    return out


def build_cushion_variant(body_mat, cord_mat="straw"):
    out = []
    prof = [(0.150, 0.000), (0.222, 0.014), (0.242, 0.045), (0.242, 0.082), (0.216, 0.106), (0.150, 0.120)]
    out.append(lathe("cv_body", prof, (0, 0, 0), body_mat, segments=14))
    out.append(lathe("cv_cord", [(0.246, 0.048), (0.250, 0.062), (0.246, 0.076)], (0, 0, 0), cord_mat, segments=14))
    return out


def build_cushion_jade():
    return build_cushion_variant("jade_soft", "straw")


def build_cushion_gold():
    return build_cushion_variant("paper_warm2", "brass_dark")


def build_tea_gate():
    out = []
    for sx in (-1, 1):
        out.append(box("tg_post_%d" % sx, (0.34, 3.55, 0.34), (sx * 2.35, 1.78, 0), "dark", bevel=0.015))
        out.append(box("tg_post_base_%d" % sx, (0.55, 0.35, 0.55), (sx * 2.35, 0.18, 0), "stone", bevel=0.02))
        out.append(box("tg_bracket_%d" % sx, (0.74, 0.18, 0.38), (sx * 2.02, 3.32, 0), "wood", bevel=0.01))
    out.append(box("tg_lintel", (5.6, 0.36, 0.42), (0, 3.64, 0), "wood", bevel=0.018))
    out.append(box("tg_eave", (6.3, 0.14, 0.95), (0, 3.92, 0), "tile_teal", bevel=0.015))
    out.append(box("tg_ridge", (6.45, 0.16, 0.20), (0, 4.03, 0), "tile_dark", bevel=0.012))
    out.append(box("tg_plaque", (2.2, 0.50, 0.10), (0, 3.34, 0.25), "lacquer", bevel=0.015))
    out += glyph_row("tg_glyph", -0.60, 3.34, 0.32, 5, 0.30, 0.17, 0.24, "gold")
    for sx in (-1.85, 1.85):
        out += paper_lantern("tg_lantern_%d" % int(sx * 10), sx, 3.15, 0.36, 0.85)
    return out


def build_tea_rug():
    out = []
    out.append(box("trg_base", (2.85, 0.025, 2.85), (0, 0.012, 0), "jade_deep", bevel=0.0))
    out.append(box("trg_border_n", (2.95, 0.03, 0.10), (0, 0.018, -1.42), "paper_warm", bevel=0.0))
    out.append(box("trg_border_s", (2.95, 0.03, 0.10), (0, 0.018, 1.42), "paper_warm", bevel=0.0))
    out.append(box("trg_border_w", (0.10, 0.03, 2.85), (-1.42, 0.018, 0), "paper_warm", bevel=0.0))
    out.append(box("trg_border_e", (0.10, 0.03, 2.85), (1.42, 0.018, 0), "paper_warm", bevel=0.0))
    out.append(box("trg_diamond", (0.95, 0.032, 0.95), (0, 0.02, 0), "jade_soft", rot=(0, math.pi / 4, 0), bevel=0.0))
    return out


def build_tea_lotus():
    out = []
    for i, (x, z, r) in enumerate(((0, 0, 0.30), (0.32, 0.12, 0.21), (-0.22, -0.20, 0.18))):
        out.append(cyl("tl_lily_%d" % i, r, r, 0.035, (x, 0.02, z), "jade", segments=8, bevel=0.008))
    for k in range(6):
        a = k * math.pi / 3
        out.append(box("tl_petal_%d" % k, (0.10, 0.27, 0.05), (math.cos(a) * 0.09, 0.13, math.sin(a) * 0.09), "paper_cool", rot=(math.cos(a) * 0.4, 0, -math.sin(a) * 0.4), bevel=0.02))
    out.append(cyl("tl_core", 0.055, 0.05, 0.08, (0, 0.12, 0), "glow_amber", segments=7))
    return out


# ================================================================ 灵泉 · 雾中灵泉
def build_floor_spring():
    out = floor_slab("fs", "rock_blue", "wet_stone", accent="moss_dark", seed=42)
    # 大池两侧浅石步道（叠在砖面上，抬高 1.5cm，避免与砖面 / 垫层共面）
    for sx in (-1, 1):
        out.append(box("fs_path_%d" % sx, (1.2, 0.018, 10.6), (sx * 5.55, 0.206, 1.7), "stone", bevel=0.0))
    out.append(box("fs_threshold", (4.0, 0.05, 0.55), (0, 0.198, 9.35), "stone", bevel=0.01))
    return out


def build_spring_cliff_shell():
    out = []
    # 后崖：中央 5.6×5m 天然拱口，左右厚实岩壁
    out.append(box("scs_back_l", (10.4, 9.0, 1.0), (-7.95, 4.5, -7.78), "rock_blue", bevel=0.0))
    out.append(box("scs_back_r", (10.4, 9.0, 1.0), (7.95, 4.5, -7.78), "rock_blue", bevel=0.0))
    out.append(box("scs_back_top", (5.8, 4.0, 1.0), (0, 7.0, -7.78), "rock_blue", bevel=0.0))
    # 拱门两侧与门楣：大块层岩
    for i, (x, y, z, sx, sy, sz, mat, seed) in enumerate(((-3.1, 2.4, -7.25, 2.8, 5.2, 2.2, "rock_blue", 101),
                                                             (3.1, 2.4, -7.25, 2.8, 5.2, 2.2, "rock_blue", 102),
                                                             (-2.9, 5.2, -7.15, 3.0, 2.5, 2.0, "stone_dark", 103),
                                                             (2.9, 5.2, -7.15, 3.0, 2.5, 2.0, "stone_dark", 104),
                                                             (0, 5.45, -7.2, 4.3, 2.2, 2.0, "rock_light", 105),
                                                             (-4.5, 4.1, -7.2, 2.2, 4.0, 1.8, "rock_light", 106),
                                                             (4.5, 4.1, -7.2, 2.2, 4.0, 1.8, "rock_light", 107))):
        out.append(rock("scs_arch_%d" % i, (sx, sy, sz), (x, y, z), mat, detail=2, seed=seed))
    # 后崖表面岩块 + 苔顶
    for i, (x, y, z, sx, sy, sz, mat, seed) in enumerate(((-9.8, 3.0, -6.85, 3.4, 4.4, 1.8, "rock_blue", 111),
                                                             (-7.0, 5.8, -6.9, 3.0, 3.6, 1.8, "rock_light", 112),
                                                             (-10.2, 7.0, -6.9, 3.0, 3.2, 1.8, "stone_dark", 113),
                                                             (9.8, 3.0, -6.85, 3.4, 4.4, 1.8, "rock_blue", 114),
                                                             (7.0, 5.8, -6.9, 3.0, 3.6, 1.8, "rock_light", 115),
                                                             (10.2, 7.0, -6.9, 3.0, 3.2, 1.8, "stone_dark", 116),
                                                             (-5.2, 7.4, -6.9, 3.2, 2.8, 1.8, "rock_blue", 117),
                                                             (5.2, 7.4, -6.9, 3.2, 2.8, 1.8, "rock_blue", 118))):
        out.append(rock("scs_wallrock_%d" % i, (sx, sy, sz), (x, y, z), mat, detail=2, seed=seed))
        out.append(rock("scs_moss_%d" % i, (sx * 0.62, 0.42, 1.1), (x - 0.3, y + sy * 0.42, z + 0.1), "moss_dark", detail=1, seed=seed + 30))
    # 左右崖壁：沿 z 方向堆叠
    for s in (-1, 1):
        for i, (z, y, sx, sy, sz, mat, seed) in enumerate(((-5.6, 3.2, 2.5, 6.4, 3.2, "rock_blue", 201),
                                                              (-2.6, 3.8, 2.7, 7.5, 3.4, "stone_dark", 202),
                                                              (0.4, 3.0, 2.3, 6.0, 3.1, "rock_light", 203),
                                                              (3.4, 3.6, 2.8, 7.0, 3.2, "rock_blue", 204),
                                                              (6.4, 2.7, 2.4, 5.4, 3.0, "stone_dark", 205),
                                                              (9.0, 3.1, 2.3, 6.2, 2.6, "rock_light", 206))):
            out.append(rock("scs_side_%d_%d" % (s, i), (sx, sy, sz), (s * 12.45, y, z), mat, detail=2, seed=seed + (s + 1) * 50))
            if i in (1, 3, 5):
                out.append(rock("scs_sidemoss_%d_%d" % (s, i), (sx * 0.7, 0.5, sz * 0.62), (s * 12.1, y + sy * 0.42, z), "moss", detail=1, seed=seed + 70))
    # 崖壁垂藤（简化绿条）
    for i, (x, y, z, h) in enumerate(((-6.2, 7.1, -6.2, 2.8), (-8.8, 6.4, -6.2, 2.2), (6.4, 6.9, -6.2, 2.4), (8.9, 6.2, -6.2, 1.8), (-11.1, 4.8, -3.5, 2.2), (11.0, 5.2, 0.8, 2.4))):
        out.append(box("scs_vine_%d" % i, (0.09, h, 0.09), (x, y - h / 2, z), "moss", rot=(0, 0, 0.10 * (-1) ** i), bevel=0.0))
        for k in range(3):
            out.append(box("scs_leaf_%d_%d" % (i, k), (0.32, 0.08, 0.12), (x + 0.12 * (-1) ** k, y - 0.5 - k * 0.55, z + 0.05), "jade_soft", rot=(0, 0, 0.45 * (-1) ** k), bevel=0.0))
    # 地面与崖脚连接的石坡
    for s in (-1, 1):
        for i in range(4):
            out.append(rock("scs_foot_%d_%d" % (s, i), (1.4, 0.6, 1.8), (s * 11.25, 0.25, -5.2 + i * 4.5), "stone_dark", detail=1, seed=250 + i + s))
    return out


def build_spring_far_peaks():
    out = []
    far = [(-7.5, 0), (7.5, 0), (7.5, 2.0), (5.0, 3.0), (3.3, 5.6), (1.6, 3.5), (0.2, 4.8), (-1.4, 2.8), (-3.3, 4.4), (-5.0, 2.4), (-6.4, 2.9), (-7.5, 2.0)]
    mid = [(-7.5, 0), (7.5, 0), (7.5, 1.4), (4.6, 2.4), (2.6, 4.4), (0.8, 2.2), (-0.9, 3.4), (-2.8, 1.9), (-4.6, 3.2), (-6.0, 1.5), (-7.5, 1.8)]
    near = [(-7.5, 0), (7.5, 0), (7.5, 0.8), (4.0, 1.7), (1.8, 1.0), (0, 2.2), (-1.7, 1.1), (-4.0, 1.9), (-6.2, 1.0), (-7.5, 0.9)]
    out.append(flat_poly("sfp_far", far, 0.10, -0.45, "rock_blue"))
    out.append(flat_poly("sfp_mid", mid, 0.12, -0.1, "jade_deep"))
    out.append(flat_poly("sfp_near", near, 0.14, 0.2, "moss_dark"))
    for i, (x, y, w) in enumerate(((-2.6, 1.6, 5.8), (1.5, 2.5, 6.4), (-0.5, 0.8, 9.2))):
        out.append(box("sfp_mist_%d" % i, (w, 0.24, 0.16), (x, y, 0.1 + i * 0.1), "cloud", bevel=0.0))
    return out


def build_spring_entry_rock():
    out = []
    out.append(rock("ser_main", (1.25, 2.55, 1.25), (0, 1.25, 0), "rock_blue", detail=2, seed=301))
    out.append(rock("ser_top", (0.82, 1.1, 0.9), (-0.14, 2.35, 0.05), "rock_light", detail=1, seed=302))
    out.append(rock("ser_side", (0.68, 0.78, 0.86), (0.55, 0.36, 0.20), "stone_dark", detail=1, seed=303))
    out.append(rock("ser_moss", (0.80, 0.22, 0.84), (0.05, 2.82, 0.04), "moss", detail=1, seed=304))
    # 从石缝伸出的矮竹叶
    for i in range(4):
        out.append(beam_between("ser_leafstem_%d" % i, (0.20, 1.6 + i * 0.18, 0.25), (0.66 + i * 0.06, 2.1 + i * 0.2, 0.3), 0.035, "jade_deep", 0.0))
        out.append(box("ser_leaf_%d" % i, (0.42, 0.06, 0.16), (0.72 + i * 0.08, 2.16 + i * 0.2, 0.31), "jade_soft", rot=(0, 0, -0.25 + i * 0.12), bevel=0.0))
    return out


def build_spring_stone_lantern():
    out = []
    out.append(box("ssl_base", (0.72, 0.14, 0.72), (0, 0.07, 0), "stone_dark", bevel=0.025))
    out.append(box("ssl_plinth", (0.48, 0.18, 0.48), (0, 0.23, 0), "stone", bevel=0.025))
    out.append(cyl("ssl_post", 0.14, 0.12, 0.72, (0, 0.68, 0), "stone", segments=6))
    out.append(box("ssl_house_base", (0.62, 0.10, 0.62), (0, 1.08, 0), "stone_dark", bevel=0.02))
    # 灯室：四根角柱 + 四面暖纸窗 + 火芯
    for sx in (-1, 1):
        for sz in (-1, 1):
            out.append(box("ssl_corner_%d_%d" % (sx, sz), (0.075, 0.50, 0.075), (sx * 0.22, 1.37, sz * 0.22), "stone_dark", bevel=0.0))
    out.append(box("ssl_light_core", (0.32, 0.38, 0.32), (0, 1.37, 0), "glow_amber", bevel=0.0))
    for sx in (-1, 1):
        out.append(box("ssl_window_x_%d" % sx, (0.04, 0.36, 0.30), (sx * 0.22, 1.37, 0), "glow_amber", bevel=0.0))
        out.append(box("ssl_window_z_%d" % sx, (0.30, 0.36, 0.04), (0, 1.37, sx * 0.22), "glow_amber", bevel=0.0))
    out.append(box("ssl_roof", (0.86, 0.10, 0.86), (0, 1.68, 0), "stone_dark", bevel=0.02))
    out.append(cyl("ssl_roof_pyramid", 0.50, 0.09, 0.28, (0, 1.87, 0), "stone_dark", segments=4, rot=(0, math.pi / 4, 0), bevel=0.0))
    out.append(sphere("ssl_finial", 0.09, (0, 2.07, 0), "brass_dark", segments=8, rings=4))
    # 底部苔藓
    out.append(rock("ssl_moss", (0.50, 0.12, 0.36), (0.18, 0.08, 0.34), "moss_dark", detail=1, seed=315))
    return out


def build_spring_rest():
    out = []
    # 泉边休息榻：低木榻 + 靠枕 + 叠好的巾帕 + 温茶
    out.append(box("spr_base", (2.8, 0.26, 0.78), (0, 0.26, 0), "wood", bevel=0.02))
    out.append(box("spr_cushion", (2.58, 0.12, 0.68), (0, 0.45, 0.0), "jade_deep", bevel=0.035))
    for sx in (-1.25, 1.25):
        out.append(box("spr_leg_%d" % int(sx), (0.20, 0.16, 0.66), (sx, 0.08, 0), "stone_dark", bevel=0.01))
    out.append(box("spr_back", (2.55, 0.72, 0.10), (0, 0.80, -0.34), "wood", bevel=0.02))
    out.append(box("spr_backcush", (2.2, 0.42, 0.12), (0, 0.82, -0.25), "jade_soft", bevel=0.04))
    out.append(box("spr_pillow_l", (0.44, 0.25, 0.42), (-0.92, 0.64, 0.0), "paper_cool", rot=(0, 0.12, 0), bevel=0.05))
    out.append(box("spr_pillow_r", (0.42, 0.24, 0.40), (0.92, 0.64, 0.0), "paper_warm2", rot=(0, -0.1, 0), bevel=0.05))
    # 叠好的巾帕
    for i, (x, y, col) in enumerate(((0.42, 0.55, "paper_cool"), (0.42, 0.62, "cloud"), (0.42, 0.69, "paper_warm2"))):
        out.append(box("spr_towel_%d" % i, (0.48, 0.065, 0.38), (x, y, 0.08), col, rot=(0, 0.06 * i, 0), bevel=0.025))
    # 小茶盘
    out.append(lathe("spr_tray", [(0.22, 0), (0.27, 0.03), (0.24, 0.06)], (-0.25, 0.52, 0.10), "dark", segments=10))
    out.append(lathe("spr_pot", [(0.06, 0), (0.11, 0.04), (0.10, 0.15), (0.06, 0.20), (0.04, 0.23)], (-0.25, 0.58, 0.10), "jade", segments=8))
    out.append(lathe("spr_cup0", [(0.03, 0), (0.055, 0.02), (0.06, 0.075), (0.05, 0.085)], (-0.48, 0.58, 0.10), "paper", segments=7))
    out.append(lathe("spr_cup1", [(0.03, 0), (0.055, 0.02), (0.06, 0.075), (0.05, 0.085)], (-0.03, 0.58, 0.10), "paper", segments=7))
    return out


def build_spring_gate():
    out = []
    for sx in (-1, 1):
        out.append(box("sg_post_%d" % sx, (0.56, 3.7, 0.56), (sx * 2.45, 1.85, 0), "stone_dark", bevel=0.035))
        out.append(box("sg_post_trim_%d" % sx, (0.74, 0.28, 0.74), (sx * 2.45, 0.14, 0), "stone", bevel=0.025))
        out.append(box("sg_post_cap_%d" % sx, (0.78, 0.26, 0.78), (sx * 2.45, 3.6, 0), "stone", bevel=0.025))
        out.append(box("sg_beam_brace_%d" % sx, (0.78, 0.20, 0.40), (sx * 2.03, 3.36, 0), "wood", bevel=0.015))
    out.append(box("sg_lintel", (5.9, 0.42, 0.48), (0, 3.80, 0), "dark", bevel=0.025))
    out.append(box("sg_roof", (6.8, 0.18, 1.12), (0, 4.12, 0), "tile_teal", bevel=0.02))
    out.append(box("sg_ridge", (6.9, 0.18, 0.22), (0, 4.26, 0), "tile_dark", bevel=0.015))
    out.append(box("sg_plaque", (2.4, 0.58, 0.11), (0, 3.48, 0.28), "lacquer", bevel=0.02))
    out += glyph_row("sg_glyph", -0.66, 3.48, 0.35, 5, 0.33, 0.18, 0.28, "gold")
    for sx in (-1.8, 1.8):
        out += paper_lantern("sg_lantern_%d" % int(sx * 10), sx, 3.35, 0.40, 0.85)
    return out


def build_cushion_spring():
    return build_cushion_variant("jade_soft", "brass_dark")


def build_cushion_cream():
    return build_cushion_variant("paper_cool", "straw")


# ================================================================ 洞府 · 山腹洞廊
DORM_BAYS = (-5.32, -2.55, 0.22, 2.98, 5.75, 8.52)


def build_floor_dorm():
    out = floor_slab("fd", "stone_dark", "rock_blue", accent="earth_dark", seed=77)
    # 洞口与门前石槛（走廊中线）
    for i, z in enumerate(DORM_BAYS):
        out.append(box("fd_sill_%d" % i, (3.5, 0.035, 0.22), (0, 0.195, z), "stone", bevel=0.0))
    return out


def build_dorm_corridor_shell():
    out = []
    half = (DORM_BAYS[1] - DORM_BAYS[0]) / 2.0
    boundaries = [DORM_BAYS[0] - half] + [b + half for b in DORM_BAYS]
    zmin, zmax = boundaries[0], boundaries[-1]
    zlen = zmax - zmin; zc = (zmin + zmax) / 2
    door_w, door_h = 1.15, 2.25
    # 走廊两侧带门洞的岩墙
    for s in (-1, 1):
        xw = s * 2.02
        for i, cz in enumerate(DORM_BAYS):
            seg = (2 * half - door_w) / 2
            for e in (-1, 1):
                out.append(box("dcs_doorwall_%d_%d_%d" % (s, i, e), (0.22, 3.52, seg), (xw, 1.76, cz + e * (door_w / 2 + seg / 2)), "rock_blue", bevel=0.0))
            out.append(box("dcs_lintel_%d_%d" % (s, i), (0.22, 3.52 - door_h, door_w + 0.04), (xw, (3.52 + door_h) / 2, cz), "rock_blue", bevel=0.0))
            # 木门框（深色）
            for e in (-1, 1):
                out.append(box("dcs_frame_%d_%d_%d" % (s, i, e), (0.30, door_h + 0.12, 0.13), (s * 1.98, door_h / 2 + 0.03, cz + e * (door_w / 2 + 0.015)), "dark", bevel=0.015))
            out.append(box("dcs_frame_top_%d_%d" % (s, i), (0.30, 0.15, door_w + 0.30), (s * 1.98, door_h + 0.04, cz), "dark", bevel=0.015))
            # 门楣上方的小块暖色门灯托
            out.append(box("dcs_thresh_%d_%d" % (s, i), (0.36, 0.06, door_w + 0.16), (s * 1.98, 0.03, cz), "stone", bevel=0.01))
        # 房内隔墙（每 bay 边界）
        for i, bz in enumerate(boundaries):
            out.append(box("dcs_part_%d_%d" % (s, i), (5.05, 3.02, 0.20), (s * 4.54, 1.51, bz), "rock_blue", bevel=0.0))
            out.append(box("dcs_partbase_%d_%d" % (s, i), (5.05, 0.36, 0.26), (s * 4.54, 0.18, bz), "stone_dark", bevel=0.0))
        # 外侧岩壁
        out.append(box("dcs_outer_%d" % s, (0.30, 3.2, zlen + 0.2), (s * 7.08, 1.60, zc), "rock_blue", bevel=0.0))
        # 房间石顶
        out.append(box("dcs_roomceil_%d" % s, (5.05, 0.18, zlen + 0.1), (s * 4.54, 3.06, zc), "stone_dark", bevel=0.0))
        # 房间后墙与入口侧墙
        out.append(box("dcs_rear_%d" % s, (5.05, 3.2, 0.25), (s * 4.54, 1.60, zmin - 0.10), "rock_blue", bevel=0.0))
        # 外侧壁龛/柱体岩块（增加洞壁起伏）
        for i, cz in enumerate(DORM_BAYS):
            out.append(rock("dcs_cave_%d_%d" % (s, i), (0.50, 1.6 + (i % 3) * 0.25, 0.72), (s * 6.92, 2.55, cz - 0.8), "stone_dark", detail=1, seed=500 + i * 7 + s))
            out.append(rock("dcs_corner_%d_%d" % (s, i), (0.55, 0.62, 0.66), (s * 2.15, 3.36, cz + half), "rock_light", detail=1, seed=540 + i * 3 + s))
    # 走廊顶与横向岩肋
    out.append(box("dcs_corridorceil", (4.30, 0.20, zlen + 0.3), (0, 3.63, zc), "rock_blue", bevel=0.0))
    for i, bz in enumerate(boundaries):
        out.append(box("dcs_rib_%d" % i, (4.10, 0.32, 0.30), (0, 3.42, bz), "stone_dark", bevel=0.03))
        out.append(rock("dcs_ribrock_%d" % i, (0.52, 0.42, 0.60), (-1.88, 3.38, bz), "rock_light", detail=1, seed=570 + i))
        out.append(rock("dcs_ribrock2_%d" % i, (0.48, 0.38, 0.58), (1.88, 3.40, bz), "rock_light", detail=1, seed=580 + i))
    # 前墙（入口，门洞 x ±1.55）
    for s in (-1, 1):
        out.append(box("dcs_front_%d" % s, (5.6, 3.8, 0.28), (s * 4.35, 1.9, zmax + 0.25), "rock_blue", bevel=0.0))
        out.append(box("dcs_frontpost_%d" % s, (0.30, 3.1, 0.40), (s * 1.60, 1.55, zmax + 0.20), "dark", bevel=0.02))
    out.append(box("dcs_fronttop", (3.3, 1.0, 0.28), (0, 3.3, zmax + 0.25), "rock_blue", bevel=0.0))
    out.append(box("dcs_frontbeam", (3.6, 0.28, 0.42), (0, 2.90, zmax + 0.18), "wood", bevel=0.02))
    # 入口上方石质题字牌（抽象金字块）
    out.append(box("dcs_frontplaque", (1.8, 0.40, 0.10), (0, 3.20, zmax + 0.07), "lacquer", bevel=0.02))
    out += glyph_row("dcs_frontglyph", -0.48, 3.20, zmax, 4, 0.32, 0.18, 0.22, "gold")
    return out


def build_dorm_end():
    # 带圆形月洞的端墙（面向走廊）
    bm = bmesh.new(); segs = 28; r = 1.36; w = 2.0; h = 4.1; cy = 2.05; thick = 0.26
    def outer_pt(i):
        a = 2 * math.pi * i / segs; c = math.cos(a); s = math.sin(a)
        tx = w / abs(c) if abs(c) > 1e-6 else 1e9; ty = (h / 2) / abs(s) if abs(s) > 1e-6 else 1e9
        t = min(tx, ty); return (c * t, cy + s * t)
    inner = [bm.verts.new(P(r * math.cos(2 * math.pi * i / segs), cy + r * math.sin(2 * math.pi * i / segs), thick / 2)) for i in range(segs)]
    innerb = [bm.verts.new(P(r * math.cos(2 * math.pi * i / segs), cy + r * math.sin(2 * math.pi * i / segs), -thick / 2)) for i in range(segs)]
    outer = [bm.verts.new(P(*outer_pt(i), thick / 2)) for i in range(segs)]
    outerb = [bm.verts.new(P(*outer_pt(i), -thick / 2)) for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        bm.faces.new((outer[i], outer[j], inner[j], inner[i]))
        bm.faces.new((innerb[i], innerb[j], outerb[j], outerb[i]))
        bm.faces.new((inner[i], inner[j], innerb[j], innerb[i]))
        bm.faces.new((outer[j], outer[i], outerb[i], outerb[j]))
    wall = _new_mesh_simple("de_wall", bm, "rock_blue")
    out = [wall]
    out.append(ring("de_frame", 1.54, 1.34, 0.18, (0, 2.05, 0.14), "dark", segments=24))
    out.append(ring("de_brass", 1.36, 1.30, 0.07, (0, 2.05, 0.20), "brass_dark", segments=24))
    # 月洞外沿的岩块
    for i, (x, y) in enumerate(((-1.8, 3.6), (1.8, 3.6), (-1.8, 0.6), (1.8, 0.6), (0, 3.92))):
        out.append(rock("de_rock_%d" % i, (0.9, 0.62, 0.5), (x, y, 0.0), "rock_light" if i % 2 else "stone_dark", detail=1, seed=600 + i))
    return out


def build_dorm_curtain(material="indigo"):
    out = []
    out.append(cyl("dct_rod", 0.035, 0.035, 1.46, (0, 0, 0), "dark", segments=7, rot=(0, 0, math.pi / 2)))
    # 两侧束起的帘帐，中间留 0.8m 通行口
    for s in (-1, 1):
        for k in range(4):
            x = s * (0.40 + k * 0.095)
            w = 0.115; top_h = 2.14; bot_h = 1.35
            # 上段直垂，下段向外束起（斜条）
            out.append(box("dct_top_%d_%d" % (s, k), (w, top_h, 0.055), (x, -top_h / 2, 0.04 * (k % 2)), material, bevel=0.012))
            out.append(box("dct_tie_%d_%d" % (s, k), (w, 0.12, 0.085), (x, -1.16, 0.02), "brass_dark", bevel=0.01))
            out.append(box("dct_bottom_%d_%d" % (s, k), (w, 0.58, 0.055), (x + s * 0.05, -1.90, 0.0), material, bevel=0.012))
        out.append(cyl("dct_ring_%d" % s, 0.06, 0.06, 0.07, (s * 0.42, -0.03, 0), "brass", segments=8, rot=(math.pi / 2, 0, 0)))
    # 帘楣
    out.append(box("dct_valance", (1.34, 0.22, 0.10), (0, -0.12, 0.06), "paper_warm2", bevel=0.015))
    out += glyph_row("dct_glyph", -0.30, -0.12, 0.12, 3, 0.30, 0.15, 0.16, "gold")
    return out


def build_dorm_curtain_indigo(): return build_dorm_curtain("indigo")
def build_dorm_curtain_teal(): return build_dorm_curtain("jade_deep")
def build_dorm_curtain_cloth(): return build_dorm_curtain("cloth")


def build_dorm_doorplate():
    out = []
    out.append(box("ddp_board", (0.66, 0.34, 0.07), (0, 0, 0), "lacquer", bevel=0.02))
    out.append(box("ddp_trim_t", (0.72, 0.045, 0.09), (0, 0.17, 0), "brass_dark", bevel=0.008))
    out.append(box("ddp_trim_b", (0.72, 0.045, 0.09), (0, -0.17, 0), "brass_dark", bevel=0.008))
    out += glyph_row("ddp_glyph", -0.20, 0.01, -0.05, 3, 0.20, 0.10, 0.16, "gold")
    return out


def build_dorm_niche():
    out = []
    # 局部：xz 平面朝 -Z，高 1.3；贴墙摆放
    out.append(box("dni_back", (0.95, 1.30, 0.08), (0, 0, 0.08), "dark", bevel=0.0))
    out.append(box("dni_paper", (0.74, 1.05, 0.035), (0, 0.03, 0.015), "paper_warm2", bevel=0.0))
    for sx in (-1, 1):
        out.append(box("dni_post_%d" % sx, (0.085, 1.38, 0.16), (sx * 0.46, 0, 0.0), "wood", bevel=0.012))
    for sy in (-1, 1):
        out.append(box("dni_rail_%d" % sy, (1.0, 0.085, 0.16), (0, sy * 0.66, 0.0), "wood", bevel=0.012))
    out.append(box("dni_shelf", (0.90, 0.075, 0.28), (0, -0.30, -0.08), "wood", bevel=0.012))
    # 小灯、卷轴、瓶
    out.append(lathe("dni_lampbase", [(0.08, 0), (0.10, 0.05), (0.06, 0.10)], (-0.25, -0.26, -0.10), "brass_dark", segments=8))
    out.append(cyl("dni_lampglow", 0.065, 0.075, 0.18, (-0.25, -0.08, -0.10), "glow_amber", segments=8))
    out.append(cyl("dni_lampcap", 0.10, 0.06, 0.06, (-0.25, 0.05, -0.10), "dark", segments=8))
    out.append(cyl("dni_scroll", 0.045, 0.045, 0.38, (0.16, 0.06, -0.02), "paper", segments=8, rot=(0, 0, math.pi / 2)))
    out.append(lathe("dni_vase", [(0.05, 0), (0.09, 0.04), (0.08, 0.16), (0.045, 0.23)], (0.28, -0.26, -0.10), "jade", segments=8))
    out.append(box("dni_talisman", (0.14, 0.34, 0.02), (0.15, 0.28, -0.015), "paper_cool", bevel=0.0))
    out.append(box("dni_talisman_ink", (0.05, 0.22, 0.025), (0.15, 0.28, -0.03), "cinnabar", bevel=0.0))
    return out


def build_dorm_lantern():
    return paper_lantern("dl", 0, 0, 0, 0.82, frame="brass_dark")


def build_dorm_sleeper():
    out = []
    # 卧姿剪影：头枕 + 肩背 + 隆起被褥，沿床的局部 X 轴
    out.append(sphere("dsl_head", 0.145, (-0.40, 0.145, 0.0), "paper_warm", segments=8, rings=5))
    out.append(sphere("dsl_hair", 0.155, (-0.43, 0.20, 0.0), "ink", segments=8, rings=4))
    out.append(box("dsl_shoulder", (0.36, 0.20, 0.50), (-0.10, 0.10, 0.0), "paper_warm", bevel=0.05))
    out.append(box("dsl_blanket_low", (0.98, 0.17, 0.66), (0.24, 0.085, 0.0), "indigo_deep", bevel=0.07))
    out.append(box("dsl_blanket_peak", (0.50, 0.22, 0.56), (0.05, 0.16, 0.0), "indigo", bevel=0.09))
    out.append(box("dsl_fold", (0.12, 0.035, 0.64), (0.40, 0.185, 0.0), "paper_cool", bevel=0.015))
    out.append(box("dsl_hand", (0.12, 0.08, 0.20), (-0.24, 0.18, 0.16), "paper_warm", bevel=0.025))
    return out


def build_dorm_shoes():
    out = []
    for i, x in enumerate((-0.13, 0.13)):
        out.append(box("dsh_sole_%d" % i, (0.24, 0.045, 0.38), (x, 0.025, 0.0), "straw", rot=(0, 0.12 * (i - 0.5), 0), bevel=0.025))
        out.append(box("dsh_top_%d" % i, (0.19, 0.085, 0.22), (x, 0.085, -0.05), "indigo", rot=(0, 0.12 * (i - 0.5), 0), bevel=0.035))
        out.append(box("dsh_strap_%d" % i, (0.20, 0.035, 0.075), (x, 0.135, 0.01), "paper_cool", bevel=0.012))
    return out


def build_dorm_rug():
    out = []
    out.append(box("dr_base", (2.55, 0.028, 15.6), (0, 0.014, 0), "indigo_deep", bevel=0.0))
    for sx in (-1, 1):
        out.append(box("dr_edge_%d" % sx, (0.10, 0.032, 15.6), (sx * 1.22, 0.018, 0), "brass_dark", bevel=0.0))
    for i, z in enumerate((-6.0, -3.2, -0.4, 2.4, 5.2, 8.0)):
        out.append(box("dr_diamond_%d" % i, (0.55, 0.034, 0.55), (0, 0.02, z), "jade_deep", rot=(0, math.pi / 4, 0), bevel=0.0))
        out.append(box("dr_diamond2_%d" % i, (0.28, 0.036, 0.28), (0, 0.022, z), "paper_warm2", rot=(0, math.pi / 4, 0), bevel=0.0))
    return out


# ================================================================ 百艺阁 · 百艺工坊
def build_floor_school():
    out = floor_slab("fsc", "earth_dark", "wood", accent="wood_light", seed=91)
    out.append(box("fsc_axis", (2.2, 0.018, 14.8), (0, 0.206, 1.0), "indigo_deep", bevel=0.0))
    for sx in (-1, 1):
        out.append(box("fsc_axis_edge_%d" % sx, (0.09, 0.008, 14.8), (sx * 1.05, 0.2185, 1.0), "brass_dark", bevel=0.0))
    return out


def build_artisans_shell():
    out = []
    for s in (-1, 1):
        out.append(box("as_side_%d" % s, (0.24, 4.6, 17.7), (s * 12.70, 2.30, 1.45), "plaster", bevel=0.0))
        out.append(box("as_wains_%d" % s, (0.29, 0.90, 17.7), (s * 12.57, 0.45, 1.45), "wood", bevel=0.008))
        out.append(box("as_rail_%d" % s, (0.34, 0.18, 17.8), (s * 12.53, 4.55, 1.45), "dark", bevel=0.01))
        for z in (-6.6, -3.4, -0.2, 3.0, 6.2, 9.6):
            out.append(box("as_post_%d_%d" % (s, int(z * 10)), (0.36, 4.65, 0.34), (s * 12.46, 2.32, z), "wood", bevel=0.012))
            out.append(box("as_postbase_%d_%d" % (s, int(z * 10)), (0.46, 0.42, 0.44), (s * 12.40, 0.21, z), "stone", bevel=0.015))
        for wi, wz in enumerate((-2.4, 2.4, 7.0)):
            out.append(box("as_win_%d_%d" % (s, wi), (0.06, 2.15, 2.3), (s * 12.52, 2.68, wz), "paper_warm2", bevel=0.0))
            for k in range(4):
                out.append(box("as_winv_%d_%d_%d" % (s, wi, k), (0.09, 2.22, 0.07), (s * 12.46, 2.68, wz - 0.9 + k * 0.6), "dark", bevel=0.0))
            for k in range(3):
                out.append(box("as_winh_%d_%d_%d" % (s, wi, k), (0.09, 0.07, 2.36), (s * 12.46, 2.05 + k * 0.63, wz), "dark", bevel=0.0))
        out.append(box("as_eave_%d" % s, (0.34, 0.28, 18.2), (s * 12.62, 4.85, 1.45), "dark", bevel=0.012))
    out.append(box("as_back", (25.5, 4.65, 0.28), (0, 2.32, -7.18), "plaster", bevel=0.0))
    out.append(box("as_backwains", (25.5, 0.86, 0.32), (0, 0.43, -7.08), "wood", bevel=0.008))
    out.append(box("as_backrail", (25.5, 0.20, 0.40), (0, 4.52, -7.06), "dark", bevel=0.012))
    for x in (-10.2, -5.2, 0, 5.2, 10.2):
        out.append(box("as_backpost_%d" % int(x * 10), (0.32, 4.62, 0.40), (x, 2.31, -7.04), "wood", bevel=0.014))
    for s in (-1, 1):
        out.append(box("as_front_%d" % s, (10.4, 4.65, 0.28), (s * 7.38, 2.32, 10.24), "plaster", bevel=0.0))
        out.append(box("as_frontwains_%d" % s, (10.4, 0.86, 0.32), (s * 7.38, 0.43, 10.14), "wood", bevel=0.008))
        out.append(box("as_frontpost_%d" % s, (0.34, 4.7, 0.44), (s * 2.1, 2.35, 10.16), "dark", bevel=0.012))
        out.append(box("as_frontwin_%d" % s, (3.2, 2.2, 0.05), (s * 7.2, 2.6, 10.08), "paper_warm2", bevel=0.0))
        for k in range(4):
            out.append(box("as_frontwinv_%d_%d" % (s, k), (0.07, 2.25, 0.08), (s * 7.2 - 1.2 + k * 0.8, 2.6, 10.03), "dark", bevel=0.0))
        for k in range(3):
            out.append(box("as_frontwinh_%d_%d" % (s, k), (3.2, 0.07, 0.08), (s * 7.2, 1.95 + k * 0.65, 10.03), "dark", bevel=0.0))
    out.append(box("as_fronttop", (4.6, 1.15, 0.28), (0, 4.15, 10.24), "plaster", bevel=0.0))
    out.append(box("as_frontbeam", (4.9, 0.26, 0.44), (0, 3.58, 10.15), "wood", bevel=0.012))
    # 屋架
    half = 13.0; rise = 1.55; ang = math.atan2(rise, half); span = math.hypot(half, rise)
    for s in (-1, 1):
        out.append(box("as_roof_%d" % s, (span + 0.25, 0.18, 18.9), (s * half / 2, 5.65, 1.45), "tile_dark", rot=(0, 0, -s * ang), bevel=0.0))
        out.append(box("as_eavef_%d" % s, (0.28, 0.34, 19.1), (s * 12.92, 4.86, 1.45), "wood", bevel=0.012))
        for i in range(16):
            z = -7.4 + i * 1.2
            out.append(box("as_tile_%d_%d" % (s, i), (span, 0.08, 0.11), (s * half / 2, 5.80, z), "tile_teal", rot=(0, 0, -s * ang), bevel=0.0))
        for i in range(11):
            z = -6.7 + i * 1.65
            out.append(box("as_rafter_%d_%d" % (s, i), (span - 0.5, 0.11, 0.11), (s * half / 2, 5.44, z), "wood", rot=(0, 0, -s * ang), bevel=0.0))
    out.append(box("as_ridge", (0.34, 0.30, 19.2), (0, 6.42, 1.45), "dark", bevel=0.02))
    for x in (-9.5, -6.3, -3.2, 0, 3.2, 6.3, 9.5):
        y = 6.34 - abs(x) * rise / half - 0.22
        out.append(box("as_purlin_%d" % int(x * 10), (0.13, 0.13, 18.1), (x, y, 1.45), "dark", bevel=0.0))
    for i, z in enumerate((-5.4, -0.4, 4.8, 9.7)):
        out.append(box("as_tiebeam_%d" % i, (25.1, 0.28, 0.26), (0, 4.45, z), "wood", bevel=0.014))
        out.append(box("as_tiebrass_%d" % i, (2.4, 0.12, 0.30), (0, 4.36, z), "brass_dark", bevel=0.012))
        for s in (-1, 1):
            out.append(box("as_brace_%d_%d" % (i, s), (0.18, 1.05, 0.20), (s * 4.8, 4.92, z), "dark", rot=(0, 0, -s * 0.55), bevel=0.008))
    for s in (-1, 1):
        for z in (-6.3, -0.6, 5.0, 9.3):
            out.append(cyl("as_col_%d_%d" % (s, int(z * 10)), 0.23, 0.19, 4.48, (s * 11.75, 2.24, z), "wood", segments=8))
            out.append(box("as_colbase_%d_%d" % (s, int(z * 10)), (0.56, 0.28, 0.56), (s * 11.75, 0.14, z), "stone", bevel=0.02))
    # 后墙高窗（天光来源的视觉暗示）
    for i, x in enumerate((-3.4, 3.4)):
        out.append(box("as_skylight_%d" % i, (3.8, 0.62, 0.08), (x, 3.95, -6.98), "glow_amber", bevel=0.0))
        for k in range(5):
            out.append(box("as_skybar_%d_%d" % (i, k), (0.07, 0.64, 0.10), (x - 1.5 + k * 0.75, 3.95, -6.93), "dark", bevel=0.0))
    return out


def build_artisan_rack():
    out = []
    # 后场料架：4.8×2.8×0.58
    out.append(box("ark_back", (4.8, 2.8, 0.08), (0, 1.4, 0.24), "earth_dark", bevel=0.0))
    for sx in (-2.35, 2.35):
        out.append(box("ark_post_%d" % int(sx), (0.14, 2.95, 0.58), (sx, 1.48, 0), "dark", bevel=0.012))
    for y in (0.20, 0.78, 1.36, 1.94, 2.52, 2.86):
        out.append(box("ark_shelf_%d" % int(y * 10), (4.65, 0.11, 0.58), (0, y, 0), "wood", bevel=0.012))
    # 料架内容：按层放不同材料，颜色成组（木/布/金/纸/石/陶）
    rr = random.Random(777)
    shelf_y = (0.26, 0.84, 1.42, 2.0, 2.58)
    for level, y in enumerate(shelf_y):
        x = -2.05
        while x < 2.02:
            kind = (level * 3 + int((x + 2.1) * 2)) % 7
            if kind == 0:
                # 布卷
                out.append(cyl("ark_cloth_%d_%d" % (level, int(x * 10)), 0.12, 0.12, 0.56, (x + 0.18, y + 0.13, 0), ["indigo", "cinnabar", "jade_soft", "paper_warm2"][int((x + 3) * 2) % 4], segments=8, rot=(math.pi / 2, 0, 0)))
                x += 0.44
            elif kind == 1:
                # 木料块
                out.append(box("ark_wood_%d_%d" % (level, int(x * 10)), (0.38, 0.24, 0.30), (x + 0.19, y + 0.14, 0), "wood_light" if level % 2 else "wood", bevel=0.01))
                x += 0.44
            elif kind == 2:
                # 铜锭堆
                for k in range(2):
                    out.append(box("ark_ingot_%d_%d_%d" % (level, int(x * 10), k), (0.28, 0.11, 0.18), (x + 0.16 + k * 0.02, y + 0.08 + k * 0.11, 0), "brass", rot=(0, 0, 0.05 * (k - 0.5)), bevel=0.02))
                x += 0.36
            elif kind == 3:
                # 纸卷/卷轴
                out.append(cyl("ark_scroll_%d_%d" % (level, int(x * 10)), 0.08, 0.08, 0.54, (x + 0.16, y + 0.10, 0), "paper", segments=8, rot=(0, 0, math.pi / 2)))
                x += 0.42
            elif kind == 4:
                # 陶罐
                out.append(lathe("ark_jar_%d_%d" % (level, int(x * 10)), [(0.09, 0), (0.15, 0.06), (0.15, 0.27), (0.08, 0.36), (0.07, 0.40)], (x + 0.17, y + 0.05, 0), ["terracotta", "jade", "earth"][level % 3], segments=8))
                x += 0.40
            elif kind == 5:
                # 线轴
                for k in range(3):
                    out.append(cyl("ark_spool_%d_%d_%d" % (level, int(x * 10), k), 0.07, 0.07, 0.22, (x + 0.10 + k * 0.13, y + 0.12, 0), ["indigo", "cinnabar", "paper_warm2"][k], segments=7))
                x += 0.46
            else:
                # 玉石粗料
                out.append(rock("ark_jade_%d_%d" % (level, int(x * 10)), (0.34, 0.26, 0.30), (x + 0.18, y + 0.15, 0), "jade_soft" if level % 2 else "jade_deep", detail=1, seed=700 + level * 11 + int(x * 10)))
                x += 0.42
    # 顶部招牌与铜挂钩
    out.append(box("ark_sign", (1.6, 0.42, 0.08), (0, 2.98, -0.30), "lacquer", bevel=0.015))
    out += glyph_row("ark_glyph", -0.42, 2.98, -0.35, 4, 0.28, 0.16, 0.22, "gold")
    return out


def build_artisan_showcase():
    out = []
    out.append(box("ash_base", (2.0, 0.30, 0.62), (0, 0.15, 0), "dark", bevel=0.02))
    out.append(box("ash_back", (2.0, 1.75, 0.08), (0, 1.12, 0.27), "wood", bevel=0.01))
    for sx in (-1, 1):
        out.append(box("ash_side_%d" % sx, (0.10, 1.82, 0.60), (sx * 0.95, 1.06, 0), "wood", bevel=0.012))
    for i, y in enumerate((0.34, 0.90, 1.46, 1.96)):
        out.append(box("ash_shelf_%d" % i, (1.90, 0.085, 0.56), (0, y, 0), "wood_light", bevel=0.012))
    out.append(box("ash_crown", (2.16, 0.18, 0.68), (0, 2.03, 0), "dark", bevel=0.025))
    out.append(box("ash_sign", (1.1, 0.26, 0.05), (0, 1.90, -0.34), "lacquer", bevel=0.012))
    # 完成品：铜鼎、玉璧、卷轴、漆盒、瓷瓶、织锦
    out.append(lathe("ash_tripod", [(0.18, 0), (0.23, 0.08), (0.21, 0.27), (0.16, 0.32)], (-0.58, 0.41, 0), "bronze", segments=9))
    for k in range(3):
        a = k * 2 * math.pi / 3
        out.append(cyl("ash_tripod_leg_%d" % k, 0.04, 0.055, 0.22, (-0.58 + math.cos(a) * 0.15, 0.36, math.sin(a) * 0.15), "bronze", segments=6))
    out.append(ring("ash_bi", 0.24, 0.13, 0.08, (-0.48, 1.08, 0.02), "jade_soft", segments=14))
    out.append(cyl("ash_bi_stand", 0.06, 0.10, 0.16, (-0.48, 0.99, 0), "dark", segments=8))
    out.append(box("ash_scroll", (0.62, 0.08, 0.24), (0.45, 0.98, 0), "paper", bevel=0.015))
    out.append(cyl("ash_scroll_roll", 0.06, 0.06, 0.54, (0.45, 1.03, 0.02), "paper_cool", segments=8, rot=(0, 0, math.pi / 2)))
    out.append(box("ash_lacquerbox", (0.46, 0.22, 0.34), (-0.50, 1.58, 0), "cinnabar", bevel=0.03))
    out.append(box("ash_lacquerlid", (0.50, 0.05, 0.38), (-0.50, 1.70, 0), "dark", bevel=0.02))
    out.append(lathe("ash_vase", [(0.09, 0), (0.16, 0.07), (0.14, 0.26), (0.07, 0.38), (0.05, 0.42)], (0.50, 1.51, 0), "jade_deep", segments=9))
    out.append(box("ash_weave", (0.54, 0.06, 0.34), (0.22, 0.43, 0), "indigo", bevel=0.02))
    out.append(box("ash_weave2", (0.46, 0.05, 0.30), (0.25, 0.49, 0), "cinnabar", bevel=0.02))
    # 小价签
    out.append(box("ash_tag", (0.22, 0.09, 0.025), (0.44, 0.93, -0.25), "paper_warm2", bevel=0.0))
    return out


def build_artisan_partition():
    out = []
    out.append(box("apt_panel", (2.2, 1.32, 0.07), (0, 0.86, 0), "indigo", bevel=0.02))
    for sx in (-1, 1):
        out.append(box("apt_post_%d" % sx, (0.14, 1.72, 0.16), (sx * 1.08, 0.86, 0), "dark", bevel=0.015))
    for y in (0.12, 1.60):
        out.append(box("apt_rail_%d" % int(y * 10), (2.3, 0.14, 0.18), (0, y, 0), "wood", bevel=0.012))
    out.append(box("apt_cap", (2.32, 0.10, 0.22), (0, 1.70, 0), "brass_dark", bevel=0.012))
    out.append(box("apt_inset", (0.88, 0.88, 0.035), (0, 0.86, 0.06), "indigo_deep", bevel=0.02))
    out.append(ring("apt_emblem", 0.28, 0.20, 0.04, (0, 0.86, 0.09), "brass", segments=12))
    # 挂着的工具剪影（凿、尺、梭）
    for i, (x, w, h) in enumerate(((-0.86, 0.07, 0.70), (-0.65, 0.10, 0.55), (0.70, 0.08, 0.66), (0.90, 0.06, 0.46))):
        out.append(box("apt_tool_%d" % i, (w, h, 0.035), (x, 1.18 - h * 0.2, 0.10), "brass_dark" if i % 2 else "wood", rot=(0, 0, 0.08 * (-1) ** i), bevel=0.0))
    return out


def build_artisan_lamp():
    out = []
    out.append(cyl("al_cord", 0.022, 0.022, 0.28, (0, -0.14, 0), "iron", segments=6))
    out.append(cyl("al_top", 0.24, 0.10, 0.14, (0, -0.34, 0), "brass_dark", segments=8))
    out.append(lathe("al_shade", [(0.18, -0.48), (0.26, -0.46), (0.29, -0.38), (0.22, -0.34)], (0, 0, 0), "brass", segments=8))
    out.append(cyl("al_glow", 0.15, 0.18, 0.24, (0, -0.62, 0), "glow_amber", segments=8))
    out.append(cyl("al_bottom", 0.20, 0.16, 0.055, (0, -0.78, 0), "brass_dark", segments=8))
    out.append(cyl("al_tassel", 0.035, 0.012, 0.20, (0, -0.91, 0), "cinnabar", segments=5))
    return out


def build_artisan_gate():
    out = []
    for sx in (-1, 1):
        out.append(box("ag_post_%d" % sx, (0.34, 3.55, 0.34), (sx * 2.25, 1.78, 0), "dark", bevel=0.018))
        out.append(box("ag_base_%d" % sx, (0.58, 0.36, 0.58), (sx * 2.25, 0.18, 0), "stone", bevel=0.02))
        out.append(box("ag_brace_%d" % sx, (0.72, 0.20, 0.40), (sx * 1.92, 3.28, 0), "wood", bevel=0.012))
        out.append(cyl("ag_brass_%d" % sx, 0.23, 0.23, 0.08, (sx * 2.25, 2.1, 0), "brass", segments=8))
    out.append(box("ag_lintel", (5.2, 0.38, 0.44), (0, 3.64, 0), "wood", bevel=0.018))
    out.append(box("ag_eave", (5.9, 0.14, 0.95), (0, 3.92, 0), "tile_dark", bevel=0.015))
    out.append(box("ag_plaque", (2.2, 0.52, 0.10), (0, 3.36, 0.26), "lacquer", bevel=0.015))
    out += glyph_row("ag_glyph", -0.60, 3.36, 0.33, 5, 0.30, 0.17, 0.24, "gold")
    for sx in (-1.8, 1.8):
        out += paper_lantern("ag_lantern_%d" % int(sx * 10), sx, 3.22, 0.38, 0.8, frame="brass_dark")
    return out


# ---------------------------------------------------------------- 百艺阁 8 工位
def _desk_base(prefix, W=1.20, D=0.60, H=0.78, top="wood"):
    out = []
    out.append(box(prefix + "_top", (W, 0.065, D), (0, H - 0.0325, 0), top, bevel=0.012))
    out.append(box(prefix + "_edge", (W - 0.04, 0.035, D - 0.04), (0, H - 0.08, 0), "dark", bevel=0.008))
    for sx in (-1, 1):
        for sz in (-1, 1):
            out.append(beam_between(prefix + "_leg_%d_%d" % (sx, sz), (sx * (W / 2 - 0.09), 0, sz * (D / 2 - 0.08)), (sx * (W / 2 - 0.09), H - 0.07, sz * (D / 2 - 0.08)), 0.065, "dark", 0.006))
    out.append(box(prefix + "_apron", (W - 0.18, 0.09, 0.045), (0, H - 0.15, D / 2 - 0.08), "wood", bevel=0.006))
    out.append(box(prefix + "_stretch", (W - 0.22, 0.055, 0.055), (0, 0.24, 0), "dark", bevel=0.006))
    out.append(box(prefix + "_shelf", (W - 0.28, 0.045, D - 0.22), (0, 0.26, 0), "wood_light", bevel=0.006))
    return out


def build_work_forge():
    out = _desk_base("wf", top="dark")
    # 小炉 + 风箱管 + 铁砧 + 锤 + 铜锭
    out.append(lathe("wf_furnace", [(0.20, 0), (0.25, 0.08), (0.24, 0.36), (0.18, 0.48), (0.15, 0.50)], (-0.30, 0.78, 0.05), "iron", segments=9))
    out.append(cyl("wf_coals", 0.19, 0.19, 0.06, (-0.30, 1.27, 0.05), "glow_red", segments=8))
    out.append(cyl("wf_hood", 0.31, 0.12, 0.24, (-0.30, 1.56, 0.05), "iron", segments=8))
    out.append(box("wf_hood_beam", (0.75, 0.08, 0.12), (-0.30, 1.72, 0.08), "dark", bevel=0.008))
    out.append(cyl("wf_pipe", 0.06, 0.06, 0.95, (-0.30, 2.14, 0.10), "iron", segments=7))
    out.append(box("wf_anvil_top", (0.36, 0.12, 0.18), (0.30, 0.86, 0.02), "iron", bevel=0.02))
    out.append(box("wf_anvil_horn", (0.20, 0.08, 0.10), (0.56, 0.86, 0.02), "iron", rot=(0, 0, -0.4), bevel=0.02))
    out.append(box("wf_anvil_base", (0.20, 0.16, 0.20), (0.30, 0.80, 0.02), "dark", bevel=0.015))
    out.append(cyl("wf_hammer_handle", 0.024, 0.02, 0.40, (0.32, 1.08, -0.10), "wood_light", segments=6, rot=(0, 0, 1.05)))
    out.append(box("wf_hammer_head", (0.22, 0.10, 0.11), (0.49, 1.18, -0.10), "iron", rot=(0, 0, 1.05), bevel=0.015))
    out.append(box("wf_ingot0", (0.24, 0.09, 0.14), (0.20, 0.83, 0.20), "brass", bevel=0.02))
    out.append(box("wf_ingot1", (0.22, 0.08, 0.13), (0.23, 0.91, 0.20), "gold", bevel=0.02))
    out.append(lathe("wf_bucket", [(0.11, 0), (0.14, 0.03), (0.13, 0.20), (0.10, 0.22)], (0.52, 0.78, -0.14), "wood", segments=8))
    return out


def build_work_talisman():
    out = _desk_base("wt", top="wood")
    # 朱砂墨、笔架、悬符木架
    out.append(box("wt_rack_l", (0.07, 0.74, 0.07), (-0.46, 1.15, 0.18), "dark", bevel=0.006))
    out.append(box("wt_rack_r", (0.07, 0.74, 0.07), (0.46, 1.15, 0.18), "dark", bevel=0.006))
    out.append(box("wt_rack_top", (1.04, 0.08, 0.08), (0, 1.50, 0.18), "dark", bevel=0.006))
    out.append(box("wt_rack_mid", (0.98, 0.05, 0.06), (0, 1.36, 0.18), "wood", bevel=0.004))
    for i, x in enumerate((-0.33, -0.11, 0.11, 0.33)):
        out.append(box("wt_talisman_%d" % i, (0.15, 0.48, 0.022), (x, 1.10, 0.15), "paper_warm2", bevel=0.0))
        out.append(box("wt_talisman_ink_%d" % i, (0.045, 0.30, 0.026), (x, 1.12, 0.13), "cinnabar", bevel=0.0))
        out.append(box("wt_talisman_bar_%d" % i, (0.10, 0.04, 0.03), (x, 1.28, 0.125), "ink", bevel=0.0))
    out.append(lathe("wt_inkslab", [(0.13, 0), (0.16, 0.025), (0.14, 0.055)], (-0.30, 0.78, -0.10), "ink", segments=9))
    out.append(box("wt_inkpool", (0.20, 0.015, 0.13), (-0.30, 0.84, -0.10), "cinnabar", bevel=0.0))
    out.append(cyl("wt_brushpot", 0.09, 0.08, 0.22, (0.28, 0.89, 0.05), "jade_deep", segments=8))
    for i, x in enumerate((0.21, 0.28, 0.35)):
        out.append(cyl("wt_brush_%d" % i, 0.018, 0.012, 0.34, (x, 1.06, 0.05), "wood_light", segments=6, rot=(0.1, 0, (i - 1) * 0.12)))
        out.append(cyl("wt_brushtip_%d" % i, 0.024, 0.008, 0.07, (x, 1.25, 0.06), "ink", segments=6))
    out.append(cyl("wt_scroll", 0.065, 0.065, 0.42, (0.05, 0.85, -0.12), "paper", segments=8, rot=(0, 0, math.pi / 2)))
    out.append(box("wt_seal", (0.11, 0.11, 0.11), (0.34, 0.84, -0.15), "cinnabar", bevel=0.012))
    return out


def build_work_painting():
    out = _desk_base("wp", top="wood")
    # 小画架 + 丹青山水画 + 颜料罐
    out.append(beam_between("wp_easel_l", (-0.34, 0.80, 0.10), (-0.24, 1.75, 0.15), 0.055, "wood_light", 0.006))
    out.append(beam_between("wp_easel_r", (0.34, 0.80, 0.10), (0.24, 1.75, 0.15), 0.055, "wood_light", 0.006))
    out.append(beam_between("wp_easel_b", (-0.22, 1.05, 0.15), (0.22, 1.05, 0.15), 0.055, "wood_light", 0.006))
    out.append(box("wp_canvas", (0.58, 0.70, 0.035), (0, 1.34, 0.17), "paper_cool", rot=(-0.08, 0, 0), bevel=0.0))
    # 画上青绿山水（薄块）
    out.append(flat_poly("wp_mtn_far", [(-0.25, 1.12), (0.25, 1.12), (0.22, 1.28), (0.12, 1.48), (0.04, 1.34), (-0.05, 1.56), (-0.15, 1.33), (-0.24, 1.41)], 0.02, 0.125, "jade_soft"))
    out.append(flat_poly("wp_mtn_near", [(-0.26, 1.10), (0.26, 1.10), (0.22, 1.23), (0.08, 1.36), (-0.03, 1.24), (-0.15, 1.38), (-0.24, 1.22)], 0.02, 0.115, "jade_deep"))
    out.append(flat_poly("wp_sun", [(0.12 + 0.06 * math.cos(i * math.pi / 4), 1.58 + 0.06 * math.sin(i * math.pi / 4)) for i in range(8)], 0.02, 0.115, "cinnabar"))
    out.append(box("wp_ridge", (0.60, 0.035, 0.055), (0, 1.70, 0.13), "dark", bevel=0.006))
    for i, (x, col) in enumerate(((-0.38, "jade_deep"), (-0.24, "jade_soft"), (-0.10, "cinnabar"), (0.04, "paper_warm2"))):
        out.append(lathe("wp_pigment_%d" % i, [(0.055, 0), (0.075, 0.02), (0.07, 0.10), (0.05, 0.12)], (x, 0.80, -0.10), col, segments=7))
    out.append(cyl("wp_pot", 0.08, 0.07, 0.20, (0.38, 0.88, -0.12), "jade", segments=8))
    for i, x in enumerate((0.28, 0.35, 0.42)):
        out.append(cyl("wp_brush_%d" % i, 0.014, 0.010, 0.30, (x, 1.06, -0.12), "wood_light", segments=5, rot=(0.1, 0, (i - 1) * 0.12)))
    return out


def build_work_loom():
    out = _desk_base("wl", W=1.28, top="wood")
    # 小织机：木框 + 经线 + 半幅靛蓝布 + 梭子
    for sx in (-1, 1):
        out.append(box("wl_post_%d" % sx, (0.075, 0.94, 0.075), (sx * 0.52, 1.24, 0.18), "dark", bevel=0.008))
        out.append(box("wl_post2_%d" % sx, (0.075, 0.72, 0.075), (sx * 0.52, 1.12, -0.17), "wood", bevel=0.008))
    out.append(box("wl_topbar", (1.14, 0.085, 0.085), (0, 1.70, 0.18), "dark", bevel=0.01))
    out.append(box("wl_topbar2", (1.14, 0.075, 0.075), (0, 1.52, -0.17), "wood", bevel=0.008))
    out.append(box("wl_beam", (1.06, 0.07, 0.07), (0, 1.18, -0.17), "wood_light", bevel=0.008))
    for i in range(9):
        out.append(box("wl_warp_%d" % i, (0.022, 0.72, 0.022), (-0.38 + i * 0.095, 1.34, 0.03), "paper_warm2", bevel=0.0))
    out.append(box("wl_cloth", (0.72, 0.45, 0.035), (0, 1.17, -0.05), "indigo", bevel=0.015))
    out.append(box("wl_cloth_stripe", (0.72, 0.045, 0.04), (0, 1.29, -0.07), "paper_cool", bevel=0.0))
    out.append(box("wl_cloth_stripe2", (0.72, 0.045, 0.04), (0, 1.12, -0.07), "cinnabar", bevel=0.0))
    out.append(box("wl_shuttle", (0.32, 0.055, 0.09), (0.08, 1.24, 0.17), "wood_light", rot=(0, 0.12, 0), bevel=0.025))
    for i, (x, col) in enumerate(((-0.42, "indigo"), (-0.25, "cinnabar"), (0.28, "jade_soft"))):
        out.append(cyl("wl_spool_%d" % i, 0.075, 0.075, 0.20, (x, 0.87, 0.05), col, segments=8))
    out.append(box("wl_treadle", (0.78, 0.055, 0.24), (0, 0.64, -0.34), "wood", rot=(0.12, 0, 0), bevel=0.01))
    return out


def build_work_wood():
    out = _desk_base("ww", top="wood_light")
    # 木作台：台钳、手锯、刨子、木料与半成品
    out.append(box("ww_vise_base", (0.30, 0.15, 0.28), (-0.34, 0.86, 0.05), "iron", bevel=0.02))
    out.append(box("ww_vise_jaw", (0.10, 0.24, 0.26), (-0.19, 0.99, 0.05), "iron", bevel=0.02))
    out.append(cyl("ww_vise_screw", 0.035, 0.035, 0.28, (-0.48, 0.92, 0.05), "brass_dark", segments=7, rot=(0, 0, math.pi / 2)))
    out.append(box("ww_plank", (0.66, 0.065, 0.24), (-0.12, 0.86, -0.12), "wood", rot=(0, 0, 0.12), bevel=0.01))
    out.append(box("ww_saw_blade", (0.68, 0.04, 0.12), (0.16, 1.06, 0.05), "iron", rot=(0, 0.28, 0.20), bevel=0.0))
    out.append(box("ww_saw_handle", (0.22, 0.12, 0.16), (-0.19, 0.95, 0.04), "wood", rot=(0, 0, 0.20), bevel=0.04))
    out.append(box("ww_plane_body", (0.28, 0.10, 0.12), (0.27, 0.86, -0.12), "wood", bevel=0.018))
    out.append(box("ww_plane_blade", (0.08, 0.16, 0.05), (0.30, 0.94, -0.12), "iron", rot=(0, 0.2, 0), bevel=0.0))
    out.append(box("ww_blank", (0.28, 0.26, 0.24), (0.35, 0.96, 0.10), "wood_light", bevel=0.02))
    out.append(box("ww_bird", (0.26, 0.14, 0.18), (0.35, 1.18, 0.10), "wood", rot=(0, 0.2, 0), bevel=0.035))
    out.append(box("ww_bird_head", (0.12, 0.12, 0.12), (0.48, 1.26, 0.10), "wood_light", bevel=0.035))
    for i in range(4):
        out.append(box("ww_shaving_%d" % i, (0.14, 0.035, 0.07), (-0.04 + i * 0.07, 0.82, 0.18), "straw", rot=(0, i * 0.5, 0.3), bevel=0.015))
    out.append(box("ww_rack", (0.34, 0.055, 0.06), (0.45, 1.0, -0.18), "dark", bevel=0.006))
    for i, x in enumerate((0.36, 0.45, 0.54)):
        out.append(box("ww_chisel_%d" % i, (0.045, 0.28, 0.045), (x, 1.12, -0.18), "iron" if i == 1 else "wood_light", bevel=0.006))
    return out


def build_work_jade():
    out = _desk_base("wj", top="dark")
    # 磨玉轮 + 玉料 + 刻刀 + 玉环
    out.append(box("wj_stand_l", (0.07, 0.52, 0.07), (-0.36, 1.04, 0.13), "wood", bevel=0.008))
    out.append(box("wj_stand_r", (0.07, 0.52, 0.07), (-0.02, 1.04, 0.13), "wood", bevel=0.008))
    out.append(cyl("wj_axle", 0.045, 0.045, 0.48, (-0.19, 1.25, 0.13), "iron", segments=7, rot=(0, 0, math.pi / 2)))
    out.append(cyl("wj_wheel", 0.24, 0.24, 0.08, (-0.19, 1.25, 0.13), "stone", segments=12, rot=(0, 0, math.pi / 2)))
    out.append(cyl("wj_wheel_hub", 0.08, 0.08, 0.11, (-0.19, 1.25, 0.13), "brass_dark", segments=8, rot=(0, 0, math.pi / 2)))
    out.append(cyl("wj_crank", 0.025, 0.025, 0.28, (-0.48, 1.25, 0.13), "iron", segments=6, rot=(0, 0, math.pi / 2)))
    out.append(cyl("wj_crank_handle", 0.035, 0.035, 0.22, (-0.61, 1.14, 0.13), "wood", segments=6))
    out.append(rock("wj_rough_a", (0.34, 0.30, 0.34), (0.28, 0.95, 0.06), "jade_soft", detail=1, seed=811))
    out.append(rock("wj_rough_b", (0.24, 0.20, 0.22), (0.48, 0.90, 0.08), "jade_deep", detail=1, seed=812))
    out.append(ring("wj_bangle", 0.17, 0.115, 0.075, (0.20, 0.85, -0.12), "glow_jade", segments=14))
    out.append(box("wj_cloth", (0.40, 0.025, 0.30), (0.20, 0.80, -0.12), "indigo", bevel=0.01))
    for i, x in enumerate((-0.36, -0.24, 0.44)):
        out.append(beam_between("wj_chisel_%d" % i, (x, 0.81, -0.17), (x + 0.15, 0.82, -0.22), 0.04, "iron" if i % 2 else "wood_light", 0.0))
    out.append(lathe("wj_waterbowl", [(0.11, 0), (0.15, 0.03), (0.14, 0.11), (0.10, 0.13)], (0.42, 0.78, 0.15), "iron", segments=9))
    out.append(cyl("wj_water", 0.125, 0.125, 0.02, (0.42, 0.90, 0.15), "jade_soft", segments=9))
    return out


def build_work_music():
    out = _desk_base("wm", top="wood")
    # 古琴 + 琴架 + 小编钟架
    for sx in (-1, 1):
        out.append(box("wm_qin_stand_%d" % sx, (0.28, 0.14, 0.22), (sx * 0.36, 0.86, 0.02), "dark", bevel=0.02))
    out.append(box("wm_qin", (1.06, 0.11, 0.24), (0, 0.99, 0.02), "lacquer", bevel=0.025))
    out.append(box("wm_qin_head", (0.24, 0.13, 0.28), (-0.43, 1.01, 0.02), "dark", bevel=0.03))
    for i in range(5):
        out.append(box("wm_string_%d" % i, (0.86, 0.012, 0.014), (0.02, 1.052, -0.07 + i * 0.035), "paper_warm2", bevel=0.0))
    for i in range(3):
        out.append(cyl("wm_peg_%d" % i, 0.028, 0.028, 0.07, (-0.44, 1.07, -0.07 + i * 0.07), "brass", segments=6, rot=(0, 0, math.pi / 2)))
    # 小钟架（侧后）
    out.append(box("wm_chime_l", (0.06, 0.70, 0.06), (0.42, 1.13, 0.20), "dark", bevel=0.006))
    out.append(box("wm_chime_r", (0.06, 0.70, 0.06), (0.66, 1.13, 0.20), "dark", bevel=0.006))
    out.append(box("wm_chime_top", (0.34, 0.065, 0.07), (0.54, 1.49, 0.20), "dark", bevel=0.006))
    for i, x in enumerate((0.44, 0.51, 0.58, 0.65)):
        out.append(cyl("wm_chime_bell_%d" % i, 0.045, 0.03, 0.22, (x, 1.31, 0.20), "brass", segments=7))
        out.append(cyl("wm_chime_cord_%d" % i, 0.012, 0.012, 0.14, (x, 1.43, 0.20), "cinnabar", segments=5))
    out.append(cyl("wm_scroll", 0.055, 0.055, 0.38, (-0.36, 0.86, -0.16), "paper", segments=8, rot=(0, 0, math.pi / 2)))
    out.append(box("wm_tuner", (0.13, 0.07, 0.10), (0.32, 0.86, -0.15), "jade_deep", bevel=0.015))
    return out


def build_work_incense():
    out = _desk_base("wi", top="wood")
    # 铜香炉 + 香具 + 香罐 + 小屏
    out.append(lathe("wi_censer", [(0.14, 0), (0.22, 0.06), (0.25, 0.20), (0.20, 0.29), (0.16, 0.31)], (-0.10, 0.84, 0.02), "bronze", segments=12))
    for k in range(3):
        a = k * 2 * math.pi / 3 + 0.3
        out.append(cyl("wi_censer_leg_%d" % k, 0.035, 0.05, 0.18, (-0.10 + math.cos(a) * 0.15, 0.86, 0.02 + math.sin(a) * 0.15), "bronze", segments=6))
    out.append(lathe("wi_censer_lid", [(0.19, 0), (0.21, 0.04), (0.14, 0.15), (0.05, 0.20)], (-0.10, 1.14, 0.02), "bronze", segments=12))
    out.append(cyl("wi_censer_knob", 0.055, 0.04, 0.08, (-0.10, 1.36, 0.02), "brass", segments=8))
    out.append(cyl("wi_ember", 0.14, 0.14, 0.03, (-0.10, 1.12, 0.02), "glow_red", segments=8))
    for i, (x, z) in enumerate(((-0.10, 0.02), (-0.05, 0.05), (-0.15, -0.01))):
        out.append(cyl("wi_incense_%d" % i, 0.012, 0.012, 0.46, (x, 1.44, z), "cinnabar", segments=5))
        out.append(cyl("wi_incense_tip_%d" % i, 0.02, 0.012, 0.05, (x, 1.68, z), "glow_red", segments=5))
    # 香盒、香勺、香灰盘
    for i, (x, col) in enumerate(((0.28, "jade_deep"), (0.42, "cinnabar"), (0.56, "paper_warm2"))):
        out.append(lathe("wi_jar_%d" % i, [(0.055, 0), (0.08, 0.025), (0.075, 0.13), (0.05, 0.16)], (x, 0.80, 0.05), col, segments=8))
        out.append(cyl("wi_jarlid_%d" % i, 0.065, 0.055, 0.035, (x, 0.98, 0.05), "brass_dark", segments=8))
    out.append(lathe("wi_ashdish", [(0.15, 0), (0.18, 0.025), (0.16, 0.055)], (0.34, 0.80, -0.12), "stone", segments=10))
    out.append(box("wi_ash", (0.22, 0.025, 0.16), (0.34, 0.84, -0.12), "cloud_shade", bevel=0.02))
    # 后侧小挂屏
    out.append(box("wi_screen", (0.64, 0.64, 0.045), (0.38, 1.22, 0.21), "lacquer", bevel=0.015))
    out.append(box("wi_screen_in", (0.50, 0.50, 0.03), (0.38, 1.22, 0.18), "paper_warm2", bevel=0.0))
    out.append(flat_poly("wi_smoke_mark", [(0.24, 1.05), (0.50, 1.05), (0.47, 1.18), (0.42, 1.35), (0.36, 1.25), (0.31, 1.42), (0.26, 1.22)], 0.02, 0.16, "jade_deep"))
    return out

