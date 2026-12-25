"""修仙酒馆 · 大堂（tavern_hall）资产套件。

全部尺寸对齐 doc/04-资产与坐标规范.md：
  大堂内部 25.6(x) × 17.8(z)，层高 7.4；吧台深 0.6 高 1.1；吧凳坐高 0.70；
  双人桌 1.2×0.8 高 0.75；圆桌 Ø1.2；单椅坐高 0.46 靠背 0.95；灯笼 Ø0.26×0.52 挂高 4.5。

坐标：three.js 约定（y 向上，模型正面朝 -Z），通过 lib.P() 换算进 Blender。
"""

import math

from lib_build import (
    P, beam_between, box, cyl, join, lathe, lattice, mat, prism, rnd, reseed, sphere,
)

# 大堂内部尺寸
HALL_X = 25.6
HALL_Z = 17.8
HALL_H = 7.4
HALL_CZ = 1.5          # 内部 z 中心：(-7.4 + 10.4) / 2
WALL_T = 0.24

MATS = ["M_wood", "M_dark", "M_stone", "M_plaster", "M_lacquer", "M_bronze"]


# ------------------------------------------------------------------ 工具
def bottle(name, loc, height=0.3, radius=0.05, body="jade", cork="iron", seg=8):
    """酒瓶：旋转体 + 软木塞。"""
    r = radius
    h = height
    prof = [
        (r * 0.82, 0.0),
        (r, h * 0.10),
        (r, h * 0.58),
        (r * 0.62, h * 0.76),
        (r * 0.40, h * 0.86),
        (r * 0.38, h),
    ]
    parts = [lathe(name, prof, loc, body, segments=seg)]
    parts.append(cyl(name + "_cork", r * 0.34, r * 0.30, h * 0.12,
                     (loc[0], loc[1] + h + h * 0.05, loc[2]), cork, segments=6))
    return parts


def bottle_row(prefix, xs, y, z, palette, hmin=0.24, hmax=0.34):
    out = []
    for i, x in enumerate(xs):
        h = hmin + (hmax - hmin) * ((i * 37 % 11) / 10.0)
        out += bottle("%s_b%d" % (prefix, i), (x, y, z), height=h,
                      radius=0.042 + 0.012 * ((i * 13 % 7) / 6.0),
                      body=palette[i % len(palette)])
    return out


# ------------------------------------------------------------------ 建筑壳
def build_floor():
    """地板：底板 + 错缝木条 + 门口石阶带。"""
    reseed(101)
    out = []
    out.append(box("floor_base", (27.6, 0.10, 19.8), (0, -0.06, HALL_CZ), "stone_dark", bevel=0.0))
    width = 27.4
    z0, z1 = -8.3, 11.3
    z = z0
    row = 0
    while z < z1:
        bw = 0.30
        x = -width / 2
        while x < width / 2:
            seg = 2.4 + rnd() * 3.2
            seg = min(seg, width / 2 - x)
            cx = x + seg / 2
            tone = "wood" if (row + int(x)) % 3 else "wood_light"
            out.append(box("floor_%d_%d" % (row, int(x * 10)), (seg - 0.012, 0.055, bw - 0.012),
                           (cx, 0.0275, z + bw / 2), tone, bevel=0.0))
            x += seg
        z += bw
        row += 1
    # 门槛石带
    out.append(box("floor_threshold", (3.6, 0.06, 0.7), (0, 0.06, 10.0), "stone", bevel=0.01))
    return out


def build_wall(length, bays, origin_x=0.0):
    """一段木骨泥墙：石裙 + 木柱 + 灰泥板 + 顶枋。面向 +Z。"""
    out = []
    h = HALL_H
    out.append(box("wall_back", (length, h, WALL_T), (origin_x, h / 2, -WALL_T / 2), "dark", bevel=0.0))
    out.append(box("wall_plinth", (length, 0.55, 0.07), (origin_x, 0.275, 0.02), "stone", bevel=0.008))
    out.append(box("wall_rail_low", (length, 0.08, 0.11), (origin_x, 0.95, 0.03), "wood", bevel=0.006))
    out.append(box("wall_rail_mid", (length, 0.10, 0.09), (origin_x, 3.62, 0.025), "dark", bevel=0.005))
    out.append(box("wall_plate", (length, 0.45, 0.16), (origin_x, h - 0.24, 0.03), "wood", bevel=0.01))
    step = length / bays
    bayw = step - 0.32
    for i in range(bays):
        cx = origin_x - length / 2 + step * (i + 0.5)
        out.append(box("wall_panel_lo_%d" % i, (bayw, 2.55, 0.05), (cx, 2.25, 0.008), "plaster", bevel=0.004))
        out.append(box("wall_panel_hi_%d" % i, (bayw, 3.30, 0.05), (cx, 5.38, 0.008), "plaster", bevel=0.004))
    for i in range(bays + 1):
        px = origin_x - length / 2 + step * i
        out.append(box("wall_post_%d" % i, (0.32, h, 0.17), (px, h / 2, 0.035), "wood", bevel=0.008))
        # 柱头斗形托
        out.append(box("wall_cap_%d" % i, (0.44, 0.16, 0.22), (px, h - 0.55, 0.04), "dark", bevel=0.006))
    return out


