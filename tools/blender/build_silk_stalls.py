"""Build and verify the interchangeable town market kit with Blender 5.3.1.

blender -b --factory-startup --python-exit-code 1 -P tools/blender/build_silk_stalls.py
One stall = frame + one trade node; all share the same floor pivot.
"""

import json
import struct
import sys
from math import cos, sin, sqrt, tau
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import kit_silk_stalls as k
from jade_stall import atlas

ASSETS = HERE.parents[1] / "assets"


def image(name, values, normal=False):
    h,w = values.shape[:2]
    tex = bpy.data.images.new(name, width=w, height=h, alpha=False)
    tex.colorspace_settings.name = "Non-Color" if normal else "sRGB"
    pixels = np.ones((h,w,4), dtype=np.float32)
    pixels[:,:,:3] = np.clip(values, 0, 1)
    tex.pixels.foreach_set(pixels.ravel())
    tex.update()
    tex.pack()
    return tex


def relief(key, size):
    """Bake periodic albedo and tangent normals from the same height field."""
    v,u = (np.indices((size,size))+.5) / size
    x,y = tau*u,tau*v
    if key == k.WOOD:
        # Flat-sawn bands bend around two knots. Long fibres follow the grain.
        w = y+.123*np.sin(x+2*y)+.061*np.sin(2*x-y)+.018*np.sin(4*x+3*y)
        for a,b in [(.33,.32),(.76,.81)]:
            dx,dy = np.sin(np.pi*(u-a)), np.sin(np.pi*(v-b))
            w += .81*dy*np.exp(-11*dx**2-32*dy**2)
        rings = np.sin(12*w+1.54*np.sin(4*w))
        pores = np.sin(45*w+np.sin(7*x+2*y))**4
        height = .68+.091*rings+.052*np.sin(4*w)-.085*pores+.058*np.sin(27*w)
        height = .76 + .63*(height-.68) + .025*np.sin(89*w+4*np.sin(3*x))
        tint, gain = [1,.966,.915], .48
    else:
        # Interlocking six-lobed damask flowers with a diagonal silk twill.
        petal = np.zeros_like(x)
        for offset in [0,.5]:
            a,b = (u+offset)%1-.5,(v+offset)%1-.5
            r,phi = np.hypot(a,b),np.arctan2(b,a)
            for d in (.158,.222):
                petal += np.exp(-((r-d*(1+.19*np.cos(6*phi)))/.012)**2)
            petal += np.exp(-((r-.044)/.012)**2)
        threads = np.sin(32*x+16*y) * np.cos(16*y)
        height = .76+.15*petal+.035*threads+.057*np.cos(x+y)*np.cos(x-y)
        tint, gain = [1,1,.984], .9
    du,dv = [np.roll(height,1,i)-np.roll(height,-1,i) for i in (1,0)]
    normal = np.stack([du*gain,dv*gain,np.ones_like(du)],axis=-1)
    normal /= np.linalg.norm(normal,axis=-1,keepdims=True)
    return (image(key+"_albedo",height[:,:,None]*tint),
            image(key+"_normal",.5+.5*normal,True))


def palette(lod):
    materials = {}
    for key,rough,metal in [(k.WOOD,.47,.01), (k.BRASS,.31,.68), (k.MAT,.63,0),
                            (k.GLAZE,.23,.035), (k.SILK,.41,.035), (k.PAPER,.74,0)]:
        mat = bpy.data.materials.new("M_silk_"+key)
        tree = mat.node_tree
        nodes = tree.nodes
        inputs = nodes.get("Principled BSDF").inputs
        inputs["Base Color"].default_value = (1,1,1,1)
        inputs["Metallic"].default_value = metal
        inputs["Roughness"].default_value = rough
        mat.use_backface_culling = key not in [k.SILK,k.MAT]
        if key in [k.WOOD,k.SILK]:
            base, detail = relief(key, 128 if lod else 256)
            tex = nodes.new("ShaderNodeTexImage")
            tex.image = base
            output = tex.outputs["Color"]
            if key == k.SILK:
                mix = nodes.new("ShaderNodeMixRGB")
                mix.blend_type = "MULTIPLY"
                mix.inputs[0].default_value = 1
                tree.links.new(output,mix.inputs[1])
                mix.inputs[2].default_value = (*k.rgb(0x408780),1)
                output = mix.outputs[0]
            tree.links.new(output,inputs["Base Color"])
            tex = nodes.new("ShaderNodeTexImage")
            tex.image = detail
            bump = nodes.new("ShaderNodeNormalMap")
            tree.links.new(tex.outputs["Color"],bump.inputs["Color"])
            tree.links.new(bump.outputs["Normal"],inputs["Normal"])
        if key == k.MAT:
            tex = nodes.new("ShaderNodeTexImage")
            tex.image = image("botanical_and_ink", atlas(lod))
            tree.links.new(tex.outputs["Color"], inputs["Base Color"])
        if key == k.PAPER:
            inputs["Emission Color"].default_value = (*k.rgb(0xFF953C),1)
            inputs["Emission Strength"].default_value = .72
        materials[key] = mat
    return materials


