"""修仙酒馆 · 冒险者角色资产套件（男 / 女 × 站姿 / 坐姿）· 精细重做版。

尺寸锚点（doc/04-资产与坐标规范.md §5）：
  * 站姿：脚底 y = 0；男性总高 1.7000，女性总高 1.6200（含发冠 / 高发髻）。
  * 坐姿：原点在「坐面着地点」（臀部 / 大腿底面贴 y = 0）；
          鞋底 y = -0.46、头顶 y = +0.70 -> 包围盒高 1.16。
          前端 position.y = 0.46 即落座，鞋底正好落在地面 y = 0。

坐标：three.js 约定（x 右，y 上，正面朝 -Z），经 lib_build.P() 换算进 Blender。
外观口径：低模 flat shading + 纯色材质，靠硬边 + 1 段倒角出形；不贴图、不细分。
三角面预算：每件 1400 ~ 2800（重做前 644 ~ 740）。

材质名是前端换色的契约（src/scene/actors.ts 按名字 startsWith 换色），槽序固定：
  M_robe      袍身（交领外袍 / 宽袖 / 下摆）
  M_trim      内衬、滚边、腰带、垂带、袖口收边（粗麻米黄）
  M_skin      脸与手
  M_hair      头发
  M_boot      短靴
  M_eye       眼睛（自发光 0.8）
  M_ornament  金属发簪 / 发冠箍 / 腰结（金色）
"""

import math

from lib_build import PALETTE, beam_between, box, cyl, lathe, sphere

# lib_build.PALETTE 里没有角色色，这里运行时注入（材质名 = "M_" + key）。
ACTOR_PALETTE = {
    "robe":     ("#4b5563", 0.94, 0.00, 0.0),   # 袍身：石板青
    "trim":     ("#c9b189", 0.95, 0.00, 0.0),   # 内衬 / 滚边 / 腰带：粗麻米黄
    "skin":     ("#c9976e", 0.72, 0.00, 0.0),   # 皮肤
    "hair":     ("#221e1c", 0.86, 0.00, 0.0),   # 头发
    "boot":     ("#33291f", 0.90, 0.00, 0.0),   # 短靴
    "eye":      ("#f7e7b4", 0.24, 0.00, 0.8),   # 眼睛：自发光 0.8
    "ornament": ("#d8ab5a", 0.30, 0.85, 0.0),   # 发簪 / 发冠箍 / 腰结：金
}
PALETTE.update(ACTOR_PALETTE)

SEAT_H = 0.46            # 椅面坐高（world）
SEATED_HEAD_TOP = 1.16   # 坐姿头顶离地高度（world）
SEATED_LOCAL_TOP = 0.70  # 坐姿头顶相对「坐面着地点」的高度
SEATED_SOLE = -0.46      # 坐姿鞋底相对原点的高度（前端落座后正好贴地）

# 前端按名字换色，槽序固定，不要改。
MATERIALS = ["M_robe", "M_trim", "M_skin", "M_hair", "M_boot", "M_eye", "M_ornament"]


