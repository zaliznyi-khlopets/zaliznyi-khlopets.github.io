"""Build the industrial Broken Bridge Chasm + Steel Launch Ramp GLB + 3 studio renders.

Coordinate conventions:
  Blender Z-up -> glTF Y-up (export_yup=True):
    Blender +X -> glTF +X (lane width, across tracks)
    Blender +Y -> glTF -Z (forward downrange, far landing rim)
    Blender -Y -> glTF +Z (rear / approach side, player launches here)
    Blender +Z -> glTF +Y (up)

Single Source of Truth (matching runner.js bridgeGapRig & world.js track gauge):
  - Origin at ground center of chasm: (0, 0, 0)
  - Chasm span: glTF z = -6.2 .. +6.2 (Blender y = -6.2 .. +6.2)
  - Width: ~3.2 m (1 lane, LANE = 3.3 m)
  - Track rail gauge: x = +-0.76 m (matches world.js)
  - Steel Launch Ramp: glTF z = +5.95 .. +10.85 (centered at z ~ +8.2..+8.4,
    matching existing ramp trigger gp.d - 7.5 in runner.js)
  - Abyssal void cap at glTF y = 0.025 (masks continuous rails at y=0.0,
    sleepers at y=-0.10, ballast at y=-0.24).
  - Recessed water-glint animated VFX plane lives in runner.js at y = 0.042.

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools/blender/build_bridge_chasm.py
"""
import os
import math
import shutil
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "world", "bridge_chasm.glb")
OUT_REV = os.path.join(ROOT, "docs", "review", "p4-bridge-chasm")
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


