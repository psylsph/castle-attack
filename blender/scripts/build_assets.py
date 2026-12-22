"""Build every game model, export the GLBs and write the asset catalogue.

Usage:
  blender -b --factory-startup -P blender/scripts/build_assets.py -- [preview.png]

Outputs: public/assets/models/<set>.glb, blender/<set>.blend and
src/data/assetCatalog.json. The GLBs hold geometry, UVs and material *names*;
the engine supplies the materials (src/render/materials.ts), so textures are
shared between sets and downloaded once.

Everything is authored in game space (docs/asset-spec.md): metres, +X downrange,
+Y up. `to_blender` is the only place that converts. UVs are in metres, with u
along the longest side of a part so wood grain follows the beam.
"""

import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../..")

# Preview colours only; the game assigns real materials by these names.
MATERIALS = {
    "stone": (0.55, 0.50, 0.42),
    "reinforced_stone": (0.30, 0.30, 0.30),
    "wood": (0.45, 0.24, 0.10),
    "timber": (0.40, 0.20, 0.08),
    "iron": (0.12, 0.13, 0.15),
    "glass": (0.35, 0.62, 0.75),
    "rooftile": (0.60, 0.13, 0.06),
    "rope": (0.55, 0.40, 0.20),
    "cloth": (0.55, 0.03, 0.03),
    "gold": (0.80, 0.50, 0.10),
    "rock": (0.40, 0.37, 0.33),
    "bark": (0.20, 0.11, 0.06),
    "foliage": (0.10, 0.28, 0.07),
    "plaster": (0.75, 0.66, 0.50),
    "redpaint": (0.55, 0.05, 0.03),
    "ember": (1.00, 0.35, 0.05),
    "plague": (0.30, 0.75, 0.10),
    "mountain": (0.33, 0.38, 0.45),
    "snow": (0.85, 0.90, 0.95),
}


def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