def build_wall_back():
    return build_wall(HALL_X + 1.6, 6)


def build_wall_side():
    return build_wall(HALL_Z + 1.6, 5)


def build_wall_front():
    """前墙：中间 3.4 宽门洞，两侧墙段 + 门楣上方的填充。"""
    out = []
    seg = (HALL_X + 1.6 - 3.4) / 2
    left = build_wall(seg, 3, origin_x=-(3.4 / 2 + seg / 2))
    right = build_wall(seg, 3, origin_x=(3.4 / 2 + seg / 2))
    out += left + right
    out.append(box("front_lintel", (3.6, HALL_H - 4.05, WALL_T), (0, 4.05 + (HALL_H - 4.05) / 2, -WALL_T / 2), "dark", bevel=0.0))
    out.append(box("front_lintel_beam", (3.9, 0.34, 0.2), (0, 4.0, 0.05), "wood", bevel=0.01))
    out.append(box("front_plaque", (2.2, 0.52, 0.09), (0, 5.05, 0.02), "lacquer", bevel=0.01))
    for i, gx in enumerate([-0.78, -0.26, 0.26, 0.78]):
        out.append(box("front_glyph_%d" % i, (0.34, 0.34, 0.03), (gx, 5.05, 0.075), "gold", bevel=0.006))
    return out


def build_ceiling():
    out = []
    out.append(box("ceil_slab", (27.6, 0.16, 19.8), (0, HALL_H - 0.12, HALL_CZ), "dark", bevel=0.0))
    n = 16
    for i in range(n):
        x = -12.6 + i * (25.2 / (n - 1))
        out.append(box("ceil_rafter_%d" % i, (0.16, 0.26, 19.4), (x, HALL_H - 0.32, HALL_CZ), "wood", bevel=0.006))
    for i, z in enumerate([-5.2, 1.5, 8.2]):
        out.append(box("ceil_purlin_%d" % i, (27.0, 0.2, 0.22), (0, HALL_H - 0.52, z), "wood", bevel=0.006))
    return out


def build_beam():
    """横梁：梁身 + 两端雀替。几何在 5.8~6.3 高，原点留在地面。"""
    out = []
    L = 25.2
    out.append(box("beam_body", (L, 0.46, 0.42), (0, 6.05, 0), "wood", bevel=0.012))
    out.append(box("beam_band", (L, 0.10, 0.46), (0, 5.80, 0), "dark", bevel=0.008))
    for s in (-1, 1):
        bx = s * (L / 2 - 0.55)
        out.append(box("beam_corbel_a_%d" % s, (0.72, 0.22, 0.40), (bx, 5.62, 0), "wood", bevel=0.008))
        out.append(box("beam_corbel_b_%d" % s, (0.52, 0.20, 0.34), (bx - s * 0.28, 5.40, 0), "dark", bevel=0.008))
    return out


