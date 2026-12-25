"""Build the optional hero spring kit from original procedural meshes and textures.
blender -b --factory-startup --python-exit-code 1 -P tools/blender/build_silk_spring.py
"""
import json
import struct
import sys
from math import tau
from pathlib import Path
from tempfile import TemporaryDirectory
import bpy
import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import kit_silk_stalls as meshkit
import kit_silk_spring as k
ASSETS = HERE.parents[1] / "assets"


def image(name, values, normal=False):
    h, w = values.shape[:2]
    tex = bpy.data.images.new(name, width=w, height=h, alpha=False)
    tex.colorspace_settings.name = "Non-Color" if normal else "sRGB"
    pixels = np.ones((h, w, 4), dtype=np.float32)
    pixels[:, :, :3] = np.clip(values, 0, 1)
    tex.pixels.foreach_set(pixels.ravel())
    tex.update()
    tex.pack()
    return tex


def periodic(rng, x, y, nx, ny):
    # Sample a toroidal random lattice, not a train of sine waves.
    knots = rng.uniform(-1, 1, size=(ny, nx))
    sx, sy = x * nx, y * ny
    i, j = np.floor(sx).astype(int), np.floor(sy).astype(int)
    u, v = sx - i, sy - j
    u, v = u*u*(3-2*u), v*v*(3-2*v)
    a = knots[j % ny, i % nx] * (1-u) + knots[j % ny, (i+1) % nx] * u
    b = knots[(j+1) % ny, i % nx] * (1-u) + knots[(j+1) % ny, (i+1) % nx] * u
    return a*(1-v) + b*v


def spring_maps(stone, size):
    # The two quality tiers sample the same continuous field at pixel centres.
    y, x = (np.indices((size, size), dtype=np.float64) + .5) / size
    rng = np.random.default_rng(68237 if stone else 22391)
    warp = periodic(rng, x, y, 5, 6)
    drift = periodic(rng, x, y, 10, 9)
    u = x + .034*warp + .012*drift
    v = y + .024*periodic(rng, x, y, 7, 4) + .009*drift
    strata = periodic(rng, u, v, 8, 17)
    chips = periodic(rng, u, v, 26, 39)
    fine = periodic(rng, u, v, 62, 59)
    dust = periodic(rng, x, y, 110, 101)
    mineral = periodic(rng, u, v, 9, 8) + .15*chips + .05*fine
    joint = np.exp(-np.square(mineral/.084)) * np.clip(.36-.65*warp, 0, 1)
    fleck = np.clip(1.6*(fine + .52*dust - .53), 0, 1)
    relief = .11*strata + .068*chips + .029*fine + .014*dust - .094*joint
    grain = .084*strata + .064*chips + .045*fine + .032*dust - .135*joint + .042*fleck
    if stone:
        grey = .683 + grain + .042*warp
        warm = np.maximum(0, chips * warp)
        rgb = np.stack((grey*.973 + .044*warm, grey, grey*.981 - .041*warm), axis=-1)
        gain = .78
    else:
        grey = .85 + .37*grain
        rgb = grey[:, :, None] * np.array([.95, .99, 1.])
        gain = .26
    # Centre differences respect the same wrap as glTF; texel length changes per LOD.
    du, dv = [(np.roll(relief, 1, i) - np.roll(relief, -1, i)) * gain * size / 256 for i in (1, 0)]
    norm = np.stack((du, dv, np.ones_like(du)), axis=-1)
    norm /= np.linalg.norm(norm, axis=-1, keepdims=True)
    return np.clip(rgb, 0., 1.), .5 + .5*norm


def relief(kind, size):
    rgb, normal = spring_maps(kind == k.STONE, size)
    return image(kind + "_albedo", rgb), image(kind + "_normal", normal, True)


