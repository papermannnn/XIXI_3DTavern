"""构建第一夜故事信物三件 GLB + 几何/尺寸/三角面校验。

用法（无头）：
  blender --background --factory-startup --python-exit-code 1 --python tools/blender/build_story.py -- --out assets/gltf

产物：
  assets/gltf/SM_story_candlestick_L0.glb   铜烛台（底座+蜡柱+蜡泪+烛芯）
  assets/gltf/SM_story_bell_clapper_L0.glb  铜钟舌（左环+柄+铜坠）
  assets/gltf/SM_story_pine_cone_L0.glb     黑松果（鳞片+霜尖）
  assets/manifest-story.json                 资产清单（结构同 assets/manifest.json）

校验（对导出的 .glb 二进制直接解析，不依赖 Blender 内存状态）：
  * GLB 头合法（glTF/版本 2）、JSON/BIN chunk 存在
  * 每个 primitive 是 TRIANGLES、带材质（M_ 前缀）、POSITION 有 min/max
  * 顶点全部有限值；无退化三角（面积≈0）
  * 包围盒与 manifest size_m 一致（±5mm）；落地资产 minY≈0
  * 三角面总数与 manifest 一致，且 ≤ 800（低模预算）

脚本幂等：--factory-startup + reset_scene() 清场。
"""
import json
import math
import os
import struct
import sys

# Blender 无头运行时不会自动把脚本目录加入 sys.path，须显式插入（与 build_refine 同法）
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)

from lib_build import Manifest, export_asset, out_dir, reset_scene  # noqa: E402
import kit_story as S  # noqa: E402


ASSETS = [
    ("SM_story_candlestick_L0", S.build_candlestick, "铜烛台、蜡泪与烛芯", (.160, .208, .160)),
    ("SM_story_bell_clapper_L0", S.build_bell_clapper, "横卧钟舌，左环右铜坠", (.370, .096, .106)),
    ("SM_story_pine_cone_L0", S.build_pine_cone, "黑松果、交错鳞片与霜尖", (.148, .230, .148)),
]


def _read_glb(path):
    with open(path, "rb") as fh:
        magic, version, length = struct.unpack("<4sII", fh.read(12))
        assert (magic, version, length) == (b"glTF", 2, os.path.getsize(path)), path
        n, kind = struct.unpack("<I4s", fh.read(8))
        assert kind == b"JSON", path
        doc = json.loads(fh.read(n))
        n, kind = struct.unpack("<I4s", fh.read(8))
        data = fh.read()
        assert kind == b"BIN\0" and n == len(data) > 0, path
        return doc, data


def _read_accessor(doc, acc, data):
    view = doc["bufferViews"][acc["bufferView"]]
    assert view["buffer"] == 0 and "sparse" not in acc
    fmt = {(5126, "VEC3"): "3f", (5121, "SCALAR"): "B",
           (5123, "SCALAR"): "H", (5125, "SCALAR"): "I"}[acc["componentType"], acc["type"]]
    unpacker = struct.Struct("<" + fmt)
    stride = view.get("byteStride", unpacker.size)
    start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    return [unpacker.unpack_from(data, start + i * stride) for i in range(acc["count"])]


def validate_glb(path, entry, target):
    from mathutils import Vector
    doc, data = _read_glb(path)
    assert len(doc["meshes"]) == 1 and doc["nodes"][0]["name"] == entry["asset_key"], path
    assert not doc.get("textures"), path
    positions, materials = [], set()
    triangles = 0
    for prim in doc["meshes"][0]["primitives"]:
        assert prim.get("mode", 4) == 4, path
        material = doc["materials"][prim["material"]]["name"]
        assert material.startswith("M_"), path
        materials.add(material)
        acc = doc["accessors"][prim["attributes"]["POSITION"]]
        pts = _read_accessor(doc, acc, data)
        assert pts and all(math.isfinite(x) for p in pts for x in p), path
        for axis, values in enumerate(zip(*pts)):
            assert abs(min(values) - acc["min"][axis]) < 1e-6, path
            assert abs(max(values) - acc["max"][axis]) < 1e-6, path
        positions.extend(pts)
        indices = [i for i, in _read_accessor(doc, doc["accessors"][prim["indices"]], data)]
        assert indices and len(indices) % 3 == 0 and max(indices) < len(pts), path
        for i in range(0, len(indices), 3):
            a, b, c = (Vector(pts[k]) for k in indices[i:i+3])
            assert (b-a).cross(c-a).length > 1e-9, f"{path}: 退化三角面"
        triangles += len(indices) // 3
    assert materials == set(entry["material_slots"]), path
    assert 0 < triangles == entry["triangles"] <= 800, (path, triangles)
    assert abs(min(p[1] for p in positions)) < 1e-6, f"{path}: 未贴地"
    for axis, values in enumerate(zip(*positions)):
        span = max(values) - min(values)
        assert abs(span - entry["size_m"][axis]) < .0001, (path, axis, span)
        assert abs(span - target[axis]) <= .005, (path, axis, span, target)
    print(f"[validate] {path} OK triangles={triangles}")


def main():
    out = out_dir()
    reset_scene()
    manifest = Manifest("tavern_hall")
    for key, builder, note, target in ASSETS:
        export_asset(builder(), key, manifest, None, out, note, center=False)
        validate_glb(os.path.join(out, key + ".glb"), manifest.items[-1], target)
    manifest.write(os.path.join(os.path.dirname(out), "manifest-story.json"))


if __name__ == "__main__":
    main()
