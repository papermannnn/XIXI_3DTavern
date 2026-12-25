"""构建大堂全部 .glb 资产 + assets/manifest.json。

用法（无头）：
  blender --background --factory-startup --python tools/blender/build_hall.py -- --out assets/gltf

产物：
  assets/gltf/SM_*.glb        单件资产（原点在落地脚点，正面朝 three.js -Z）
  assets/gltf/SM_tavern_hall_shell_L0.glb   建筑壳合批版（首屏一次加载）
  assets/manifest.json        资产清单
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from mathutils import Matrix  # noqa: E402

from lib_build import (  # noqa: E402
    Manifest, P, export_asset, export_glb, join, out_dir, reset_scene, set_origin_floor,
)
import kit_hall as K  # noqa: E402


def placed(objs, x, y, z, yaw):
    """把一组物体整体摆到 (x,y,z) 并绕竖直轴旋转 yaw（弧度，three 语义）。"""
    M = Matrix.Translation(P(x, y, z)) @ Matrix.Rotation(yaw, 4, "Z")
    for ob in objs:
        ob.matrix_world = M @ ob.matrix_world
    return objs


def yaw_to(dx, dz):
    """让「正面 -Z」朝向 (dx,dz) 的 yaw。"""
    return math.atan2(-dx, -dz)


def build_shell():
    """建筑壳：地板 + 三面墙 + 前墙 + 顶棚 + 门 + 窗。"""
    parts = []
    parts += K.build_floor()
    parts += placed(K.build_wall_back(), 0, 0, -7.4, 0.0)
    parts += placed(K.build_wall_side(), -12.8, 0, 1.5, math.pi / 2)
    parts += placed(K.build_wall_side(), 12.8, 0, 1.5, -math.pi / 2)
    parts += placed(K.build_wall_front(), 0, 0, 10.4, math.pi)
    parts += K.build_ceiling()
    parts += placed(K.build_door(), 0, 0, 10.38, math.pi)
    for x, z in ((-6.2, 10.34), (6.2, 10.34)):
        parts += placed(K.build_window(), x, 1.55, z, math.pi)
    for z in (2.6, 6.6):
        parts += placed(K.build_window(), -12.74, 1.55, z, -math.pi / 2)
    for z in (2.6, 6.6):
        parts += placed(K.build_window(), 12.74, 1.55, z, math.pi / 2)
    return parts


def main():
    out = out_dir()
    reset_scene()
    m = Manifest("tavern_hall")

    export_asset(K.build_floor(), "SM_floor_L0", m, None, out, "木地板+门槛石")
    export_asset(K.build_wall_back(), "SM_wall_back_L0", m, None, out, "后墙 26m")
    export_asset(K.build_wall_side(), "SM_wall_side_L0", m, None, out, "侧墙 17.8m")
    export_asset(K.build_wall_front(), "SM_wall_front_L0", m, None, out, "前墙带门洞")
    export_asset(K.build_ceiling(), "SM_ceiling_L0", m, None, out, "顶棚+椽+檩")
    export_asset(K.build_beam(), "SM_beam_L0", m, None, out, "横梁 25.2m", ground=False)
    export_asset(K.build_door(), "SM_door_L0", m, None, out, "双扇木门 3.4×3.95")
    export_asset(K.build_window(), "SM_window_L0", m, None, out, "格子窗 2.4×3.0")
    export_asset(K.build_stairs(), "SM_stairs_L0", m, None, out, "六级台阶")
    export_asset(K.build_hearth(), "SM_hearth_L0", m, None, out, "石砌壁炉")
    export_asset(K.build_board(), "SM_board_L0", m, None, out, "告示板")
    export_asset(K.build_bar_counter(), "SM_bar_counter_L0", m, None, out, "吧台 8.4×1.1")
    export_asset(K.build_bar_backbar(), "SM_bar_backbar_L0", m, None, out, "后柜+酒架+酒瓶")
    export_asset(K.build_bar_shelf(), "SM_bar_shelf_L0", m, None, out, "壁挂酒架")
    export_asset(K.build_stool(), "SM_stool_L0", m, None, out, "吧凳 坐高0.70")
    # 单椅非对称（靠背在 +Z）：按包围盒居中，让原点落在坐面中心，与坐姿角色原点/朝向对齐。
    export_asset(K.build_chair(), "SM_chair_L0", m, None, out, "单椅 坐高0.46", bbox_center=True)
    export_asset(K.build_table_pair(), "SM_table_pair_L0", m, None, out, "双人桌 1.2×0.8")
    export_asset(K.build_table_round(), "SM_table_round_L0", m, None, out, "圆桌 Ø1.2")
    export_asset(K.build_tableware(), "SM_tableware_L0", m, None, out, "壶+杯+托盘")
    export_asset(K.build_lantern(), "SM_lantern_L0", m, None, out, "灯笼 挂高4.5", ground=False)
    export_asset(K.build_barrel(), "SM_barrel_L0", m, None, out, "酒桶")
    export_asset(K.build_jar(), "SM_jar_L0", m, None, out, "酒坛")
    export_asset(K.build_rug(), "SM_rug_L0", m, None, out, "地毯")
    export_asset(K.build_plaque(), "SM_plaque_L0", m, None, out, "匾额", ground=False)

    # 合批壳
    shell = join(build_shell(), "SM_tavern_hall_shell_L0")
    set_origin_floor(shell, ground=True, center=False)
    export_glb([shell], os.path.join(out, "SM_tavern_hall_shell_L0.glb"))
    m.add(shell, "SM_tavern_hall_shell_L0", note="建筑壳合批（地板/墙/顶/门/窗）")

    manifest_path = os.path.join(os.path.dirname(out), "manifest.json")
    m.write(manifest_path)
    print("[done] glb -> %s" % out)


if __name__ == "__main__":
    main()
