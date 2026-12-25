"""修仙酒馆 · 场所套件（venue_kit）资产。

覆盖五个场景单元共用的家具与景观：
  茶舍 tea_house      tea_table 茶桌 / cushion 蒲团 / tea_set 茶具
  灵泉 hot_spring     pool_rim 八角泉池 / water 池水 / pool_large 大池 / steam 蒸汽
  洞府 dorm_room      bed 床
  百艺阁 skill_school desk 案位 / screen 屏风
  灵田 spirit_garden  bamboo 竹丛 / rock 景观石

尺寸对齐 doc/04-资产与坐标规范.md 第 5 节（茶桌 1.0×0.8、蒲团 Ø0.5、床 2.0×0.9、
案位 1.2×0.6）。坐标走 three.js 约定（y 向上、正面朝 -Z），由 lib.P() 换算进 Blender；
原点在落地脚点，池水原点在水面。

材质只用纯色 Principled BSDF。水面/蒸汽要自发光，lib_build.PALETTE 里没有对应项，
本文件用 ensure_materials() 造两个派生材质注册进 lib_build 的材质表（不改 lib_build 本体）。
"""

import math

import bmesh
import bpy
from mathutils import Vector

import lib_build
from lib_build import (
    P, _finish, beam_between, box, cyl, lathe, reseed, rnd,
)

# 派生自发光材质：key -> (调色板基准色, 自发光强度, 不透明度)
EMISSIVE = {
    "jade_glow": ("jade", 0.35, 1.00),
    "paper_glow": ("paper", 0.20, 0.42),
}


# ------------------------------------------------------------------ 通用
def ensure_materials():
    """注册带自发光的派生材质。reset_scene() 会清空材质表，所以每次建件前都要调。"""
    for key, (base, emit, alpha) in EMISSIVE.items():
        name = "M_" + key
        if name in lib_build._MATS:
            continue
        hex_str, rough, metal, _ = lib_build.PALETTE[base]
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        rgb = lib_build.hex_to_linear_rgba(hex_str)
        bsdf.inputs["Base Color"].default_value = rgb
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
        bsdf.inputs["Emission Color"].default_value = rgb
        bsdf.inputs["Emission Strength"].default_value = emit
        if alpha < 1.0:
            try:
                m.blend_method = "BLEND"
            except Exception:
                pass
            bsdf.inputs["Alpha"].default_value = alpha
        m.diffuse_color = rgb
        lib_build._MATS[name] = m


def _new_mesh(name, bm, material, bevel=0.0):
    """bmesh -> 物体，并走 lib_build 的收尾（材质槽 + flat shading + 可选倒角）。"""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return _finish(ob, name, material, bevel)


def ring_solid(name, levels, material):
    """环形石砌体：levels=[(z, 外轮廓点表, 内轮廓点表), ...] 自下而上。

    外/内轮廓点数相同且同序，点是 three XZ 平面的 (x, z)。相邻两层之间生成外壁与内壁，
    首层底面、末层顶面封口；两层 z 相同而半径不同时自动成为水平叠涩面。
    点表只给 2 点时就是一块弧形条石。
    """
    bm = bmesh.new()
    loops = []
    for z, outer, inner in levels:
        loops.append((
            [bm.verts.new(P(x, z, zz)) for x, zz in outer],
            [bm.verts.new(P(x, z, zz)) for x, zz in inner],
        ))
    n = len(levels[0][1])
    segs = range(1) if n == 2 else range(n)      # 2 点轮廓是退化多边形，只取一条边
    for i in range(len(loops) - 1):
        (o0, i0), (o1, i1) = loops[i], loops[i + 1]
        for k in segs:
            j = (k + 1) % n
            bm.faces.new((o0[k], o0[j], o1[j], o1[k]))
            bm.faces.new((i0[k], i0[j], i1[j], i1[k]))
    o_bot, i_bot = loops[0]
    o_top, i_top = loops[-1]
    for k in segs:
        j = (k + 1) % n
        bm.faces.new((o_top[k], o_top[j], i_top[j], i_top[k]))
        bm.faces.new((o_bot[k], o_bot[j], i_bot[j], i_bot[k]))
    if n == 2:
        # 条石的两端封口，否则石缝里能看穿到内壁
        for k in (0, 1):
            bm.faces.new((o_bot[k], o_top[k], i_top[k], i_bot[k]))
    return _new_mesh(name, bm, material)