def build_door():
    """双扇木门：门框、门板、门钉、铜环、门槛。面向 -Z。"""
    out = []
    w = 3.4
    h = 3.95
    out.append(box("door_frame_l", (0.24, h, 0.3), (-w / 2, h / 2, 0), "dark", bevel=0.01))
    out.append(box("door_frame_r", (0.24, h, 0.3), (w / 2, h / 2, 0), "dark", bevel=0.01))
    out.append(box("door_lintel", (w + 0.3, 0.3, 0.34), (0, h - 0.05, 0), "dark", bevel=0.01))
    out.append(box("door_threshold", (w, 0.12, 0.46), (0, 0.06, 0), "stone", bevel=0.01))
    for s in (-1, 1):
        cx = s * w / 4
        out.append(box("door_leaf_%d" % s, (w / 2 - 0.08, h - 0.5, 0.09), (cx, (h - 0.2) / 2, -0.02), "wood", bevel=0.008))
        # 门板线条
        for i in range(3):
            out.append(box("door_batten_%d_%d" % (s, i), (0.06, h - 0.7, 0.03), (cx - 0.5 + i * 0.5, (h - 0.2) / 2, -0.075), "dark", bevel=0.004))
        # 门钉
        for r in range(4):
            for c in range(3):
                out.append(cyl("door_stud_%d_%d_%d" % (s, r, c), 0.028, 0.028, 0.03,
                               (cx - 0.42 + c * 0.42, 1.1 + r * 0.72, -0.09), "bronze", segments=6,
                               rot=(math.pi / 2, 0, 0)))
        # 铜环
        out.append(cyl("door_plate_%d" % s, 0.11, 0.11, 0.02, (cx - s * 0.42, 1.55, -0.10), "bronze", segments=8, rot=(math.pi / 2, 0, 0)))
        out.append(cyl("door_ring_%d" % s, 0.085, 0.075, 0.02, (cx - s * 0.42, 1.45, -0.12), "bronze", segments=8, rot=(math.pi / 2, 0, 0)))
    # 门簪
    out.append(box("door_top_cap", (w + 0.7, 0.14, 0.42), (0, h + 0.14, 0), "wood", bevel=0.008))
    return out


def build_window():
    """格子窗：外框 + 窗棂 + 玻璃 + 窗台。面向 -Z，原点在窗底。"""
    out = []
    w = 2.4
    h = 3.0
    out.append(box("win_frame_l", (0.16, h, 0.26), (-w / 2, h / 2, 0), "dark", bevel=0.008))
    out.append(box("win_frame_r", (0.16, h, 0.26), (w / 2, h / 2, 0), "dark", bevel=0.008))
    out.append(box("win_frame_t", (w + 0.16, 0.16, 0.26), (0, h - 0.08, 0), "dark", bevel=0.008))
    out.append(box("win_frame_b", (w + 0.16, 0.16, 0.26), (0, 0.08, 0), "dark", bevel=0.008))
    out.append(box("win_sill", (w + 0.4, 0.09, 0.36), (0, 0.02, 0.04), "wood", bevel=0.008))
    out.append(box("win_glass", (w - 0.1, h - 0.24, 0.02), (0, h / 2, -0.02), "glass", bevel=0.0))
    out += lattice("win_lat", w - 0.12, h - 0.24, 4, 6, 0.035, 0.06, (0, h / 2, -0.07), "wood")
    # 窗外小檐
    out.append(box("win_eave", (w + 0.6, 0.08, 0.42), (0, h + 0.12, 0.16), "dark", rot=(-0.22, 0, 0), bevel=0.006))
    return out


def build_stairs():
    """六级台阶 + 侧板 + 栏杆。沿 +X 上行，原点在最低级外沿。"""
    out = []
    rise = 0.24
    run = 0.9
    width = 3.0
    for i in range(6):
        out.append(box("stair_tread_%d" % i, (run, 0.10, width), (run * i + run / 2, rise * (i + 1) - 0.05, 0), "wood", bevel=0.01))
        out.append(box("stair_riser_%d" % i, (0.06, rise, width), (run * i + 0.03, rise * (i + 1) - rise / 2, 0), "dark", bevel=0.004))
    # 侧封板
    for s in (-1, 1):
        out.append(beam_between("stair_string_%d" % s, (0, 0.02, s * width / 2), (run * 6, rise * 6 + 0.02, s * width / 2), 0.07, "dark", 0.004, 0.28))
        for i in range(4):
            x = run * (i + 1.2)
            y = rise * (i + 1.2)
            out.append(box("stair_bal_%d_%d" % (s, i), (0.07, 0.85, 0.07), (x, y + 0.45, s * (width / 2 - 0.06)), "wood", bevel=0.004))
        out.append(beam_between("stair_rail_%d" % s, (0, 1.0, s * (width / 2 - 0.06)), (run * 6, rise * 6 + 1.0, s * (width / 2 - 0.06)), 0.08, "wood", 0.006, 0.1))
        out.append(box("stair_newel_%d" % s, (0.13, 1.15, 0.13), (0.05, 0.575, s * (width / 2 - 0.06)), "wood", bevel=0.006))
    return out