M_ABYSS = make_mat("M_ChasmAbyss", (0.006, 0.014, 0.032), metallic=0.05, roughness=0.88)
M_CONCRETE = make_mat("M_ChasmConcrete", (0.24, 0.25, 0.28), metallic=0.02, roughness=0.90)
M_CONCRETE_DARK = make_mat("M_ChasmConcreteDark", (0.11, 0.12, 0.15), metallic=0.04, roughness=0.94)
M_STEEL = make_mat("M_ChasmSteel", (0.12, 0.15, 0.21), metallic=0.82, roughness=0.40)
M_STEEL_DARK = make_mat("M_ChasmSteelDark", (0.06, 0.075, 0.11), metallic=0.86, roughness=0.48)
M_RAIL = make_mat("M_ChasmRail", (0.62, 0.67, 0.74), metallic=0.94, roughness=0.22)
M_RUST = make_mat("M_ChasmRust", (0.26, 0.12, 0.07), metallic=0.35, roughness=0.78)
M_HAZARD_Y = make_mat(
    "M_ChasmHazardY",
    (1.0, 0.78, 0.12),
    metallic=0.08,
    roughness=0.42,
    emission=(1.0, 0.72, 0.08),
    emission_strength=0.25,
)
M_HAZARD_B = make_mat("M_ChasmHazardB", (0.035, 0.038, 0.045), metallic=0.15, roughness=0.62)
M_RAMP_GLOW = make_mat(
    "M_RampGlow",
    (0.0, 0.96, 0.83),
    metallic=0.0,
    roughness=0.14,
    emission=(0.0, 0.96, 0.83),
    emission_strength=4.0,
)
M_RAMP_GOLD = make_mat(
    "M_RampGold",
    (1.0, 0.82, 0.22),
    metallic=0.05,
    roughness=0.18,
    emission=(1.0, 0.78, 0.14),
    emission_strength=3.4,
)
M_BEACON_RED = make_mat(
    "M_BeaconRed",
    (1.0, 0.18, 0.22),
    metallic=0.0,
    roughness=0.10,
    emission=(1.0, 0.14, 0.18),
    emission_strength=6.5,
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

    def box(self, center, size, rot_euler=(0.0, 0.0, 0.0), bevel=0.0, smooth=False):
        sub = bmesh.new()
        bmesh.ops.create_cube(sub, size=1.0)
        s = Matrix.Diagonal((*size, 1.0))
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._add_bm(sub, t @ r @ s, bevel=bevel, smooth=smooth)

    def cyl(self, center, r1, r2, depth, segs=10, rot_euler=(0.0, 0.0, 0.0), smooth=True, cap=True):
        sub = bmesh.new()
        bmesh.ops.create_cone(sub, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._add_bm(sub, t @ r, smooth=smooth)

    def sphere(self, center, r, u=10, v=6, smooth=True):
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
            bmesh.ops.create_cone(sub, cap_ends=True, cap_tris=False, segments=round_segs, radius1=w, radius2=w if h is None else h, depth=ln)
            self._add_bm(sub, Matrix.Translation(mid) @ rot, smooth=True)
        else:
            hh = w if h is None else h
            bmesh.ops.create_cube(sub, size=1.0)
            s = Matrix.Diagonal((w, hh, ln, 1.0))
            self._add_bm(sub, Matrix.Translation(mid) @ rot @ s, smooth=False)

    def prism(self, top_pts, z_bot, z_top):
        """Extrude a closed 2D polygon (x, y) into a solid slab."""
        n = len(top_pts)
        tv = [self.bm.verts.new((x, y, z_top)) for x, y in top_pts]
        bv = [self.bm.verts.new((x, y, z_bot)) for x, y in top_pts]
        ft = self.bm.faces.new(tv)
        fb = self.bm.faces.new(list(reversed(bv)))
        ft.smooth = False
        fb.smooth = False
        for i in range(n):
            j = (i + 1) % n
            f = self.bm.faces.new((bv[i], bv[j], tv[j], tv[i]))
            f.smooth = False

    def finalize(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        obj = bpy.data.objects.new(name, me)
        obj.data.materials.append(self.mat)
        scene.collection.objects.link(obj)
        return obj


abyss = Builder(M_ABYSS)
conc = Builder(M_CONCRETE)
conc_d = Builder(M_CONCRETE_DARK)
steel = Builder(M_STEEL)
steel_d = Builder(M_STEEL_DARK)
rail = Builder(M_RAIL)
rust = Builder(M_RUST)
haz_y = Builder(M_HAZARD_Y)
haz_b = Builder(M_HAZARD_B)
glow_c = Builder(M_RAMP_GLOW)
glow_g = Builder(M_RAMP_GOLD)
beacon = Builder(M_BEACON_RED)

# ---------------------------------------------------------------- 1. chasm dark drop void & concrete curb frame
# Void floor sits at z = 0.025 (glTF y = 0.025) so it cleanly masks rails at y = 0.0
# while sitting below the runner.js animated water glint plane (y = 0.042).
abyss.box((0.0, 0.0, 0.005), (3.08, 12.1, 0.04))

# Deep structural chasm wall bands rising around the rim (for dramatic depth in game & studio views)
for sx in (-1, 1):
    # Outer concrete curbing framing the broken gap (keeps gap crisp inside 1 lane: ~3.2 m)
    conc_d.box((sx * 1.54, 0.0, 0.14), (0.20, 12.4, 0.24))
    conc.box((sx * 1.56, 0.0, 0.27), (0.24, 12.1, 0.06))
    # Inner steel edge trim lip
    steel_d.box((sx * 1.43, 0.0, 0.14), (0.06, 12.0, 0.24))
    # Structural flange bolts / ribs along curb
    for ry in (-4.8, -3.2, -1.6, 0.0, 1.6, 3.2, 4.8):
        steel.box((sx * 1.48, ry, 0.20), (0.14, 0.16, 0.24))
    # Yellow/black edge caution blocks along the left & right brink
    for k in range(10):
        yc = -5.4 + k * 1.2
        (haz_y if k % 2 == 0 else haz_b).box((sx * 1.56, yc, 0.305), (0.22, 0.56, 0.025))

# ---------------------------------------------------------------- 2. jagged broken concrete deck slabs (near y=-6.2, far y=+6.2)
def build_broken_rim(sy):
    """sy=-1 near (approach/ramp side), sy=+1 far (landing side)."""
    # Heavy abutment foundation threshold slab
    y_edge = sy * 6.08
    conc_d.box((0.0, y_edge + sy * 0.48, 0.07), (3.32, 0.96, 0.16))
    # Jagged fractured slab teeth overhanging inward toward the gap
    teeth_near = [
        (-1.42, -0.46, 0.85, 0.20),
        (-0.82, -0.18, 1.25, 0.24),
        (-0.18, 0.28, 0.68, 0.17),
        (0.28, 0.88, 1.05, 0.22),
        (0.88, 1.42, 0.72, 0.19),
    ]
    teeth_far = [
        (-1.42, -0.78, 1.08, 0.22),
        (-0.78, -0.10, 0.72, 0.18),
        (-0.10, 0.46, 1.38, 0.24),
        (0.46, 0.98, 0.78, 0.19),
        (0.98, 1.42, 1.15, 0.23),
    ]
    teeth = teeth_near if sy < 0 else teeth_far
    for idx, (x0, x1, jut, thick) in enumerate(teeth):
        xm = (x0 + x1) * 0.5
        y_base = sy * 6.26
        y_tip1 = sy * (6.05 - jut)
        y_tip2 = sy * (6.05 - jut * (0.58 + 0.18 * (idx % 2)))
        poly = [
            (x0, y_base),
            (x1, y_base),
            (x1, y_tip2),
            (xm + (0.08 if idx % 2 == 0 else -0.06), y_tip1),
            (x0, y_tip2 - sy * 0.08),
        ]
        if sy > 0:
            poly.reverse()
        conc.prism(poly, 0.04, 0.04 + thick)
        # Exposed broken dark concrete underside step
        inner = [(x, y * 0.995) for x, y in poly]
        conc_d.prism(inner, 0.02, 0.05 + thick * 0.45)

    # Thick concrete fascia lip beam across the back edge of the broken rim
    conc.box((0.0, sy * 6.42, 0.17), (3.36, 0.36, 0.30))
    # Yellow/black warning curb stripe across top edge of the far landing & near edge
    for k in range(8):
        xc = -1.40 + k * 0.40
        (haz_y if k % 2 == 0 else haz_b).box((xc, sy * 6.40, 0.325), (0.38, 0.24, 0.028))

    # Snapped dark-steel I-beam girders overhanging into the chasm
    for gx, len_g, drop, yaw in [
        (-0.98, 1.85, -0.14, 0.06 * sy),
        (-0.34, 1.15, -0.10, -0.08 * sy),
        (0.36, 1.55, -0.16, 0.05 * sy),
        (1.02, 1.40, -0.12, -0.07 * sy),
    ]:
        y0 = sy * 6.22
        y1 = sy * (6.22 - len_g)
        z0 = 0.16
        z1 = 0.16 + drop
        # Top flange
        steel_d.strut((gx, y0, z0 + 0.06), (gx + math.sin(yaw) * len_g, y1, z1 + 0.06), 0.16, 0.032)
        # Web
        rust.strut((gx, y0, z0), (gx + math.sin(yaw) * len_g, y1, z1), 0.038, 0.12)
        # Bottom flange
        steel.strut((gx, y0, z0 - 0.06), (gx + math.sin(yaw) * len_g, y1, z1 - 0.06), 0.16, 0.032)

    # Exposed rusted rebar rods poking out jaggedly from the concrete rim
    for rx, rlen, rdz, rdx in [
        (-1.18, 0.92, -0.08, 0.10),
        (-0.62, 1.18, -0.14, -0.14),
        (-0.08, 0.85, -0.05, 0.08),
        (0.55, 1.24, -0.12, 0.12),
        (1.16, 0.88, -0.09, -0.10),
    ]:
        rust.strut((rx, sy * 5.95, 0.18), (rx + rdx, sy * (5.95 - rlen), 0.18 + rdz), 0.018, round_segs=6)

    # Broken/bent steel rail stubs matching world.js exact track gauge (x = +-0.76 m)
    for sx in (-1, 1):
        rx = sx * 0.76
        # Straight approach stub on deck rim
        rail.box((rx, sy * 6.32, 0.22), (0.10, 0.95, 0.14))
        # First bent overhang segment curving downward over the drop
        rail.strut((rx, sy * 5.88, 0.22), (rx + sx * 0.05, sy * 4.88, 0.15), 0.095, 0.125)
        # Snapped downward tip plunging into the dark abyss
        rail.strut((rx + sx * 0.05, sy * 4.90, 0.15), (rx + sx * 0.10, sy * 4.18, -0.02), 0.085, 0.115)


build_broken_rim(-1)
build_broken_rim(1)

# Broken sleeper debris slabs half-submerged at the rims (gives real storytelling)
for dx, dy, yaw in [(-0.88, -4.55, 0.28), (0.72, -4.25, -0.34), (-0.42, 4.45, -0.24), (0.95, 4.70, 0.36)]:
    conc_d.box((dx, dy, 0.065), (0.85, 0.20, 0.09), rot_euler=(0.08, 0.10, yaw))

# Cross-brace broken steel tie-beam snapped partway across center of gap
steel_d.strut((-1.42, -2.15, 0.09), (-0.38, -1.72, 0.05), 0.11, 0.08)
steel_d.strut((1.42, 2.30, 0.09), (0.48, 1.85, 0.04), 0.11, 0.08)

# ---------------------------------------------------------------- 3. 4 industrial warning stanchions with caged red beacon lamps
for sx in (-1, 1):
    for sy in (-1, 1):
        bx = sx * 1.56
        by = -5.42 if sy < 0 else 5.86
        # Bolted concrete-steel pedestal base
        conc.box((bx, by, 0.28), (0.36, 0.36, 0.26), bevel=0.02)
        steel_d.box((bx, by, 0.425), (0.30, 0.30, 0.04))
        for cx in (-0.11, 0.11):
            for cy in (-0.11, 0.11):
                steel.cyl((bx + cx, by + cy, 0.46), 0.018, 0.018, 0.04, segs=6, smooth=False)
        # Main industrial steel post with alternating hazard bands
        steel.box((bx, by, 1.02), (0.14, 0.14, 1.18))
        for k in range(3):
            hz = 0.66 + k * 0.28
            (haz_y if k % 2 == 0 else haz_b).box((bx, by, hz), (0.152, 0.152, 0.14))
        # Top cap collar & lamp housing base
        steel_d.cyl((bx, by, 1.66), 0.15, 0.13, 0.14, segs=10)
        steel.cyl((bx, by, 1.75), 0.16, 0.16, 0.05, segs=10)
        # Glowing red industrial beacon dome
        beacon.cyl((bx, by, 1.91), 0.115, 0.110, 0.26, segs=12)
        beacon.sphere((bx, by, 2.04), 0.110, u=12, v=6)
        # Protective steel lamp cage: 4 vertical ribs + 2 rings + top cap
        for a_i in range(4):
            ang = a_i * (math.pi * 0.5) + math.pi * 0.25
            rx = bx + math.cos(ang) * 0.145
            ry = by + math.sin(ang) * 0.145
            steel_d.strut((rx, ry, 1.76), (bx + math.cos(ang) * 0.135, by + math.sin(ang) * 0.135, 2.08), 0.016, round_segs=6)
        for rz, rr in [(1.88, 0.148), (2.06, 0.138)]:
            for a_i in range(8):
                a0 = a_i * (math.pi / 4.0)
                a1 = (a_i + 1) * (math.pi / 4.0)
                steel_d.strut(
                    (bx + math.cos(a0) * rr, by + math.sin(a0) * rr, rz),
                    (bx + math.cos(a1) * rr, by + math.sin(a1) * rr, rz),
                    0.014,
                    round_segs=6,
                )
        steel_d.cyl((bx, by, 2.13), 0.14, 0.09, 0.05, segs=10)

# ---------------------------------------------------------------- 4. Steel Launch Ramp (near approach side: glTF z=+5.95..+10.85 -> Blender y=-10.85..-5.95)
RAMP_Y0 = -10.85   # low entry edge (z = 0.0)
RAMP_Y1 = -5.95    # high launch lip (z = 1.42)
RAMP_Z0 = 0.00
RAMP_Z1 = 1.42
RAMP_W = 2.74
RAMP_HW = RAMP_W * 0.5
RAMP_LEN = RAMP_Y1 - RAMP_Y0
RAMP_RISE = RAMP_Z1 - RAMP_Z0
RAMP_PITCH = math.atan2(RAMP_RISE, RAMP_LEN)


def ramp_z_at(y):
    t = max(0.0, min(1.0, (y - RAMP_Y0) / RAMP_LEN))
    return RAMP_Z0 + RAMP_RISE * t


def ramp_pt(x, y, dz=0.0):
    return (x, y, ramp_z_at(y) + dz)


# Solid sloped industrial steel deck core (tapered wedge from y0 to y1)
deck_bm = bmesh.new()
v0 = deck_bm.verts.new((-RAMP_HW, RAMP_Y0, 0.0))
v1 = deck_bm.verts.new((RAMP_HW, RAMP_Y0, 0.0))
v2 = deck_bm.verts.new((RAMP_HW, RAMP_Y1, 0.0))
v3 = deck_bm.verts.new((-RAMP_HW, RAMP_Y1, 0.0))
v4 = deck_bm.verts.new((-RAMP_HW, RAMP_Y0, 0.08))
v5 = deck_bm.verts.new((RAMP_HW, RAMP_Y0, 0.08))
v6 = deck_bm.verts.new((RAMP_HW, RAMP_Y1, RAMP_Z1))
v7 = deck_bm.verts.new((-RAMP_HW, RAMP_Y1, RAMP_Z1))
for face in [(v4, v5, v6, v7), (v3, v2, v1, v0), (v0, v1, v5, v4), (v1, v2, v6, v5), (v2, v3, v7, v6), (v3, v0, v4, v7)]:
    f = deck_bm.faces.new(face)
    f.smooth = False
vm = {v: steel_d.bm.verts.new(v.co) for v in deck_bm.verts}
for f in deck_bm.faces:
    steel_d.bm.faces.new([vm[v] for v in f.verts]).smooth = False
deck_bm.free()

# Slight angled steel deck plate cap sitting flush on the wedge core
steel.box(
    (0.0, (RAMP_Y0 + RAMP_Y1) * 0.5, (RAMP_Z1 + 0.08) * 0.5),
    (RAMP_W - 0.06, math.hypot(RAMP_LEN, RAMP_RISE - 0.08), 0.055),
    rot_euler=(RAMP_PITCH, 0.0, 0.0),
)

# Raised transverse anti-slip ribbed steel bars cleanly visible across the ramp slope
for i in range(12):
    ry = RAMP_Y0 + 0.34 + i * ((RAMP_LEN - 0.68) / 11.0)
    rz = ramp_z_at(ry) + 0.068
    steel_d.box((0.0, ry, rz), (RAMP_W - 0.24, 0.085, 0.036), rot_euler=(RAMP_PITCH, 0.0, 0.0))

# Glowing gold & cyan directional chevron strips pointing straight across the chasm (+Y in Blender = -Z glTF)
def add_ramp_chevron(builder, y_tip, half_w=0.92, depth=0.68, width=0.17, dz=0.082):
    for sx in (-1, 1):
        p0 = ramp_pt(0.0, y_tip, dz)
        p1 = ramp_pt(sx * half_w, y_tip - depth, dz)
        builder.strut(p0, p1, width, 0.036)

add_ramp_chevron(glow_g, -9.20, half_w=0.94, depth=0.68, width=0.17)
add_ramp_chevron(glow_c, -7.85, half_w=0.94, depth=0.68, width=0.17)
add_ramp_chevron(glow_g, -6.48, half_w=0.94, depth=0.68, width=0.17)

# Bright glowing launch lip bar right at the edge
glow_c.box((0.0, RAMP_Y1 - 0.06, RAMP_Z1 + 0.055), (RAMP_W - 0.14, 0.16, 0.055), rot_euler=(RAMP_PITCH, 0.0, 0.0))

# Helper for flush sloped side-skirt trapezoid panel (no stair-steps!)
def add_side_panel(builder, x_in, x_out, y_a, y_b, z_bot, z_ta, z_tb):
    vs = [
        builder.bm.verts.new((x_in, y_a, z_bot)),
        builder.bm.verts.new((x_out, y_a, z_bot)),
        builder.bm.verts.new((x_out, y_b, z_bot)),
        builder.bm.verts.new((x_in, y_b, z_bot)),
        builder.bm.verts.new((x_in, y_a, z_ta)),
        builder.bm.verts.new((x_out, y_a, z_ta)),
        builder.bm.verts.new((x_out, y_b, z_tb)),
        builder.bm.verts.new((x_in, y_b, z_tb)),
    ]
    for f in [(vs[4], vs[5], vs[6], vs[7]), (vs[3], vs[2], vs[1], vs[0]), (vs[0], vs[1], vs[5], vs[4]),
              (vs[1], vs[2], vs[6], vs[5]), (vs[2], vs[3], vs[7], vs[6]), (vs[3], vs[0], vs[4], vs[7])]:
        builder.bm.faces.new(f).smooth = False

# Side truss rails, Warren diagonal braces & flush yellow/black hazard skirts on both flanks
for sx in (-1, 1):
    rx = sx * (RAMP_HW + 0.05)
    # Lower horizontal sill beam sitting flush on ground
    steel.box((rx, (RAMP_Y0 + RAMP_Y1) * 0.5, 0.07), (0.14, RAMP_LEN + 0.06, 0.14))
    # Upper inclined chord rail along ramp edge
    steel.strut((rx, RAMP_Y0, 0.52), (rx, RAMP_Y1, RAMP_Z1 + 0.52), 0.095, 0.095)
    # Mid inclined guard rail
    steel_d.strut((rx, RAMP_Y0, 0.28), (rx, RAMP_Y1, RAMP_Z1 + 0.24), 0.065, 0.065)
    # Vertical truss stanchions & diagonals
    ys_truss = [RAMP_Y0 + (RAMP_LEN * i / 5.0) for i in range(6)]
    for i, ty in enumerate(ys_truss):
        tz_top = ramp_z_at(ty) + 0.52
        steel.strut((rx, ty, 0.08), (rx, ty, tz_top), 0.085, 0.085)
        if i < len(ys_truss) - 1:
            ty_n = ys_truss[i + 1]
            tz_n = ramp_z_at(ty_n) + 0.44
            steel_d.strut((rx, ty, 0.12), (rx, ty_n, tz_n), 0.052, 0.052)
    # Glowing cyan edge guide strip along top of side truss
    glow_c.strut((rx - sx * 0.02, RAMP_Y0 + 0.15, 0.575), (rx - sx * 0.02, RAMP_Y1, RAMP_Z1 + 0.575), 0.032, 0.032)

    # Flush sloped yellow/black hazard side skirt panels following the exact ramp slope
    x_in = sx * (RAMP_HW - 0.005)
    x_out = sx * (RAMP_HW + 0.038)
    for k in range(8):
        ya = RAMP_Y0 + (k / 8.0) * RAMP_LEN
        yb = RAMP_Y0 + ((k + 1) / 8.0) * RAMP_LEN
        za = max(0.06, ramp_z_at(ya))
        zb = max(0.06, ramp_z_at(yb))
        add_side_panel(haz_y if k % 2 == 0 else haz_b, min(x_in, x_out), max(x_in, x_out), ya, yb, 0.04, za, zb)

# Steel vertical support pier braces under the launch edge
for sx in (-1, 1):
    steel_d.box((sx * 1.12, RAMP_Y1 - 0.18, RAMP_Z1 * 0.5), (0.24, 0.24, RAMP_Z1))
    steel.box((sx * 1.12, RAMP_Y1 - 0.18, 0.05), (0.38, 0.38, 0.10))

# Finalize meshes
objs = [
    abyss.finalize("Chasm_Abyss"),
    conc.finalize("Chasm_Concrete"),
    conc_d.finalize("Chasm_ConcreteDark"),
    steel.finalize("Chasm_Steel"),
    steel_d.finalize("Chasm_SteelDark"),
    rail.finalize("Chasm_Rails"),
    rust.finalize("Chasm_Rust"),
    haz_y.finalize("Chasm_HazardYellow"),
    haz_b.finalize("Chasm_HazardBlack"),
    glow_c.finalize("Chasm_RampGlowCyan"),
    glow_g.finalize("Chasm_RampGlowGold"),
    beacon.finalize("Chasm_BeaconRed"),
]

# Stats & bounds
total_tris = 0
all_min = Vector((1e9, 1e9, 1e9))
all_max = Vector((-1e9, -1e9, -1e9))
for o in objs:
    me = o.data
    tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
    total_tris += tris
    print(f"[chasm] {o.name}: verts={len(me.vertices)} tris={tris}")
    for v in o.bound_box:
        wv = o.matrix_world @ Vector(v)
        all_min.x = min(all_min.x, wv.x)
        all_min.y = min(all_min.y, wv.y)
        all_min.z = min(all_min.z, wv.z)
        all_max.x = max(all_max.x, wv.x)
        all_max.y = max(all_max.y, wv.y)
        all_max.z = max(all_max.z, wv.z)
print(f"[chasm] TOTAL tris={total_tris}")
print(f"[chasm] BOUNDS min={tuple(round(x, 3) for x in all_min)} max={tuple(round(x, 3) for x in all_max)}")

# ---------------------------------------------------------------- export GLB
bpy.ops.object.select_all(action='DESELECT')
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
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
print(f"[chasm] exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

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
        print(f"[chasm] quantized {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")
    else:
        print(f"[chasm] quantize skipped: {res.stderr.strip()}")

# ---------------------------------------------------------------- studio render verification (3 views)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 24
scene.cycles.sample_clamp_indirect = 3.0
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = False
scene.render.resolution_x = 960
scene.render.resolution_y = 600
scene.render.film_transparent = False
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

world = bpy.data.worlds.new("StudioWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.018, 0.028, 0.068, 1.0)
bg.inputs[1].default_value = 0.85

# Matte dark slate ground plane representing bridge deck surface
ground_me = bpy.data.meshes.new("StudioFloor")
gm = bmesh.new()
bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=24.0)
gm.to_mesh(ground_me)
gm.free()
ground_obj = bpy.data.objects.new("StudioFloor", ground_me)
ground_obj.location = (0.0, -1.5, -0.02)
ground_mat = make_mat("M_Floor", (0.045, 0.060, 0.095), metallic=0.10, roughness=0.72)
ground_obj.data.materials.append(ground_mat)
scene.collection.objects.link(ground_obj)

def add_area_light(name, loc, target, energy, color, size=6.0):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy
    ld.color = color
    ld.size = size
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = Vector(loc)
    direction = Vector(target) - lo.location
    lo.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    return lo

add_area_light("Key", (7.5, -11.0, 9.5), (0.0, -2.5, 0.6), 2400.0, (1.0, 0.94, 0.86), size=6.0)
add_area_light("Fill", (-8.5, 2.0, 6.5), (0.0, 0.0, 0.6), 1200.0, (0.55, 0.80, 1.0), size=8.0)
add_area_light("Rim", (0.0, 12.0, 7.5), (0.0, -1.0, 0.8), 1800.0, (0.20, 0.95, 0.90), size=8.0)

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

def look_at(obj, loc, target):
    obj.location = Vector(loc)
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

views = [
    ("chasm_angle.png", (7.8, -14.8, 5.8), (0.0, -2.2, 0.6), 30),
    ("chasm_side.png", (15.5, -2.2, 2.8), (0.0, -2.2, 0.6), 34),
    ("chasm_front.png", (0.0, -16.2, 3.2), (0.0, -4.5, 0.7), 30),
]
for fname, loc, tgt, lens in views:
    cam_data.lens = lens
    look_at(cam, loc, tgt)
    scene.render.filepath = os.path.join(OUT_REV, fname)
    bpy.ops.render.render(write_still=True)
    print(f"[chasm] rendered {scene.render.filepath}")
