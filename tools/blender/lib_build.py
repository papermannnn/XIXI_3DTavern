"""修仙酒馆 3D · Blender 通用建模库

约定（与 doc/04-资产与坐标规范.md 一致）：
  * 1 unit = 1 m，Blender Z-up；glTF 导出时自动转 Y-up。
  * 建模时统一使用 three.js 坐标（x 右，y 上，z 向南/朝门口），通过 P() 换算：
      three(x, y, z) -> blender(x, z, -y)
    导出后 x/z 与前端座位表一致，加载器不需要翻镜像。
  * 模型「正面」= three.js -Z（与相机forward一致）。
  * 物体原点落在落地脚点的底面中心；前端 position.copy() 即可贴地。
  * 所有表面 flat shading，低模靠硬边与 1 段倒角，不靠细分。
  * 材质只允许纯色 Principled BSDF，禁止程序化节点纹理（glTF 导不出）。

本文件是资产源码，不允许被前端引用。
"""

import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

# ---------------------------------------------------------------- 调色板

# key -> (sRGB 十六进制, 粗糙度, 金属度, 自发光强度)
PALETTE = {
    "wood":       ("#6b4f36", 0.86, 0.00, 0.0),
    "wood_light": ("#8a6a45", 0.88, 0.00, 0.0),
    "dark":       ("#3f2f22", 0.90, 0.00, 0.0),
    "lacquer":    ("#22262a", 0.52, 0.05, 0.0),
    "stone":      ("#5c5f63", 0.95, 0.00, 0.0),
    "stone_dark": ("#45484c", 0.96, 0.00, 0.0),
    "plaster":    ("#c9bfa8", 0.96, 0.00, 0.0),
    "paper":      ("#e8e0cc", 0.94, 0.00, 0.0),
    "paper_warm": ("#d8c8a6", 0.94, 0.00, 0.0),
    "glass":      ("#8fb0b4", 0.18, 0.10, 0.0),
    "bronze":     ("#b08d4a", 0.38, 0.65, 0.0),
    "iron":       ("#4c5157", 0.55, 0.55, 0.0),
    "cloth":      ("#7c3b3a", 0.98, 0.00, 0.0),
    "cloth_deep": ("#5a2a2b", 0.98, 0.00, 0.0),
    "terracotta": ("#9c5b41", 0.92, 0.00, 0.0),
    "straw":      ("#b39a6a", 0.95, 0.00, 0.0),
    "jade":       ("#5fae9a", 0.55, 0.05, 0.0),
    "fire":       ("#ff8a3c", 0.70, 0.00, 3.2),
    "ember":      ("#c2521f", 0.80, 0.00, 1.6),
    "lamp":       ("#d8543a", 0.75, 0.00, 1.4),
    "gold":       ("#d8ab5a", 0.35, 0.70, 0.0),
    "seat":       ("#4a5a5f", 0.80, 0.05, 0.10),
    "ink":        ("#1a1d20", 0.85, 0.00, 0.0),
}

_MATS = {}
_SEED = 20261214


def rnd():
    """确定性伪随机（脚本可重复执行，产物一致）。"""
    global _SEED
    _SEED = (_SEED * 1103515245 + 12345) & 0x7FFFFFFF
    return _SEED / 0x7FFFFFFF


def reseed(v):
    global _SEED
    _SEED = v


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str):
    h = hex_str.lstrip("#")
    return (
        srgb_to_linear(int(h[0:2], 16) / 255.0),
        srgb_to_linear(int(h[2:4], 16) / 255.0),
        srgb_to_linear(int(h[4:6], 16) / 255.0),
        1.0,
    )


def mat(key):
    """取/建材质。名字带 M_ 前缀，glTF 里作为材质槽出现。"""
    name = "M_" + key
    if name in _MATS:
        return _MATS[name]
    hex_str, rough, metal, emit = PALETTE[key]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    rgb = hex_to_linear_rgba(hex_str)
    bsdf.inputs["Base Color"].default_value = rgb
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit > 0:
        bsdf.inputs["Emission Color"].default_value = rgb
        bsdf.inputs["Emission Strength"].default_value = emit
    if key == "glass":
        m.blend_method = "BLEND"
        bsdf.inputs["Alpha"].default_value = 0.42
    m.diffuse_color = rgb
    _MATS[name] = m
    return m