def octagon(radius, phase=0.0):
    """正八边形轮廓点（three XZ 平面），顶点落在 0°/45°/… 上，包围盒 = 2r。"""
    return [(radius * math.cos(phase + k * math.pi / 4),
             radius * math.sin(phase + k * math.pi / 4)) for k in range(8)]


def chamfer_rect(hx, hz, c):
    """四角切角的矩形轮廓（8 点，同一顺序：(x, z)）。"""
    return [
        (hx, -(hz - c)),
        (hx, hz - c),
        (hx - c, hz),
        (-(hx - c), hz),
        (-hx, hz - c),
        (-hx, -(hz - c)),
        (-(hx - c), -hz),
        (hx - c, -hz),
    ]


def edge_block_pts(pts, k, gap=0.035):
    """取闭合折线第 k 条边，两端各内缩 gap（做出石缝）。"""
    p0 = pts[k]
    p1 = pts[(k + 1) % len(pts)]
    a = (p0[0] + (p1[0] - p0[0]) * gap, p0[1] + (p1[1] - p0[1]) * gap)
    b = (p1[0] + (p0[0] - p1[0]) * gap, p1[1] + (p0[1] - p1[1]) * gap)
    return [a, b]


def leaf(name, base, yaw, pitch, length, width, material="jade"):
    """竹叶面片：base 是叶柄端（three 坐标），yaw 绕竖直轴、pitch 是抬升角。"""
    d = Vector((math.cos(yaw) * math.cos(pitch), math.sin(pitch),
                math.sin(yaw) * math.cos(pitch)))
    side = Vector((-d.z, 0.0, d.x))
    if side.length < 1e-6:
        side = Vector((1.0, 0.0, 0.0))
    side.normalize()
    b = Vector(base)
    mid = b + d * (length * 0.42)
    tip = b + d * length
    quad = [b, mid + side * (width * 0.5), tip, mid - side * (width * 0.5)]
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(P(v.x, v.y, v.z)) for v in quad])
    return _new_mesh(name, bm, material)


# ------------------------------------------------------------------ 茶舍
def build_tea_table():
    """矮茶桌：1.0(长) × 0.55(高) × 0.8(深)，桌面离地 0.55。正面 -Z。"""
    out = []
    W, H, D = 1.0, 0.55, 0.8
    out.append(box("tt_top", (W, 0.06, D), (0, H - 0.03, 0), "wood", bevel=0.008))
    out.append(box("tt_apron_f", (W - 0.16, 0.07, 0.05), (0, H - 0.10, -(D / 2 - 0.06)), "dark", bevel=0.004))
    out.append(box("tt_apron_b", (W - 0.16, 0.07, 0.05), (0, H - 0.10, D / 2 - 0.06), "dark", bevel=0.004))
    out.append(box("tt_apron_l", (0.05, 0.07, D - 0.16), (-(W / 2 - 0.06), H - 0.10, 0), "dark", bevel=0.004))
    out.append(box("tt_apron_r", (0.05, 0.07, D - 0.16), (W / 2 - 0.06, H - 0.10, 0), "dark", bevel=0.004))
    for sx in (-1, 1):
        for sz in (-1, 1):
            out.append(beam_between(
                "tt_leg_%d_%d" % (sx, sz),
                (sx * 0.43, 0.0, sz * 0.33),
                (sx * 0.43, H - 0.06, sz * 0.33),
                0.055, "wood", 0.005))
    out.append(beam_between("tt_stretcher", (-(W / 2 - 0.07), 0.17, 0),
                            (W / 2 - 0.07, 0.17, 0), 0.045, "dark", 0.004))
    return out