def build_hearth():
    """壁炉：石砌炉膛 + 拱券 + 壁炉台 + 烟囱。面向 -Z（贴北墙时转 180°）。"""
    reseed(707)
    out = []
    W = 3.4
    D = 1.3
    H = 2.9
    open_w = 1.5
    open_h = 1.35
    # 炉膛底与内衬
    out.append(box("hearth_floor", (open_w + 0.2, 0.06, D - 0.2), (0, 0.03, -0.05), "stone_dark", bevel=0.0))
    out.append(box("hearth_back", (open_w + 0.3, open_h + 0.1, 0.16), (0, (open_h + 0.1) / 2, -D + 0.18), "stone_dark", bevel=0.006))
    # 石砌体：错缝砌块，避开炉口
    row = 0
    y = 0.0
    while y < H:
        bh = 0.34 + rnd() * 0.10
        x = -W / 2
        while x < W / 2:
            bw = 0.44 + rnd() * 0.22
            cx = x + bw / 2
            in_open = abs(cx) < open_w / 2 + 0.16 and y < open_h
            if not in_open:
                depth = D - 0.04 * rnd()
                out.append(box("hearth_blk_%d_%d" % (row, int(x * 100)),
                               (bw - 0.02, bh - 0.02, depth),
                               (cx, y + bh / 2, -depth / 2 + 0.02),
                               "stone" if (row + int(x * 10)) % 4 else "stone_dark",
                               bevel=0.012))
            x += bw
        y += bh
        row += 1
    # 拱券
    for i in range(7):
        a = math.pi * (i + 0.5) / 7
        ax = math.cos(a) * (open_w / 2 + 0.18)
        ay = open_h + 0.1 + math.sin(a) * 0.32
        out.append(box("hearth_arch_%d" % i, (0.30, 0.22, 0.5), (ax, ay, -0.26), "stone_dark",
                       rot=(0, 0, 0), bevel=0.008))
    # 壁炉台
    out.append(box("hearth_mantel", (W + 0.5, 0.16, 0.38), (0, open_h + 0.72, 0.02), "wood", bevel=0.01))
    for s in (-1, 1):
        out.append(box("hearth_corbel_%d" % s, (0.24, 0.24, 0.3), (s * (W / 2 - 0.05), open_h + 0.55, 0.0), "dark", bevel=0.008))
    # 烟囱
    out.append(box("hearth_chimney", (2.4, HALL_H - H - 0.4, 0.9), (0, H + (HALL_H - H) / 2, -0.4), "stone", bevel=0.01))
    out.append(box("hearth_chimney_cap", (2.7, 0.18, 1.05), (0, HALL_H - 0.5, -0.35), "dark", bevel=0.008))
    # 炉前石
    out.append(box("hearth_slab", (3.7, 0.10, 1.2), (0, 0.05, 0.72), "stone_dark", bevel=0.008))
    # 柴与炭
    for i in range(3):
        out.append(cyl("hearth_log_%d" % i, 0.085, 0.08, 1.05, (0, 0.16 + i * 0.09, -0.5 + i * 0.12), "dark",
                       segments=7, rot=(0, 0, math.pi / 2)))
    for i in range(5):
        out.append(sphere("hearth_ember_%d" % i, 0.055 + 0.02 * rnd(), (-0.4 + i * 0.2, 0.09, -0.35 + 0.1 * rnd()), "ember", segments=6, rings=4))
    # 铁架
    for s in (-1, 1):
        out.append(box("hearth_andiron_%d" % s, (0.05, 0.34, 0.05), (s * 0.5, 0.17, -0.15), "iron", bevel=0.004))
        out.append(box("hearth_andiron_t_%d" % s, (0.05, 0.05, 0.5), (s * 0.5, 0.34, -0.15), "iron", bevel=0.004))
    return out


