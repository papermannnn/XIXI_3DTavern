"""修仙酒馆 3D · 建筑门面（town_facade）资产套件

阶段 C2：酒馆小镇地块门面四态 + 地块标桩，共 5 件。

统一规格（对齐 doc/04-资产与坐标规范.md 第 1/5/7 节）：
  * 门面占地 6.0(x) × 5.0(z)，四态严格一致，只有总高不同：
      locked 1.35 / building 4.20 / built 4.60 / upgrading 4.80
  * 原点在底面中心（落地脚点），正面朝 three.js -Z；前端 position.copy() 即贴地。
  * 占地由「地块石基」这块 6.0×5.0 的板压死，其余构件全部内收，保证四态 x/z 包围盒恒等。
  * 全部 flat shading、纯色 Principled BSDF；材质 key 只用 lib_build.PALETTE 既有项。
  * 每件 400~2000 三角面：大面块倒角（44 面/块），小构件 bevel=0（12 面/块）。

坐标走 three.js 约定（x 右、y 上、z 朝后），由 lib.P() 换算进 Blender。
"""

import math

import bmesh
import bpy

from lib_build import P, _finish, beam_between, box, cyl, prism, reseed

# ---------------------------------------------------------------- 规格

PLOT_X = 6.0                     # 门面占地宽（three x）
PLOT_Z = 5.0                     # 门面进深（three z）
HX = PLOT_X / 2.0
HZ = PLOT_Z / 2.0

H_LOCKED = 1.35
H_BUILDING = 4.20
H_BUILT = 4.60
H_UPGRADING = 4.80

# 主体（built / upgrading 共用）
BODY_HX = 2.60                   # 主体半宽 → 5.20
WALL_FZ = -1.15                  # 前墙外表面 z
WALL_BZ = 2.20                   # 后墙外表面 z
WALL_TOP = 3.06                  # 墙顶 / 檐枋上皮
PAD_TOP = 0.28                   # 主台石基顶面
DOOR_HW = 0.78                   # 门洞半宽（双扇各 0.78）
DOOR_TOP = 2.33                  # 门洞上沿

RIDGE_Z = (WALL_FZ + WALL_BZ) / 2.0
RIDGE_Y = H_BUILT                # 屋脊上皮 = 总高
ROOF_SLOPE = 0.80                # 坡屋顶坡度（tan）
ROOF_T = 0.16                    # 板厚（垂直于屋面）
ROOF_HX = 2.95                   # 屋面半宽 → 5.90（出挑 0.20）
EAVE_FZ = -1.55                  # 前檐口
EAVE_BZ = 2.42                   # 后檐口
EAVE_FY = RIDGE_Y - ROOF_SLOPE * (RIDGE_Z - EAVE_FZ)
EAVE_BY = RIDGE_Y - ROOF_SLOPE * (EAVE_BZ - RIDGE_Z)
ROOF_DROP = ROOF_T / math.cos(math.atan(ROOF_SLOPE))   # 板厚换算成竖向落差
RIDGE_UNDER = RIDGE_Y - ROOF_DROP


# ---------------------------------------------------------------- 通用

def _new_mesh(name, bm, material, bevel=0.0):
    """bmesh -> 物体，走 lib_build 的收尾（材质槽 + flat shading + 可选倒角）。"""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return _finish(ob, name, material, bevel)


def wedge(name, poly_zy, x0, x1, material, bevel=0.0):
    """沿 three X 轴拉伸的棱柱：poly_zy 是 (z, y) 平面上的闭合多边形。"""
    bm = bmesh.new()
    a = [bm.verts.new(P(x0, y, z)) for z, y in poly_zy]
    b = [bm.verts.new(P(x1, y, z)) for z, y in poly_zy]
    bm.faces.new(a)
    bm.faces.new(b)
    n = len(poly_zy)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
    return _new_mesh(name, bm, material, bevel)


