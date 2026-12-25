"""Blender 5.3: blender -b --factory-startup --python-exit-code 1 -P tools/blender/build_jade_bridge.py"""
import json
import struct
import sys
from pathlib import Path

import bpy
import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ASSETS = HERE.parents[1] / "assets"
sys.path.insert(0, str(HERE))
import kit_jade_bridge as k
from build_silk_stalls import contact_shade, image


def relief(key, lod):
    """Periodic mineral veins, flaked lacquer and tangent-space chisel/wood relief."""
    size = (192 if lod else 512) if key == k.STONE else (128 if lod else 256)
    rng = np.random.default_rng(888)
    v, u = np.indices((size, size)) / size

    def octave(n):
        a = rng.random((n,n))-.5
        i,j = (v*n).astype(int), (u*n).astype(int)
        s,t = u*n-j, v*n-i
        s,t = s*s*(3-2*s), t*t*(3-2*t)
        a = np.pad(a, (0,1), "wrap")
        return (a[i,j]*(1-s)+a[i,j+1]*s)*(1-t) + (a[i+1,j]*(1-s)+a[i+1,j+1]*s)*t

    noise = sum(octave(2**i)*.76**(i-2) for i in range(2,9))
    grit = rng.standard_normal((size,size))
    x,y = 2*np.pi*u, 2*np.pi*v
    if key == k.STONE:
        line = np.cos(x-2*y + noise*1.65)
        fissure = np.maximum(0, 1-np.abs(line)*22)**3
        chips = np.maximum(0,-grit-1.48)
        shade = .835+.183*noise+.04*grit-.125*chips-.16*fissure+.036*line
        h = .22*noise-.06*chips+.016*grit-.054*fissure
        albedo = np.stack([shade,shade+.016*line,shade+.023*line],axis=-1)
    else:
        w = x+.18*np.sin(x+y)+.09*np.sin(2*y-x)+.08*noise
        streak = np.sin(16*w + 2*np.sin(5*w))
        flake = np.clip((noise+.26*streak-.51)*2,0,1)
        shade = .78+.13*noise+.054*streak+.038*grit
        h = .03*streak+.05*noise+.01*grit-.07*flake
        albedo = np.stack([shade,shade*.87+flake*.34,shade*.82+flake*.21],axis=-1)
    du,dv = [np.roll(h,1,i)-np.roll(h,-1,i) for i in (1,0)]
    normal = np.stack([du*1.6,dv*1.6,np.ones_like(h)],axis=-1)
    normal /= np.linalg.norm(normal,axis=-1,keepdims=True)
    return image(key+"_grain",albedo), image(key+"_relief",.5+.5*normal,True)


def materials(lod):
    result = {}
    for key,rough,metal in [(k.STONE,.79,.015),(k.RED,.39,.045),(k.BRASS,.31,.67),
                            (k.JADE,.19,.105),(k.SILK,.55,.018),(k.PAPER,.8,0)]:
        mat = bpy.data.materials.new("M_bridge_"+key)
        mat.use_backface_culling = key != k.STONE
        tree = mat.node_tree
        inputs = tree.nodes.get("Principled BSDF").inputs
        inputs["Base Color"].default_value = (1,1,1,1)
        inputs["Metallic"].default_value = metal
        inputs["Roughness"].default_value = rough
        if key in (k.STONE,k.RED):
            color, relief_map = relief(key,lod)
            base = tree.nodes.new("ShaderNodeTexImage")
            base.image = color
            tree.links.new(base.outputs["Color"],inputs["Base Color"])
            bump = tree.nodes.new("ShaderNodeNormalMap")
            detail = tree.nodes.new("ShaderNodeTexImage")
            detail.image = relief_map
            tree.links.new(detail.outputs["Color"],bump.inputs["Color"])
            tree.links.new(bump.outputs["Normal"],inputs["Normal"])
        if key == k.PAPER:
            inputs["Emission Color"].default_value = (*k.rgb(0xFF992F),1)
            inputs["Emission Strength"].default_value = .96
        result[key] = mat
    return result


def verify(out, lod):
    raw = out.read_bytes()
    magic, version, size, n, kind = struct.unpack_from("<4sIII4s",raw)
    assert (magic,version,size,kind) == (b"glTF",2,len(raw),b"JSON")
    glb = json.loads(raw[20:20+n])
    assert len(glb["nodes"]) == 1 and glb["nodes"][0]["name"] == "JadeBridge"
    assert len(glb["images"]) == 4 and all("bufferView" in i for i in glb["images"])
    prims = glb["meshes"][0]["primitives"]
    assert len(prims) == len(glb["materials"]) == 6
    verts, triangles = [], 0
    for prim in prims:
        attrs = prim["attributes"]
        assert {"POSITION","COLOR_0","TEXCOORD_0","NORMAL"} <= attrs.keys()
        acc = glb["accessors"][attrs["POSITION"]]
        view = glb["bufferViews"][acc["bufferView"]]
        start = 28+n+view.get("byteOffset",0)+acc.get("byteOffset",0)
        verts.append(np.ndarray((acc["count"],3),"<f4",raw,start,(view.get("byteStride",12),4)))
        triangles += glb["accessors"][prim["indices"]]["count"]//3
    xyz = np.vstack(verts)
    assert np.isfinite(xyz).all()
    dims = [round(float(s),4) for s in np.ptp(xyz,axis=0)]
    print("[verify]",out.name,dims,triangles,"triangles",len(xyz),"vertices",size,"bytes")
    assert 0 < triangles < 25000 if lod else 60000 <= triangles <= 110000
    assert np.isclose(dims[0],13.6) and np.isclose(xyz[:,1].max(),3.74,atol=.12)
    x,y,z = xyz.T
    h = 2.22*(1-(x/6.8)**2)**2
    assert np.max((y-h)[abs(z)<2.89]) < .001
    assert not np.any((abs(x)<2.8)&(y<.87))
    return {"asset_key":out.stem,"file":"gltf/"+out.name,"scene_id":"town",
            "size_m":dims,"lod":lod,"material_slots":[m["name"] for m in glb["materials"]],
            "triangles":triangles,"vertices":len(xyz),
            "note":"13.6m clear span +X, 6.4m width; landings at y=0. Set pivot (0,.05,16)."}


def build(lod):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    obj = k.make(lod).mesh(materials(lod))
    obj.data.name = "SM_jade_bridge"
    contact_shade(obj.data)
    obj.data.update()
    bpy.context.view_layer.objects.active = obj
    out = ASSETS / "gltf" / f"SM_jade_bridge_L{lod}.glb"
    out.parent.mkdir(parents=True,exist_ok=True)
    status = bpy.ops.export_scene.gltf(filepath=str(out),export_format="GLB",use_selection=True,
        export_apply=True,export_yup=True,export_animations=False,export_skins=False,
        export_vertex_color="ACTIVE",export_all_vertex_colors=False)
    assert status == {"FINISHED"}
    return verify(out,lod)


if __name__ == "__main__":
    data = {"version":1,"generated_by":"tools/blender/build_jade_bridge.py",
            "scene_id":"town","assets":[build(i) for i in (0,1)]}
    path = ASSETS / "manifest-jade-bridge.json"
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