def build_board():
    """告示板：双柱 + 板面 + 钉着的告示。面向 -Z。"""
    reseed(303)
    out = []
    for s in (-1, 1):
        out.append(box("board_post_%d" % s, (0.11, 2.35, 0.11), (s * 0.85, 1.175, 0.04), "dark", bevel=0.006))
        out.append(box("board_foot_%d" % s, (0.5, 0.08, 0.42), (s * 0.85, 0.04, 0.02), "wood", bevel=0.006))
    out.append(box("board_panel", (1.72, 1.2, 0.06), (0, 1.55, 0.0), "straw", bevel=0.006))
    out.append(box("board_frame_t", (1.9, 0.1, 0.12), (0, 2.18, 0.02), "wood", bevel=0.006))
    out.append(box("board_frame_b", (1.9, 0.1, 0.12), (0, 0.92, 0.02), "wood", bevel=0.006))
    for s in (-1, 1):
        out.append(box("board_frame_s_%d" % s, (0.1, 1.4, 0.12), (s * 0.9, 1.55, 0.02), "wood", bevel=0.006))
    out.append(box("board_roof", (2.1, 0.1, 0.44), (0, 2.32, 0.08), "dark", rot=(0.16, 0, 0), bevel=0.006))
    # 告示纸
    spots = [(-0.5, 1.95, -0.05), (0.05, 1.9, 0.04), (0.55, 1.88, -0.03),
             (-0.42, 1.42, 0.02), (0.2, 1.36, -0.06), (0.62, 1.42, 0.05)]
    for i, (x, y, rz) in enumerate(spots):
        w = 0.30 + 0.05 * ((i * 7) % 3)
        h = 0.36 + 0.05 * ((i * 5) % 3)
        out.append(box("board_paper_%d" % i, (w, h, 0.012), (x, y, -0.045), "paper", rot=(0, 0, rz), bevel=0.002))
        for j in range(3):
            out.append(box("board_ink_%d_%d" % (i, j), (w * 0.72, 0.012, 0.004),
                           (x, y + h * 0.28 - j * h * 0.22, -0.053), "ink", rot=(0, 0, rz), bevel=0.0))
        out.append(cyl("board_pin_%d" % i, 0.018, 0.018, 0.02, (x, y + h / 2 - 0.04, -0.055), "bronze", segments=6, rot=(math.pi / 2, 0, 0)))
    return out


# ------------------------------------------------------------------ 吧台
def build_bar_counter():
    out = []
    L = 8.4
    out.append(box("bar_body", (L, 0.98, 0.66), (0, 0.49, 0.0), "wood", bevel=0.012))
    out.append(box("bar_plinth", (L, 0.12, 0.72), (0, 0.06, 0.0), "dark", bevel=0.006))
    out.append(box("bar_top", (L + 0.34, 0.10, 0.94), (0, 1.05, 0.06), "lacquer", bevel=0.012))
    out.append(box("bar_top_trim", (L + 0.34, 0.05, 0.98), (0, 0.99, 0.06), "wood", bevel=0.006))
    for i in range(4):
        cx = -3.15 + i * 2.1
        out.append(box("bar_panel_%d" % i, (1.86, 0.66, 0.04), (cx, 0.55, -0.34), "lacquer", bevel=0.006))
        out.append(box("bar_panel_t_%d" % i, (1.98, 0.06, 0.06), (cx, 0.90, -0.355), "dark", bevel=0.004))
        out.append(box("bar_panel_b_%d" % i, (1.98, 0.06, 0.06), (cx, 0.20, -0.355), "dark", bevel=0.004))
    # 脚踏铜管
    out.append(cyl("bar_footrail", 0.028, 0.028, L - 0.2, (0, 0.22, -0.52), "iron", segments=8, rot=(0, 0, math.pi / 2)))
    for i in range(4):
        out.append(box("bar_footrail_mount_%d" % i, (0.06, 0.06, 0.12), (-3.1 + i * 2.06, 0.22, -0.46), "bronze", bevel=0.004))
    for s in (-1, 1):
        out.append(box("bar_end_%d" % s, (0.09, 1.02, 0.72), (s * (L / 2), 0.51, 0.0), "dark", bevel=0.008))
        out.append(box("bar_end_cap_%d" % s, (0.13, 0.06, 0.78), (s * (L / 2), 1.10, 0.02), "bronze", bevel=0.006))
    return out


