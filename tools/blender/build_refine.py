"""构建五景精修套件：assets/gltf/SM_*.glb + assets/manifest-refine.json.

用法：blender --background --factory-startup --python tools/blender/build_refine.py -- --out assets/gltf
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib_build import Manifest, export_asset, out_dir, reset_scene  # noqa: E402
import kit_refine as R  # noqa: E402

# (asset_key, builder, note, ground, center)
ASSETS = [
    # 大堂
    ("SM_hall_column_L0", R.build_hall_column, "朱漆立柱与石础 4.4m", True, False),
    ("SM_hall_entry_beam_L0", R.build_hall_entry_beam, "入口横梁+匾额（局部顶=0）", False, False),
    ("SM_hall_bar_canopy_L0", R.build_hall_bar_canopy, "吧台雨棚+三盏吊灯（局部顶=0）", False, False),
    ("SM_hall_runner_L0", R.build_hall_runner, "靛蓝金边地毯 3.1×7.4", True, False),
    ("SM_hall_banner_L0", R.build_hall_banner, "青绿宗门壁挂（局部顶=0）", False, False),
    ("SM_hall_kettle_bench_L0", R.build_hall_kettle_bench, "炉边温酒案+铁壶", True, False),
    ("SM_hall_firewood_L0", R.build_hall_firewood, "炉边柴堆", True, False),
    # 茶舍
    ("SM_floor_tea_L0", R.build_floor_tea, "茶舍青石/木砖地面 27.6×19.8", True, False),
    ("SM_tea_house_shell_L0", R.build_tea_house_shell, "云梦茶寮木构屋架+纸窗+大观景窗", True, False),
    ("SM_tea_backdrop_L0", R.build_tea_backdrop, "青绿山水剪影窗景 12×4", False, False),
    ("SM_tea_front_scene_L0", R.build_tea_front_scene, "茶寮门外庭院远景：石槛/前院/石灯/远山", False, False),
    ("SM_tea_moon_window_L0", R.build_tea_moon_window, "月洞窗框 Ø3.1", False, False),
    ("SM_tea_window_bench_L0", R.build_tea_window_bench, "临窗茶榻+话本+茶具", True, False),
    ("SM_tea_counter_L0", R.build_tea_counter, "茶博士柜台+茶罐墙+铜壶", True, False),
    ("SM_tea_rill_basin_L0", R.build_tea_rill_basin, "临水茶席水渠石沿 2.1×9.2", True, False),
    ("SM_tea_table_round_L0", R.build_tea_table_round, "圆形矮茶桌 Ø1.2 高0.55", True, False),
    ("SM_tea_table_long_L0", R.build_tea_table_long, "长条茶桌 1.38×0.8 高0.55", True, False),
    ("SM_tea_screen_jade_L0", R.build_tea_screen_jade, "青绿三扇茶屏 2.6×2.45", True, False),
    ("SM_tea_lantern_L0", R.build_tea_lantern, "纸灯笼（局部顶=0）", False, False),
    ("SM_tea_blind_L0", R.build_tea_blind, "竹帘 2.7×1.7（局部顶=0）", False, False),
    ("SM_cushion_jade_L0", R.build_cushion_jade, "青玉蒲团 Ø0.5", True, False),
    ("SM_cushion_gold_L0", R.build_cushion_gold, "暖金蒲团 Ø0.5", True, False),
    ("SM_tea_gate_L0", R.build_tea_gate, "茶寮入口门楼", True, False),
    ("SM_tea_rug_L0", R.build_tea_rug, "茶席地毯 2.85×2.85", True, False),
    ("SM_tea_lotus_L0", R.build_tea_lotus, "水渠睡莲小景", True, False),
    # 灵泉
    ("SM_floor_spring_L0", R.build_floor_spring, "灵泉湿石地面 27.6×19.8", True, False),
    ("SM_spring_cliff_shell_L0", R.build_spring_cliff_shell, "雾中灵泉崖壁围合+天然拱门", True, False),
    ("SM_spring_far_peaks_L0", R.build_spring_far_peaks, "拱门外青绿远山剪影", False, False),
    ("SM_spring_entry_rock_L0", R.build_spring_entry_rock, "入口苔石+竹叶 1.4×2.8", True, False),
    ("SM_spring_stone_lantern_L0", R.build_spring_stone_lantern, "石灯 0.86×2.1 暖芯", True, False),
    ("SM_spring_rest_L0", R.build_spring_rest, "泉边休息榻+叠巾+茶具", True, False),
    ("SM_spring_gate_L0", R.build_spring_gate, "灵泉入口石灯门楼", True, False),
    ("SM_cushion_spring_L0", R.build_cushion_spring, "青玉蒲团 Ø0.5", True, False),
    ("SM_cushion_cream_L0", R.build_cushion_cream, "月白蒲团 Ø0.5", True, False),
    # 洞府
    ("SM_floor_dorm_L0", R.build_floor_dorm, "洞廊青灰岩石地面 27.6×19.8", True, False),
    ("SM_dorm_corridor_shell_L0", R.build_dorm_corridor_shell, "山腹洞廊：12 门洞+隔墙+岩顶", True, False),
    ("SM_dorm_end_L0", R.build_dorm_end, "尽头月洞端墙 Ø2.7", True, True),
    ("SM_dorm_curtain_indigo_L0", R.build_dorm_curtain_indigo, "洞室束帘·靛蓝", False, False),
    ("SM_dorm_curtain_teal_L0", R.build_dorm_curtain_teal, "洞室束帘·青绿", False, False),
    ("SM_dorm_curtain_cloth_L0", R.build_dorm_curtain_cloth, "洞室束帘·朱褐", False, False),
    ("SM_dorm_doorplate_L0", R.build_dorm_doorplate, "洞室门牌 0.72×0.39", False, False),
    ("SM_dorm_niche_L0", R.build_dorm_niche, "洞室壁龛+暖灯+卷轴", False, False),
    ("SM_dorm_lantern_L0", R.build_dorm_lantern, "洞廊小吊灯（局部顶=0）", False, False),
    ("SM_dorm_sleeper_L0", R.build_dorm_sleeper, "静卧剪影+被褥 1.5×0.36×0.7", True, False),
    ("SM_dorm_shoes_L0", R.build_dorm_shoes, "床前布履一对", True, False),
    ("SM_dorm_rug_L0", R.build_dorm_rug, "洞廊长毯 2.55×15.6", True, False),
    # 百艺阁
    ("SM_floor_school_L0", R.build_floor_school, "百艺阁温木地面 27.6×19.8", True, False),
    ("SM_artisans_shell_L0", R.build_artisans_shell, "百艺工坊梁架+纸窗+后墙高窗", True, False),
    ("SM_artisan_rack_L0", R.build_artisan_rack, "后场料架 4.8×3.0", True, False),
    ("SM_artisan_showcase_L0", R.build_artisan_showcase, "完成品陈列柜 2.0×2.1", True, False),
    ("SM_artisan_partition_L0", R.build_artisan_partition, "靛蓝布面隔断 2.3×1.8", True, False),
    ("SM_artisan_lamp_L0", R.build_artisan_lamp, "黄铜工坊吊灯（局部顶=0）", False, False),
    ("SM_artisan_gate_L0", R.build_artisan_gate, "百艺阁入口门楼", True, False),
    ("SM_work_forge_L0", R.build_work_forge, "工位·铸器：小炉/铁砧/锤", True, False),
    ("SM_work_talisman_L0", R.build_work_talisman, "工位·符篆：符架/朱砂/笔", True, False),
    ("SM_work_painting_L0", R.build_work_painting, "工位·丹青：画架/山水/颜料", True, False),
    ("SM_work_loom_L0", R.build_work_loom, "工位·织造：织机/经线/梭", True, False),
    ("SM_work_wood_L0", R.build_work_wood, "工位·木作：台钳/锯/木鸟", True, False),
    ("SM_work_jade_L0", R.build_work_jade, "工位·玉雕：磨轮/玉料/玉环", True, False),
    ("SM_work_music_L0", R.build_work_music, "工位·琴律：古琴/编钟/音锤", True, False),
    ("SM_work_incense_L0", R.build_work_incense, "工位·香道：铜炉/香盒/挂屏", True, False),
]


def main():
    out = out_dir()
    reset_scene()
    m = Manifest("refine_kit")
    only = None
    argv = sys.argv
    if "--" in argv and "--only" in argv[argv.index("--") + 1:]:
        rest = argv[argv.index("--") + 1:]
        only = set(rest[rest.index("--only") + 1].split(","))
    for key, builder, note, ground, center in ASSETS:
        if only and key not in only:
            continue
        try:
            export_asset(builder(), key, m, None, out, note, ground=ground, center=center)
        except Exception as exc:
            print("[FAIL] %s: %r" % (key, exc))
            raise
    manifest_path = os.path.join(os.path.dirname(out), "manifest-refine.json")
    m.write(manifest_path)
    print("[done] refine kit -> %s" % out)


if __name__ == "__main__":
    main()