def slope_slab(name, width_x, z0, y0, z1, y1, thickness, material, bevel=0.0):
    """斜板：顶面过 (z0,y0)-(z1,y1) 这条线，厚度沿板法向。"""
    if z1 < z0:                      # 统一成 dz>0，否则法向偏置会翻到板上面去
        z0, z1 = z1, z0
        y0, y1 = y1, y0
    dz = z1 - z0
    dy = y1 - y0
    length = math.hypot(dz, dy)
    rx = math.atan2(-dy, dz)
    ny, nz = math.cos(rx), math.sin(rx)
    cy = (y0 + y1) / 2.0 - thickness / 2.0 * ny
    cz = (z0 + z1) / 2.0 - thickness / 2.0 * nz
    return box(name, (width_x, thickness, length), (0.0, cy, cz), material,
               rot=(rx, 0.0, 0.0), bevel=bevel)


def tilted_box(name, size, base, tilt, local, material, bevel=0.0):
    """倾斜牌面坐标系里的盒子：base 是牌心，tilt 绕 three X，local 是牌面局部偏移。"""
    c, s = math.cos(tilt), math.sin(tilt)
    loc = (base[0] + local[0],
           base[1] + local[1] * c - local[2] * s,
           base[2] + local[1] * s + local[2] * c)
    return box(name, size, loc, material, rot=(tilt, 0.0, 0.0), bevel=bevel)


def plot_pad(prefix, front_h=0.14, main_h=0.28, front_z=0.90):
    """地块石基：前庭低台 + 主台，合起来严格铺满 6.0 × 5.0（占地基准）。"""
    out = []
    out.append(box(prefix + "_pad_front", (PLOT_X, front_h, front_z),
                   (0, front_h / 2.0, -HZ + front_z / 2.0), "stone_dark", bevel=0.0))
    out.append(box(prefix + "_pad_main", (PLOT_X, main_h, PLOT_Z - front_z),
                   (0, main_h / 2.0, -HZ + front_z + (PLOT_Z - front_z) / 2.0), "stone", bevel=0.0))
    out.append(box(prefix + "_pad_nose", (PLOT_X, main_h - front_h + 0.02, 0.13),
                   (0, (main_h + front_h) / 2.0 + 0.01, -HZ + front_z - 0.02),
                   "stone_dark", bevel=0.0))
    return out


# ---------------------------------------------------------------- 未建

def build_locked():
    """未建：石砌地基 0.3 高 + 四角木桩 + 一块木牌，总高 1.35。"""
    reseed(4101)
    out = []
    # 石砌地基：铺满 6.0×5.0（占地基准）+ 内收压顶
    out.append(box("lk_pad_0", (PLOT_X, 0.16, PLOT_Z), (0, 0.08, 0), "stone_dark", bevel=0.0))
    out.append(box("lk_pad_1", (PLOT_X - 0.18, 0.14, PLOT_Z - 0.18), (0, 0.23, 0), "stone", bevel=0.008))
    top = 0.30
    stake_h = H_LOCKED - top         # 桩高，桩顶 = 总高 1.35
    post_z = HZ - 0.24
    post_x = HX - 0.24
    # 四角木桩
    for sx in (-1, 1):
        for sz in (-1, 1):
            out.append(box("lk_post_%d_%d" % (sx, sz), (0.15, stake_h, 0.15),
                           (sx * post_x, top + stake_h / 2.0, sz * post_z), "wood", bevel=0.008))
    # 前后横杆，把四根桩连成界桩
    for sz in (-1, 1):
        out.append(box("lk_rail_%d" % sz, (PLOT_X - 0.40, 0.08, 0.08),
                       (0, top + 0.92, sz * post_z), "dark", bevel=0.0))
    # 木牌：吊在前横杆下（牌面朝 -Z）
    sign_y = 0.86
    sign_z = -2.36
    out.append(box("lk_sign", (1.60, 0.52, 0.06), (0, sign_y, sign_z), "wood", bevel=0.006))
    for i, dy in enumerate((0.31, -0.31)):
        out.append(box("lk_sign_bar_%d" % i, (1.70, 0.07, 0.09), (0, sign_y + dy, sign_z), "dark", bevel=0.0))
    for i, dx in enumerate((-0.80, 0.80)):
        out.append(box("lk_sign_side_%d" % i, (0.07, 0.52, 0.09), (dx, sign_y, sign_z), "dark", bevel=0.0))
    for i, dx in enumerate((-0.42, 0.0, 0.42)):
        out.append(box("lk_sign_glyph_%d" % i, (0.26, 0.26, 0.02), (dx, sign_y, sign_z - 0.045),
                       "gold", bevel=0.004))
    for i, dx in enumerate((-0.55, 0.55)):
        out.append(box("lk_sign_rope_%d" % i, (0.03, 0.24, 0.03), (dx, 1.09, sign_z + 0.02),
                       "straw", bevel=0.0))
    return out


