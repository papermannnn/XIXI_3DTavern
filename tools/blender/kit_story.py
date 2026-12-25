"""第一夜桌面道具。three.js 坐标，单位米。烛火和信物辉光由场景驱动。"""
import math

import bpy
from lib_build import PALETTE, P, _finish, cyl, lathe, mat

PALETTE.update({
    "wax": ("#e8d6ac", 0.90, 0.00, 0.0),
    "warm_brass": ("#c18c46", 0.38, 0.62, 0.16),
    "pine_black": ("#182725", 0.88, 0.05, 0.0),
    "pine_scale": ("#344a47", 0.86, 0.00, 0.08),
    "frost": ("#a2d1cf", 0.82, 0.00, 0.2),
})


def build_candlestick():
    # 圈足、束腰、承蜡盘为同一条连续剖面，烛芯顶高 0.208。
    profile = [(.078, 0), (.080, .009), (.044, .018), (.021, .028),
               (.021, .046), (.054, .056), (.067, .071), (.060, .071), (.050, .063)]
    parts = [lathe("holder", profile, (0, 0, 0), "bronze", segments=12),
             cyl("collar", .027, .027, .009, (0, .038, 0), "gold"),
             lathe("candle", [(.036, .061), (.032, .19), (.023, .195), (.012, .19)],
                   (0, 0, 0), "wax", segments=10),
             cyl("wick", .004, .003, .021, (0, .1975, 0), "ink", segments=5)]
    for angle, length in ((.4, .032), (1.3, .061), (2.5, .025), (4.1, .050)):
        parts.append(lathe("drip", [(.003, 0), (.007, .006), (.005, length * .7), (.009, length)],
                           (.031 * math.cos(angle), .19 - length, .031 * math.sin(angle)),
                           "wax", segments=5))
    return parts


def build_bell_clapper():
    # 横卧，铜环与锤头同时贴桌。环用真正的环面，避免旋转体端盖封住穿绳孔。
    bpy.ops.mesh.primitive_torus_add(major_segments=12, minor_segments=6, major_radius=.041,
                                    minor_radius=.012, location=P(-.132, .012, 0))
    ring = _finish(bpy.context.object, "eye", "warm_brass", 0)
    start, end = P(-.087, .015, 0), P(.134, .051, 0)
    rod = cyl("rod", .014, .019, (end - start).length, (.0235, .033, 0), "warm_brass")
    rod.rotation_mode = "QUATERNION"
    rod.rotation_quaternion = (end - start).to_track_quat("Z", "Y")
    head = lathe("weight", [(.016, 0), (.042, .018), (.051, .045), (.047, .068),
                            (.034, .088), (.015, .096)], (.134, 0, 0), "warm_brass")
    band = cyl("rim", .052, .051, .009, (.134, .052, 0), "gold")
    return [ring, rod, head, band]


def build_pine_cone():
    # 连续果芯。六层鳞片交错生长，每片用两个四棱锥共底，朝上的棱面结霜。
    core = lathe("core", [(.031, 0), (.051, .033), (.05, .094), (.032, .166),
                          (.008, .23)], (0, 0, 0), "pine_black", segments=8)
    vertices, faces, frost = [], [], []
    for row, radius in enumerate((.060, .075, .073, .064, .049, .031)):
        y = .026 + row * .034
        for i in range(8):
            a = (i + row * .47) * math.tau / 8
            c, s = math.cos(a), math.sin(a)
            offset = len(vertices)
            for r, w, h in ((.35, 0, -.024), (.84, -.35, 0), (.95, 0, .032),
                            (.84, .35, 0), (1, 0, .005), (.5, 0, .006)):
                vertices.append(P(radius * (r*c - w*s), y+h, radius * (r*s + w*c)))
            for j in range(4):
                v, u = offset+j, offset+(j+1)%4
                if j in (1, 2) and (i + row) % 3 == 0:
                    frost.append(len(faces))
                faces.extend([(v, u, offset+4), (u, v, offset+5)])
    mesh = bpy.data.meshes.new("scales")
    mesh.from_pydata(vertices, [], faces)
    scales = bpy.data.objects.new("scales", mesh)
    bpy.context.collection.objects.link(scales)
    _finish(scales, "scales", "pine_scale", 0)
    mesh.materials.append(mat("frost"))
    for index in frost:
        mesh.polygons[index].material_index = 1
    return [core, scales]