def build_bar_backbar():
    reseed(909)
    out = []
    L = 8.4
    out.append(box("back_cab", (L, 0.92, 0.46), (0, 0.46, 0.12), "wood", bevel=0.012))
    out.append(box("back_cab_top", (L + 0.1, 0.06, 0.54), (0, 0.95, 0.12), "lacquer", bevel=0.008))
    for i in range(4):
        cx = -3.15 + i * 2.1
        out.append(box("back_door_%d" % i, (1.9, 0.66, 0.03), (cx, 0.52, -0.115), "lacquer", bevel=0.005))
        out.append(cyl("back_knob_%d" % i, 0.022, 0.022, 0.03, (cx + 0.8, 0.55, -0.14), "bronze", segments=6, rot=(math.pi / 2, 0, 0)))
    out.append(box("back_panel", (L, 2.3, 0.06), (0, 1.15, 0.38), "dark", bevel=0.0))
    for i, y in enumerate([1.22, 1.62, 2.02]):
        out.append(box("back_shelf_%d" % i, (L - 0.2, 0.04, 0.26), (0, y, 0.24), "wood", bevel=0.004))
    for s in (-1, 1):
        out.append(box("back_col_%d" % s, (0.14, 2.34, 0.14), (s * (L / 2 - 0.07), 1.17, 0.24), "dark", bevel=0.006))
    out.append(box("back_cornice", (L + 0.2, 0.14, 0.4), (0, 2.36, 0.22), "wood", bevel=0.008))
    pal = ["jade", "glass", "terracotta", "bronze", "lacquer", "paper"]
    for row, y in enumerate([1.26, 1.66, 2.06]):
        xs = [-3.5 + i * 0.62 for i in range(11)]
        out += bottle_row("back_s%d" % row, xs, y + 0.02, 0.24, pal, 0.22, 0.32)
    out += bottle_row("back_top", [-2.4, -1.4, -0.4, 0.6, 1.6, 2.6], 0.98, 0.12, pal, 0.26, 0.36)
    return out


def build_bar_shelf():
    out = []
    L = 2.6
    for y in (1.45, 1.9):
        out.append(box("shelf_board_%.0f" % (y * 100), (L, 0.05, 0.28), (0, y, 0.14), "wood", bevel=0.006))
        for i in range(3):
            out.append(box("shelf_brk_%.0f_%d" % (y * 100, i), (0.05, 0.22, 0.24), (-1.0 + i * 1.0, y - 0.13, 0.16), "dark", bevel=0.004))
    out.append(box("shelf_rail", (L, 0.08, 0.06), (0, 1.16, 0.02), "dark", bevel=0.004))
    out += bottle_row("shelf_a", [-1.0, -0.55, 0.0, 0.55, 1.0], 1.48, 0.14, ["jade", "glass", "terracotta"], 0.2, 0.3)
    out += bottle_row("shelf_b", [-0.8, -0.3, 0.25, 0.85], 1.93, 0.14, ["bronze", "lacquer"], 0.2, 0.28)
    return out


# ------------------------------------------------------------------ 家具
def build_stool():
    out = []
    out.append(cyl("stool_seat", 0.155, 0.155, 0.06, (0, 0.67, 0), "seat", segments=10, bevel=0.008))
    out.append(cyl("stool_rim", 0.162, 0.162, 0.028, (0, 0.638, 0), "dark", segments=10, bevel=0.004))
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        out.append(beam_between("stool_leg_%d" % i,
                                (math.cos(a) * 0.115, 0.0, math.sin(a) * 0.115),
                                (math.cos(a) * 0.085, 0.64, math.sin(a) * 0.085),
                                0.036, "wood", 0.004))
    out.append(cyl("stool_ring", 0.135, 0.135, 0.022, (0, 0.22, 0), "iron", segments=10))
    for i in range(2):
        a = i * math.pi / 2
        out.append(beam_between("stool_str_%d" % i,
                                (math.cos(a) * 0.10, 0.26, math.sin(a) * 0.10),
                                (-math.cos(a) * 0.10, 0.26, -math.sin(a) * 0.10),
                                0.026, "wood", 0.003))
    return out


def build_chair():
    out = []
    out.append(box("chair_seat", (0.42, 0.05, 0.42), (0, 0.435, 0), "seat", bevel=0.008))
    out.append(box("chair_seat_rim", (0.46, 0.035, 0.46), (0, 0.405, 0), "dark", bevel=0.006))
    for sx in (-1, 1):
        for sz in (-1, 1):
            out.append(beam_between("chair_leg_%d_%d" % (sx, sz),
                                    (sx * 0.17, 0.0, sz * 0.17),
                                    (sx * 0.15, 0.42, sz * 0.15), 0.04, "wood", 0.004))
    for sx in (-1, 1):
        out.append(beam_between("chair_backpost_%d" % sx, (sx * 0.16, 0.43, 0.17), (sx * 0.155, 0.95, 0.20), 0.04, "wood", 0.004))
    out.append(box("chair_toprail", (0.40, 0.075, 0.05), (0, 0.935, 0.20), "wood", bevel=0.006))
    out.append(box("chair_slat_a", (0.34, 0.05, 0.03), (0, 0.78, 0.195), "wood", bevel=0.004))
    out.append(box("chair_slat_b", (0.34, 0.05, 0.03), (0, 0.68, 0.19), "wood", bevel=0.004))
    for sz in (-1, 1):
        out.append(beam_between("chair_str_side_%d" % sz, (-0.16, 0.18, sz * 0.16), (0.16, 0.18, sz * 0.16), 0.028, "dark", 0.003))
    out.append(beam_between("chair_str_front", (-0.16, 0.18, 0.16), (-0.16, 0.18, -0.16), 0.028, "dark", 0.003))
    return out