class Model:
    """Accumulates parts, in game space, into one mesh object."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.slots = []

    def _add(self, part, material, matrix, uv_axis=None, smooth=False):
        """Merge a bmesh built around its own origin. Frees `part`."""
        if material not in self.slots:
            self.slots.append(material)
        slot = self.slots.index(material)
        part.normal_update()
        size = [0.0, 0.0, 0.0]
        for axis in range(3):
            values = [v.co[axis] for v in part.verts]
            size[axis] = max(values) - min(values)
        verts = {v: self.bm.verts.new(matrix @ v.co) for v in part.verts}
        for face in part.faces:
            try:
                new = self.bm.faces.new([verts[v] for v in face.verts])
            except ValueError:
                continue  # duplicate face
            new.material_index = slot
            new.smooth = smooth
            n = [abs(c) for c in face.normal]
            drop = n.index(max(n))
            axes = [a for a in range(3) if a != drop]
            if uv_axis is None:
                axes.sort(key=lambda a: -size[a])
                if abs(size[axes[0]] - size[axes[1]]) < 1e-6:
                    # Square face: keep v pointing up so courses stay level.
                    axes = [0, 2] if drop == 1 else [1, 2] if drop == 0 else [0, 1]
            else:
                axes.sort(key=lambda a: a == uv_axis)
            for loop, old in zip(new.loops, face.loops):
                co = old.vert.co
                loop[self.uv].uv = (co[axes[0]] + 0.5, co[axes[1]] + 0.5)
        part.free()

    def box(self, material, center, size, bevel=0.03, rotation=None, rough=0.0, seed=0):
        """Axis-aligned box in game space; `rotation` is a game-space Matrix."""
        part = bmesh.new()
        bmesh.ops.create_cube(part, size=1)
        for v in part.verts:  # game size (x, y, z) -> Blender (x, z, y)
            v.co = Vector((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1]))
        if bevel > 0:
            bmesh.ops.bevel(
                part,
                geom=part.edges[:],
                offset=min(bevel, min(size) * 0.3),
                segments=1,
                affect="EDGES",
            )
        if rough > 0:
            for v in part.verts:
                v.co += noise.noise_vector(v.co * 2.3 + Vector((seed, 0, 0))) * rough
        turn = rotation.to_4x4() if rotation else Matrix.Identity(4)
        self._add(part, material, Matrix.Translation(to_blender(center)) @ turn)

    def beam(self, material, start, end, width, depth=None, bevel=0.03):
        """Square-section bar between two game-space points."""
        a, b = to_blender(start), to_blender(end)
        depth = depth or width
        part = bmesh.new()
        bmesh.ops.create_cube(part, size=1)
        length = (b - a).length
        for v in part.verts:
            v.co = Vector((v.co.x * length, v.co.y * depth, v.co.z * width))
        bmesh.ops.bevel(
            part, geom=part.edges[:], offset=min(bevel, width * 0.25), segments=1, affect="EDGES"
        )
        turn = (b - a).to_track_quat("X", "Z").to_matrix().to_4x4()
        self._add(part, material, Matrix.Translation((a + b) / 2) @ turn)

    def cone(self, material, center, radius, top, height, sides=12, axis="y", smooth=True, spin=0.0):
        """Cylinder or cone centred on `center` along a game-space axis."""
        part = bmesh.new()
        bmesh.ops.create_cone(
            part, cap_ends=True, segments=sides, radius1=radius, radius2=max(top, 1e-4), depth=height
        )
        bmesh.ops.rotate(part, verts=part.verts, matrix=Matrix.Rotation(spin, 3, "Z"))
        turn = {
            "y": Matrix.Identity(4),
            "z": Matrix.Rotation(math.pi / 2, 4, "X"),
            "x": Matrix.Rotation(math.pi / 2, 4, "Y"),
        }[axis]
        self._add(part, material, Matrix.Translation(to_blender(center)) @ turn, uv_axis=2, smooth=smooth)

    def lathe(self, material, center, profile, sides=16):
        """Surface of revolution about game Y from (radius, y) pairs."""
        part = bmesh.new()
        rings = []
        for radius, y in profile:
            rings.append(
                [
                    part.verts.new(
                        (
                            radius * math.cos(2 * math.pi * i / sides),
                            radius * math.sin(2 * math.pi * i / sides),
                            y,
                        )
                    )
                    for i in range(sides)
                ]
            )
        for low, high in zip(rings, rings[1:]):
            for i in range(sides):
                j = (i + 1) % sides
                part.faces.new((low[i], low[j], high[j], high[i]))
        part.faces.new(list(reversed(rings[0])))
        part.faces.new(rings[-1])
        self._add(part, material, Matrix.Translation(to_blender(center)), uv_axis=2, smooth=True)

    def blob(self, material, center, radius, scale=(1, 1, 1), rough=0.0, detail=2, seed=0, smooth=True):
        """Lumpy icosphere: rocks, leaves, stone balls."""
        part = bmesh.new()
        bmesh.ops.create_icosphere(part, subdivisions=detail, radius=1)
        for v in part.verts:
            n = noise.noise(v.co * 1.4 + Vector((seed * 7.1, seed * 3.3, 0)))
            r = radius * (1 + rough * n * 2)
            v.co = Vector((v.co.x * r * scale[0], v.co.y * r * scale[2], v.co.z * r * scale[1]))
        self._add(part, material, Matrix.Translation(to_blender(center)), smooth=smooth)

    def torus(self, material, center, radius, thickness, axis="y", stretch=1.0, sides=12):
        part = bmesh.new()
        rings = []
        for i in range(sides):
            a = 2 * math.pi * i / sides
            ring = []
            for j in range(6):
                b = 2 * math.pi * j / 6
                r = radius + thickness * math.cos(b)
                ring.append(
                    part.verts.new((r * math.cos(a) * stretch, r * math.sin(a), thickness * math.sin(b)))
                )
            rings.append(ring)
        for i in range(sides):
            for j in range(6):
                k, m = (i + 1) % sides, (j + 1) % 6
                part.faces.new((rings[i][j], rings[k][j], rings[k][m], rings[i][m]))
        turn = {
            "y": Matrix.Identity(4),
            "z": Matrix.Rotation(math.pi / 2, 4, "X"),
            "x": Matrix.Rotation(math.pi / 2, 4, "Y"),
        }[axis]
        self._add(part, material, Matrix.Translation(to_blender(center)) @ turn, smooth=True)

    def sheet(self, material, corners):
        """Double-sided flat polygon from game-space corners."""
        if material not in self.slots:
            self.slots.append(material)
        for points in (corners, list(reversed(corners))):
            face = self.bm.faces.new([self.bm.verts.new(to_blender(p)) for p in points])
            face.material_index = self.slots.index(material)
            for loop, p in zip(face.loops, points):
                loop[self.uv].uv = (p[0] + p[2], p[1])

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for material in self.slots:
            mesh.materials.append(material_named(material))
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def material_named(name):
    material = bpy.data.materials.get(name)
    if material is None:
        material = bpy.data.materials.new(name)
        material.diffuse_color = (*MATERIALS[name], 1)
        shader = material.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = (*MATERIALS[name], 1)
        shader.inputs["Roughness"].default_value = 0.85
    return material


# ------------------------------------------------------------------ castle
# Component models fill a unit cube centred on the origin; the engine scales
# them by the component's `scale`, so they always match its collider.


def castle_set():
    for material in ("stone", "reinforced_stone", "wood", "iron", "glass"):
        rough = {"stone": 0.02, "reinforced_stone": 0.012}.get(material, 0)
        m = Model(f"{material}_block")
        m.box(material, (0, 0, 0), (1, 1, 1), bevel=0.035, rough=rough)
        yield m

    m = Model("beam")  # stretched along X by the engine
    for z in (-0.25, 0.25):
        m.box("timber", (0, 0, z), (1, 1, 0.49), bevel=0.04)
    yield m

    m = Model("merlon")
    m.box("stone", (0, -0.1, 0), (0.96, 0.8, 0.96), bevel=0.03, rough=0.015)
    m.box("stone", (0, 0.4, 0), (1, 0.2, 1), bevel=0.05, rough=0.01, seed=4)
    yield m

    # Square pyramid roof. The collider hint `pyramid` uses the same shape.
    m = Model("roof")
    m.cone("rooftile", (0, 0.03, 0), 0.7071, 0.0, 0.94, sides=4, smooth=False, spin=math.pi / 4)
    m.box("timber", (0, -0.47, 0), (1, 0.06, 1), bevel=0.01)
    m.cone("gold", (0, 0.49, 0), 0.02, 0.0, 0.06, sides=6)
    yield m

    m = Model("flag")  # pole and pennant standing in a stone socket
    m.box("stone", (0, -0.4, 0), (0.5, 0.2, 0.5), bevel=0.03)
    m.cone("timber", (0, 0.05, 0), 0.035, 0.03, 0.9, sides=8)
    m.blob("gold", (0, 0.5, 0), 0.05, detail=1)
    m.sheet("cloth", [(0.03, 0.12, 0), (0.95, 0.27, 0.06), (0.03, 0.46, 0)])
    yield m

    m = Model("banner")  # hanging lion-red standard, the usual target
    m.box("timber", (0, -0.44, 0), (0.6, 0.12, 0.6), bevel=0.03)
    m.cone("timber", (0, 0.02, 0), 0.05, 0.05, 0.92, sides=8)
    m.box("timber", (0, 0.42, 0), (0.07, 0.07, 0.9), bevel=0.01)
    for side in (-1, 1):
        x = side * 0.07
        m.sheet(
            "cloth",
            [(x, 0.4, -0.38), (x, 0.4, 0.38), (x, -0.22, 0.38), (x, -0.36, 0), (x, -0.22, -0.38)],
        )
        x = side * 0.08
        m.sheet("gold", [(x, 0.3, 0), (x, 0.05, 0.2), (x, -0.16, 0), (x, 0.05, -0.2)])
    m.blob("gold", (0, 0.49, 0), 0.06, detail=1)
    yield m

    for i in range(2):  # rubble
        m = Model(f"chunk_stone_{i}")
        m.blob("stone", (0, 0, 0), 0.52, (1, 0.8, 0.9), rough=0.55, detail=1, seed=i + 3, smooth=False)
        yield m
        m = Model(f"chunk_wood_{i}")
        m.box("timber", (0, 0, 0), (1.5, 0.28, 0.4), bevel=0.06, rough=0.12, seed=i * 5)
        yield m


# --------------------------------------------------------------- trebuchet
# Dimensions follow docs/asset-spec.md: pivot 5 m up, 8 m arm centred on its
# origin, counterweight hanging 1.5 m below its hook, supports outside |z| = 1.

PIVOT_Y = 5.0


def wheel(m, x, z, radius):
    m.cone("timber", (x, radius, z), radius, radius, 0.16, sides=16, axis="z", smooth=False)
    m.torus("iron", (x, radius, z), radius, 0.05, axis="z", sides=16)
    m.cone("iron", (x, radius, z), 0.13, 0.13, 0.3, sides=8, axis="z")


def trebuchet_set():
    for variant, braces, wheels in (("basic", 1, False), ("heavy", 2, False), ("advanced", 2, True)):
        lift = 0.35 if wheels else 0.0
        m = Model(f"trebuchet_{variant}_frame")
        for z in (-1.35, 1.35):  # ground rails
            m.beam("timber", (-2.6, 0.2 + lift, z), (2.6, 0.2 + lift, z), 0.34)
            for x in (-2.6, 2.6):
                m.box("iron", (x, 0.2 + lift, z), (0.22, 0.4, 0.4), bevel=0.03)
        for x in (-2.2, -0.75, 0.75, 2.2):
            m.beam("timber", (x, 0.32 + lift, -1.6), (x, 0.32 + lift, 1.6), 0.26)
        for z in (-1.3, 1.3):  # A-frames
            inner = math.copysign(1.2, z)
            for x in (-1.75, 1.75):
                m.beam("timber", (x, 0.35 + lift, z), (x * 0.08, PIVOT_Y - 0.1, inner), 0.32)
                m.box("iron", (x, 0.45 + lift, z), (0.5, 0.26, 0.42), bevel=0.04)
            m.beam("timber", (0, 0.35 + lift, z), (0, PIVOT_Y, inner), 0.3)
            m.beam("timber", (-1.25, 1.7, z), (1.25, 1.7, z), 0.24)
            if braces > 1:
                m.beam("timber", (-0.85, 2.9, z), (0.85, 2.9, z), 0.22)
                m.box("iron", (0, 2.9, z), (0.42, 0.3, 0.38), bevel=0.03)
                for x in (-1.25, 1.25):
                    m.box("iron", (x, 1.7, z), (0.4, 0.32, 0.36), bevel=0.03)
            m.box("iron", (0, PIVOT_Y, inner), (0.62, 0.55, 0.4), bevel=0.05)
            m.cone("iron", (0, PIVOT_Y, inner * 1.22), 0.16, 0.12, 0.12, sides=8, axis="z")
        m.cone("iron", (0, PIVOT_Y, 0), 0.1, 0.1, 2.5, sides=10, axis="z")  # axle
        # Winch at the back.
        m.cone("rope", (-2.2, 0.95 + lift, 0), 0.3, 0.3, 1.3, sides=14, axis="z")
        for z in (-0.75, 0.75):
            m.cone("timber", (-2.2, 0.95 + lift, z), 0.45, 0.45, 0.14, sides=12, axis="z", smooth=False)
            m.beam("timber", (-2.2, 0.3 + lift, z * 1.25), (-2.2, 1.25 + lift, z * 1.25), 0.2)
        m.cone("iron", (-2.2, 0.95 + lift, 0), 0.07, 0.07, 2.5, sides=8, axis="z")
        if wheels:
            for x in (-1.9, 1.9):
                for z in (-1.75, 1.75):
                    wheel(m, x, z, 0.6)
        yield m

        m = Model(f"trebuchet_{variant}_arm")
        m.beam("timber", (-4, 0, 0), (0.5, 0, 0), 0.42)
        m.beam("timber", (0.2, 0, 0), (4, 0, 0), 0.3)
        bands = [-3.8, -2.0, 0.35, 2.2, 3.8] + ([-3.0, -1.0, 1.3] if braces > 1 else [])
        for x in bands:
            s = 0.5 if x < 0.4 else 0.37
            m.box("iron", (x, 0, 0), (0.16, s, s), bevel=0.02)
        m.box("iron", (-2, 0, 0), (0.5, 0.52, 0.56), bevel=0.05)
        m.torus("iron", (4.05, 0, 0), 0.12, 0.035, axis="z", sides=10)
        yield m

        m = Model(f"trebuchet_{variant}_counterweight")
        for z in (-0.3, 0.3):  # hangers from the hook to the crate
            m.beam("iron", (0, 0.05, z * 0.6), (0, -0.45, z), 0.1)
        m.box("wood", (0, -0.95, 0), (1.0, 1.1, 1.0), bevel=0.04)
        for x in (-0.47, 0.47):
            for z in (-0.47, 0.47):
                m.box("iron" if braces > 1 else "timber", (x, -0.95, z), (0.14, 1.16, 0.14), bevel=0.02)
        for y in (-0.5, -1.4):
            m.box("iron", (0, y, 0), (1.08, 0.12, 1.08), bevel=0.02)
        for i, (x, z) in enumerate(((-0.2, -0.2), (0.22, -0.1), (0, 0.24))):
            m.blob("rock", (x, -0.42, z), 0.22, rough=0.3, detail=1, seed=i, smooth=False)
        yield m

    # Net around the shot; authored at 1 m radius and scaled to the projectile.
    m = Model("sling_pouch")
    for axis in ("x", "y", "z"):
        m.torus("rope", (0, 0, 0), 1.03, 0.07, axis=axis, sides=16)
    yield m


# -------------------------------------------------------------------- ammo
# Authored at 1 m radius and scaled by the ammo's `radius`. Barrels are 1.3
# radii half-height, matching BARREL_HALF_HEIGHT in Trebuchet.ts.


def barrel(name, body, emblem):
    m = Model(name)
    profile = [(0.8, -1.3), (0.93, -0.75), (1.0, 0.0), (0.93, 0.75), (0.8, 1.3)]
    m.lathe(body, (0, 0, 0), profile, sides=14)
    for y, r in ((-1.1, 0.88), (-0.5, 1.0), (0.5, 1.0), (1.1, 0.88)):
        m.cone("iron", (0, y, 0), r, r, 0.16, sides=14)
    m.cone(emblem, (0, 1.31, 0), 0.6, 0.6, 0.04, sides=12)
    return m


def ammo_set():
    m = Model("ammo_stone")
    m.blob("rock", (0, 0, 0), 1.0, rough=0.06, detail=2, seed=2)
    yield m

    m = Model("ammo_fire_pot")
    m.lathe(
        "iron",
        (0, 0, 0),
        [(0.45, -0.95), (0.85, -0.6), (1.0, -0.05), (0.88, 0.45), (0.66, 0.66), (0.8, 0.85)],
        sides=14,
    )
    m.cone("ember", (0, 0.86, 0), 0.68, 0.68, 0.04, sides=12)
    for x in (-1, 1):
        m.torus("iron", (x, 0.2, 0), 0.22, 0.06, axis="z", sides=10)
    yield m

    yield barrel("ammo_plague_barrel", "wood", "plague")
    yield barrel("ammo_explosive_barrel", "redpaint", "ember")

    m = Model("ammo_chain_shot")
    m.blob("iron", (0, 0, 0), 1.0, detail=2)
    m.torus("iron", (0, 0, 1.05), 0.25, 0.08, axis="x", sides=10)
    yield m

    m = Model("ammo_spiked_ball")
    m.blob("iron", (0, 0, 0), 0.82, detail=2)
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(16):
        y = 1 - 2 * (i + 0.5) / 16
        r = math.sqrt(1 - y * y)
        d = Vector((r * math.cos(golden * i), r * math.sin(golden * i), y))
        part = bmesh.new()
        bmesh.ops.create_cone(part, cap_ends=False, segments=5, radius1=0.2, radius2=0.0, depth=0.5)
        turn = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        m._add(part, "iron", Matrix.Translation(d * 0.98) @ turn, uv_axis=2)
    yield m


# ----------------------------------------------------------------- scenery
# Origins at ground level so the engine can drop them on the terrain.


def scenery_set():
    m = Model("pine")
    m.cone("bark", (0, 0.6, 0), 0.22, 0.16, 1.4, sides=7)
    for i in range(4):
        y = 1.5 + i * 1.15
        m.cone("foliage", (0, y, 0), 1.55 - i * 0.34, 0.12, 1.75, sides=9, smooth=False, spin=i * 0.4)
    yield m

    m = Model("oak")
    m.cone("bark", (0, 1.0, 0), 0.34, 0.2, 2.2, sides=7)
    m.beam("bark", (0, 1.6, 0), (0.9, 2.7, 0.2), 0.16)
    for i, (x, y, z, r) in enumerate(
        ((0, 3.7, 0, 1.6), (1.1, 3.1, 0.3, 1.15), (-1.1, 3.0, -0.2, 1.2), (0.1, 3.0, 1.0, 1.1))
    ):
        m.blob("foliage", (x, y, z), r, (1, 0.85, 1), rough=0.22, detail=2, seed=i, smooth=False)
    yield m

    m = Model("palm")
    trunk = [(0, -0.1), (0.12, 1.2), (0.36, 2.5), (0.74, 3.7), (1.2, 4.7)]
    for i, (a, b) in enumerate(zip(trunk, trunk[1:])):
        m.beam("bark", (a[0], a[1], 0), (b[0], b[1] + 0.06, 0), 0.34 - i * 0.04)
    for i in range(11):  # fronds arch out and droop
        turn = 2 * math.pi * i / 11 + 0.2
        lift = 0.55 if i % 2 else 0.15
        out = (math.cos(turn), math.sin(turn))
        spine = [(0, 0, 0.1), (0.9, lift, 0.34), (1.75, lift - 0.3, 0.3), (2.4, lift - 1.15, 0.05)]
        edges = [
            [(1.2 + out[0] * r - out[1] * w * k, 4.7 + y, out[1] * r + out[0] * w * k) for k in (-1, 1)]
            for r, y, w in spine
        ]
        for a, b in zip(edges, edges[1:]):
            m.sheet("foliage", [a[0], a[1], b[1], b[0]])
    for i in range(3):
        m.blob("bark", (1.2 + 0.2 * math.cos(i * 2.1), 4.5, 0.2 * math.sin(i * 2.1)), 0.15, detail=1)
    yield m

    m = Model("adobe")  # flat-roofed mud-brick house
    m.box("plaster", (0, 1.3, 0), (5, 2.6, 3.6), bevel=0.12)
    m.box("plaster", (-1.1, 3.4, -0.3), (2.6, 1.7, 2.6), bevel=0.12)
    for z in (-1.7, 1.7):  # parapet
        m.box("plaster", (0, 2.75, z), (5, 0.35, 0.22), bevel=0.05)
    m.box("plaster", (2.4, 2.75, 0), (0.22, 0.35, 3.6), bevel=0.05)
    for x in (-1.8, -0.9, 0, 0.9, 1.8):
        m.cone("timber", (x, 2.3, 1.85), 0.08, 0.08, 0.5, sides=6, axis="z")
    m.box("timber", (0.9, 0.85, 1.8), (0.9, 1.7, 0.08), bevel=0.02)
    m.box("timber", (-1.2, 1.5, 1.8), (0.6, 0.6, 0.08), bevel=0.02)
    m.box("timber", (-1.1, 3.5, 1.0), (0.5, 0.6, 0.08), bevel=0.02)
    yield m

    m = Model("bush")
    for i, (x, z, r) in enumerate(((0, 0, 0.6), (0.5, 0.2, 0.45), (-0.45, 0.15, 0.42))):
        m.blob("foliage", (x, r * 0.6, z), r, (1, 0.8, 1), rough=0.3, detail=1, seed=i, smooth=False)
    yield m

    for i in range(2):
        m = Model(f"rock_{i}")
        m.blob("rock", (0, 0.35, 0), 0.9, (1.25, 0.75, 1), rough=0.4, detail=2, seed=i * 4 + 1, smooth=False)
        yield m

    m = Model("fence")
    for x in (-1.5, 0, 1.5):
        m.beam("timber", (x, -0.1, 0), (x, 1.15, 0), 0.18)
    for y in (0.45, 0.9):
        m.beam("timber", (-1.7, y, 0.06), (1.7, y - 0.05, 0.06), 0.13)
    yield m

    m = Model("cottage")
    m.box("plaster", (0, 1.2, 0), (4, 2.4, 3), bevel=0.04)
    for x in (-2, 2):
        for z in (-1.5, 1.5):
            m.beam("timber", (x, 0, z), (x, 2.4, z), 0.24)
    for z in (-1.52, 1.52):
        m.beam("timber", (-2, 1.3, z), (2, 1.3, z), 0.16)
    m.box("timber", (0.8, 0.85, 1.52), (0.9, 1.7, 0.1), bevel=0.02)
    for side in (-1, 1):  # roof slopes
        m.box(
            "rooftile",
            (0, 3.15, side * 0.98),
            (4.7, 0.16, 2.6),
            bevel=0.03,
            rotation=Matrix.Rotation(side * 0.68, 3, "X"),
        )
    for x in (-1.98, 1.98):
        m.sheet("plaster", [(x, 2.4, -1.5), (x, 2.4, 1.5), (x, 3.7, 0)])
    m.box("rock", (-1.3, 3.6, 0.5), (0.5, 1.4, 0.5), bevel=0.04)
    yield m

    for i in range(2):  # distant peaks, unit footprint, scaled by the engine
        m = Model(f"mountain_{i}")
        part = bmesh.new()
        bmesh.ops.create_grid(part, x_segments=14, y_segments=14, size=0.5)
        for v in part.verts:
            d = max(0.0, 1 - 2 * v.co.length)
            ridge = 1 - abs(noise.noise(v.co * 5 + Vector((i * 9.0, 2, 0))))
            slope = d * d * (3 - 2 * d) * 0.6 + d * 0.4
            v.co.z = slope * (0.35 + 0.65 * ridge) * 0.9 - 0.02
        snow = []
        for face in part.faces:
            snow.append(face.calc_center_median().z > 0.5)
        caps = part.copy()
        bmesh.ops.delete(part, geom=[f for f, s in zip(part.faces, snow) if s], context="FACES")
        bmesh.ops.delete(caps, geom=[f for f, s in zip(caps.faces, snow) if not s], context="FACES")
        m._add(part, "mountain", Matrix.Identity(4))
        m._add(caps, "snow", Matrix.Identity(4))
        yield m

    m = Model("mesa")  # scree slope under a sheer cap, with a lower shoulder
    m.cone("rock", (0, 0.17, 0), 0.5, 0.33, 0.36, sides=13, smooth=False)
    m.cone("rock", (0, 0.62, 0), 0.31, 0.27, 0.58, sides=11, smooth=False)
    m.cone("rock", (0.24, 0.36, 0.05), 0.2, 0.15, 0.4, sides=8, smooth=False)
    yield m

    m = Model("cloud")
    for i, (x, y, r) in enumerate(((0, 0.1, 1.0), (1.1, 0, 0.75), (-1.1, 0, 0.7), (0.5, 0.55, 0.7), (1.9, -0.1, 0.45))):
        m.blob("snow", (x, y, 0), r, (1.1, 0.7, 0.8), rough=0.12, detail=2, seed=i)
    yield m


# ------------------------------------------------------------------ export

SETS = {
    "castle": castle_set,
    "trebuchet": trebuchet_set,
    "ammo": ammo_set,
    "scenery": scenery_set,
}


def export(name, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    path = os.path.join(ROOT, f"public/assets/models/{name}.glb")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_animations=False,
    )
    entries = {}
    for obj in objects:
        obj.data.calc_loop_triangles()
        entries[obj.name] = {
            "file": f"models/{name}.glb",
            "tris": len(obj.data.loop_triangles),
            "materials": [m.name for m in obj.data.materials],
        }
    print("SET", name, len(objects), "models", os.path.getsize(path), "bytes")
    return entries


def preview(path, sets):
    """Contact sheet: each set in its own row, every model scaled to fit."""
    scene = bpy.context.scene
    width = max(len(objects) for objects in sets.values())
    for row, objects in enumerate(sets.values()):
        for column, obj in enumerate(objects):
            corners = [Vector(c) for c in obj.bound_box]
            low = Vector([min(c[a] for c in corners) for a in range(3)])
            high = Vector([max(c[a] for c in corners) for a in range(3)])
            scale = 1.5 / max(high - low)
            obj.scale = (scale,) * 3
            obj.rotation_euler = (0, 0, 0.6)
            middle = Matrix.Rotation(0.6, 3, "Z") @ ((low + high) / 2 * scale)
            obj.location = Vector((column * 1.9, 0, -row * 1.9)) - middle
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = width * 1.9
    centre = Vector(((width - 1) * 0.95, 0, -(len(sets) - 1) * 0.95))
    camera.location = centre + Vector((0, -30, 10))
    camera.rotation_euler = (centre - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(camera)
    scene.camera = camera
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4
    sun.rotation_euler = (0.8, 0.2, 0.5)
    scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new("world")
    scene.world.color = (0.45, 0.55, 0.65)
    scene.render.resolution_x = 1900
    scene.render.resolution_y = int(1900 * (len(sets) * 1.95) / (width * 1.9))
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    random.seed(1)
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)
    catalog, sets = {}, {}
    for name, build in SETS.items():
        sets[name] = [model.finish() for model in build()]
        catalog.update(export(name, sets[name]))
    with open(os.path.join(ROOT, "src/data/assetCatalog.json"), "w") as f:
        json.dump(catalog, f, indent=2, sort_keys=True)
        f.write("\n")
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups
    bpy.ops.wm.save_as_mainfile(
        filepath=os.path.abspath(os.path.join(ROOT, "blender/siege-assets.blend")),
        compress=True,
    )
    if args:
        preview(os.path.abspath(args[0]), sets)


main()