# ------------------------------------------------------------------ 小工具
def _plate(name, a, b, width, depth, z, material, bevel=0.0):
    """正面（z = 常量）上的一块薄板：a / b 是 (x, y) 两端点，width 是板宽。"""
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = max(math.hypot(dx, dy), 0.001)
    ang = math.atan2(dy, dx)
    return box(name, (length, width, depth),
               ((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, z),
               material, rot=(0.0, 0.0, ang), bevel=bevel)


def _rot3(rot):
    """three.js 欧拉(XYZ) -> 3x3 行主序旋转（R = Rz @ Ry @ Rx）。"""
    rx, ry, rz = rot
    ca, sa = math.cos(rx), math.sin(rx)
    cb, sb = math.cos(ry), math.sin(ry)
    cc, sc = math.cos(rz), math.sin(rz)
    return (
        (cc * cb, cc * sb * sa - sc * ca, cc * sb * ca + sc * sa),
        (sc * cb, sc * sb * sa + cc * ca, sc * sb * ca - cc * sa),
        (-sb, cb * sa, cb * ca),
    )


def _frame(origin, rot=(0.0, 0.0, 0.0)):
    """刚体局部坐标系：返回 place(x, y, z)。局部盒子用同一个 rot 就等价于整只刚体旋转。"""
    m = _rot3(rot)
    ox, oy, oz = origin

    def place(x, y, z):
        return (
            ox + m[0][0] * x + m[0][1] * y + m[0][2] * z,
            oy + m[1][0] * x + m[1][1] * y + m[1][2] * z,
            oz + m[2][0] * x + m[2][1] * y + m[2][2] * z,
        )

    return place


def _boot(tag, x, z, sole_y, w, h, d):
    """短靴：鞋底 + 靴身 + 靴口翻边（全 M_boot）。sole_y 是鞋底平面高度，决定落地。"""
    top = sole_y + 0.014 + h
    return [
        box("boot_sole_" + tag, (w, 0.014, d), (x, sole_y + 0.007, z), "boot", bevel=0.0),
        box("boot_" + tag, (w - 0.004, h, d - 0.010), (x, sole_y + 0.014 + h * 0.5, z - 0.002),
            "boot", bevel=0.008),
        box("boot_cuff_" + tag, (w + 0.012, 0.026, d * 0.52), (x, top + 0.004, z + 0.020),
            "boot", bevel=0.0),
    ]


def _hand(tag, side, origin, rot, thumb="front"):
    """带拇指的手掌：手掌（6 面）+ 4 根短指 + 拇指，全 M_skin。

    局部坐标：+x 外侧、-y 指尖方向、-z 掌心正面。
    side = ±1（左右手镜像）；thumb="front" 站姿垂手（拇指朝前）/ "in" 坐姿（拇指朝内、掌心向下）。
    """
    place = _frame(origin, rot)
    # 手掌：6 面方块（口径要求 4~6 面，不加倒角）
    parts = [box("palm_" + tag, (0.056, 0.070, 0.034), place(0.0, 0.0, 0.0), "skin",
                 rot=rot, bevel=0.0)]
    # 食指 / 中指 / 无名指 / 小指：两节短指（指节 + 指尖），长度递减
    for i, (fx, flen, tlen) in enumerate(((-0.0205, 0.032, 0.022), (-0.0070, 0.036, 0.024),
                                          (0.0068, 0.033, 0.023), (0.0202, 0.026, 0.020))):
        parts.append(box("finger_" + tag + str(i) + "a", (0.0122, flen, 0.026),
                         place(fx, -0.035 - flen * 0.5, -0.001), "skin", rot=rot, bevel=0.0))
        parts.append(box("finger_" + tag + str(i) + "b", (0.0108, tlen, 0.022),
                         place(fx, -0.035 - flen - tlen * 0.5, -0.001), "skin", rot=rot, bevel=0.0))
    if thumb == "in":
        tpos = (-side * 0.026, -0.020, 0.010)
    else:
        tpos = (side * 0.012, -0.012, -0.028)
    parts.append(box("thumb_" + tag, (0.019, 0.038, 0.021), place(*tpos), "skin",
                     rot=rot, bevel=0.0))
    return parts


def order_materials(ob, order=None):
    """把合并后的材质槽重排成固定顺序（join 的槽序不稳定，前端按名字换色要稳定）。

    先按旧槽号重映射 polygon.material_index，再就地替换槽位，
    避免 materials.clear() 把索引夹到 0 丢信息。
    """
    import bpy
    order = list(order or MATERIALS)
    mats = list(ob.data.materials)
    names = [m.name if m else "" for m in mats]
    missing = [n for n in order if n not in names]
    if missing:
        raise RuntimeError("材质槽缺失: %s（现有 %s）" % (missing, names))
    new = [bpy.data.materials[n] for n in order]
    new += [m for m in mats if m and m.name not in order]
    src = [names.index(m.name) for m in new]
    remap = {src[j]: j for j in range(len(new))}
    for poly in ob.data.polygons:
        poly.material_index = remap[poly.material_index]
    for j, m in enumerate(new):
        ob.data.materials[j] = m
    return [m.name for m in ob.data.materials]


# ------------------------------------------------------------------ 头 / 头发
def _head(s):
    """颈 + 硬边头型（下颌 / 颅 / 面盘 / 眉脊 / 眼 / 鼻梁 / 下巴 / 颧 / 耳）。

    全部在头局部坐标里定义：y=0 是下巴底，head_k 把头部整体缩放到 head_top。
    """
    y0, k = s["head_y0"], s["head_k"]

    def T(x, y, z):
        return (x * k, y0 + y * k, z * k)

    def S(w, h, d):
        return (w * k, h * k, d * k)

    parts = [
        cyl("neck", s["neck_r"], s["neck_r"] * 0.92, s["neck_h"],
            (0.0, s["neck_y"], 0.0), "skin", segments=8),
        # 下颌：略窄的方块（女性再收窄），给下巴一条硬边
        box("head_jaw", S(0.098 * s["jaw_k"], 0.086, 0.092), T(0.0, 0.043, 0.004), "skin",
            bevel=0.006 * k),
        # 颅：八棱台，上收
        cyl("head_skull", 0.078 * k, 0.070 * k, 0.132 * k, T(0.0, 0.146, 0.0), "skin", segments=8),
        # 面盘：向前凸出的平板（正面 -Z）
        box("face_plate", S(0.112 * s["jaw_k"], 0.150, 0.026), T(0.0, 0.118, -0.072), "skin",
            bevel=0.004 * k),
        # 眉脊：细薄板，压在眼睛上方
        box("brow_ridge", S(0.104, 0.016, 0.014), T(0.0, 0.168, -0.092), "skin", bevel=0.0),
        # 鼻梁 + 鼻头
        box("nose_bridge", S(0.020, 0.050, 0.022), T(0.0, 0.140, -0.092), "skin", bevel=0.0),
        box("nose_tip", S(0.026, 0.018, 0.016), T(0.0, 0.116, -0.100), "skin", bevel=0.0),
        # 下巴硬边
        box("chin", S(0.044 * s["jaw_k"], 0.022, 0.018), T(0.0, 0.030, -0.070), "skin",
            bevel=0.003 * k),
    ]
    for sx in (-1, 1):
        tag = "r" if sx > 0 else "l"
        parts.append(box("brow_" + tag, S(0.038, 0.011, 0.010), T(sx * 0.030, 0.176, -0.096), "hair", bevel=0.0))
        parts.append(sphere("eye_" + tag, 0.0165 * k, T(sx * 0.031, 0.156, -0.086), "eye", segments=6, rings=4))
        parts.append(box("cheek_" + tag, S(0.026, 0.040, 0.016), T(sx * 0.050, 0.130, -0.080), "skin", bevel=0.0))
        parts.append(box("ear_" + tag, S(0.014, 0.038, 0.024), T(sx * 0.080, 0.140, 0.002), "skin", bevel=0.0))
    return parts


def _hair_male(s):
    """束发冠：后脑发块 + 发罩 + 抹额 + 三层发冠（发 / 金箍 / 发）+ 发簪 + 两条垂发。"""
    y0, k = s["head_y0"], s["head_k"]

    def T(x, y, z):
        return (x * k, y0 + y * k, z * k)

    def S(w, h, d):
        return (w * k, h * k, d * k)

    parts = [
        box("hair_back", S(0.176, 0.120, 0.070), T(0.0, 0.150, 0.062), "hair", bevel=0.0),
        cyl("hair_cap", 0.088 * k, 0.082 * k, 0.062 * k, T(0.0, 0.191, 0.0), "hair", segments=8),
        cyl("hair_band", 0.094 * k, 0.094 * k, 0.020 * k, T(0.0, 0.222, 0.0), "trim", segments=8),
        cyl("crown_lo", 0.058 * k, 0.050 * k, 0.020 * k, T(0.0, 0.240, 0.0), "hair", segments=6),
        cyl("crown_band", 0.054 * k, 0.054 * k, 0.010 * k, T(0.0, 0.253, 0.0), "ornament", segments=6),
        cyl("crown_hi", 0.048 * k, 0.022 * k, 0.014 * k, T(0.0, 0.261, 0.0), "hair", segments=6),
        cyl("hair_pin", 0.008 * k, 0.008 * k, 0.176 * k, T(0.0, 0.246, 0.004), "ornament", segments=5,
            rot=(0.0, 0.0, math.pi * 0.5)),
        box("pin_bead", S(0.020, 0.020, 0.020), T(0.076, 0.246, 0.004), "ornament", bevel=0.0),
    ]
    for sx in (-1, 1):
        tag = "r" if sx > 0 else "l"
        parts.append(box("hair_side_" + tag, S(0.020, 0.100, 0.080), T(sx * 0.086, 0.160, 0.010), "hair", bevel=0.0))
        # 两条垂发：鬓边三节下垂
        parts.append(box("strand_a_" + tag, S(0.026, 0.062, 0.030), T(sx * 0.078, 0.140, -0.028), "hair", bevel=0.0))
        parts.append(box("strand_b_" + tag, S(0.023, 0.058, 0.027), T(sx * 0.082, 0.086, -0.034), "hair", bevel=0.0))
        parts.append(box("strand_c_" + tag, S(0.019, 0.050, 0.023), T(sx * 0.085, 0.036, -0.038), "hair", bevel=0.0))
    return parts


def _hair_female(s):
    """高发髻：后脑披发主体 + 发罩 + 抹额 + 发髻三层 + 四绺披发 + 步摇。"""
    y0, k = s["head_y0"], s["head_k"]

    def T(x, y, z):
        return (x * k, y0 + y * k, z * k)

    def S(w, h, d):
        return (w * k, h * k, d * k)

    parts = [
        box("hair_back", S(0.170, 0.150, 0.078), T(0.0, 0.140, 0.070), "hair", bevel=0.0),
        cyl("hair_cap", 0.086 * k, 0.080 * k, 0.058 * k, T(0.0, 0.190, 0.0), "hair", segments=8),
        cyl("hair_band", 0.090 * k, 0.090 * k, 0.018 * k, T(0.0, 0.218, 0.0), "trim", segments=8),
        cyl("bun_lo", 0.062 * k, 0.056 * k, 0.026 * k, T(0.0, 0.235, 0.010), "hair", segments=8),
        cyl("bun_band", 0.058 * k, 0.058 * k, 0.010 * k, T(0.0, 0.251, 0.010), "ornament", segments=8),
        cyl("bun_hi", 0.050 * k, 0.024 * k, 0.014 * k, T(0.0, 0.261, 0.010), "hair", segments=8),
    ]
    # 四绺披发：左右前侧两绺、左右后侧两绺，各两节，保证至少 4 绺实体发束
    for sx in (-1, 1):
        tag = "r" if sx > 0 else "l"
        parts.append(box("drape_front_a_" + tag, S(0.030, 0.080, 0.034), T(sx * 0.080, 0.125, -0.030), "hair", bevel=0.0))
        parts.append(box("drape_front_b_" + tag, S(0.026, 0.070, 0.030), T(sx * 0.084, 0.055, -0.036), "hair", bevel=0.0))
        parts.append(box("drape_back_a_" + tag, S(0.028, 0.080, 0.034), T(sx * 0.070, 0.130, 0.084), "hair", bevel=0.0))
        parts.append(box("drape_back_b_" + tag, S(0.024, 0.070, 0.030), T(sx * 0.074, 0.060, 0.082), "hair", bevel=0.0))
    # 步摇：金色横簪 + 垂链 + 两颗小坠珠
    parts.append(cyl("buyao_pin", 0.006 * k, 0.006 * k, 0.090 * k, T(0.045, 0.245, 0.020), "ornament", segments=5,
                     rot=(0.0, 0.0, math.pi * 0.5)))
    parts.append(cyl("buyao_chain", 0.004 * k, 0.004 * k, 0.062 * k, T(0.078, 0.216, 0.020), "ornament", segments=5))
    parts.append(box("buyao_bead_a", S(0.016, 0.016, 0.016), T(0.078, 0.180, 0.020), "ornament", bevel=0.0))
    parts.append(box("buyao_bead_b", S(0.013, 0.013, 0.013), T(0.078, 0.160, 0.020), "ornament", bevel=0.0))
    return parts


# ------------------------------------------------------------------ 躯干
def _torso(s):
    """袍身 + 肩线 + 立领 + 交领右衽（内衬 / 两片斜襟 / 滚边）+ 袍面斜折痕。"""
    d = s["torso_d"]
    z_face = -d * 0.5 - 0.002
    parts = [
        box("robe_body", (s["torso_w"], s["torso_h"], d), (0.0, s["torso_y"], 0.0), "robe",
            bevel=s["torso_bevel"]),
        box("robe_yoke", (s["yoke_w"], s["yoke_h"], d + 0.012), (0.0, s["yoke_y"], 0.0), "robe",
            bevel=s["yoke_bevel"]),
        cyl("collar_stand", s["collar_stand_r"], s["collar_stand_r"] * 0.90, s["collar_stand_h"],
            (0.0, s["collar_stand_y"], 0.0), "robe", segments=6),
        # 领口滚边：立领顶沿压一圈 M_trim
        cyl("collar_piping", s["collar_stand_r"] * 1.04, s["collar_stand_r"] * 1.02, 0.014,
            (0.0, s["collar_stand_y"] + s["collar_stand_h"] * 0.5 - 0.004, 0.0), "trim", segments=6),
        # 内衬：露在 V 口里的一层 M_trim（比斜襟更深，靠 z 分层避免 z-fighting）
        box("collar_inner", (s["collar_inner_w"], s["collar_inner_h"], 0.020),
            (0.0, s["collar_inner_y"], z_face + 0.004), "trim", bevel=0.0),
    ]
    for sx in (-1, 1):
        parts.append(box("shoulder_%d" % sx, (s["shoulder_w"], s["shoulder_h"], s["shoulder_d"]),
                         (sx * s["shoulder_x"], s["shoulder_y"], 0.0), "robe", bevel=0.020))
        parts.append(box("shoulder_trim_%d" % sx,
                         (s["shoulder_w"] + 0.008, 0.016, s["shoulder_d"] + 0.008),
                         (sx * s["shoulder_x"], s["shoulder_y"] + s["shoulder_h"] * 0.5 - 0.004, 0.0),
                         "trim", bevel=0.0))
    # 交领右衽：两片斜襟叠压（第二片压在第一片上），内衬 M_trim 露在 V 口
    lap_a = ((s["collar_x"], s["collar_top"]), (-0.014, s["collar_bot"]))
    lap_b = ((-s["collar_x"], s["collar_top"]), (0.030, s["collar_bot"] - 0.022))
    parts.append(_plate("lapel_a", lap_a[0], lap_a[1], 0.072, 0.022, z_face - 0.008, "robe"))
    parts.append(_plate("lapel_b", lap_b[0], lap_b[1], 0.072, 0.022, z_face - 0.015, "robe"))
    # 滚边：两片斜襟的外缘各压一条 M_trim 细条
    parts.append(_plate("lapel_trim_a", (lap_a[0][0] + 0.028, lap_a[0][1] + 0.008),
                        (lap_a[1][0] + 0.028, lap_a[1][1] + 0.008), 0.014, 0.010, z_face - 0.023, "trim"))
    parts.append(_plate("lapel_trim_b", (lap_b[0][0] - 0.028, lap_b[0][1] + 0.008),
                        (lap_b[1][0] - 0.028, lap_b[1][1] + 0.008), 0.014, 0.010, z_face - 0.029, "trim"))
    # 袍面斜向折痕（低模硬边，凸 4mm 增加体积感）
    parts.append(_plate("chest_fold", (s["chest_fold"][0], s["chest_fold"][1]),
                        (s["chest_fold"][2], s["chest_fold"][3]), 0.030, 0.012,
                        z_face - 0.004, "robe"))
    return parts


def _sash(s):
    """腰间束带：腰带 + 结 + 金扣 + 垂带两条。

    站姿垂带贴着外扩的下摆斜挂下来（上端接腰带、下端让开裙摆半径）；
    坐姿没有下垂空间，改成平铺在大腿（膝上）的两条带尾。
    """
    parts = [
        box("sash", (s["sash_w"], s["sash_h"], s["sash_d"]), (0.0, s["sash_y"], 0.0), "trim", bevel=0.012),
        box("sash_knot", (s["knot_w"], s["knot_h"], s["knot_d"]),
            (s["knot_x"], s["knot_y"], s["knot_z"]), "trim", bevel=0.0),
        box("sash_knot_core", (s["knot_w"] * 0.60, s["knot_h"] * 0.60, 0.028),
            (s["knot_x"], s["knot_y"], s["knot_z"] - 0.018), "ornament", bevel=0.0),
    ]
    if s["pose"] == "seated":
        for sx in (-1, 1):
            parts.append(box("sash_end_%d" % sx, (0.052, 0.020, s["tail_len"]),
                             (sx * 0.046, s["tail_y"], s["tail_z"]), "trim", bevel=0.0))
        return parts
    y_top, z_top = s["tail_top"]
    y_bot, z_bot = s["tail_bot"]
    length = max(math.hypot(y_top - y_bot, z_top - z_bot), 0.02)
    ang = math.atan2(z_top - z_bot, y_top - y_bot)
    for sx in (-1, 1):
        parts.append(box("sash_end_%d" % sx, (0.050, length, 0.024),
                         (sx * 0.040, (y_top + y_bot) * 0.5, (z_top + z_bot) * 0.5),
                         "trim", rot=(ang, 0.0, 0.0), bevel=0.0))
    return parts


# ------------------------------------------------------------------ 站姿
def _stand_arms(s):
    """宽袖自然下垂并略外张：上臂袖筒 + 外扩下袖 + 袖口收边（M_trim）+ 带拇指的手。"""
    parts = []
    for sx in (-1, 1):
        parts.append(cyl("sleeve_up_%d" % sx, s["sleeve_up_r"][0], s["sleeve_up_r"][1], s["sleeve_up_h"],
                         (sx * s["sleeve_up"][0], s["sleeve_up"][1], s["sleeve_up"][2]), "robe", segments=6))
        parts.append(cyl("sleeve_lo_%d" % sx, s["sleeve_lo_r"][0], s["sleeve_lo_r"][1], s["sleeve_lo_h"],
                         (sx * s["sleeve_lo"][0], s["sleeve_lo"][1], s["sleeve_lo"][2]), "robe", segments=6,
                         rot=(0.0, 0.0, sx * s["sleeve_tilt"])))
        parts.append(cyl("cuff_%d" % sx, s["cuff_r"], s["cuff_r"] * 0.94, s["cuff_h"],
                         (sx * s["cuff"][0], s["cuff"][1], s["cuff"][2]), "trim", segments=8,
                         rot=(0.0, 0.0, sx * s["sleeve_tilt"])))
        parts += _hand(str(sx), sx, (sx * s["hand"][0], s["hand"][1], s["hand"][2]),
                       (0.10, 0.0, 0.0), "front")
    return parts


def _stand_lower(s):
    """下摆（10 段外扩）+ M_trim 摆缘 + 两条斜向折痕 + 丁字步短靴（一脚前移 3cm）。"""
    parts = [
        lathe("robe_skirt", s["skirt_profile"], (0.0, s["hem_y"], 0.0), "robe", segments=10),
        cyl("robe_hem", s["hem_r"], s["hem_r"] - 0.008, s["hem_h"],
            (0.0, s["hem_y"] + 0.033, 0.0), "trim", segments=10),
    ]
    for i, (cx, cy, cz, crz) in enumerate(s["creases"]):
        parts.append(box("skirt_fold_%d" % i, (0.220, 0.030, 0.014), (cx, cy, cz), "robe",
                         rot=(0.155, 0.0, crz), bevel=0.0))
    for sx, (fx, fz) in zip((-1, 1), s["feet"]):
        parts += _boot(str(sx), fx, fz, 0.0, s["boot_w"], s["boot_h"], s["boot_d"])
    return parts


# ------------------------------------------------------------------ 坐姿
def _seat_lower(s):
    """坐姿下肢：臀 + 大腿（底面贴 y = 0）+ 后摆 / 两侧垂摆（带 M_trim 摆缘）+ 膝折 + 小腿 + 短靴。"""
    hip_w, hip_h, hip_d, hip_y, hip_z = s["hip"]
    lap_w, lap_h, lap_d, lap_y, lap_z = s["lap"]
    parts = [
        box("seat_hip", (hip_w, hip_h, hip_d), (0.0, hip_y, hip_z), "robe", bevel=0.028),
        box("seat_lap", (lap_w, lap_h, lap_d), (0.0, lap_y, lap_z), "robe", bevel=0.028),
        box("seat_knee", (s["knee_w"], s["knee_h"], s["knee_d"]),
            (0.0, s["knee_y"], s["knee_z"]), "robe", bevel=0.0),
        box("seat_skirt_back", (s["back_w"], s["back_h"], s["back_d"]),
            (0.0, s["back_y"], s["back_z"]), "robe", bevel=0.0),
        box("seat_skirt_back_trim", (s["back_w"] + 0.006, 0.024, s["back_d"] + 0.006),
            (0.0, s["back_y"] - s["back_h"] * 0.5 + 0.012, s["back_z"]), "trim", bevel=0.0),
    ]
    for sx in (-1, 1):
        parts.append(box("seat_drape_%d" % sx, (s["drape_w"], s["drape_h"], s["drape_d"]),
                         (sx * s["drape_x"], s["drape_y"], s["drape_z"]), "robe",
                         rot=(0.0, 0.0, sx * 0.09), bevel=0.0))
        parts.append(box("seat_drape_trim_%d" % sx, (s["drape_w"] + 0.006, 0.026, s["drape_d"]),
                         (sx * (s["drape_x"] + 0.005),
                          s["drape_y"] - s["drape_h"] * 0.5 + 0.013, s["drape_z"]),
                         "trim", rot=(0.0, 0.0, sx * 0.09), bevel=0.0))
        parts.append(box("shin_%d" % sx, (s["shin_w"], s["shin_h"], s["shin_d"]),
                         (sx * s["shin_x"], s["shin_y"], s["shin_z"]), "robe", bevel=0.0))
        parts += _boot(str(sx), sx * s["boot_x"], s["boot_z"], SEATED_SOLE,
                       s["boot_w"], s["boot_h"], s["boot_d"])
    # 大腿面上的斜向折痕（平铺，低模硬边）
    parts.append(box("lap_fold", (0.150, 0.020, 0.120),
                     (s["lap_fold"][0], lap_y + lap_h * 0.5 - 0.002, s["lap_fold"][1]),
                     "robe", rot=(0.0, 0.0, 0.40), bevel=0.0))
    return parts


def _seat_arms(s):
    """双手自然搭在膝头：上臂下垂、小臂前伸，袖口收边后露出手掌。"""
    parts = []
    for sx in (-1, 1):
        sh = (sx * s["arm_shoulder"][0], s["arm_shoulder"][1], s["arm_shoulder"][2])
        el = (sx * s["arm_elbow"][0], s["arm_elbow"][1], s["arm_elbow"][2])
        wr = (sx * s["arm_wrist"][0], s["arm_wrist"][1], s["arm_wrist"][2])
        parts.append(beam_between("sleeve_up_%d" % sx, sh, el, 0.092, "robe", 0.0, 0.098))
        parts.append(beam_between("sleeve_lo_%d" % sx, el, wr, 0.104, "robe", 0.0, 0.110))
        parts.append(box("cuff_%d" % sx, (0.100, 0.048, 0.096),
                         (sx * s["arm_wrist"][0], s["arm_wrist"][1] + 0.004, s["arm_wrist"][2] + 0.020),
                         "trim", bevel=0.0))
        parts += _hand(str(sx), sx, (sx * s["hand"][0], s["hand"][1], s["hand"][2]),
                       (math.pi * 0.5, 0.0, 0.0), "in")
    return parts


# ------------------------------------------------------------------ 配平表
SPEC_STAND_MALE = dict(
    pose="stand", gender="male",
    head_y0=1.432, head_k=1.0, head_top=1.700, jaw_k=1.0,
    neck_r=0.047, neck_h=0.086, neck_y=1.435,
    torso_w=0.330, torso_h=0.400, torso_d=0.252, torso_y=1.185, torso_bevel=0.045,
    yoke_w=0.430, yoke_h=0.105, yoke_y=1.355, yoke_bevel=0.028,
    shoulder_w=0.062, shoulder_h=0.078, shoulder_d=0.190, shoulder_x=0.196, shoulder_y=1.372,
    collar_stand_r=0.070, collar_stand_h=0.040, collar_stand_y=1.400,
    collar_inner_w=0.140, collar_inner_h=0.290, collar_inner_y=1.200,
    collar_x=0.150, collar_top=1.372, collar_bot=1.048,
    chest_fold=(-0.118, 1.292, 0.086, 1.120),
    sash_w=0.356, sash_h=0.088, sash_d=0.272, sash_y=1.020,
    knot_x=0.028, knot_y=1.014, knot_z=-0.150, knot_w=0.092, knot_h=0.100, knot_d=0.046,
    tail_top=(0.995, -0.150), tail_bot=(0.760, -0.232),
    sleeve_up=(0.204, 1.292, 0.004), sleeve_up_r=(0.082, 0.092), sleeve_up_h=0.190,
    sleeve_lo=(0.232, 1.048, 0.004), sleeve_lo_r=(0.112, 0.080), sleeve_lo_h=0.290,
    sleeve_tilt=0.12,
    cuff=(0.249, 0.898, 0.004), cuff_r=0.116, cuff_h=0.034,
    hand=(0.252, 0.866, 0.000),
    skirt_profile=[(0.300, 0.000), (0.306, 0.055), (0.246, 0.400), (0.196, 0.720), (0.132, 0.900)],
    hem_y=0.135, hem_r=0.310, hem_h=0.066,
    creases=[(0.0, 0.400, -0.262, 0.78)],
    feet=[(-0.092, -0.026), (0.050, -0.056)],
    boot_w=0.104, boot_h=0.086, boot_d=0.238,
)

SPEC_STAND_FEMALE = dict(
    pose="stand", gender="female",
    head_y0=1.36272, head_k=0.96, head_top=1.620, jaw_k=0.85,
    neck_r=0.043, neck_h=0.080, neck_y=1.330,
    torso_w=0.310, torso_h=0.380, torso_d=0.238, torso_y=1.148, torso_bevel=0.042,
    yoke_w=0.400, yoke_h=0.100, yoke_y=1.312, yoke_bevel=0.026,
    shoulder_w=0.058, shoulder_h=0.072, shoulder_d=0.178, shoulder_x=0.184, shoulder_y=1.330,
    collar_stand_r=0.064, collar_stand_h=0.038, collar_stand_y=1.358,
    collar_inner_w=0.130, collar_inner_h=0.276, collar_inner_y=1.164,
    collar_x=0.140, collar_top=1.330, collar_bot=1.000,
    chest_fold=(-0.108, 1.250, 0.078, 1.086),
    sash_w=0.334, sash_h=0.082, sash_d=0.258, sash_y=0.985,
    knot_x=0.026, knot_y=0.979, knot_z=-0.142, knot_w=0.086, knot_h=0.094, knot_d=0.044,
    tail_top=(0.962, -0.142), tail_bot=(0.730, -0.218),
    sleeve_up=(0.192, 1.256, 0.004), sleeve_up_r=(0.078, 0.086), sleeve_up_h=0.180,
    sleeve_lo=(0.218, 1.020, 0.004), sleeve_lo_r=(0.104, 0.076), sleeve_lo_h=0.276,
    sleeve_tilt=0.11,
    cuff=(0.234, 0.874, 0.004), cuff_r=0.108, cuff_h=0.032,
    hand=(0.237, 0.844, 0.000),
    skirt_profile=[(0.288, 0.000), (0.294, 0.052), (0.238, 0.380), (0.190, 0.690), (0.126, 0.858)],
    hem_y=0.132, hem_r=0.298, hem_h=0.064,
    creases=[(0.0, 0.385, -0.253, 0.78)],
    feet=[(-0.084, -0.024), (0.046, -0.054)],
    boot_w=0.098, boot_h=0.082, boot_d=0.226,
)

SPEC_SEAT_MALE = dict(
    pose="seated", gender="male",
    head_y0=0.452, head_k=0.92537, head_top=SEATED_LOCAL_TOP, jaw_k=1.0,
    neck_r=0.046, neck_h=0.062, neck_y=0.441,
    torso_w=0.328, torso_h=0.286, torso_d=0.250, torso_y=0.276, torso_bevel=0.042,
    yoke_w=0.412, yoke_h=0.098, yoke_y=0.376, yoke_bevel=0.026,
    shoulder_w=0.060, shoulder_h=0.074, shoulder_d=0.182, shoulder_x=0.188, shoulder_y=0.390,
    collar_stand_r=0.066, collar_stand_h=0.036, collar_stand_y=0.424,
    collar_inner_w=0.132, collar_inner_h=0.176, collar_inner_y=0.310,
    collar_x=0.138, collar_top=0.392, collar_bot=0.236,
    chest_fold=(-0.112, 0.352, 0.082, 0.262),
    sash_w=0.342, sash_h=0.076, sash_d=0.266, sash_y=0.196,
    knot_x=0.026, knot_y=0.190, knot_z=-0.146, knot_w=0.088, knot_h=0.094, knot_d=0.042,
    tail_y=0.176, tail_z=-0.226, tail_len=0.146,
    hip=(0.330, 0.200, 0.318, 0.100, -0.012),
    lap=(0.356, 0.170, 0.462, 0.085, -0.238),
    knee_w=0.160, knee_h=0.036, knee_d=0.080, knee_y=0.178, knee_z=-0.440,
    back_w=0.320, back_h=0.300, back_d=0.058, back_y=-0.150, back_z=0.150,
    drape_w=0.056, drape_h=0.330, drape_d=0.400, drape_x=0.176, drape_y=-0.150, drape_z=-0.110,
    shin_w=0.116, shin_h=0.430, shin_d=0.126, shin_x=0.092, shin_y=-0.160, shin_z=-0.372,
    boot_x=0.092, boot_z=-0.428, boot_w=0.112, boot_h=0.086, boot_d=0.234,
    lap_fold=(-0.010, -0.300),
    arm_shoulder=(0.152, 0.386, -0.004), arm_elbow=(0.190, 0.240, -0.096),
    arm_wrist=(0.146, 0.186, -0.292), hand=(0.148, 0.190, -0.318),
)

SPEC_SEAT_FEMALE = dict(
    pose="seated", gender="female",
    head_y0=0.4588, head_k=0.90, head_top=SEATED_LOCAL_TOP, jaw_k=0.85,
    neck_r=0.042, neck_h=0.058, neck_y=0.440,
    torso_w=0.310, torso_h=0.276, torso_d=0.238, torso_y=0.274, torso_bevel=0.040,
    yoke_w=0.392, yoke_h=0.094, yoke_y=0.370, yoke_bevel=0.024,
    shoulder_w=0.056, shoulder_h=0.070, shoulder_d=0.174, shoulder_x=0.178, shoulder_y=0.384,
    collar_stand_r=0.062, collar_stand_h=0.034, collar_stand_y=0.416,
    collar_inner_w=0.126, collar_inner_h=0.168, collar_inner_y=0.306,
    collar_x=0.132, collar_top=0.384, collar_bot=0.238,
    chest_fold=(-0.106, 0.346, 0.076, 0.258),
    sash_w=0.326, sash_h=0.072, sash_d=0.254, sash_y=0.194,
    knot_x=0.024, knot_y=0.188, knot_z=-0.140, knot_w=0.084, knot_h=0.090, knot_d=0.040,
    tail_y=0.174, tail_z=-0.218, tail_len=0.140,
    hip=(0.310, 0.196, 0.300, 0.098, -0.012),
    lap=(0.336, 0.166, 0.446, 0.083, -0.232),
    knee_w=0.150, knee_h=0.034, knee_d=0.076, knee_y=0.174, knee_z=-0.424,
    back_w=0.300, back_h=0.290, back_d=0.056, back_y=-0.145, back_z=0.142,
    drape_w=0.054, drape_h=0.320, drape_d=0.386, drape_x=0.166, drape_y=-0.145, drape_z=-0.108,
    shin_w=0.110, shin_h=0.420, shin_d=0.120, shin_x=0.086, shin_y=-0.156, shin_z=-0.362,
    boot_x=0.086, boot_z=-0.416, boot_w=0.106, boot_h=0.082, boot_d=0.226,
    lap_fold=(-0.010, -0.292),
    arm_shoulder=(0.144, 0.380, -0.004), arm_elbow=(0.180, 0.236, -0.094),
    arm_wrist=(0.138, 0.184, -0.286), hand=(0.140, 0.188, -0.310),
)

SPECS = {
    ("male", "stand"): SPEC_STAND_MALE,
    ("female", "stand"): SPEC_STAND_FEMALE,
    ("male", "seated"): SPEC_SEAT_MALE,
    ("female", "seated"): SPEC_SEAT_FEMALE,
}


def head_band(gender, pose):
    """头/脸所在的高度区间（three y），给导入回读校验用：鼻尖、眼睛必须落在这里且朝 -Z。"""
    s = SPECS[(gender, pose)]
    k = s["head_k"]
    return (s["head_y0"] + 0.060 * k, s["head_y0"] + 0.215 * k)


def build_adventurer(gender, pose):
    """按（性别, 姿态）拼出整只角色的物件列表，交给 build_actors.py 合并导出。"""
    s = SPECS[(gender, pose)]
    parts = []
    parts += _torso(s)
    parts += _sash(s)
    parts += _head(s)
    parts += _hair_male(s) if gender == "male" else _hair_female(s)
    if pose == "stand":
        parts += _stand_arms(s)
        parts += _stand_lower(s)
    else:
        parts += _seat_arms(s)
        parts += _seat_lower(s)
    return parts