def build_table_pair():
    out = []
    out.append(box("tbl_top", (1.2, 0.06, 0.8), (0, 0.72, 0), "wood", bevel=0.008))
    out.append(box("tbl_edge", (1.26, 0.035, 0.86), (0, 0.688, 0), "dark", bevel=0.006))
    out.append(box("tbl_apron_x", (1.1, 0.09, 0.03), (0, 0.63, 0.35), "wood", bevel=0.004))
    out.append(box("tbl_apron_x2", (1.1, 0.09, 0.03), (0, 0.63, -0.35), "wood", bevel=0.004))
    # 两端裙板收成贴桌面的窄牙条（y 0.653~0.685）：原先垂到 0.585，坐姿膝头会穿板。
    out.append(box("tbl_apron_z", (0.03, 0.032, 0.7), (0.55, 0.669, 0), "wood", bevel=0.004))
    out.append(box("tbl_apron_z2", (0.03, 0.032, 0.7), (-0.55, 0.669, 0), "wood", bevel=0.004))
    for sx in (-1, 1):
        for sz in (-1, 1):
            out.append(beam_between("tbl_leg_%d_%d" % (sx, sz),
                                    (sx * 0.53, 0.0, sz * 0.34),
                                    (sx * 0.5, 0.66, sz * 0.32), 0.06, "dark", 0.004))
    # 横撑收短到 ±0.36：坐姿小腿垂在 ±0.5 附近，原长横撑两端会穿进胫骨/靴筒。
    out.append(beam_between("tbl_str", (-0.36, 0.24, 0), (0.36, 0.24, 0), 0.05, "dark", 0.004))
    return out


def build_table_round():
    out = []
    out.append(prism("rt_top", 0.62, 0.07, (0, 0.72, 0), "wood", segments=8, bevel=0.008))
    out.append(prism("rt_rim", 0.645, 0.04, (0, 0.678, 0), "dark", segments=8, bevel=0.006))
    out.append(lathe("rt_pedestal", [(0.30, 0.0), (0.32, 0.05), (0.13, 0.14), (0.11, 0.48), (0.18, 0.56), (0.26, 0.64), (0.09, 0.68)], (0, 0, 0), "dark", segments=8))
    for i in range(3):
        a = i * 2 * math.pi / 3
        out.append(box("rt_foot_%d" % i, (0.5, 0.06, 0.12), (math.cos(a) * 0.2, 0.03, math.sin(a) * 0.2), "dark", rot=(0, -a, 0), bevel=0.006))
    return out


def build_tableware():
    """桌面小物：酒壶 + 两只杯 + 托盘。"""
    out = []
    out.append(cyl("tw_tray", 0.19, 0.19, 0.018, (0, 0.009, 0), "dark", segments=10, bevel=0.003))
    out.append(lathe("tw_pot", [(0.07, 0.0), (0.10, 0.05), (0.095, 0.13), (0.05, 0.17), (0.035, 0.2)], (0, 0.02, 0), "jade", segments=8))
    out.append(cyl("tw_pot_lid", 0.05, 0.035, 0.03, (0, 0.225, 0), "bronze", segments=8))
    for i, (x, z) in enumerate([(-0.11, 0.06), (0.1, -0.05)]):
        out.append(cyl("tw_cup_%d" % i, 0.038, 0.045, 0.06, (x, 0.03, z), "paper", segments=7, bevel=0.003))
    return out


def build_lantern():
    """灯笼：吊绳 + 六角灯体 + 铜盖 + 流苏。挂高 4.5，原点留在地面。"""
    out = []
    out.append(cyl("lan_plate", 0.09, 0.09, 0.03, (0, 7.16, 0), "bronze", segments=8))
    out.append(cyl("lan_cord", 0.008, 0.008, 2.36, (0, 5.98, 0), "iron", segments=5))
    out.append(prism("lan_cap_t", 0.19, 0.06, (0, 4.80, 0), "bronze", segments=6, bevel=0.004))
    out.append(prism("lan_body", 0.16, 0.50, (0, 4.52, 0), "lamp", segments=6, bevel=0.004))
    out.append(sphere("lan_glow", 0.075, (0, 4.52, 0), "fire", segments=7, rings=5))
    for i in range(6):
        a = i * math.pi / 3
        out.append(box("lan_rib_%d" % i, (0.022, 0.50, 0.012), (math.cos(a) * 0.161, 4.52, math.sin(a) * 0.161), "bronze", rot=(0, -a, 0), bevel=0.002))
    out.append(prism("lan_cap_b", 0.175, 0.05, (0, 4.245, 0), "bronze", segments=6, bevel=0.004))
    out.append(cyl("lan_tassel", 0.022, 0.016, 0.18, (0, 4.12, 0), "cloth", segments=6))
    out.append(sphere("lan_bead", 0.035, (0, 4.22, 0), "gold", segments=6, rings=4))
    return out


