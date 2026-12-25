"""修仙酒馆 · 灵兽资产套件（四足 / 禽类）。

尺寸锚点（doc/04-资产与坐标规范.md §5，阶段 D3 灵兽程序化外观）：
  * SM_beast_quad_L0  四足灵兽（狐/犬形）：身体 0.9 长（鼻尖→臀）× 0.45 高 × 0.34 宽，
                      四条腿 0.30 高，总高 0.75（含耳尖）、总长 1.15（含翘尾）。
  * SM_beast_bird_L0  禽类灵兽（鹤形）：身体 0.55 长 × 0.35 高，两条细长腿 0.43，
                      长颈 + 尖喙 + 收拢双翼 + 尾羽，总高 1.05（含头顶羽冠）。
两者都是「四脚 / 两脚着地」：原点在落地脚点，min.y = 0。

坐标：three.js 约定（x 右，y 上，正面朝 -Z），经 lib_build.P() 换算进 Blender。
外观口径：低模 flat shading + 纯色材质，靠硬边与 1 段倒角出形；不捏脸、不贴图。

材质名是前端换色的契约，不要改（前端按材质名换 hue / pattern）：
  M_fur       主毛色（身体、头、腿）
  M_fur_dark  花纹/斑纹（背部斑块、尾尖、耳内、翼尖、羽冠）
  M_horn      角/喙/爪（硬质部位）
  M_eye       眼睛（自发光 0.6）
"""

import math

import bpy

from lib_build import PALETTE, beam_between, box, cyl

# lib_build.PALETTE 里没有灵兽色，这里运行时注入（材质名 = "M_" + key）。
BEAST_PALETTE = {
    "fur":      ("#b8895c", 0.92, 0.00, 0.0),   # 主毛色：赤褐（狐/犬）
    "fur_dark": ("#6d4a32", 0.94, 0.00, 0.0),   # 斑纹：深褐
    "horn":     ("#d9cdb6", 0.40, 0.10, 0.0),   # 角 / 喙 / 爪：骨白
    "eye":      ("#f2d98a", 0.28, 0.00, 0.6),   # 眼睛：自发光 0.6
}
PALETTE.update(BEAST_PALETTE)

# 前端按名字换色，槽序固定，不要改。
MATERIALS = ["M_fur", "M_fur_dark", "M_horn", "M_eye"]


# ------------------------------------------------------------------ 小工具
def _barrel(name, r, length, height, loc, material, segments=8, r_front=None):
    """沿 three +Z 的卧式桶身（前 -Z / 后 +Z），height 是 three Y 方向总高。

    圆柱先按 local Z 建再绕 X 转 90°：local X -> three X，local Y -> three Y，
    所以直接缩放 local Y 就能把圆截面压成椭圆（身体比宽度高）。
    """
    front = r if r_front is None else r_front
    ob = cyl(name, front, r, length, loc, material, segments=segments,
             rot=(math.pi * 0.5, 0.0, 0.0))
    k = height / (2.0 * max(front, r))
    for v in ob.data.vertices:
        v.co.y *= k
    return ob


def order_materials(ob, order=None):
    """把合并后的材质槽重排成固定顺序（join 的槽序不稳定，前端按名字换色要稳定）。

    先按旧槽号重映射 polygon.material_index，再就地替换槽位，
    避免 materials.clear() 把索引夹到 0 丢信息。
    """
    order = list(order or MATERIALS)
    mats = list(ob.data.materials)
    names = [m.name if m else "" for m in mats]
    missing = [n for n in order if n not in names]
    if missing:
        raise RuntimeError("材质槽缺失: %s（现有 %s）" % (missing, names))
    new = [bpy.data.materials[n] for n in order]
    new += [m for m in mats if m and m.name not in order]
    src = [names.index(m.name) for m in new]          # 新槽 j <- 旧槽 src[j]
    remap = {src[j]: j for j in range(len(new))}
    for poly in ob.data.polygons:
        poly.material_index = remap[poly.material_index]
    for j, m in enumerate(new):
        ob.data.materials[j] = m
    return [m.name for m in ob.data.materials]