def build_cushion():
    """蒲团座垫：Ø0.5、坐高 0.12，茶舍/灵泉共用座位。"""
    out = []
    body = [
        (0.150, 0.000),
        (0.222, 0.014),
        (0.242, 0.045),
        (0.242, 0.082),
        (0.216, 0.106),
        (0.150, 0.120),
    ]
    out.append(lathe("cs_body", body, (0, 0, 0), "cloth", segments=16))
    cord = [(0.246, 0.048), (0.250, 0.062), (0.246, 0.076)]
    out.append(lathe("cs_cord", cord, (0, 0, 0), "straw", segments=16))
    return out


def build_tea_set():
    """茶具：托盘 + 壶 + 两只杯，整组 0.4×0.3×0.4，原点在桌面接触点。"""
    out = []
    tray = [(0.182, 0.000), (0.198, 0.008), (0.200, 0.026), (0.174, 0.034)]
    out.append(lathe("ts_tray", tray, (0, 0, 0), "dark", segments=12))
    pot = [(0.062, 0.000), (0.100, 0.036), (0.106, 0.120), (0.084, 0.200), (0.052, 0.230)]
    out.append(lathe("ts_pot", pot, (0, 0.034, 0), "jade", segments=10))
    out.append(cyl("ts_lid", 0.052, 0.030, 0.026, (0, 0.274, 0), "bronze", segments=10))
    out.append(cyl("ts_spout", 0.024, 0.012, 0.150, (0.090, 0.170, 0), "jade",
                   segments=6, rot=(0, 0, -0.62)))
    out.append(beam_between("ts_handle_a", (-0.072, 0.185, 0), (-0.155, 0.175, 0), 0.016, "bronze", 0.003))
    out.append(beam_between("ts_handle_b", (-0.155, 0.175, 0), (-0.150, 0.060, 0), 0.016, "bronze", 0.003))
    out.append(beam_between("ts_handle_c", (-0.150, 0.060, 0), (-0.064, 0.060, 0), 0.016, "bronze", 0.003))
    cup = [(0.024, 0.000), (0.036, 0.010), (0.040, 0.048), (0.034, 0.054)]
    out.append(lathe("ts_cup_0", cup, (0.105, 0.034, 0.105), "paper", segments=8))
    out.append(lathe("ts_cup_1", cup, (-0.085, 0.034, 0.115), "paper", segments=8))
    return out


# ------------------------------------------------------------------ 灵泉
def build_pool_rim():
    """八角石砌泉池外沿：外径 3.2、内径 2.6、高 0.45（两层条石 + 压顶）。"""
    out = []
    courses = (
        (0.00, 0.15, 1.520, 1.335),
        (0.15, 0.30, 1.550, 1.320),
        (0.30, 0.38, 1.580, 1.300),
    )
    for ci, (z0, z1, ro, ri) in enumerate(courses):
        outer = octagon(ro)
        inner = octagon(ri)
        for k in range(8):
            ob_pts = edge_block_pts(outer, k)
            in_pts = edge_block_pts(inner, k)
            out.append(ring_solid(
                "pr_blk_%d_%d" % (ci, k),
                [(z0, ob_pts, in_pts), (z1, ob_pts, in_pts)],
                "stone" if (ci + k) % 3 else "stone_dark"))
    out.append(ring_solid(
        "pr_coping",
        [(0.38, octagon(1.600), octagon(1.260)),
         (0.45, octagon(1.600), octagon(1.260))],
        "stone_dark"))
    return out