# ---------------------------------------------------------------- 建造中

def build_building():
    """建造中：脚手架 + 半截夯土墙（约 2.2 高）+ 斜撑，总高 4.20。"""
    reseed(4202)
    out = []
    out.append(box("bd_pad", (PLOT_X, 0.16, PLOT_Z), (0, 0.08, 0), "stone_dark", bevel=0.0))
    # 夯土墙石脚
    out.append(box("bd_footing", (4.90, 0.14, 0.56), (0, 0.23, 1.12), "stone", bevel=0.006))
    # 夯土墙：分层夯筑，顶层留槎（未夯完）
    out.append(box("bd_wall_0", (4.80, 0.80, 0.46), (0, 0.70, 1.12), "terracotta", bevel=0.008))
    out.append(box("bd_wall_1", (4.70, 0.70, 0.46), (0, 1.45, 1.12), "terracotta", bevel=0.008))
    out.append(box("bd_wall_2", (3.10, 0.40, 0.46), (-0.80, 2.00, 1.12), "terracotta", bevel=0.008))
    # 夯土分层线
    for i, y in enumerate((1.10, 1.80)):
        out.append(box("bd_layer_%d" % i, (4.74, 0.045, 0.03), (0, y, 0.875), "straw", bevel=0.0))
    # 斜撑：把半截墙顶住
    for sx in (-1, 1):
        out.append(beam_between("bd_brace_%d" % sx, (sx * 1.60, 0.16, -0.55),
                                (sx * 1.60, 1.95, 0.88), 0.10, "wood", 0.006))
    # 脚手架：四根立杆 + 两道横杆 + 剪刀撑 + 顶部脚手板（板面 4.20 = 总高）
    post_z = -1.75
    for i, x in enumerate((-2.60, -0.90, 0.90, 2.60)):
        out.append(box("bd_pole_%d" % i, (0.11, H_BUILDING - 0.16, 0.11),
                       (x, 0.16 + (H_BUILDING - 0.16) / 2.0, post_z), "wood", bevel=0.0))
    for i, y in enumerate((2.20, 3.90)):
        out.append(box("bd_ledger_%d" % i, (5.42, 0.09, 0.09), (0, y, post_z), "wood", bevel=0.0))
    out.append(beam_between("bd_cross_0", (-2.60, 0.45, post_z), (0.90, 3.80, post_z), 0.08, "wood", 0.0))
    out.append(beam_between("bd_cross_1", (2.60, 0.45, post_z), (-0.90, 3.80, post_z), 0.08, "wood", 0.0))
    for i, z in enumerate((-1.95, -1.75, -1.55)):
        out.append(box("bd_deck_%d" % i, (5.42, 0.14, 0.19), (0, H_BUILDING - 0.07, z), "wood", bevel=0.0))
    # 脚手架拉结到夯土墙
    for sx in (-1, 1):
        out.append(beam_between("bd_tie_%d" % sx, (sx * 2.60, 2.20, post_z),
                                (sx * 2.35, 2.20, 0.86), 0.07, "wood", 0.0))
    # 场内材料：木料堆 + 石料堆
    for i in range(3):
        out.append(box("bd_timber_%d" % i, (2.20, 0.12, 0.16), (-0.20, 0.22 + 0.13 * i, -1.15),
                       "wood", bevel=0.0))
    for i, (x, z) in enumerate(((-2.20, -0.30), (-1.85, -0.12), (-2.05, -0.02))):
        out.append(box("bd_stone_%d" % i, (0.36, 0.14, 0.24), (x, 0.23, z), "stone", bevel=0.0))
    return out


# ---------------------------------------------------------------- 已建成（主体）