# ================================================================== 四足灵兽
# 落地脚点 y = 0；正面 -Z（鼻尖在 -0.575，翘尾尖在 +0.57 左右 -> 总长 1.15）。
QUAD = {
    # 躯干：沿 z 的卧式桶身（前 -z / 后 +z），0.66 长 x 0.44 高 x 0.34 宽
    "body_z": (-0.320, 0.340),
    "body_y": (0.260, 0.700),
    "body_r": 0.170,
    # 背部深色环带（略大于躯干 -> 凸起的花纹，不是贴片）
    "band_z": (-0.100, 0.040),
    "band_r": 0.178,
    # 颈 / 头 / 吻 / 鼻
    "neck_y": 0.615, "neck_z": -0.300, "neck_w": 0.200, "neck_h": 0.170, "neck_d": 0.150,
    "head_y": 0.620, "head_z": -0.375, "head_w": 0.210, "head_h": 0.170, "head_d": 0.200,
    "muzzle_y": 0.575, "muzzle_z": -0.515, "muzzle_w": 0.115, "muzzle_h": 0.100, "muzzle_d": 0.090,
    "nose_y": 0.585, "nose_z": -0.5625, "nose_w": 0.060, "nose_h": 0.050, "nose_d": 0.030,
    # 眼 / 耳（耳内深色）
    "eye_x": 0.080, "eye_y": 0.655, "eye_z": -0.490, "eye_w": 0.045, "eye_h": 0.038, "eye_d": 0.030,
    "ear_x": 0.072, "ear_y": 0.700, "ear_z": -0.360, "ear_r": 0.055, "ear_h": 0.090,
    "ear_tilt": 0.200, "ear_back": 0.150,
    "inner_x": 0.072, "inner_y": 0.688, "inner_z": -0.372,
    "inner_w": 0.046, "inner_h": 0.052, "inner_d": 0.016,
    # 四腿：大腿 + 脚掌 + 爪尖（爪是 M_horn）
    "leg_x": 0.125, "leg_fz": -0.200, "leg_bz": 0.220,
    "thigh_y": 0.2075, "thigh_w": 0.115, "thigh_h": 0.185, "thigh_d": 0.135,
    "paw_y": 0.065, "paw_w": 0.105, "paw_h": 0.130, "paw_d": 0.150,
    "claw_y": 0.0225, "claw_w": 0.085, "claw_h": 0.045, "claw_d": 0.060,
    # 尾巴：两段向上翘，尾尖深色
    "tail_a": (0.0, 0.560, 0.300),
    "tail_b": (0.0, 0.640, 0.420),
    "tail_c": (0.0, 0.700, 0.552),
    "tail_t0": 0.100, "tail_t1": 0.075,
    # 背部斑块（底面贴住桶身顶面，只凸出 8mm）
    "patch_y": 0.690, "patch_w": 0.155, "patch_h": 0.036,
    "patch_a_z": -0.150, "patch_a_d": 0.170,
    "patch_b_z": 0.150, "patch_b_d": 0.130,
}


def _quad_legs(q):
    parts = []
    for z in (q["leg_fz"], q["leg_bz"]):
        for sx in (-1, 1):
            tag = "%s%s" % ("f" if z < 0 else "b", "r" if sx > 0 else "l")
            parts.append(box("thigh_" + tag, (q["thigh_w"], q["thigh_h"], q["thigh_d"]),
                             (sx * q["leg_x"], q["thigh_y"], z), "fur", bevel=0.014))
            parts.append(box("paw_" + tag, (q["paw_w"], q["paw_h"], q["paw_d"]),
                             (sx * q["leg_x"], q["paw_y"], z), "fur", bevel=0.014))
            claw_z = z - (q["paw_d"] * 0.5 + q["claw_d"] * 0.5 - 0.010)
            parts.append(box("claw_" + tag, (q["claw_w"], q["claw_h"], q["claw_d"]),
                             (sx * q["leg_x"], q["claw_y"], claw_z), "horn", bevel=0.0))
    return parts


