"""构建建筑门面（town_facade）全部 .glb 资产 + assets/manifest-facade.json。

用法（无头）：
  blender --background --factory-startup --python tools/blender/build_facade.py -- --out assets/gltf

产物：
  assets/gltf/SM_facade_locked_L0.glb      未建   6.0×5.0 高 1.35（石基+四角木桩+木牌）
  assets/gltf/SM_facade_building_L0.glb    建造中 6.0×5.0 高 4.20（脚手架+夯土墙+斜撑）
  assets/gltf/SM_facade_built_L0.glb       已建成 6.0×5.0 高 4.60（石基/木骨墙/坡屋顶/门/窗/灯笼）
  assets/gltf/SM_facade_upgrading_L0.glb   升级中 6.0×5.0 高 4.80（围挡布+脚手架+苫布）
  assets/gltf/SM_plot_stake_L0.glb         地块标桩 0.5×0.5 高 1.2（木桩+斜挂木牌）
  assets/manifest-facade.json              资产清单（结构同 assets/manifest.json）

四态门面的 x/z 占地严格一致（都是 6.0×5.0），只有总高不同：1.35 / 4.20 / 4.60 / 4.80。
原点在底面中心（落地脚点），正面朝 three.js -Z，前端 position.copy() 即可贴地。

脚本幂等：--factory-startup + reset_scene() 清场，重复执行产物一致。
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from lib_build import Manifest, export_asset, out_dir, reset_scene  # noqa: E402
import kit_facade as F  # noqa: E402


# (asset_key, 构造函数, note)
ASSETS = [
    ("SM_facade_locked_L0", F.build_locked, "未建 石基0.3+四角木桩+木牌 6.0×5.0 高1.35"),
    ("SM_facade_building_L0", F.build_building, "建造中 脚手架+夯土墙2.2+斜撑 6.0×5.0 高4.20"),
    ("SM_facade_built_L0", F.build_built, "已建成 石基+木骨墙+坡屋顶+双扇门+两窗+灯笼 6.0×5.0 高4.60"),
    ("SM_facade_upgrading_L0", F.build_upgrading, "升级中 围挡布+脚手架+屋顶苫布 6.0×5.0 高4.80"),
    ("SM_plot_stake_L0", F.build_plot_stake, "地块标桩 木桩+斜挂木牌 0.5×0.5 高1.2"),
]


def main():
    out = out_dir()
    reset_scene()
    m = Manifest("town")
    # center=False：几何本来就按 x/z 居中建，保留世界原点，占地包围盒才严格 6.0×5.0
    for key, builder, note in ASSETS:
        export_asset(builder(), key, m, None, out, note, ground=True, center=False)
    manifest_path = os.path.join(os.path.dirname(out), "manifest-facade.json")
    m.write(manifest_path)
    print("[done] glb -> %s" % out)


if __name__ == "__main__":
    main()