# ---------------------------------------------------------------- 场地

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _MATS.clear()
    try:
        bpy.ops.preferences.addon_enable(module="io_scene_gltf2")
    except Exception:
        pass
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def P(x, y, z):
    """three.js 坐标 -> Blender 坐标（three.z 取反进 Blender.y）。y 是高度。"""
    return Vector((x, -z, y))


def _apply_bevel(ob, bevel):
    if bevel <= 0:
        return
    mod = ob.modifiers.new("bev", "BEVEL")
    mod.width = bevel
    mod.segments = 1
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(35)
    mod.harden_normals = False
    try:
        bpy.ops.object.modifier_apply(modifier=mod.name)
    except Exception:
        pass


def _finish(ob, name, material, bevel):
    ob.name = name
    ob.data.name = name + "_mesh"
    ob.data.materials.append(mat(material))
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    _apply_bevel(ob, bevel)
    for poly in ob.data.polygons:
        poly.use_smooth = False
    return ob


def _euler_three_to_blender(rx, ry, rz):
    """three 欧拉(XYZ) -> Blender 欧拉(XYZ)。轴映射 X->X, Y->Z, Z->-Y。"""
    return (rx, -rz, ry)


def box(name, size, loc, material, rot=(0.0, 0.0, 0.0), bevel=0.012):
    """长方体。size=(x,y,z) three 尺寸；loc three 坐标；rot three 欧拉(弧度)。"""
    sx, sy, sz = size
    bpy.ops.mesh.primitive_cube_add(size=1.0)
    ob = bpy.context.object
    # three (x, y=高度, z=进深) -> blender (x, y=-进深, z=高度)
    ob.scale = (sx, sz, sy)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ob.location = P(*loc)
    ob.rotation_euler = _euler_three_to_blender(*rot)
    return _finish(ob, name, material, min(bevel, min(size) * 0.45))


def cyl(name, r_bottom, r_top, height, loc, material, segments=8, rot=(0.0, 0.0, 0.0), bevel=0.0):
    """圆柱/圆台，沿 local Z（three 的 up）。rot 是 three 欧拉。"""
    bpy.ops.mesh.primitive_cone_add(
        vertices=segments, radius1=r_bottom, radius2=r_top, depth=height, location=P(*loc)
    )
    ob = bpy.context.object
    ob.rotation_euler = _euler_three_to_blender(*rot)
    return _finish(ob, name, material, bevel)


def prism(name, radius, height, loc, material, segments=6, rot=(0.0, 0.0, 0.0), bevel=0.0):
    return cyl(name, radius, radius, height, loc, material, segments, rot, bevel)


def sphere(name, r, loc, material, segments=8, rings=5):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=r, location=P(*loc))
    ob = bpy.context.object
    return _finish(ob, name, material, 0.0)