def _quad_head(q):
    parts = [
        box("neck", (q["neck_w"], q["neck_h"], q["neck_d"]),
            (0.0, q["neck_y"], q["neck_z"]), "fur", bevel=0.020),
        box("head", (q["head_w"], q["head_h"], q["head_d"]),
            (0.0, q["head_y"], q["head_z"]), "fur", bevel=0.030),
        box("muzzle", (q["muzzle_w"], q["muzzle_h"], q["muzzle_d"]),
            (0.0, q["muzzle_y"], q["muzzle_z"]), "fur", bevel=0.020),
        box("nose", (q["nose_w"], q["nose_h"], q["nose_d"]),
            (0.0, q["nose_y"], q["nose_z"]), "horn", bevel=0.0),
    ]
    for sx in (-1, 1):
        tag = "r" if sx > 0 else "l"
        parts.append(box("eye_" + tag, (q["eye_w"], q["eye_h"], q["eye_d"]),
                         (sx * q["eye_x"], q["eye_y"], q["eye_z"]), "eye", bevel=0.0))
        # 四棱锥耳朵：底 r=0.055、尖顶收到总高 0.75；向外 + 向后各倾一点
        parts.append(cyl("ear_" + tag, q["ear_r"], 0.0, q["ear_h"],
                         (sx * q["ear_x"], q["ear_y"], q["ear_z"]), "fur", segments=4,
                         rot=(q["ear_back"], 0.0, -sx * q["ear_tilt"])))
        parts.append(box("ear_inner_" + tag, (q["inner_w"], q["inner_h"], q["inner_d"]),
                         (sx * q["inner_x"], q["inner_y"], q["inner_z"]), "fur_dark", bevel=0.0))
    return parts


def _quad_tail(q):
    return [
        beam_between("tail_lo", q["tail_a"], q["tail_b"], q["tail_t0"], "fur", 0.012),
        beam_between("tail_tip", q["tail_b"], q["tail_c"], q["tail_t1"], "fur_dark", 0.010),
        box("patch_a", (q["patch_w"], q["patch_h"], q["patch_a_d"]),
            (0.0, q["patch_y"], q["patch_a_z"]), "fur_dark", bevel=0.012),
        box("patch_b", (q["patch_w"], q["patch_h"], q["patch_b_d"]),
            (0.0, q["patch_y"], q["patch_b_z"]), "fur_dark", bevel=0.012),
    ]


def build_quad():
    """四足灵兽（狐/犬形）：躯干 + 四条腿 + 前伸的头 + 上翘尾巴 + 两只耳朵。"""
    q = QUAD
    bh = q["body_y"][1] - q["body_y"][0]
    by = (q["body_y"][0] + q["body_y"][1]) * 0.5
    bz = (q["body_z"][0] + q["body_z"][1]) * 0.5
    band_h = bh * q["band_r"] / q["body_r"]
    parts = [
        _barrel("body", q["body_r"], q["body_z"][1] - q["body_z"][0], bh,
                (0.0, by, bz), "fur"),
        _barrel("band", q["band_r"], q["band_z"][1] - q["band_z"][0], band_h,
                (0.0, by, (q["band_z"][0] + q["band_z"][1]) * 0.5), "fur_dark"),
    ]
    parts += _quad_legs(q)
    parts += _quad_head(q)
    parts += _quad_tail(q)
    return parts