def build_water():
    """池水圆盘：Ø2.6、厚 0.06，jade 色自发光；原点在水面（顶面 y=0）。"""
    ensure_materials()
    segs = 28
    bm = bmesh.new()
    top = 0.0
    bottom = -0.06

    def ring(r, dz):
        return [bm.verts.new(P(r * math.cos(2 * math.pi * i / segs), top + dz,
                               r * math.sin(2 * math.pi * i / segs))) for i in range(segs)]

    hub = bm.verts.new(P(0.0, top - 0.006, 0.0))
    r0, r1, r2 = ring(0.46, -0.012), ring(0.92, 0.0), ring(1.30, 0.0)
    floor_hub = bm.verts.new(P(0.0, bottom, 0.0))
    floor = ring(1.30, bottom - top)
    for i in range(segs):
        j = (i + 1) % segs
        bm.faces.new((hub, r0[i], r0[j]))
        bm.faces.new((r0[i], r1[i], r1[j], r0[j]))
        bm.faces.new((r1[i], r2[i], r2[j], r1[j]))
        bm.faces.new((floor_hub, floor[j], floor[i]))
        bm.faces.new((r2[i], floor[i], floor[j], r2[j]))
    return [_new_mesh("wt_disc", bm, "jade_glow")]


def build_pool_large():
    """大池：8.0×6.0 外沿、高 0.45、壁厚 0.3，矩形四角切角，内壁同色。"""
    out = []
    t = 0.30
    c = 0.55
    c_in = c + t * (math.sqrt(2.0) - 2.0)     # 45° 切角边保持等壁厚
    courses = (
        (0.00, 0.15, 3.96, 2.96),
        (0.15, 0.30, 3.98, 2.98),
        (0.30, 0.38, 4.00, 3.00),
    )
    for ci, (z0, z1, hx, hz) in enumerate(courses):
        outer = chamfer_rect(hx, hz, c)
        inner = chamfer_rect(hx - t, hz - t, c_in)
        for k in range(8):
            ob_pts = edge_block_pts(outer, k, 0.02)
            in_pts = edge_block_pts(inner, k, 0.02)
            out.append(ring_solid(
                "pl_blk_%d_%d" % (ci, k),
                [(z0, ob_pts, in_pts), (z1, ob_pts, in_pts)],
                "stone" if (ci + k) % 2 else "stone_dark"))
    out.append(ring_solid(
        "pl_coping",
        [(0.38, chamfer_rect(4.00, 3.00, c), chamfer_rect(4.00 - t - 0.04, 3.00 - t - 0.04, c_in)),
         (0.45, chamfer_rect(4.00, 3.00, c), chamfer_rect(4.00 - t - 0.04, 3.00 - t - 0.04, c_in))],
        "stone_dark"))
    return out


def build_steam():
    """池边蒸汽柱：上大下小的半透明圆柱（Ø0.5→0.9，高 1.2），paper 色 + 自发光 0.2。"""
    ensure_materials()
    prof = [
        (0.250, 0.00),
        (0.290, 0.15),
        (0.335, 0.32),
        (0.375, 0.50),
        (0.410, 0.70),
        (0.435, 0.92),
        (0.450, 1.08),
        (0.450, 1.20),
    ]
    return [lathe("st_column", prof, (0, 0, 0), "paper_glow", segments=16)]


# ------------------------------------------------------------------ 洞府
def build_bed():
    """洞府床：2.0×0.9，床面高 0.45，床头板 0.85 + 床尾箱。正面 -Z（床尾朝前）。"""
    out = []
    out.append(box("bed_frame", (2.00, 0.12, 0.90), (0, 0.31, 0), "dark", bevel=0.010))
    for sx in (-1, 1):
        for sz in (-1, 1):
            out.append(box("bed_leg_%d_%d" % (sx, sz), (0.10, 0.25, 0.10),
                           (sx * 0.90, 0.125, sz * 0.36), "wood", bevel=0.006))
    out.append(box("bed_mattress", (1.90, 0.08, 0.78), (0, 0.41, 0), "paper_warm", bevel=0.008))
    out.append(box("bed_quilt", (1.66, 0.07, 0.68), (0, 0.475, -0.10), "cloth", bevel=0.008))
    out.append(box("bed_head", (0.94, 0.85, 0.08), (0, 0.425, 0.41), "wood", bevel=0.010))
    out.append(box("bed_head_rail", (1.00, 0.10, 0.10), (0, 0.80, 0.40), "dark", bevel=0.008))
    out.append(box("bed_foot_chest", (0.94, 0.42, 0.26), (0, 0.21, -0.31), "wood", bevel=0.010))
    out.append(box("bed_foot_lid", (1.00, 0.06, 0.28), (0, 0.44, -0.31), "dark", bevel=0.008))
    out.append(box("bed_pillow", (0.44, 0.11, 0.30), (-0.36, 0.505, 0.26), "paper", bevel=0.020))
    return out