def _facade_shell(prefix):
    """已建成门面主体：石基 + 木骨墙 + 坡屋顶 + 双扇门 + 两扇格子窗 + 檐下灯笼。"""
    out = []
    out += plot_pad(prefix)
    # --- 木骨墙：左右墙板 + 门楣板（门洞真开，内衬深色背板）
    out.append(box(prefix + "_wall_l", (BODY_HX - DOOR_HW, WALL_TOP - PAD_TOP, 0.34),
                   (-(BODY_HX + DOOR_HW) / 2.0, (WALL_TOP + PAD_TOP) / 2.0, -0.98),
                   "plaster", bevel=0.006))
    out.append(box(prefix + "_wall_r", (BODY_HX - DOOR_HW, WALL_TOP - PAD_TOP, 0.34),
                   ((BODY_HX + DOOR_HW) / 2.0, (WALL_TOP + PAD_TOP) / 2.0, -0.98),
                   "plaster", bevel=0.006))
    out.append(box(prefix + "_wall_lintel", (DOOR_HW * 2.0, WALL_TOP - DOOR_TOP, 0.34),
                   (0, (WALL_TOP + DOOR_TOP) / 2.0, -0.98), "plaster", bevel=0.006))
    out.append(box(prefix + "_backing", (BODY_HX * 2.0, WALL_TOP - PAD_TOP, 0.08),
                   (0, (WALL_TOP + PAD_TOP) / 2.0, -0.72), "dark", bevel=0.0))
    out.append(box(prefix + "_attic", (BODY_HX * 2.0, 0.06, WALL_BZ - WALL_FZ),
                   (0, WALL_TOP - 0.03, RIDGE_Z), "dark", bevel=0.0))
    # --- 侧墙 / 后墙（封体量，背街也能看）
    for sx in (-1, 1):
        out.append(box(prefix + "_wall_side_%d" % sx, (0.30, WALL_TOP - PAD_TOP, WALL_BZ - WALL_FZ),
                       (sx * BODY_HX, (WALL_TOP + PAD_TOP) / 2.0, RIDGE_Z), "plaster", bevel=0.006))
    out.append(box(prefix + "_wall_back", (BODY_HX * 2.0 + 0.30, WALL_TOP - PAD_TOP, 0.30),
                   (0, (WALL_TOP + PAD_TOP) / 2.0, WALL_BZ - 0.15), "plaster", bevel=0.006))
    # --- 木骨：角柱 / 门柱 / 三道枋
    for sx in (-1, 1):
        out.append(box(prefix + "_post_c%d" % sx, (0.24, WALL_TOP - PAD_TOP, 0.40),
                       (sx * BODY_HX, (WALL_TOP + PAD_TOP) / 2.0, -0.97), "wood", bevel=0.006))
        out.append(box(prefix + "_post_d%d" % sx, (0.20, WALL_TOP - PAD_TOP, 0.38),
                       (sx * 0.90, (WALL_TOP + PAD_TOP) / 2.0, -0.96), "wood", bevel=0.006))
    out.append(box(prefix + "_rail_base", (5.44, 0.16, 0.10), (0, 0.36, -1.20), "dark", bevel=0.0))
    out.append(box(prefix + "_rail_mid", (5.44, 0.12, 0.09), (0, 2.42, -1.19), "dark", bevel=0.0))
    out.append(box(prefix + "_plate_top", (5.44, 0.20, 0.26), (0, WALL_TOP - 0.10, -1.02),
                   "wood", bevel=0.0))
    # --- 双扇门
    door_h = DOOR_TOP - PAD_TOP
    for sx in (-1, 1):
        out.append(box(prefix + "_door_jamb_%d" % sx, (0.14, door_h, 0.18),
                       (sx * DOOR_HW, PAD_TOP + door_h / 2.0, -1.18), "dark", bevel=0.0))
    out.append(box(prefix + "_door_lintel", (DOOR_HW * 2.0 + 0.16, 0.16, 0.20),
                   (0, DOOR_TOP + 0.08, -1.18), "dark", bevel=0.0))
    for sx in (-1, 1):
        cx = sx * (DOOR_HW / 2.0)
        out.append(box(prefix + "_door_leaf_%d" % sx, (DOOR_HW - 0.06, door_h - 0.09, 0.07),
                       (cx, PAD_TOP + (door_h - 0.09) / 2.0, -1.215), "wood", bevel=0.006))
        for i in (-1, 1):
            out.append(box(prefix + "_door_batten_%d_%d" % (sx, i), (0.05, door_h - 0.28, 0.03),
                           (cx + i * 0.20, PAD_TOP + (door_h - 0.09) / 2.0, -1.255),
                           "dark", bevel=0.0))
        out.append(cyl(prefix + "_door_plate_%d" % sx, 0.10, 0.10, 0.02,
                       (sx * 0.16, 1.35, -1.27), "bronze", segments=6, rot=(math.pi / 2, 0, 0)))
        out.append(cyl(prefix + "_door_ring_%d" % sx, 0.075, 0.065, 0.02,
                       (sx * 0.16, 1.25, -1.285), "bronze", segments=6, rot=(math.pi / 2, 0, 0)))
    out.append(box(prefix + "_threshold", (DOOR_HW * 2.0 + 0.20, 0.07, 0.42),
                   (0, PAD_TOP + 0.035, -1.26), "stone_dark", bevel=0.0))
    # --- 两扇格子窗
    for sx in (-1, 1):
        wx = sx * 1.72
        out.append(box(prefix + "_win_v%d_a" % sx, (0.10, 1.05, 0.14), (wx - 0.55, 1.675, -1.16),
                       "dark", bevel=0.0))
        out.append(box(prefix + "_win_v%d_b" % sx, (0.10, 1.05, 0.14), (wx + 0.55, 1.675, -1.16),
                       "dark", bevel=0.0))
        out.append(box(prefix + "_win_h%d_a" % sx, (1.20, 0.10, 0.14), (wx, 2.20, -1.16),
                       "dark", bevel=0.0))
        out.append(box(prefix + "_win_h%d_b" % sx, (1.20, 0.10, 0.14), (wx, 1.15, -1.16),
                       "dark", bevel=0.0))
        out.append(box(prefix + "_win_pane%d" % sx, (1.04, 0.99, 0.03), (wx, 1.675, -1.20),
                       "paper", bevel=0.0))
        for i, dx in enumerate((-0.26, 0.0, 0.26)):
            out.append(box(prefix + "_win_lat_v%d_%d" % (sx, i), (0.035, 0.99, 0.04),
                           (wx + dx, 1.675, -1.225), "wood", bevel=0.0))
        for i, dy in enumerate((-0.245, 0.245)):
            out.append(box(prefix + "_win_lat_h%d_%d" % (sx, i), (1.04, 0.035, 0.04),
                           (wx, 1.675 + dy, -1.225), "wood", bevel=0.0))
        out.append(box(prefix + "_win_sill%d" % sx, (1.34, 0.08, 0.22), (wx, 1.11, -1.20),
                       "wood", bevel=0.0))
    # --- 坡屋顶：两坡板 + 正脊 + 两侧山墙 + 檐口椽头
    out.append(slope_slab(prefix + "_roof_f", ROOF_HX * 2.0, RIDGE_Z, RIDGE_Y,
                          EAVE_FZ, EAVE_FY, ROOF_T, "stone_dark", 0.008))
    out.append(slope_slab(prefix + "_roof_b", ROOF_HX * 2.0, RIDGE_Z, RIDGE_Y,
                          EAVE_BZ, EAVE_BY, ROOF_T, "stone_dark", 0.008))
    out.append(box(prefix + "_ridge", (ROOF_HX * 2.0 + 0.04, 0.16, 0.30),
                   (0, RIDGE_Y - 0.08, RIDGE_Z), "dark", bevel=0.0))
    gable = [(WALL_FZ, WALL_TOP - 0.06), (RIDGE_Z, RIDGE_UNDER), (WALL_BZ, WALL_TOP - 0.06)]
    for sx in (-1, 1):
        out.append(wedge(prefix + "_gable_%d" % sx, gable,
                         sx * (BODY_HX + 0.12), sx * (BODY_HX + 0.18), "plaster"))
    rx = math.atan2(-(EAVE_FY - RIDGE_Y), EAVE_FZ - RIDGE_Z)
    for i, x in enumerate((-2.40, -1.60, -0.80, 0.80, 1.60, 2.40)):
        out.append(box(prefix + "_rafter_%d" % i, (0.08, 0.08, 0.34),
                       (x, EAVE_FY + 0.72 * ROOF_SLOPE - 0.06, EAVE_FZ + 0.12),
                       "wood", rot=(rx, 0.0, 0.0), bevel=0.0))
    # --- 檐下小灯笼
    out.append(beam_between(prefix + "_lan_arm", (0, 2.78, -1.15), (0, 2.78, -1.46),
                            0.06, "dark", 0.0))
    out.append(cyl(prefix + "_lan_cord", 0.008, 0.008, 0.14, (0, 2.71, -1.43), "iron", segments=5))
    out.append(prism(prefix + "_lan_cap_t", 0.13, 0.05, (0, 2.615, -1.43), "bronze", segments=6))
    out.append(prism(prefix + "_lan_body", 0.115, 0.30, (0, 2.44, -1.43), "paper", segments=6))
    out.append(prism(prefix + "_lan_cap_b", 0.10, 0.04, (0, 2.27, -1.43), "bronze", segments=6))
    out.append(cyl(prefix + "_lan_tassel", 0.018, 0.012, 0.12, (0, 2.19, -1.43), "cloth", segments=6))
    return out