# ================================================================== 禽类灵兽
# 落地脚点 y = 0；正面 -Z（喙尖在 -0.51，尾羽在 +0.44）。
BIRD = {
    # 身体：0.55 长 x 0.35 高 x 0.23 宽
    "body_z": (-0.245, 0.305),
    "body_y": (0.425, 0.775),
    "body_r": 0.115,
    "band_z": (-0.075, 0.020),
    "band_r": 0.121,
    # 长颈：两段，前倾上探
    "neck_a": (0.0, 0.720, -0.190),
    "neck_b": (0.0, 0.855, -0.255),
    "neck_c": (0.0, 0.955, -0.275),
    "neck_t0": 0.078, "neck_t1": 0.066,
    # 头 / 羽冠（深色）/ 尖喙（M_horn）/ 眼
    "head_y": 0.985, "head_z": -0.295, "head_w": 0.095, "head_h": 0.095, "head_d": 0.125,
    "crest_y": 1.036, "crest_z": -0.300, "crest_w": 0.075, "crest_h": 0.028, "crest_d": 0.100,
    "beak_y": 0.975, "beak_z": -0.4325, "beak_r": 0.042, "beak_len": 0.150,
    "eye_x": 0.050, "eye_y": 0.995, "eye_z": -0.325,
    "eye_w": 0.018, "eye_h": 0.028, "eye_d": 0.032,
    # 收拢的双翼：主翼 + 深色翼尖（翼尖压到尾羽上）
    "wing_x": 0.118, "wing_y": 0.615, "wing_z": 0.035,
    "wing_w": 0.045, "wing_h": 0.160, "wing_d": 0.340,
    "wing_tilt": 0.140, "wing_splay": 0.100,
    "wtip_x": 0.105, "wtip_y": 0.575, "wtip_z": 0.250,
    "wtip_w": 0.040, "wtip_h": 0.120, "wtip_d": 0.200,
    "wtip_tilt": 0.220, "wtip_splay": 0.060,
    # 尾羽：中羽 + 两片深色侧羽（扇形）
    "tail_y": 0.600, "tail_z": 0.340, "tail_w": 0.075,
    "tail_h": 0.022, "tail_d": 0.190, "tail_tilt": 0.100,
    "stail_x": 0.052, "stail_y": 0.612, "stail_z": 0.330,
    "stail_w": 0.070, "stail_h": 0.020, "stail_d": 0.170, "stail_splay": 0.180,
    # 细长腿 + 脚掌 + 三趾（趾是 M_horn）
    "leg_x": 0.075, "leg_z": 0.060, "shank_r": 0.022, "shank_y": 0.265, "shank_h": 0.350,
    "foot_y": 0.015, "foot_z": 0.015, "foot_w": 0.075, "foot_h": 0.030, "foot_d": 0.085,
    "toe_y": 0.013, "toe_z": -0.055, "toe_w": 0.032, "toe_h": 0.026, "toe_d": 0.105,
    "side_y": 0.012, "side_z": -0.030, "side_w": 0.030, "side_h": 0.024, "side_d": 0.080,
    "side_x": 0.038, "side_rot": 0.600,
}


def _bird_neck(b):
    return [
        beam_between("neck_lo", b["neck_a"], b["neck_b"], b["neck_t0"], "fur", 0.010),
        beam_between("neck_hi", b["neck_b"], b["neck_c"], b["neck_t1"], "fur", 0.010),
    ]


def _bird_head(b):
    parts = [
        box("head", (b["head_w"], b["head_h"], b["head_d"]),
            (0.0, b["head_y"], b["head_z"]), "fur", bevel=0.020),
        box("crest", (b["crest_w"], b["crest_h"], b["crest_d"]),
            (0.0, b["crest_y"], b["crest_z"]), "fur_dark", bevel=0.0),
        # 尖喙：四棱锥，尖端朝 -Z（rot=-90° 让 local +Z 指向 three -Z）
        cyl("beak", b["beak_r"], 0.0, b["beak_len"],
            (0.0, b["beak_y"], b["beak_z"]), "horn", segments=4,
            rot=(-math.pi * 0.5, 0.0, 0.0)),
    ]
    for sx in (-1, 1):
        parts.append(box("eye_%s" % ("r" if sx > 0 else "l"),
                         (b["eye_w"], b["eye_h"], b["eye_d"]),
                         (sx * b["eye_x"], b["eye_y"], b["eye_z"]), "eye", bevel=0.0))
    return parts


