"""Build 3 industrial railway track-gate assets inside one compact GLB + 3 studio renders.

Top-level nodes in public/models/world/track_gates.glb (each with local origin at ground center y=0):
  1. ChoiceGate  (~2.98 m wide x ~4.56 m tall) - single-lane bolted truss arch with recessed bezel
     sized for the existing 2.9 x 0.82 CanvasTexture sign + dedicated M_GateAccent emissive trim & beacons.
  2. TurboStrip  (~2.20 m wide x ~5.20 m long x ~0.14 m tall) - low-profile linear-induction booster
     with hazard side rails, sloped end ramps, and 3 directional chevrons pointing -Z (Blender +Y).
  3. SpringPad   (~2.15 m x ~2.15 m x ~0.24 m tall) - hydraulic launch pad with bolted base collar,
     4 corner coil/hydraulic shock pistons, raised impact plate, concentric target rings & chevron.

Coordinate conventions:
  Blender Z-up -> glTF Y-up (export_yup=True):
    Blender +X -> glTF +X
    Blender +Y -> glTF -Z (forward downrange, travel direction)
    Blender -Y -> glTF +Z (rear / approach side facing player camera)
    Blender +Z -> glTF +Y (up)

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools/blender/build_track_gates.py
"""
import os
import math
import shutil
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "world", "track_gates.glb")
OUT_REV = os.path.join(ROOT, "docs", "review", "p5-track-gates")
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(OUT_REV, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ---------------------------------------------------------------- materials
def make_mat(name, color, metallic=0.0, roughness=0.5, emission=None, emission_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return m


M_CONCRETE = make_mat("M_GateConcrete", (0.24, 0.25, 0.28), metallic=0.02, roughness=0.90)
M_STEEL = make_mat("M_GateSteel", (0.16, 0.20, 0.27), metallic=0.84, roughness=0.34)
M_STEEL_DARK = make_mat("M_GateSteelDark", (0.065, 0.082, 0.12), metallic=0.86, roughness=0.46)
M_BEZEL = make_mat("M_GateBezel", (0.028, 0.036, 0.056), metallic=0.42, roughness=0.54)
M_CHROME = make_mat("M_SpringChrome", (0.72, 0.77, 0.84), metallic=0.96, roughness=0.18)
M_HAZARD_Y = make_mat(
    "M_TrackHazardY",
    (1.0, 0.78, 0.12),
    metallic=0.08,
    roughness=0.42,
    emission=(1.0, 0.72, 0.08),
    emission_strength=0.22,
)
M_HAZARD_B = make_mat("M_TrackHazardB", (0.035, 0.038, 0.045), metallic=0.16, roughness=0.60)

# Dedicated emissive materials referenced by name in runner.js
M_GATE_ACCENT = make_mat(
    "M_GateAccent",
    (0.21, 0.88, 0.55),
    metallic=0.0,
    roughness=0.14,
    emission=(0.21, 0.88, 0.55),
    emission_strength=4.2,
)
M_STRIP_CYAN = make_mat(
    "M_StripCyan",
    (0.0, 0.96, 0.83),
    metallic=0.0,
    roughness=0.12,
    emission=(0.0, 0.96, 0.83),
    emission_strength=4.2,
)
M_STRIP_GOLD = make_mat(
    "M_StripGold",
    (1.0, 0.82, 0.25),
    metallic=0.04,
    roughness=0.14,
    emission=(1.0, 0.78, 0.16),
    emission_strength=3.9,
)
M_SPRING_GLOW = make_mat(
    "M_SpringGlow",
    (0.0, 0.96, 0.83),
    metallic=0.0,
    roughness=0.12,
    emission=(0.0, 0.96, 0.83),
    emission_strength=4.4,
)
M_SPRING_GOLD = make_mat(
    "M_SpringGold",
    (1.0, 0.82, 0.25),
    metallic=0.04,
    roughness=0.14,
    emission=(1.0, 0.78, 0.16),
    emission_strength=3.8,
)


# ---------------------------------------------------------------- mesh builder helper
class Builder:
    def __init__(self, mat):
        self.mat = mat
        self.bm = bmesh.new()

    def _add_bm(self, sub, mat4, bevel=0.0, seg=1, smooth=False):
        if bevel > 0.0:
            bmesh.ops.bevel(
                sub,
                geom=list(sub.edges),
                offset=bevel,
                segments=seg,
                affect='EDGES',
                profile=0.5,
                clamp_overlap=True,
            )
        vm = {v: self.bm.verts.new(mat4 @ v.co) for v in sub.verts}
        for f in sub.faces:
            nf = self.bm.faces.new([vm[v] for v in f.verts])
            nf.smooth = smooth
        sub.free()

    def box(self, center, size, rot_euler=(0.0, 0.0, 0.0), bevel=0.0, seg=1, smooth=False):
        sub = bmesh.new()
        bmesh.ops.create_cube(sub, size=1.0)
        s = Matrix.Diagonal((*size, 1.0))
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._add_bm(sub, t @ r @ s, bevel=bevel, seg=seg, smooth=smooth)

    def cyl(self, center, r1, r2, depth, segs=12, rot_euler=(0.0, 0.0, 0.0), smooth=True, cap=True):
        sub = bmesh.new()
        bmesh.ops.create_cone(sub, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._add_bm(sub, t @ r, smooth=smooth)

    def sphere(self, center, r, u=12, v=6, smooth=True):
        sub = bmesh.new()
        bmesh.ops.create_uvsphere(sub, u_segments=u, v_segments=v, radius=r)
        self._add_bm(sub, Matrix.Translation(Vector(center)), smooth=smooth)

    def strut(self, p0, p1, w, h=None, round_segs=0):
        a, b = Vector(p0), Vector(p1)
        vec = b - a
        ln = vec.length
        if ln < 1e-4:
            return
        mid = (a + b) * 0.5
        z_ax = vec.normalized()
        up = Vector((0.0, 0.0, 1.0)) if abs(z_ax.z) < 0.92 else Vector((1.0, 0.0, 0.0))
        x_ax = up.cross(z_ax).normalized()
        y_ax = z_ax.cross(x_ax).normalized()
        rot = Matrix((
            (x_ax.x, y_ax.x, z_ax.x, 0.0),
            (x_ax.y, y_ax.y, z_ax.y, 0.0),
            (x_ax.z, y_ax.z, z_ax.z, 0.0),
            (0.0, 0.0, 0.0, 1.0),
        ))
        sub = bmesh.new()
        if round_segs > 0:
            bmesh.ops.create_cone(
                sub, cap_ends=True, cap_tris=False, segments=round_segs,
                radius1=w, radius2=w if h is None else h, depth=ln,
            )
            self._add_bm(sub, Matrix.Translation(mid) @ rot, smooth=True)
        else:
            hh = w if h is None else h
            bmesh.ops.create_cube(sub, size=1.0)
            s = Matrix.Diagonal((w, hh, ln, 1.0))
            self._add_bm(sub, Matrix.Translation(mid) @ rot @ s, smooth=False)

    def arc_ring(self, center, r_in, r_out, z_bot, z_top, a0, a1, segs=10):
        cx, cy = center[0], center[1]
        pts_b_in, pts_b_out, pts_t_in, pts_t_out = [], [], [], []
        for i in range(segs + 1):
            a = a0 + (a1 - a0) * (i / segs)
            ca, sa = math.cos(a), math.sin(a)
            pts_b_in.append(self.bm.verts.new((cx + ca * r_in, cy + sa * r_in, z_bot)))
            pts_b_out.append(self.bm.verts.new((cx + ca * r_out, cy + sa * r_out, z_bot)))
            pts_t_in.append(self.bm.verts.new((cx + ca * r_in, cy + sa * r_in, z_top)))
            pts_t_out.append(self.bm.verts.new((cx + ca * r_out, cy + sa * r_out, z_top)))
        for i in range(segs):
            self.bm.faces.new((pts_t_in[i], pts_t_out[i], pts_t_out[i + 1], pts_t_in[i + 1])).smooth = False
            self.bm.faces.new((pts_b_out[i], pts_b_in[i], pts_b_in[i + 1], pts_b_out[i + 1])).smooth = False
            self.bm.faces.new((pts_b_out[i], pts_b_out[i + 1], pts_t_out[i + 1], pts_t_out[i])).smooth = True
            self.bm.faces.new((pts_b_in[i + 1], pts_b_in[i], pts_t_in[i], pts_t_in[i + 1])).smooth = True
        self.bm.faces.new((pts_b_in[0], pts_b_out[0], pts_t_out[0], pts_t_in[0])).smooth = False
        self.bm.faces.new((pts_b_out[-1], pts_b_in[-1], pts_t_in[-1], pts_t_out[-1])).smooth = False

    def octagon_prism(self, half_w, half_l, cut, z_bot, z_top):
        pts = [
            (-half_w + cut, -half_l), (half_w - cut, -half_l),
            (half_w, -half_l + cut), (half_w, half_l - cut),
            (half_w - cut, half_l), (-half_w + cut, half_l),
            (-half_w, half_l - cut), (-half_w, -half_l + cut),
        ]
        tv = [self.bm.verts.new((x, y, z_top)) for x, y in pts]
        bv = [self.bm.verts.new((x, y, z_bot)) for x, y in pts]
        self.bm.faces.new(tv).smooth = False
        self.bm.faces.new(list(reversed(bv))).smooth = False
        n = len(pts)
        for i in range(n):
            j = (i + 1) % n
            self.bm.faces.new((bv[i], bv[j], tv[j], tv[i])).smooth = False

    def wedge(self, x0, x1, y0, y1, z_base, z_h0, z_h1):
        vs = [
            self.bm.verts.new((x0, y0, z_base)),
            self.bm.verts.new((x1, y0, z_base)),
            self.bm.verts.new((x1, y1, z_base)),
            self.bm.verts.new((x0, y1, z_base)),
            self.bm.verts.new((x0, y0, z_h0)),
            self.bm.verts.new((x1, y0, z_h0)),
            self.bm.verts.new((x1, y1, z_h1)),
            self.bm.verts.new((x0, y1, z_h1)),
        ]
        for face in [
            (vs[4], vs[5], vs[6], vs[7]),
            (vs[3], vs[2], vs[1], vs[0]),
            (vs[0], vs[1], vs[5], vs[4]),
            (vs[1], vs[2], vs[6], vs[5]),
            (vs[2], vs[3], vs[7], vs[6]),
            (vs[3], vs[0], vs[4], vs[7]),
        ]:
            self.bm.faces.new(face).smooth = False

    def helix(self, center, coil_r, wire_r, z0, z1, turns=3.25, steps=22, ring_segs=6):
        cx, cy = center[0], center[1]
        pts = []
        for i in range(steps + 1):
            t = i / steps
            a = t * turns * 2.0 * math.pi
            pts.append(Vector((cx + math.cos(a) * coil_r, cy + math.sin(a) * coil_r, z0 + (z1 - z0) * t)))
        rings = []
        for i, p in enumerate(pts):
            tan = (pts[min(i + 1, steps)] - pts[max(i - 1, 0)]).normalized()
            radial = Vector((p.x - cx, p.y - cy, 0.0)).normalized()
            binorm = tan.cross(radial).normalized()
            ring = []
            for j in range(ring_segs):
                th = j * 2.0 * math.pi / ring_segs
                off = radial * (math.cos(th) * wire_r) + binorm * (math.sin(th) * wire_r)
                ring.append(self.bm.verts.new(p + off))
            rings.append(ring)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(ring_segs):
                jn = (j + 1) % ring_segs
                self.bm.faces.new((r0[j], r0[jn], r1[jn], r1[j])).smooth = True
        self.bm.faces.new(list(reversed(rings[0]))).smooth = False
        self.bm.faces.new(rings[-1]).smooth = False

    def finalize(self, name, parent):
        if len(self.bm.verts) == 0:
            self.bm.free()
            return None
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        obj = bpy.data.objects.new(name, me)
        obj.data.materials.append(self.mat)
        obj.parent = parent
        scene.collection.objects.link(obj)
        return obj


def make_root(name):
    e = bpy.data.objects.new(name, None)
    e.location = (0.0, 0.0, 0.0)
    scene.collection.objects.link(e)
    return e


def node_bounds(root):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    total_tris = 0
    for o in root.children:
        if o.type != 'MESH':
            continue
        tris = sum(max(1, len(p.vertices) - 2) for p in o.data.polygons)
        total_tris += tris
        for v in o.bound_box:
            wv = o.matrix_world @ Vector(v)
            mn.x = min(mn.x, wv.x)
            mn.y = min(mn.y, wv.y)
            mn.z = min(mn.z, wv.z)
            mx.x = max(mx.x, wv.x)
            mx.y = max(mx.y, wv.y)
            mx.z = max(mx.z, wv.z)
    return mn, mx, total_tris


# ---------------------------------------------------------------- 1. ChoiceGate
def build_choice_gate():
    """Single-lane bolted steel truss arch (~2.98 m wide x ~4.56 m tall).
    Sign recess clear opening (facing player = Blender -Y = glTF +Z):
      x: -1.45 .. +1.45 (2.90 m wide)
      z:  3.38 ..  4.20 (0.82 m tall, center z=3.79 m)
      backplate front face at Blender y = -0.05 (glTF z = +0.05)
      bezel outer lip extends to Blender y = -0.155 (glTF z = +0.155)
      runner.js mounts sign mesh at glTF (0, 3.79, 0.105) -> zero z-fighting!
    """
    root = make_root("ChoiceGate")
    conc = Builder(M_CONCRETE)
    steel = Builder(M_STEEL)
    steel_d = Builder(M_STEEL_DARK)
    bezel = Builder(M_BEZEL)
    accent = Builder(M_GATE_ACCENT)

    for sx in (-1, 1):
        cx = sx * 1.29
        # Stepped concrete anchor pad sitting cleanly on ballast (outer edge +-1.49 -> 2.98 m wide)
        conc.box((cx, 0.0, 0.08), (0.40, 0.56, 0.20), bevel=0.02)
        conc.box((cx, 0.0, 0.21), (0.34, 0.48, 0.08), bevel=0.015)
        # Base steel flange plate & 4 hex anchor bolts
        steel_d.box((cx, 0.0, 0.27), (0.30, 0.44, 0.04))
        for bx in (-0.10, 0.10):
            for by in (-0.16, 0.16):
                steel.cyl((cx + bx, by, 0.305), 0.020, 0.020, 0.04, segs=6, smooth=False)

        # Twin main vertical truss chord columns (front y=-0.14, rear y=+0.14)
        for sy in (-1, 1):
            cy = sy * 0.14
            steel.box((cx, cy, 1.80), (0.095, 0.095, 3.04))
            # Outer flange cap strips for crisp silhouette
            steel_d.box((cx + sx * 0.055, cy, 1.80), (0.032, 0.115, 3.04))

        # Horizontal tie rungs + diagonal Warren lattice braces between front/rear chords
        z_levels = [0.42, 1.00, 1.58, 2.16, 2.74, 3.26]
        for i, zl in enumerate(z_levels):
            steel_d.box((cx, 0.0, zl), (0.11, 0.34, 0.055))
            if i < len(z_levels) - 1:
                zn = z_levels[i + 1]
                y0, y1 = (-0.13, 0.13) if i % 2 == 0 else (0.13, -0.13)
                steel_d.strut((cx, y0, zl), (cx, y1, zn), 0.038, 0.038)
                # Subtle side cross-brace
                steel.strut((cx, -y0, zl), (cx, -y1, zn), 0.028, 0.028)

        # Inner heavy gusset collar & angled diagonal shoulder haunch bracing into overhead gantry
        steel_d.box((cx, 0.0, 3.29), (0.28, 0.38, 0.10))
        steel.strut((cx - sx * 0.04, 0.0, 2.66), (cx - sx * 0.44, 0.0, 3.31), 0.068, 0.22)
        steel_d.strut((cx - sx * 0.04, -0.13, 2.72), (cx - sx * 0.36, -0.13, 3.28), 0.035, 0.035)
        steel_d.strut((cx - sx * 0.04, 0.13, 2.72), (cx - sx * 0.36, 0.13, 3.28), 0.035, 0.035)

        # Vertical emissive accent strip facing approach camera (y=-0.195) & inner edge (x=+-1.21)
        accent.box((cx, -0.198, 1.80), (0.042, 0.024, 2.86))
        accent.box((cx - sx * 0.072, -0.135, 1.80), (0.022, 0.032, 2.86))
        # Glowing base edge marker on front face of concrete footing
        accent.box((cx, -0.285, 0.10), (0.28, 0.024, 0.055))

    # Overhead recessed sign bezel box (inner clear opening 2.90 x 0.82 at z=3.38..4.20)
    # Solid dark slate backplate (front face at y=-0.05 -> glTF z=+0.05)
    bezel.box((0.0, 0.02, 3.79), (2.98, 0.14, 0.90))
    # Rear stiffening vertical ribs on backplate (+Y side)
    for rx in (-1.20, -0.60, 0.0, 0.60, 1.20):
        steel_d.box((rx, 0.125, 3.79), (0.06, 0.07, 0.92))
    # 4 chamfered bezel lip bars protruding forward to y=-0.155 (glTF z=+0.155)
    bezel.box((0.0, -0.10, 4.245), (3.08, 0.11, 0.09), bevel=0.012)   # top
    bezel.box((0.0, -0.10, 3.335), (3.08, 0.11, 0.09), bevel=0.012)   # bottom
    bezel.box((-1.495, -0.10, 3.79), (0.09, 0.11, 0.84), bevel=0.012) # left
    bezel.box((1.495, -0.10, 3.79), (0.09, 0.11, 0.84), bevel=0.012)  # right
    # Heavy outer steel gantry brow hood & chin beam
    steel.box((0.0, -0.02, 4.325), (3.12, 0.34, 0.075), bevel=0.014)
    steel_d.box((0.0, 0.01, 3.265), (2.96, 0.28, 0.065), bevel=0.010)
    # Corner bolted gusset clamps on bezel corners
    for sx in (-1, 1):
        for sz in (3.34, 4.24):
            steel.box((sx * 1.48, -0.16, sz), (0.14, 0.035, 0.14), bevel=0.008)

    # Dedicated glowing brow & chin bars framing the sign
    accent.box((0.0, -0.162, 4.29), (2.88, 0.028, 0.036))
    accent.box((0.0, -0.162, 3.29), (2.88, 0.028, 0.036))

    # Twin caged industrial beacon housings mounted cleanly on top of gantry hood
    for sx in (-1, 1):
        bx = sx * 1.24
        steel_d.cyl((bx, -0.02, 4.39), 0.135, 0.12, 0.07, segs=12)
        steel.cyl((bx, -0.02, 4.43), 0.14, 0.14, 0.025, segs=12)
        accent.cyl((bx, -0.02, 4.50), 0.088, 0.084, 0.12, segs=12)
        accent.sphere((bx, -0.02, 4.56), 0.084, u=12, v=6)
        # Protective cage ribs + cap
        for a_i in range(4):
            ang = a_i * (math.pi * 0.5) + math.pi * 0.25
            rx = bx + math.cos(ang) * 0.118
            ry = -0.02 + math.sin(ang) * 0.118
            steel_d.strut((rx, ry, 4.44), (bx + math.cos(ang) * 0.105, -0.02 + math.sin(ang) * 0.105, 4.62), 0.015, round_segs=6)
        steel_d.cyl((bx, -0.02, 4.63), 0.112, 0.07, 0.035, segs=10)

    parts = [
        conc.finalize("ChoiceGate_Concrete", root),
        steel.finalize("ChoiceGate_Steel", root),
        steel_d.finalize("ChoiceGate_SteelDark", root),
        bezel.finalize("ChoiceGate_Bezel", root),
        accent.finalize("ChoiceGate_Accent", root),
    ]
    return root, [p for p in parts if p is not None]


# ---------------------------------------------------------------- 2. TurboStrip
def build_turbo_strip():
    """Low-profile linear-induction booster pad (~2.20 m wide x ~5.20 m long x ~0.14 m tall).
    3 sculpted recessed directional chevrons pointing Blender +Y (glTF -Z, travel direction).
    """
    root = make_root("TurboStrip")
    steel = Builder(M_STEEL)
    steel_d = Builder(M_STEEL_DARK)
    haz_y = Builder(M_HAZARD_Y)
    haz_b = Builder(M_HAZARD_B)
    cyan = Builder(M_STRIP_CYAN)
    gold = Builder(M_STRIP_GOLD)

    # Heavy recessed induction base deck sitting flush over track ties
    steel_d.box((0.0, 0.0, 0.028), (1.96, 4.76, 0.068), bevel=0.01)
    # Recessed dark steel trough plate inside side rails
    steel.box((0.0, 0.0, 0.064), (1.68, 4.56, 0.016))

    # Transverse induction grip ribs between chevrons
    for ry in (-2.05, -1.68, -0.45, -0.18, 0.96, 1.22, 2.08):
        steel_d.box((0.0, ry, 0.076), (1.62, 0.065, 0.022))

    # Bolted sloped end entry/exit ramps (total length = 2.60 * 2 = 5.20 m)
    steel_d.wedge(-1.04, 1.04, -2.60, -2.36, -0.01, 0.012, 0.078)
    steel_d.wedge(-1.04, 1.04, 2.36, 2.60, -0.01, 0.078, 0.012)
    # End ramp bolt heads
    for sy in (-1, 1):
        by = sy * 2.46
        for bx in (-0.82, -0.42, 0.0, 0.42, 0.82):
            steel.cyl((bx, by, 0.056), 0.022, 0.022, 0.022, segs=6, smooth=False)

    # Raised chamfered steel side guide rails (outer width ~2.20 m, top height ~0.14 m)
    for sx in (-1, 1):
        rx = sx * 0.99
        steel.box((rx, 0.0, 0.066), (0.22, 4.86, 0.136), bevel=0.018)
        # Beveled end caps on side rails
        steel_d.wedge(rx - 0.105, rx + 0.105, -2.60, -2.42, -0.005, 0.02, 0.125)
        steel_d.wedge(rx - 0.105, rx + 0.105, 2.42, 2.60, -0.005, 0.125, 0.02)
        # Alternating yellow/black hazard plates inlaid on top of side rails
        for k in range(8):
            yc = -2.06 + k * 0.59
            (haz_y if k % 2 == 0 else haz_b).box((rx + sx * 0.015, yc, 0.136), (0.165, 0.52, 0.016))
        # Inner glowing induction busbar rails flanking the chevrons
        for k in range(3):
            yc = -1.45 + k * 1.45
            (cyan if k % 2 == 0 else gold).box((sx * 0.835, yc, 0.095), (0.042, 1.16, 0.032))

    # 3 sculpted recessed glowing directional chevron coils pointing +Y (glTF -Z)
    def add_chevron(glow_b, y_tip, half_w=0.72, depth=0.72, width=0.20):
        for sx in (-1, 1):
            p0 = (0.0, y_tip, 0.095)
            p1 = (sx * half_w, y_tip - depth, 0.095)
            # Dark mounting cradle underneath
            steel_d.strut((p0[0], p0[1], 0.078), (p1[0], p1[1], 0.078), width + 0.07, 0.026)
            # Glowing sculpted coil bar on top
            glow_b.strut(p0, p1, width, 0.034)
        # Solid miter nose block at apex so chevron reads ultra-sharp
        glow_b.box((0.0, y_tip - 0.01, 0.095), (0.20, 0.20, 0.034), rot_euler=(0.0, 0.0, math.pi * 0.25))
        # Recessed nose bolt detail
        steel_d.cyl((0.0, y_tip - 0.02, 0.115), 0.035, 0.035, 0.014, segs=6, smooth=False)

    add_chevron(cyan, -0.92)
    add_chevron(gold, 0.48)
    add_chevron(cyan, 1.88)

    parts = [
        steel.finalize("TurboStrip_Steel", root),
        steel_d.finalize("TurboStrip_SteelDark", root),
        haz_y.finalize("TurboStrip_HazardY", root),
        haz_b.finalize("TurboStrip_HazardB", root),
        cyan.finalize("TurboStrip_ChevronCyan", root),
        gold.finalize("TurboStrip_ChevronGold", root),
    ]
    return root, [p for p in parts if p is not None]


# ---------------------------------------------------------------- 3. SpringPad
def build_spring_pad():
    """Hydraulic railway jump pad (~2.15 m x ~2.15 m x ~0.24 m tall).
    Beveled heavy base collar bolted to ties, 4 visible coil/hydraulic corner shocks,
    raised impact launch plate, concentric glowing target rings & upward chevron.
    """
    root = make_root("SpringPad")
    steel = Builder(M_STEEL)
    steel_d = Builder(M_STEEL_DARK)
    chrome = Builder(M_CHROME)
    haz_y = Builder(M_HAZARD_Y)
    haz_b = Builder(M_HAZARD_B)
    glow_c = Builder(M_SPRING_GLOW)
    glow_g = Builder(M_SPRING_GOLD)

    # Heavy beveled octagonal dark-steel base collar (2.15 x 2.15 m)
    steel_d.octagon_prism(1.075, 1.075, 0.26, -0.015, 0.068)
    # Recessed lower deck lip
    steel.octagon_prism(0.84, 0.84, 0.18, 0.062, 0.088)
    # Perimeter hex anchor bolts seated on base collar
    for bx, by in [
        (-0.92, -0.60), (-0.92, 0.0), (-0.92, 0.60),
        (0.92, -0.60), (0.92, 0.0), (0.92, 0.60),
        (-0.60, -0.92), (0.0, -0.92), (0.60, -0.92),
        (-0.60, 0.92), (0.0, 0.92), (0.60, 0.92),
    ]:
        steel.cyl((bx, by, 0.080), 0.028, 0.028, 0.028, segs=6, smooth=False)

    # Yellow/black caution trim blocks inlaid along all 4 outer base edges
    for side in range(4):
        for k in range(5):
            off = -0.58 + k * 0.29
            b = haz_y if k % 2 == 0 else haz_b
            if side == 0:
                b.box((off, -1.03, 0.068), (0.25, 0.08, 0.020))
            elif side == 1:
                b.box((off, 1.03, 0.068), (0.25, 0.08, 0.020))
            elif side == 2:
                b.box((-1.03, off, 0.068), (0.08, 0.25, 0.020))
            else:
                b.box((1.03, off, 0.068), (0.08, 0.25, 0.020))

    # Central hydraulic main plunger cylinder under launch plate
    steel_d.cyl((0.0, 0.0, 0.11), 0.28, 0.25, 0.10, segs=16)
    chrome.cyl((0.0, 0.0, 0.15), 0.16, 0.16, 0.09, segs=14)

    # 4 corner hydraulic shock pistons with 3D helical spring coils
    for sx in (-1, 1):
        for sy in (-1, 1):
            px, py = sx * 0.72, sy * 0.72
            # Lower mount collar
            steel_d.cyl((px, py, 0.078), 0.122, 0.114, 0.042, segs=10)
            # Chrome hydraulic damper rod
            chrome.cyl((px, py, 0.138), 0.048, 0.048, 0.124, segs=10)
            # Real 3D helical spring coil wrapped around damper rod
            chrome.helix((px, py), coil_r=0.095, wire_r=0.017, z0=0.082, z1=0.186, turns=3.25, steps=20, ring_segs=6)
            # Corner bumper bracket tab + glowing cap bolt on top plate
            steel_d.cyl((px, py, 0.200), 0.114, 0.106, 0.040, segs=10)
            steel.cyl((px, py, 0.228), 0.068, 0.068, 0.022, segs=8, smooth=False)
            glow_g.cyl((px, py, 0.240), 0.036, 0.036, 0.012, segs=8)

    # Raised beveled octagonal impact launch plate suspended on the 4 corner shocks
    steel.octagon_prism(0.84, 0.84, 0.20, 0.178, 0.220)
    steel_d.octagon_prism(0.76, 0.76, 0.18, 0.214, 0.228)

    # Glowing concentric target rings (4 segmented outer arcs + inner continuous gold ring)
    for k in range(4):
        a0 = k * (math.pi * 0.5) + 0.18
        a1 = (k + 1) * (math.pi * 0.5) - 0.18
        glow_c.arc_ring((0.0, 0.0), 0.54, 0.66, 0.224, 0.242, a0, a1, segs=8)
    glow_g.arc_ring((0.0, 0.0), 0.34, 0.42, 0.224, 0.242, 0.0, 2.0 * math.pi, segs=24)

    # Bold forward/upward glowing double chevron arrow inside the concentric target ring
    for sx in (-1, 1):
        glow_c.strut((0.0, 0.19, 0.238), (sx * 0.23, 0.02, 0.238), 0.072, 0.020)
        glow_g.strut((0.0, 0.02, 0.235), (sx * 0.17, -0.13, 0.235), 0.056, 0.018)
    glow_c.box((0.0, 0.175, 0.238), (0.072, 0.072, 0.020), rot_euler=(0.0, 0.0, math.pi * 0.25))
    glow_g.box((0.0, 0.008, 0.235), (0.056, 0.056, 0.018), rot_euler=(0.0, 0.0, math.pi * 0.25))

    parts = [
        steel.finalize("SpringPad_Steel", root),
        steel_d.finalize("SpringPad_SteelDark", root),
        chrome.finalize("SpringPad_Chrome", root),
        haz_y.finalize("SpringPad_HazardY", root),
        haz_b.finalize("SpringPad_HazardB", root),
        glow_c.finalize("SpringPad_GlowCyan", root),
        glow_g.finalize("SpringPad_GlowGold", root),
    ]
    return root, [p for p in parts if p is not None]


gate_root, gate_parts = build_choice_gate()
strip_root, strip_parts = build_turbo_strip()
spring_root, spring_parts = build_spring_pad()

all_roots = [gate_root, strip_root, spring_root]
all_parts = gate_parts + strip_parts + spring_parts

total_all_tris = 0
for r in all_roots:
    mn, mx, tris = node_bounds(r)
    total_all_tris += tris
    print(f"[track_gates] {r.name}: tris={tris} bounds min={tuple(round(x, 3) for x in mn)} max={tuple(round(x, 3) for x in mx)}")
print(f"[track_gates] TOTAL tris={total_all_tris}")

# ---------------------------------------------------------------- export GLB (each top-level node at origin!)
bpy.ops.object.select_all(action='DESELECT')
for r in all_roots:
    r.select_set(True)
for p in all_parts:
    p.select_set(True)
bpy.context.view_layer.objects.active = gate_root

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    use_selection=True,
    export_format='GLB',
    export_yup=True,
    export_apply=True,
    export_materials='EXPORT',
    export_texcoords=False,
    export_normals=True,
)
print(f"[track_gates] exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

# KHR_mesh_quantization pass via repo's @gltf-transform/functions
if shutil.which("node"):
    q_script = (
        "import { NodeIO } from '@gltf-transform/core';"
        "import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';"
        "import { dedup, quantize, prune } from '@gltf-transform/functions';"
        "const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS);"
        f"const p = {OUT_GLB!r};"
        "const doc = await io.read(p);"
        "await doc.transform(dedup(), quantize({ quantizePosition: 14, quantizeNormal: 8 }), prune());"
        "await io.write(p, doc);"
    )
    res = subprocess.run(["node", "--input-type=module", "-e", q_script], cwd=ROOT, capture_output=True, text=True)
    if res.returncode == 0:
        print(f"[track_gates] quantized {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")
    else:
        print(f"[track_gates] quantize skipped: {res.stderr.strip()}")

# ---------------------------------------------------------------- studio render verification (3 isolated views)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 24
scene.cycles.sample_clamp_indirect = 3.0
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = False
scene.render.resolution_x = 960
scene.render.resolution_y = 640
scene.render.film_transparent = False
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

world = bpy.data.worlds.new("StudioWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.018, 0.028, 0.068, 1.0)
bg.inputs[1].default_value = 0.85

# Matte dark slate ground plane representing rail bed
ground_me = bpy.data.meshes.new("StudioFloor")
gm = bmesh.new()
bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=18.0)
gm.to_mesh(ground_me)
gm.free()
ground_obj = bpy.data.objects.new("StudioFloor", ground_me)
ground_obj.location = (0.0, 0.0, -0.015)
ground_mat = make_mat("M_Floor", (0.045, 0.060, 0.095), metallic=0.10, roughness=0.72)
ground_obj.data.materials.append(ground_mat)
scene.collection.objects.link(ground_obj)

def add_area_light(name, loc, target, energy, color, size=5.0):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy
    ld.color = color
    ld.size = size
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = Vector(loc)
    lo.rotation_euler = (Vector(target) - lo.location).to_track_quat('-Z', 'Y').to_euler()
    return lo

key_l = add_area_light("Key", (6.0, -7.5, 6.8), (0.0, 0.0, 1.0), 1600.0, (1.0, 0.94, 0.86), size=5.0)
fill_l = add_area_light("Fill", (-6.5, -2.5, 4.5), (0.0, 0.0, 1.0), 850.0, (0.55, 0.80, 1.0), size=7.0)
rim_l = add_area_light("Rim", (0.0, 7.5, 5.5), (0.0, 0.0, 1.0), 1200.0, (0.20, 0.95, 0.90), size=6.0)

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

def set_node_vis(target_root):
    for r in all_roots:
        vis = (r == target_root)
        r.hide_render = not vis
        for c in r.children:
            c.hide_render = not vis

def render_view(fname, target_root, loc, tgt, lens=35, energy_scale=1.0):
    set_node_vis(target_root)
    key_l.data.energy = 1600.0 * energy_scale
    fill_l.data.energy = 850.0 * energy_scale
    rim_l.data.energy = 1200.0 * energy_scale
    cam_data.lens = lens
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT_REV, fname)
    bpy.ops.render.render(write_still=True)
    print(f"[track_gates] rendered {scene.render.filepath}")

# Render ChoiceGate with a temporary preview sign plate (NOT exported in GLB!)
mock_sign_b = Builder(make_mat("M_MockSign", (0.03, 0.14, 0.10), metallic=0.05, roughness=0.4, emission=(0.12, 0.55, 0.34), emission_strength=0.45))
mock_sign_b.box((0.0, -0.105, 3.79), (2.90, 0.012, 0.82))
mock_sign = mock_sign_b.finalize("MockSignPreview", gate_root)

render_view("gate_angle.png", gate_root, (4.2, -7.2, 3.25), (0.0, 0.0, 2.25), lens=32, energy_scale=1.15)
mock_sign.hide_render = True

render_view("strip_angle.png", strip_root, (3.2, -5.4, 2.6), (0.0, 0.0, 0.06), lens=34, energy_scale=0.65)
render_view("spring_angle.png", spring_root, (1.45, -2.95, 1.85), (0.0, 0.0, 0.12), lens=40, energy_scale=0.58)