# ------------------------------------------------------------------ 百艺阁
def build_desk():
    """百艺阁案位：1.2×0.6，案面高 0.78，带笔架与卷轴。正面 -Z（人坐 -Z 侧）。"""
    out = []
    out.append(box("dk_top", (1.20, 0.06, 0.60), (0, 0.75, 0), "wood", bevel=0.008))
    out.append(box("dk_edge", (1.18, 0.03, 0.58), (0, 0.705, 0), "dark", bevel=0.006))
    for sx in (-1, 1):
        for sz in (-1, 1):
            out.append(beam_between(
                "dk_leg_%d_%d" % (sx, sz),
                (sx * 0.51, 0.0, sz * 0.21),
                (sx * 0.51, 0.72, sz * 0.21),
                0.06, "dark", 0.005))
    out.append(box("dk_apron_f", (1.02, 0.08, 0.04), (0, 0.68, -0.24), "wood", bevel=0.004))
    out.append(box("dk_apron_b", (1.02, 0.08, 0.04), (0, 0.68, 0.24), "wood", bevel=0.004))
    out.append(box("dk_apron_l", (0.04, 0.08, 0.42), (-0.50, 0.68, 0), "wood", bevel=0.004))
    out.append(box("dk_apron_r", (0.04, 0.08, 0.42), (0.50, 0.68, 0), "wood", bevel=0.004))
    # 笔架（后沿 +Z）
    for sx in (-1, 1):
        out.append(box("dk_rack_post_%d" % sx, (0.05, 0.24, 0.05), (sx * 0.24, 0.90, 0.22), "dark", bevel=0.004))
    out.append(box("dk_rack_bar", (0.54, 0.05, 0.05), (0, 1.015, 0.22), "dark", bevel=0.004))
    for i, bx in enumerate((-0.16, 0.0, 0.16)):
        out.append(cyl("dk_brush_%d" % i, 0.012, 0.008, 0.20, (bx, 0.91, 0.22), "ink", segments=6))
        out.append(cyl("dk_brush_tip_%d" % i, 0.010, 0.004, 0.06, (bx, 0.78, 0.22), "ink", segments=6))
    # 卷轴（横向搁在案面）
    out.append(cyl("dk_scroll_roll", 0.045, 0.045, 0.44, (0.10, 0.825, -0.10), "paper",
                   segments=8, rot=(0, 0, math.pi / 2)))
    out.append(box("dk_scroll_sheet", (0.36, 0.008, 0.24), (-0.18, 0.784, -0.08), "paper", bevel=0.0))
    return out