def build_built():
    """已建成：完整单层门面（石基/木骨墙/坡屋顶/双扇门/两窗/檐下灯笼），总高 4.60。"""
    reseed(4303)
    return _facade_shell("bl")


# ---------------------------------------------------------------- 升级中

def build_upgrading():
    """升级中：built 同体量 + 围挡布 + 外围脚手架 + 屋顶临时苫布，总高 4.80。"""
    reseed(4404)
    out = _facade_shell("ug")
    # --- 屋顶临时苫布：罩住整个屋面，脊上顶到 4.70（总高由脚手架 4.80 定）
    tarp = [(-1.68, 3.00), (RIDGE_Z, RIDGE_UNDER + 0.30), (2.46, 3.12),
            (2.46, 3.07), (-1.68, 2.95)]
    out.append(wedge("ug_tarp", tarp, -ROOF_HX, ROOF_HX, "cloth"))
    for sx in (-1, 1):
        out.append(beam_between("ug_tarp_tie_%d" % sx, (sx * 2.85, 3.02, -1.66),
                                (sx * 2.85, 2.45, -2.20), 0.03, "straw", 0.0))
    for i, x in enumerate((-1.35, 1.35)):
        out.append(box("ug_tarp_flap_%d" % i, (0.90, 0.34, 0.04), (x, 2.80, -1.70),
                       "cloth_deep", bevel=0.0))
    # --- 围挡布：三面合围，正面只挡门洞两侧，留出看门面的口子
    out.append(box("ug_fence_l", (0.05, 2.40, 4.80), (-2.95, 1.20, 0), "cloth", bevel=0.0))
    out.append(box("ug_fence_r", (0.05, 2.40, 4.80), (2.95, 1.20, 0), "cloth_deep", bevel=0.0))
    out.append(box("ug_fence_b", (5.90, 2.40, 0.05), (0, 1.20, 2.44), "cloth", bevel=0.0))
    for sx in (-1, 1):
        out.append(box("ug_fence_f%d" % sx, (0.66, 2.40, 0.05), (sx * 2.62, 1.20, -2.44),
                       "cloth_deep", bevel=0.0))
    # 围挡压条 + 立柱
    for sx in (-1, 1):
        out.append(box("ug_fence_bar_s%d" % sx, (0.08, 0.10, 4.80), (sx * 2.90, 2.32, 0),
                       "wood", bevel=0.0))
        out.append(box("ug_fence_bar_f%d" % sx, (0.70, 0.10, 0.08), (sx * 2.62, 2.32, -2.40),
                       "wood", bevel=0.0))
        for sz in (-1, 1):
            out.append(box("ug_fence_post_%d_%d" % (sx, sz), (0.08, 2.40, 0.08),
                           (sx * 2.95, 1.20, sz * 2.44), "dark", bevel=0.0))
        out.append(box("ug_fence_post_f%d" % sx, (0.08, 2.40, 0.08), (sx * 2.30, 1.20, -2.44),
                       "dark", bevel=0.0))
    out.append(box("ug_fence_bar_b", (5.94, 0.10, 0.08), (0, 2.32, 2.40), "wood", bevel=0.0))
    # --- 外围脚手架：前四杆 + 两侧各一杆，板面 4.80 = 总高
    for i, x in enumerate((-2.85, -0.95, 0.95, 2.85)):
        out.append(box("ug_pole_f%d" % i, (0.11, H_UPGRADING, 0.11), (x, H_UPGRADING / 2.0, -2.20),
                       "wood", bevel=0.0))
    for i, y in enumerate((2.50, 4.40)):
        out.append(box("ug_ledger_f%d" % i, (5.81, 0.09, 0.09), (0, y, -2.20), "wood", bevel=0.0))
    for i, z in enumerate((-2.30, -2.20, -2.10)):
        out.append(box("ug_deck_%d" % i, (5.81, 0.14, 0.19), (0, H_UPGRADING - 0.07, z),
                       "wood", bevel=0.0))
    out.append(beam_between("ug_cross_0", (-2.85, 0.30, -2.20), (0.95, 4.30, -2.20), 0.07, "wood", 0.0))
    out.append(beam_between("ug_cross_1", (2.85, 0.30, -2.20), (-0.95, 4.30, -2.20), 0.07, "wood", 0.0))
    for sx in (-1, 1):
        out.append(box("ug_pole_s%d" % sx, (0.11, H_UPGRADING, 0.11),
                       (sx * 2.85, H_UPGRADING / 2.0, 1.20), "wood", bevel=0.0))
        out.append(box("ug_ledger_s%d" % sx, (0.09, 0.09, 4.80), (sx * 2.85, 2.50, 0),
                       "wood", bevel=0.0))
    return out