def palette(lod):
    materials = {}
    for key, rough, metal in [(k.STONE, .80, 0), (k.MOUNTAIN, .94, 0), (k.BRONZE, .52, .42), (k.PAPER, .64, 0), (k.LEAF, .7, 0)]:
        mat = bpy.data.materials.new("M_spring_" + key)
        tree = mat.node_tree
        nodes, links = tree.nodes, tree.links
        inputs = nodes.get("Principled BSDF").inputs
        inputs["Base Color"].default_value = (1, 1, 1, 1)
        inputs["Metallic"].default_value = metal
        inputs["Roughness"].default_value = rough
        mat.use_backface_culling = key != k.LEAF
        if key in (k.STONE, k.MOUNTAIN):
            base, detail = relief(key, 128 if lod else 256)
            tex = nodes.new("ShaderNodeTexImage"); tex.image = base
            links.new(tex.outputs["Color"], inputs["Base Color"])
            tex = nodes.new("ShaderNodeTexImage"); tex.image = detail
            normal = nodes.new("ShaderNodeNormalMap")
            links.new(tex.outputs["Color"], normal.inputs["Color"])
            links.new(normal.outputs["Normal"], inputs["Normal"])
        if key == k.PAPER:
            inputs["Emission Color"].default_value = (.96, .49, .21, 1)
            inputs["Emission Strength"].default_value = .62
        materials[key] = mat
    return materials


def export_lod(lod, staging):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    mats = palette(lod)
    for name, maker in [("spring_cliff", k.body), ("spring_peaks", k.peaks), ("spring_lantern", k.lantern), ("spring_entry_rock", k.entry_rock)]:
        part = meshkit.Part(name, lod)
        maker(part)
        ob = part.mesh(mats)
        ob.data.update()
        bpy.context.view_layer.objects.active = ob
    out = staging / f"SM_silk_spring_L{lod}.glb"
    out.parent.mkdir(parents=True, exist_ok=True)
    status = bpy.ops.export_scene.gltf(
        filepath=str(out), export_format="GLB", use_selection=True,
        export_apply=True, export_yup=True, export_animations=False, export_skins=False,
        export_vertex_color="ACTIVE", export_all_vertex_colors=False,
    )
    assert status == {"FINISHED"}, status
    return verify(out, lod)


