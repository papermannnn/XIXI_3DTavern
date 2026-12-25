"""构建场所套件（venue_kit）全部 .glb 资产 + assets/manifest-venue.json。

用法（无头）：
  blender --background --factory-startup --python tools/blender/build_venue.py -- --out assets/gltf

产物：
  assets/gltf/SM_tea_table_L0.glb    矮茶桌 1.0×0.55×0.8
  assets/gltf/SM_cushion_L0.glb      蒲团 Ø0.5 坐高 0.12
  assets/gltf/SM_tea_set_L0.glb      茶具（托盘+壶+两杯）0.4×0.3×0.4
  assets/gltf/SM_pool_rim_L0.glb     八角泉池外沿 Ø3.2/Ø2.6 高 0.45
  assets/gltf/SM_water_L0.glb        池水 Ø2.6 厚 0.06（原点在水面）
  assets/gltf/SM_pool_large_L0.glb   大池 8.0×6.0 高 0.45 壁厚 0.3
  assets/gltf/SM_bed_L0.glb          洞府床 2.0×0.9 床面 0.45 床头板 0.85
  assets/gltf/SM_desk_L0.glb         百艺阁案位 1.2×0.6 案面 0.78
  assets/gltf/SM_screen_L0.glb       折叠屏风 1.8×1.9 三扇
  assets/gltf/SM_bamboo_L0.glb       竹丛 5 竿 最高 3.2
  assets/gltf/SM_rock_L0.glb         景观石 0.9×0.7×0.8
  assets/gltf/SM_steam_L0.glb        蒸汽柱 Ø0.5→0.9 高 1.2
  assets/manifest-venue.json         资产清单（结构同 assets/manifest.json）

脚本幂等：--factory-startup + reset_scene() 清场，重复执行产物一致。
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from lib_build import Manifest, export_asset, out_dir, reset_scene  # noqa: E402
import kit_venue as V  # noqa: E402


# (asset_key, 构造函数, note, ground, center)
ASSETS = [
    ("SM_tea_table_L0", V.build_tea_table, "茶桌 1.0×0.8 桌面高0.55", True, True),
    ("SM_cushion_L0", V.build_cushion, "蒲团 Ø0.5 坐高0.12", True, True),
    ("SM_tea_set_L0", V.build_tea_set, "茶具 托盘+壶+两杯 0.4×0.4", True, True),
    ("SM_pool_rim_L0", V.build_pool_rim, "八角石砌泉池 外Ø3.2 内Ø2.6 高0.45", True, True),
    ("SM_water_L0", V.build_water, "池水 Ø2.6 厚0.06 原点在水面", False, True),
    ("SM_pool_large_L0", V.build_pool_large, "大池 8.0×6.0 高0.45 壁厚0.3 切角", True, True),
    ("SM_bed_L0", V.build_bed, "洞府床 2.0×0.9 床面0.45 床头板0.85", True, True),
    ("SM_desk_L0", V.build_desk, "百艺阁案位 1.2×0.6 案面0.78 笔架+卷轴", True, True),
    ("SM_screen_L0", V.build_screen, "折叠屏风 1.8×1.9 三扇", True, True),
    ("SM_bamboo_L0", V.build_bamboo, "竹丛 5竿 最高3.2 带叶面片", True, True),
    ("SM_rock_L0", V.build_rock, "景观石 0.9×0.7×0.8 低模多面体", True, True),
    ("SM_steam_L0", V.build_steam, "蒸汽柱 Ø0.5→0.9 高1.2 半透明自发光", True, True),
]


def main():
    out = out_dir()
    reset_scene()
    m = Manifest("venue_kit")
    for key, builder, note, ground, center in ASSETS:
        export_asset(builder(), key, m, None, out, note, ground=ground, center=center)
    manifest_path = os.path.join(os.path.dirname(out), "manifest-venue.json")
    m.write(manifest_path)
    print("[done] glb -> %s" % out)


if __name__ == "__main__":
    main()