def build_screen():
    """折叠屏风：1.8 宽 × 1.9 高，三扇折角 ±14°，正面朝 -Z。"""
    out = []
    H = 1.90
    theta = math.radians(14.0)
    thick = 0.055
    half = (0.30 - thick / 2 * math.sin(theta)) / math.cos(theta)   # 保证投影总宽 1.8
    w = half * 2
    for i in range(3):
        cx = -0.6 + i * 0.6
        yaw = -theta if i % 2 == 0 else theta
        c, s = math.cos(yaw), math.sin(yaw)

        def place(lx, ly, lz):
            return (cx + lx * c + lz * s, ly, -lx * s + lz * c)

        for sx in (-1, 1):
            out.append(box("scr_stile_%d_%d" % (i, sx), (0.06, H, thick),
                           place(sx * (half - 0.03), H / 2, 0.0), "dark",
                           rot=(0, yaw, 0), bevel=0.005))
        out.append(box("scr_rail_t_%d" % i, (w, 0.09, thick), place(0.0, H - 0.045, 0.0),
                       "dark", rot=(0, yaw, 0), bevel=0.005))
        out.append(box("scr_rail_b_%d" % i, (w, 0.11, thick), place(0.0, 0.055, 0.0),
                       "dark", rot=(0, yaw, 0), bevel=0.005))
        out.append(box("scr_rail_m_%d" % i, (w, 0.04, thick), place(0.0, H * 0.52, 0.0),
                       "dark", rot=(0, yaw, 0), bevel=0.004))
        out.append(box("scr_paper_%d" % i, (w - 0.10, H - 0.32, 0.018),
                       place(0.0, H / 2 + 0.02, 0.0), "paper",
                       rot=(0, yaw, 0), bevel=0.0))
    return out


# ------------------------------------------------------------------ 灵田
def build_bamboo():
    """竹丛：5 根竹竿（最高 3.2）+ 22 片竹叶面片。"""
    out = []
    culms = (
        (0.00, 0.00, 3.20, 0.030),
        (0.20, 0.13, 2.60, 0.026),
        (-0.17, 0.15, 2.15, 0.024),
        (0.13, -0.19, 1.75, 0.022),
        (-0.15, -0.14, 1.35, 0.020),
    )
    for i, (x, z, h, r) in enumerate(culms):
        prof = [
            (r * 0.92, 0.00),
            (r * 1.00, h * 0.26),
            (r * 1.10, h * 0.30),
            (r * 0.94, h * 0.56),
            (r * 1.06, h * 0.60),
            (r * 0.88, h * 0.86),
            (r * 0.72, h),
        ]
        out.append(lathe("bm_culm_%d" % i, prof, (x, 0.0, z), "wood_light", segments=6))
    for ci, (x, z, h, _r) in enumerate(culms):
        for j in range(4 + ci % 2):
            a = ci * 1.7 + j * 1.05
            rad = 0.10 + 0.05 * ((j + ci) % 3)
            base = (x + math.cos(a) * rad, h - 0.18 - 0.22 * j, z + math.sin(a) * rad)
            out.append(leaf("bm_leaf_%d_%d" % (ci, j), base, a + 0.9,
                            math.radians(-8 + 12 * (j % 3)),
                            0.24 + 0.03 * (j % 2), 0.055))
    return out


def build_rock():
    """景观石：0.9×0.7×0.8 低模多面体（二十面体细分 3 后按方向噪声位移）。"""
    reseed(7701)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0, location=(0.0, 0.0, 0.0))
    ob = bpy.context.object
    for v in ob.data.vertices:
        n = v.co.normalized()
        k = (1.0
             + 0.16 * math.sin(3.1 * n.x + 0.7)
             + 0.12 * math.sin(2.7 * n.z - 1.1)
             + 0.09 * math.sin(3.6 * n.y + 2.3)
             + 0.05 * (rnd() - 0.5))
        v.co *= k
        if v.co.z < 0.0:
            v.co.z *= 0.55          # 下半压扁，落地稳
    xs = [v.co.x for v in ob.data.vertices]
    ys = [v.co.y for v in ob.data.vertices]
    zs = [v.co.z for v in ob.data.vertices]
    ob.scale = (0.90 / (max(xs) - min(xs)),   # three X
                0.80 / (max(ys) - min(ys)),   # three 进深（Blender Y）
                0.70 / (max(zs) - min(zs)))   # three 高度（Blender Z）
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return [_finish(ob, "rk_body", "stone", 0.0)]