def contact_shade(mesh, frame=None):
    """Bake short-range occlusion per component, never between mutually exclusive trades."""
    verts = [v.co.copy() for v in mesh.vertices]
    faces = [tuple(f.vertices) for f in mesh.polygons]
    if frame is not None:
        off = len(verts)
        verts.extend(v.co.copy() for v in frame.vertices)
        faces.extend(tuple(off+i for i in f.vertices) for f in frame.polygons)
    tree = BVHTree.FromPolygons(verts,faces)
    hemi = []
    for i in range(12):
        z = sqrt((i+.5)/12)
        r = sqrt(1-z*z)
        hemi.append(Vector((r*cos(i*2.4),r*sin(i*2.4),z)))
    colors = mesh.color_attributes["TintAO"].data
    for v in mesh.vertices:
        n = v.normal
        if n.length < .5:
            continue
        start = v.co+n*.0015
        q = Vector((0,0,1)).rotation_difference(n)
        total = 0
        for ray in hemi:
            d = tree.ray_cast(start,q@ray,.105)[3]
            if d is not None:
                total += 1-d/.105
        tint = colors[v.index]
        tint.color = (*(s*(1-.75*total/len(hemi)) for s in tint.color[:3]),1)


def export_lod(lod):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    mats = palette(lod)
    frame = None
    for maker in k.PARTS:
        part = k.Part(maker.__name__, lod)
        maker(part)
        ob = part.mesh(mats)
        contact_shade(ob.data, frame)
        ob.data.update()
        if ob.name == "frame":
            frame = ob.data
            bpy.context.view_layer.objects.active = ob
    out = ASSETS / "gltf" / f"SM_silk_stalls_L{lod}.glb"
    out.parent.mkdir(parents=True, exist_ok=True)
    status = bpy.ops.export_scene.gltf(
        filepath=str(out), export_format="GLB", use_selection=True,
        export_apply=True, export_yup=True, export_animations=False,
        export_skins=False, export_vertex_color="ACTIVE", export_all_vertex_colors=False,
    )
    assert status == {"FINISHED"}, status
    return verify(out, lod)


def verify(path, lod):
    """Use exported buffers, including split UV/normal vertices, for loader counts."""
    raw = path.read_bytes()
    magic, version, size, length, kind = struct.unpack_from("<4sIII4s",raw)
    assert (magic,version,size,kind) == (b"glTF",2,len(raw),b"JSON")
    glb = json.loads(raw[20:20+length])
    assert raw[24+length:28+length] == b"BIN\0"
    nodes = glb["nodes"]
    roots = glb["scenes"][glb["scene"]]["nodes"]
    assert len(nodes) == len(roots) == 6
    assert {nodes[i]["name"] for i in roots} == {f.__name__ for f in k.PARTS}
    assert len({m["name"] for m in glb["meshes"]}) == 6
    mats = {m["name"]:m for m in glb["materials"]}
    assert len(mats) == 6 and max(mats["M_silk_lamp"]["emissiveFactor"]) > 0
    for name in ["M_silk_canopy", "M_silk_walnut"]:
        assert "normalTexture" in mats[name]
        assert "baseColorTexture" in mats[name]["pbrMetallicRoughness"]
    assert len(glb["images"]) == 5 and all("bufferView" in i for i in glb["images"])
    counts, points = {}, []
    for node in nodes:
        assert not {"matrix","translation","rotation","scale","children"}.intersection(node)
        name = node["name"]
        prims = glb["meshes"][node["mesh"]]["primitives"]
        assert len(prims) == len({p["material"] for p in prims})
        counts[name] = 0
        part = []
        for p in prims:
            assert p.get("mode",4) == 4
            attrs = p["attributes"]
            assert {"POSITION","COLOR_0","TEXCOORD_0","NORMAL"} <= attrs.keys()
            pos = glb["accessors"][attrs["POSITION"]]
            indices = glb["accessors"][p["indices"]]
            assert indices["count"] % 3 == 0 and pos["componentType"] == 5126
            counts[name] += indices["count"] // 3
            view = glb["bufferViews"][pos["bufferView"]]
            start = 28 + length + view.get("byteOffset",0) + pos.get("byteOffset",0)
            xyz = np.ndarray((pos["count"],3),"<f4",raw,start,(view.get("byteStride",12),4))
            assert np.isfinite(xyz).all()
            if glb["materials"][p["material"]]["name"] == "M_silk_lamp":
                assert np.allclose((xyz.min(0)+xyz.max(0))*.5,k.LAMP)
            part.append(xyz)
        xyz = np.vstack(part)
        assert np.isclose(xyz[:,1].min(), 0 if name=="frame" else k.TOP)
        assert not np.any((abs(xyz[:,0])<.85) & (xyz[:,2]<0) & (xyz[:,1]<2))
        points.append(xyz)
    xyz = np.vstack(points)
    size = [round(float(s),4) for s in np.ptp(xyz,axis=0)]
    assert size[::2] == [2.74,1.58]
    stalls = {name:count+counts["frame"] for name,count in counts.items() if name!="frame"}
    assert all((t<13500 if lod else 40000<=t<=150000) for t in stalls.values())
    print("[verify]", path.name, size, len(raw), "bytes; triangles by root", counts, "by stall", stalls)
    return {
        "triangles_by_stall": stalls,
        "asset_key": path.stem, "file": "gltf/" + path.name, "scene_id": "town",
        "size_m": size, "lod": lod, "material_slots": sorted(mats),
        "triangles": sum(counts.values()), "vertices": len(xyz),
        "note": "frame + one of fruit/tea/wine/books/flowers; street +Z, counter (0,.93,.44), "
                "owner (0,0,-.58), lamp (.98,1.90,.61). Counts cover all six nodes.",
    }


def main():
    records = [export_lod(lod) for lod in (0,1)]
    manifest = {"version":1,"generated_by":"tools/blender",
                "scene_id":"town","assets":records}
    path = ASSETS / "manifest-silk.json"
    path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("[manifest] %s" % path)


if __name__ == "__main__":
    main()