# ---------------------------------------------------------------- 地块标桩

def build_plot_stake():
    """地块标桩：一根木桩 + 斜挂木牌，0.5(x) × 1.2(高) × 0.5(z)。"""
    out = []
    out.append(box("ps_base", (0.50, 0.06, 0.50), (0, 0.03, 0), "stone_dark", bevel=0.0))
    out.append(box("ps_base_cap", (0.40, 0.06, 0.40), (0, 0.09, 0), "stone", bevel=0.006))
    out.append(box("ps_post", (0.13, 1.08, 0.13), (0, 0.66, 0), "wood", bevel=0.006))
    out.append(prism("ps_post_cap", 0.085, 0.06, (0, 1.17, 0), "dark", segments=4))
    # 斜挂木牌：绕 X 倾斜 0.62，顶边搭在横销上
    out.append(cyl("ps_peg", 0.022, 0.022, 0.24, (0, 1.02, -0.06), "dark", segments=6,
                   rot=(math.pi / 2, 0, 0)))
    tilt = 0.62
    base = (0.0, 0.86, -0.06)
    out.append(tilted_box("ps_board", (0.46, 0.40, 0.035), base, tilt, (0, 0, 0), "wood", 0.006))
    for i, (sz, loc) in enumerate((((0.50, 0.055, 0.06), (0, 0.205, 0.018)),
                                   ((0.50, 0.055, 0.06), (0, -0.205, 0.018)),
                                   ((0.055, 0.40, 0.06), (-0.205, 0, 0.018)),
                                   ((0.055, 0.40, 0.06), (0.205, 0, 0.018)))):
        out.append(tilted_box("ps_board_bar_%d" % i, sz, base, tilt, loc, "dark", 0.006))
    for i, (dx, dy) in enumerate(((-0.09, 0.06), (0.09, -0.06))):
        out.append(tilted_box("ps_board_glyph_%d" % i, (0.11, 0.11, 0.02), base, tilt,
                              (dx, dy, 0.048), "gold", 0.004))
    # 桩脚压石 + 系绳桩箍，避免桩脚悬空
    for i, (sx, sz) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
        out.append(box("ps_chip_%d" % i, (0.13, 0.08, 0.13),
                       (sx * 0.17, 0.12, sz * 0.17), "stone", bevel=0.0))
    out.append(box("ps_band", (0.16, 0.05, 0.16), (0, 0.30, 0), "straw", bevel=0.0))
    return out