def lathe(name, profile, loc, material, segments=10, bevel=0.0):
    """旋转体。profile=[(r, z), ...] 自下而上；用于酒坛、柱子收分、瓶罐。"""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = []
        for i in range(segments):
            a = 2 * math.pi * i / segments
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for a_idx in range(len(rings) - 1):
        lower, upper = rings[a_idx], rings[a_idx + 1]
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
    bm.faces.new(tuple(reversed(rings[0])))
    bm.faces.new(tuple(rings[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.location = P(*loc)
    return _finish(ob, name, material, bevel)


def beam_between(name, a, b, thickness, material, bevel=0.008, depth=None):
    """两点之间的方木（three 坐标，沿 local Z 长度方向）。"""
    va, vb = P(*a), P(*b)
    length = (vb - va).length
    if length <= 0.0001:
        length = 0.001
    mid = (va + vb) / 2
    depth = thickness if depth is None else depth
    bpy.ops.mesh.primitive_cube_add(size=1.0)
    ob = bpy.context.object
    ob.scale = (thickness, depth, length)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    direction = (vb - va).normalized()
    quat = Vector((0, 0, 1)).rotation_difference(direction)
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = quat
    ob.location = mid
    return _finish(ob, name, material, bevel)


def lattice(name, width, height, cols, rows, bar, depth, loc, material, rot=(0.0, 0.0, 0.0)):
    """格子窗棂：cols x rows 的细木格，位于 loc（three 坐标），宽 x 高。"""
    parts = []
    step_x = width / cols
    step_y = height / rows
    for i in range(1, cols):
        x = -width / 2 + step_x * i
        parts.append(box(f"{name}_v{i}", (bar, height, depth), (loc[0] + x, loc[1], loc[2]), material, rot, bevel=0.002))
    for j in range(1, rows):
        y = -height / 2 + step_y * j
        parts.append(box(f"{name}_h{j}", (width, bar, depth), (loc[0], loc[1] + y, loc[2]), material, rot, bevel=0.002))
    return parts


def join(objs, name):
    objs = [o for o in objs if o and o.name in bpy.data.objects]
    if not objs:
        raise RuntimeError("join 空列表: " + name)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    merged = bpy.context.object
    merged.name = name
    return merged


def set_origin_floor(ob, ground=True, center=True, bbox_center=False):
    """烘平变换后设定原点。

    ground=True 把最低点压到 y=0（落地资产）；ground=False 保留原始高度（吊灯/横梁）。
    center=True 把原点移到中心（默认按顶点均值）；center=False 保留世界原点（合批壳）。
    bbox_center=True 时按包围盒几何中心对齐 x/z（椅子等非对称、需要「坐面中心 = 原点」的家具），
    避免背板顶点更密把原点拉向靠背一侧。
    """
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    vs = ob.data.vertices
    min_z = min(v.co.z for v in vs) if ground else 0.0
    if center and bbox_center:
        cx = (min(v.co.x for v in vs) + max(v.co.x for v in vs)) * 0.5
        cy = (min(v.co.y for v in vs) + max(v.co.y for v in vs)) * 0.5
    elif center:
        cx = sum(v.co.x for v in vs) / len(vs)
        cy = sum(v.co.y for v in vs) / len(vs)
    else:
        cx = cy = 0.0
    ob.data.transform(Matrix.Translation((-cx, -cy, -min_z)))
    ob.location = (0.0, 0.0, 0.0)


def tri_count(ob):
    ob.data.calc_loop_triangles()
    return len(ob.data.loop_triangles)


def bounds(ob):
    pts = [v.co for v in ob.data.vertices]
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    # 已烘平：局部 == 世界；转回 three 尺寸 (x, 高度, z)
    return [
        round(max(xs) - min(xs), 4),
        round(max(zs) - min(zs), 4),
        round(max(ys) - min(ys), 4),
    ]


def export_glb(objs, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    kwargs = dict(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError:
        bpy.ops.export_scene.gltf(
            filepath=path, export_format="GLB", use_selection=True
        )


def out_dir():
    argv = sys.argv
    if "--" in argv:
        rest = argv[argv.index("--") + 1:]
        if "--out" in rest:
            return os.path.abspath(rest[rest.index("--out") + 1])
    return os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "assets", "gltf"))


class Manifest:
    """收集资产记录，脚本末尾一次写出 assets/manifest.json。"""

    def __init__(self, scene_id):
        self.scene_id = scene_id
        self.items = []

    def add(self, ob, asset_key, materials=None, note=""):
        materials = [m.name for m in ob.data.materials if m]
        total_tris = tri_count(ob)
        total_verts = len(ob.data.vertices)
        self.items.append({
            "asset_key": asset_key,
            "file": "gltf/%s.glb" % asset_key,
            "scene_id": self.scene_id,
            "size_m": bounds(ob),
            "lod": 0,
            "material_slots": materials,
            "triangles": total_tris,
            "vertices": total_verts,
            "note": note,
        })
        print("[asset] %-34s tris=%-6d verts=%-6d size=%s" % (asset_key, total_tris, total_verts, bounds(ob)))

    def write(self, path):
        data = {"version": 1, "generated_by": "tools/blender", "scene_id": self.scene_id, "assets": self.items}
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
        total = sum(i["triangles"] for i in self.items)
        print("[manifest] %d assets, %d triangles -> %s" % (len(self.items), total, path))


def export_asset(objs, key, manifest, materials, out, note="", ground=True, center=True, bbox_center=False):
    """join -> 原点归地 -> 导出 .glb -> 记 manifest -> 从场景移除。"""
    merged = join(objs, key)
    set_origin_floor(merged, ground=ground, center=center, bbox_center=bbox_center)
    export_glb([merged], os.path.join(out, key + ".glb"))
    manifest.add(merged, key, materials, note)
    bpy.data.objects.remove(merged, do_unlink=True)


def keep(objs, key):
    """不导出、仅合并并归地，用于最后拼合批版。"""
    return join(objs, key)