def build_barrel():
    out = []
    prof = [(0.24, 0.0), (0.265, 0.10), (0.285, 0.35), (0.29, 0.55), (0.28, 0.78), (0.255, 0.95), (0.245, 1.0)]
    out.append(lathe("barrel_body", prof, (0, 0, 0), "wood_light", segments=12))
    for y, r in ((0.14, 0.268), (0.52, 0.292), (0.90, 0.258)):
        out.append(cyl("barrel_hoop_%.2f" % y, r, r, 0.045, (0, y, 0), "iron", segments=12))
    out.append(cyl("barrel_lid", 0.235, 0.235, 0.04, (0, 1.01, 0), "wood", segments=12, bevel=0.006))
    out.append(cyl("barrel_bung", 0.03, 0.03, 0.03, (0.09, 1.03, 0.03), "bronze", segments=6))
    return out


def build_jar():
    out = []
    prof = [(0.09, 0.0), (0.17, 0.06), (0.21, 0.18), (0.225, 0.36), (0.19, 0.55), (0.115, 0.68), (0.105, 0.76)]
    out.append(lathe("jar_body", prof, (0, 0, 0), "terracotta", segments=10))
    out.append(cyl("jar_cover", 0.125, 0.075, 0.09, (0, 0.78, 0), "paper_warm", segments=10, bevel=0.006))
    out.append(cyl("jar_rope", 0.118, 0.118, 0.025, (0, 0.75, 0), "straw", segments=10))
    out.append(box("jar_label", (0.11, 0.14, 0.01), (0, 0.42, -0.222), "paper", bevel=0.002))
    return out


def build_rug():
    out = []
    out.append(box("rug_base", (5.0, 0.02, 4.2), (0, 0.011, 0), "cloth_deep", bevel=0.0))
    for s in (-1, 1):
        out.append(box("rug_border_x_%d" % s, (5.0, 0.014, 0.16), (0, 0.024, s * 2.02), "gold", bevel=0.0))
        out.append(box("rug_border_z_%d" % s, (0.16, 0.014, 3.88), (s * 2.42, 0.024, 0), "gold", bevel=0.0))
    for i in range(4):
        a = i * math.pi / 2
        out.append(box("rug_diamond_%d" % i, (0.55, 0.012, 0.55), (math.cos(a) * 1.5, 0.03, math.sin(a) * 1.5), "cloth", rot=(0, math.pi / 4, 0), bevel=0.0))
    out.append(box("rug_medal", (0.9, 0.012, 0.9), (0, 0.03, 0), "cloth", rot=(0, math.pi / 4, 0), bevel=0.0))
    for s in (-1, 1):
        for i in range(9):
            out.append(box("rug_fringe_%d_%d" % (s, i), (0.05, 0.012, 0.18), (-2.1 + i * 0.52, 0.012, s * 2.2), "paper_warm", bevel=0.0))
    return out


def build_plaque():
    """匾额：挂在吧台后方 3.2~3.9 高。"""
    out = []
    out.append(box("plq_board", (3.2, 0.7, 0.08), (0, 3.55, 0), "lacquer", bevel=0.01))
    out.append(box("plq_frame_t", (3.4, 0.08, 0.1), (0, 3.94, 0), "gold", bevel=0.006))
    out.append(box("plq_frame_b", (3.4, 0.08, 0.1), (0, 3.16, 0), "gold", bevel=0.006))
    for s in (-1, 1):
        out.append(box("plq_frame_s_%d" % s, (0.08, 0.86, 0.1), (s * 1.66, 3.55, 0), "gold", bevel=0.006))
    for i in range(4):
        out.append(box("plq_glyph_%d" % i, (0.44, 0.44, 0.03), (-1.2 + i * 0.8, 3.55, -0.055), "gold", bevel=0.006))
    return out