def verify(path, lod):
    raw = path.read_bytes()
    magic, version, size, length, kind = struct.unpack_from("<4sIII4s", raw)
    assert (magic, version, size, kind) == (b"glTF", 2, len(raw), b"JSON")
    glb = json.loads(raw[20:20 + length])
    assert raw[24 + length:28 + length] == b"BIN\0"
    roots = glb["scenes"][glb["scene"]]["nodes"]
    names = [glb["nodes"][i]["name"] for i in roots]
    assert set(names) == {"spring_cliff", "spring_peaks", "spring_lantern", "spring_entry_rock"}, names
    assert all(not {"matrix", "translation", "rotation", "scale", "children"}.intersection(glb["nodes"][i]) for i in roots)
    mats = glb["materials"]
    byname = {m["name"]: m for m in mats}
    assert len(glb["images"]) == 4 and all("bufferView" in i for i in glb["images"])
    for name in ("M_spring_schist", "M_spring_ridge"):
        assert "normalTexture" in byname[name] and "baseColorTexture" in byname[name]["pbrMetallicRoughness"]
    assert max(byname["M_spring_paper"].get("emissiveFactor", [0])) > .5
    counts, bounds, vertices = {}, {}, 0
    for name, index in zip(names, roots):
        mesh = glb["meshes"][glb["nodes"][index]["mesh"]]
        if name == "spring_entry_rock":
            slots = [mats[p["material"]]["name"] for p in mesh["primitives"]]
            assert sorted(slots) == ["M_spring_fern", "M_spring_schist"], slots
        counts[name], points = 0, []
        for p in mesh["primitives"]:
            assert p.get("mode", 4) == 4
            attrs = p["attributes"]
            assert {"POSITION", "NORMAL", "TEXCOORD_0", "COLOR_0"} <= attrs.keys()
            pos = glb["accessors"][attrs["POSITION"]]
            indices = glb["accessors"][p["indices"]]
            assert indices["count"] % 3 == 0 and pos["componentType"] == 5126
            view = glb["bufferViews"][pos["bufferView"]]
            start = 28 + length + view.get("byteOffset", 0) + pos.get("byteOffset", 0)
            xyz = np.ndarray((pos["count"], 3), "<f4", raw, start, (view.get("byteStride", 12), 4))
            assert np.isfinite(xyz).all()
            vertices += len(xyz)
            if mats[p["material"]]["name"] == "M_spring_paper":
                assert name == "spring_lantern"
                assert np.allclose((xyz.min(0) + xyz.max(0)) / 2, (0, 1.37, 0), atol=.002)
                assert np.ptp(xyz, axis=0)[1] > .35
            counts[name] += indices["count"] // 3
            points.append(xyz)
        xyz = np.vstack(points)
        bounds[name] = [round(float(v), 3) for v in [*xyz.min(0), *xyz.max(0)]]
    assert abs(bounds["spring_lantern"][1]) < .01 and 2.1 < bounds["spring_lantern"][4] <= 2.17
    assert max(abs(bounds["spring_lantern"][0]), abs(bounds["spring_lantern"][3])) <= .53
    assert -0.06 <= bounds["spring_entry_rock"][1] <= 0 and 2.25 <= bounds["spring_entry_rock"][4] <= 2.40
    for i in (0,2):
        assert abs(bounds["spring_entry_rock"][i]) <= .625 and abs(bounds["spring_entry_rock"][i+3]) <= .625, bounds
    assert bounds["spring_cliff"][0] < -13.5 and bounds["spring_cliff"][3] > 13.5
    if lod:
        assert 5_000 < counts["spring_cliff"] < 8_000, counts
        assert 3_000 < counts["spring_peaks"] < 5_000, counts
    else:
        assert 17_000 < counts["spring_cliff"] < 30_000, counts
        assert 9_000 < counts["spring_peaks"] < 16_000, counts
    lamp = counts["spring_lantern"]
    assert (650 < lamp < 1600 if lod else 2200 < lamp < 3600), counts
    entry = counts["spring_entry_rock"]
    assert (300 < entry < 450 if lod else 650 < entry < 800), counts
    assert len(glb["meshes"][glb["nodes"][roots[names.index("spring_lantern")]]["mesh"]]["primitives"]) == 4
    placed = counts["spring_cliff"] + counts["spring_peaks"] + 7 * lamp + 2 * entry
    # The rest of the unmodified room uses 15,266 triangles (21,506 minus 6,240).
    assert placed + 15_266 <= 65_000 and (not lod or placed < 22_000), counts
    extent = np.array(list(bounds.values()))
    size_m = (extent[:, 3:].max(0) - extent[:, :3].min(0)).round(3).tolist()
    print("[verify]", path.name, len(raw), counts, bounds)
    return {"asset_key": path.stem, "file": "gltf/" + path.name, "scene_id": "hot_spring", "lod": lod,
            "size_m": size_m, "vertices": vertices, "bytes": len(raw), "placed_triangles": placed,
            "material_slots": sorted(byname), "triangles": sum(counts.values()), "parts": counts, "bounds": bounds}


def main():
    # Never overwrite a working tier when geometry or inter-LOD validation fails.
    output = ASSETS / "gltf"
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".spring-", dir=ASSETS) as tmp:
        staging = Path(tmp)
        records = [export_lod(lod, staging) for lod in (0, 1)]
        assert records[1]["placed_triangles"] < records[0]["placed_triangles"] * .4
        assert all(records[1]["parts"][k] < n for k, n in records[0]["parts"].items())
        manifest = {"version": 1, "generated_by": "tools/blender/build_silk_spring.py", "scene_id": "hot_spring", "assets": records}
        path = ASSETS / "manifest-silk-spring.json"
        draft = staging / path.name
        draft.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        for item in records:
            target = ASSETS / item["file"]
            (staging / target.name).replace(target)
        draft.replace(path)
    print("[manifest]", path)


if __name__ == "__main__":
    main()