def _bird_wings(b):
    parts = []
    for sx in (-1, 1):
        tag = "r" if sx > 0 else "l"
        # 主翼：贴着桶身侧面，尾端略下垂（绕 X 转）；绕 Z 微外张
        parts.append(box("wing_" + tag, (b["wing_w"], b["wing_h"], b["wing_d"]),
                         (sx * b["wing_x"], b["wing_y"], b["wing_z"]), "fur",
                         rot=(b["wing_tilt"], 0.0, -sx * b["wing_splay"]), bevel=0.014))
        parts.append(box("wing_tip_" + tag, (b["wtip_w"], b["wtip_h"], b["wtip_d"]),
                         (sx * b["wtip_x"], b["wtip_y"], b["wtip_z"]), "fur_dark",
                         rot=(b["wtip_tilt"], 0.0, -sx * b["wtip_splay"]), bevel=0.012))
    return parts


def _bird_tail(b):
    parts = [box("tail_mid", (b["tail_w"], b["tail_h"], b["tail_d"]),
                 (0.0, b["tail_y"], b["tail_z"]), "fur",
                 rot=(b["tail_tilt"], 0.0, 0.0), bevel=0.008)]
    for sx in (-1, 1):
        parts.append(box("tail_side_%s" % ("r" if sx > 0 else "l"),
                         (b["stail_w"], b["stail_h"], b["stail_d"]),
                         (sx * b["stail_x"], b["stail_y"], b["stail_z"]), "fur_dark",
                         rot=(b["tail_tilt"], sx * b["stail_splay"], 0.0), bevel=0.008))
    return parts


def _bird_legs(b):
    parts = []
    for sx in (-1, 1):
        tag = "r" if sx > 0 else "l"
        # 细长腿：上粗下细的六棱柱，插进身体底面
        parts.append(cyl("shank_" + tag, b["shank_r"], b["shank_r"] * 0.85, b["shank_h"],
                         (sx * b["leg_x"], b["shank_y"], b["leg_z"]), "fur", segments=6))
        parts.append(box("foot_" + tag, (b["foot_w"], b["foot_h"], b["foot_d"]),
                         (sx * b["leg_x"], b["foot_y"], b["foot_z"]), "fur", bevel=0.008))
        parts.append(box("toe_mid_" + tag, (b["toe_w"], b["toe_h"], b["toe_d"]),
                         (sx * b["leg_x"], b["toe_y"], b["toe_z"]), "horn", bevel=0.0))
        for s2 in (-1, 1):
            parts.append(box("toe_%s%s" % (tag, "r" if s2 > 0 else "l"),
                             (b["side_w"], b["side_h"], b["side_d"]),
                             (sx * b["leg_x"] + s2 * b["side_x"], b["side_y"], b["side_z"]),
                             "horn", rot=(0.0, -s2 * b["side_rot"], 0.0), bevel=0.0))
    return parts


def build_bird():
    """禽类灵兽（鹤形）：身体 + 两条细长腿 + 长颈 + 尖喙 + 收拢双翼 + 尾羽。"""
    b = BIRD
    bh = b["body_y"][1] - b["body_y"][0]
    by = (b["body_y"][0] + b["body_y"][1]) * 0.5
    bz = (b["body_z"][0] + b["body_z"][1]) * 0.5
    band_h = bh * b["band_r"] / b["body_r"]
    parts = [
        _barrel("body", b["body_r"], b["body_z"][1] - b["body_z"][0], bh,
                (0.0, by, bz), "fur"),
        _barrel("band", b["band_r"], b["band_z"][1] - b["band_z"][0], band_h,
                (0.0, by, (b["band_z"][0] + b["band_z"][1]) * 0.5), "fur_dark"),
    ]
    parts += _bird_neck(b)
    parts += _bird_head(b)
    parts += _bird_wings(b)
    parts += _bird_tail(b)
    parts += _bird_legs(b)
    return parts
