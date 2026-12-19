"""Build the industrial Ukrainian railway Biome Portal gantry arch (.glb) + 3 verification renders.

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools/blender/build_biome_portal.py
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "world", "biome_portal.glb")
OUT_REV = os.path.join(ROOT, "docs", "review", "p1-biomes")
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


M_STEEL_DARK = make_mat("M_SteelDark", (0.095, 0.118, 0.158), metallic=0.80, roughness=0.42)
M_STEEL_TRIM = make_mat("M_SteelTrim", (0.21, 0.25, 0.315), metallic=0.70, roughness=0.46)
M_CONCRETE = make_mat("M_Concrete", (0.27, 0.285, 0.31), metallic=0.02, roughness=0.88)
M_WARNING = make_mat("M_Warning", (0.80, 0.56, 0.10), metallic=0.14, roughness=0.52)
M_INSULATOR = make_mat("M_Insulator", (0.68, 0.74, 0.78), metallic=0.08, roughness=0.22)
M_SIGN_BACK = make_mat("M_SignBack", (0.035, 0.048, 0.082), metallic=0.45, roughness=0.58)
M_PORTAL_NEON = make_mat(
    "M_PortalNeon",
    (0.0, 0.96, 0.83),
    metallic=0.0,
    roughness=0.15,
    emission=(0.0, 0.96, 0.83),
    emission_strength=5.0,
)


# ---------------------------------------------------------------- mesh builder helpers
class Builder:
    def __init__(self, mat):
        self.mat = mat
        self.bm = bmesh.new()

    def _add_bm_transformed(self, sub, mat4, bevel=0.0, seg=1, smooth=False):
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
        vert_map = {}
        for v in sub.verts:
            vert_map[v] = self.bm.verts.new(mat4 @ v.co)
        for f in sub.faces:
            nf = self.bm.faces.new([vert_map[v] for v in f.verts])
            nf.smooth = smooth
        sub.free()

    def box(self, center, size, bevel=0.0, seg=1, rot_euler=(0.0, 0.0, 0.0), smooth=False):
        sub = bmesh.new()
        bmesh.ops.create_cube(sub, size=1.0)
        sx, sy, sz = size
        s_mat = Matrix.Diagonal((sx, sy, sz, 1.0))
        r_mat = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t_mat = Matrix.Translation(Vector(center))
        self._add_bm_transformed(sub, t_mat @ r_mat @ s_mat, bevel=bevel, seg=seg, smooth=smooth)

    def strut(self, p0, p1, w, d=None, bevel=0.0):
        """Rectangular steel member from p0 to p1."""
        if d is None:
            d = w
        a, b = Vector(p0), Vector(p1)
        vec = b - a
        length = vec.length
        if length < 1e-4:
            return
        mid = (a + b) * 0.5
        z_axis = vec.normalized()
        up = Vector((0.0, 1.0, 0.0)) if abs(z_axis.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        x_axis = up.cross(z_axis).normalized()
        y_axis = z_axis.cross(x_axis).normalized()
        rot = Matrix((
            (x_axis.x, y_axis.x, z_axis.x, 0.0),
            (x_axis.y, y_axis.y, z_axis.y, 0.0),
            (x_axis.z, y_axis.z, z_axis.z, 0.0),
            (0.0, 0.0, 0.0, 1.0),
        ))
        sub = bmesh.new()
        bmesh.ops.create_cube(sub, size=1.0)
        s_mat = Matrix.Diagonal((w, d, length, 1.0))
        self._add_bm_transformed(sub, Matrix.Translation(mid) @ rot @ s_mat, bevel=bevel, seg=1, smooth=False)

    def cyl(self, center, r_bot, r_top, depth, segs=12, rot_euler=(0.0, 0.0, 0.0), smooth=True):
        sub = bmesh.new()
        bmesh.ops.create_cone(
            sub,
            cap_ends=True,
            cap_tris=False,
            segments=segs,
            radius1=r_bot,
            radius2=r_top,
            depth=depth,
        )
        r_mat = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t_mat = Matrix.Translation(Vector(center))
        self._add_bm_transformed(sub, t_mat @ r_mat, bevel=0.0, smooth=smooth)

    def taper_box(self, z0, z1, x0, y0, x1, y1, cx=0.0, cy=0.0, bevel=0.03):
        """Frustum/pedestal centered at (cx, cy), from z0 (hx0,hy0) to z1 (hx1,hy1)."""
        sub = bmesh.new()
        v = [
            sub.verts.new((-x0, -y0, z0)),
            sub.verts.new((x0, -y0, z0)),
            sub.verts.new((x0, y0, z0)),
            sub.verts.new((-x0, y0, z0)),
            sub.verts.new((-x1, -y1, z1)),
            sub.verts.new((x1, -y1, z1)),
            sub.verts.new((x1, y1, z1)),
            sub.verts.new((-x1, y1, z1)),
        ]
        faces = [
            (v[0], v[3], v[2], v[1]),
            (v[4], v[5], v[6], v[7]),
            (v[0], v[1], v[5], v[4]),
            (v[1], v[2], v[6], v[5]),
            (v[2], v[3], v[7], v[6]),
            (v[3], v[0], v[4], v[7]),
        ]
        for fv in faces:
            sub.faces.new(fv)
        bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
        self._add_bm_transformed(sub, Matrix.Translation((cx, cy, 0.0)), bevel=bevel, seg=1, smooth=False)

    def finalize(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        obj = bpy.data.objects.new(name, me)
        obj.data.materials.append(self.mat)
        scene.collection.objects.link(obj)
        return obj


dark = Builder(M_STEEL_DARK)
trim = Builder(M_STEEL_TRIM)
conc = Builder(M_CONCRETE)
warn = Builder(M_WARNING)
ins = Builder(M_INSULATOR)
sign_back = Builder(M_SIGN_BACK)
neon = Builder(M_PORTAL_NEON)

# ---------------------------------------------------------------- dimensions (Blender Z-up)
# Clear inner opening = 9.8 m (x = ±4.90)
# Truss leg width = 0.90 m (inner ±4.90, outer ±5.80) -> outer gantry width = 11.6 m
# Depth along track Y = 1.04 m (y = ±0.52)
# Total height ~7.5 m (main top chord at z = 7.12, beacons peek at z = 7.56)
X_IN = 4.90
X_OUT = 5.80
X_MID = (X_IN + X_OUT) * 0.5  # 5.35
Y_HALF = 0.52
Z_BASE = 0.72
Z_BEAM_BOT = 5.72
Z_BEAM_TOP = 7.10
CHORD = 0.155
BRACE = 0.075

# ---------------------------------------------------------------- 1. concrete pedestals + baseplates + warning bands
for sx in (-1, 1):
    px = sx * X_MID
    # Lower footing slab (sits cleanly at z = 0)
    conc.taper_box(0.0, 0.24, 0.78, 0.88, 0.74, 0.84, cx=px, cy=0.0, bevel=0.025)
    # Main tapered concrete pier
    conc.taper_box(0.22, 0.68, 0.66, 0.74, 0.58, 0.66, cx=px, cy=0.0, bevel=0.03)
    # Railway yellow-amber hazard stripe collar wrapped near pedestal top
    warn.box((px, 0.0, 0.56), (1.23, 1.39, 0.11), bevel=0.01)
    # Steel anchor baseplate
    dark.box((px, 0.0, 0.71), (1.14, 1.24, 0.07), bevel=0.01)
    # 4 corner anchor bolts
    for bx in (-0.46, 0.46):
        for by in (-0.50, 0.50):
            trim.cyl((px + bx, by, 0.78), 0.042, 0.042, 0.09, segs=6, smooth=False)

    # Outer auxiliary buttress concrete pad
    ax = sx * 6.55
    conc.taper_box(0.0, 0.40, 0.38, 0.68, 0.32, 0.62, cx=ax, cy=0.0, bevel=0.025)
    warn.box((ax, 0.0, 0.30), (0.69, 1.29, 0.08), bevel=0.008)
    dark.box((ax, 0.0, 0.42), (0.58, 1.16, 0.05), bevel=0.008)

# ---------------------------------------------------------------- 2. steel truss lattice legs + side buttresses
Z_LEVELS = [Z_BASE, 1.72, 2.74, 3.76, 4.78, Z_BEAM_BOT, Z_BEAM_TOP]

for sx in (-1, 1):
    x0, x1 = sx * X_IN, sx * X_OUT
    px = sx * X_MID
    # 4 vertical chords
    for cx in (x0, x1):
        for cy in (-Y_HALF, Y_HALF):
            dark.box((cx, cy, (Z_BASE + Z_BEAM_TOP) * 0.5), (CHORD, CHORD, Z_BEAM_TOP - Z_BASE + 0.08), bevel=0.0)

    # Horizontal battens & diagonal cross-bracing per bay
    for i in range(len(Z_LEVELS) - 1):
        zb, zt = Z_LEVELS[i], Z_LEVELS[i + 1]
        # Horizontal frame rings
        for cy in (-Y_HALF, Y_HALF):
            trim.strut((x0, cy, zt), (x1, cy, zt), BRACE, BRACE)
            # Front/back diagonal lattice (alternating direction for authentic truss look)
            if i % 2 == 0:
                trim.strut((x0, cy, zb), (x1, cy, zt), BRACE * 0.85, BRACE * 0.85)
                trim.strut((x1, cy, zb), (x0, cy, zt), BRACE * 0.72, BRACE * 0.72)
            else:
                trim.strut((x1, cy, zb), (x0, cy, zt), BRACE * 0.85, BRACE * 0.85)
                trim.strut((x0, cy, zb), (x1, cy, zt), BRACE * 0.72, BRACE * 0.72)

        # Side faces (inner & outer) bracing along track Y
        for cx in (x0, x1):
            trim.strut((cx, -Y_HALF, zt), (cx, Y_HALF, zt), BRACE, BRACE)
            p_a = (cx, -Y_HALF, zb) if i % 2 == 0 else (cx, Y_HALF, zb)
            p_b = (cx, Y_HALF, zt) if i % 2 == 0 else (cx, -Y_HALF, zt)
            trim.strut(p_a, p_b, BRACE * 0.85, BRACE * 0.85)

        # Corner gusset plates at major joints
        for cy in (-Y_HALF, Y_HALF):
            trim.box((x0 + sx * 0.11, cy, zt), (0.24, 0.032, 0.22))
            trim.box((x1 - sx * 0.11, cy, zt), (0.24, 0.032, 0.22))

    # Angled side buttresses (A-frame outer brace down to x = ±6.55)
    for cy in (-Y_HALF + 0.06, Y_HALF - 0.06):
        dark.strut((sx * 6.55, cy, 0.44), (sx * X_OUT, cy, 4.78), 0.135, 0.125)
        trim.strut((sx * 6.18, cy, 2.55), (sx * X_OUT, cy, 2.55), 0.068, 0.068)
        trim.strut((sx * 6.38, cy, 1.45), (sx * X_OUT, cy, 1.45), 0.068, 0.068)
    trim.strut((sx * 6.18, -Y_HALF + 0.06, 2.55), (sx * 6.18, Y_HALF - 0.06, 2.55), 0.065, 0.065)
    trim.strut((sx * 6.55, -Y_HALF + 0.06, 0.80), (sx * 6.55, Y_HALF - 0.06, 0.80), 0.065, 0.065)

    # Inner knee-brace arch haunches (connect inner leg z=4.48 up to beam underside x=±3.58, z=5.72)
    for cy in (-Y_HALF, Y_HALF):
        dark.strut((sx * X_IN, cy, 4.48), (sx * 3.58, cy, Z_BEAM_BOT), 0.14, 0.125)
        trim.strut((sx * X_IN, cy, 5.10), (sx * 4.24, cy, Z_BEAM_BOT), 0.075, 0.075)
        # Haunch gusset web plate
        trim.box((sx * (X_IN - 0.16), cy, 5.56), (0.34, 0.036, 0.30))
    trim.strut((sx * 4.24, -Y_HALF, 5.10), (sx * 4.24, Y_HALF, 5.10), 0.065, 0.065)

    # Pillar top cap plates (both left & right!)
    dark.box((px, 0.0, Z_BEAM_TOP + 0.08), (1.16, 1.28, 0.08), bevel=0.01)

# ---------------------------------------------------------------- 3. overhead steel gantry truss beam
# 4 continuous horizontal box chords
for cz in (Z_BEAM_BOT, Z_BEAM_TOP):
    for cy in (-Y_HALF, Y_HALF):
        dark.box((0.0, cy, cz), (X_OUT * 2 + 0.24, CHORD + 0.02, CHORD + 0.02))

# 8 truss bays spanning -4.90 .. +4.90
N_BAYS = 8
xs = [-X_IN + i * (2 * X_IN / N_BAYS) for i in range(N_BAYS + 1)]
for i, bx in enumerate(xs):
    for cy in (-Y_HALF, Y_HALF):
        if 0 < i < N_BAYS:
            dark.strut((bx, cy, Z_BEAM_BOT), (bx, cy, Z_BEAM_TOP), 0.095, 0.095)
    # Cross tie top & bottom
    trim.strut((bx, -Y_HALF, Z_BEAM_BOT), (bx, Y_HALF, Z_BEAM_BOT), BRACE, BRACE)
    trim.strut((bx, -Y_HALF, Z_BEAM_TOP), (bx, Y_HALF, Z_BEAM_TOP), BRACE, BRACE)
    if i < N_BAYS:
        bx_next = xs[i + 1]
        for cy in (-Y_HALF, Y_HALF):
            if i % 2 == 0:
                trim.strut((bx, cy, Z_BEAM_BOT), (bx_next, cy, Z_BEAM_TOP), BRACE * 0.9, BRACE * 0.9)
            else:
                trim.strut((bx, cy, Z_BEAM_TOP), (bx_next, cy, Z_BEAM_BOT), BRACE * 0.9, BRACE * 0.9)
        # Top/bottom wind bracing diagonals
        trim.strut((bx, -Y_HALF, Z_BEAM_TOP), (bx_next, Y_HALF, Z_BEAM_TOP), 0.055, 0.055)
        trim.strut((bx, Y_HALF, Z_BEAM_BOT), (bx_next, -Y_HALF, Z_BEAM_BOT), 0.055, 0.055)

# Top service catwalk grating strip + safety rail on rear side
dark.box((0.0, 0.10, Z_BEAM_TOP + 0.085), (X_IN * 2 + 0.2, 0.62, 0.04), bevel=0.006)
for rx in (-4.4, -2.2, 0.0, 2.2, 4.4):
    trim.strut((rx, 0.44, Z_BEAM_TOP + 0.08), (rx, 0.44, Z_BEAM_TOP + 0.42), 0.04, 0.04)
trim.strut((-4.6, 0.44, Z_BEAM_TOP + 0.41), (4.6, 0.44, Z_BEAM_TOP + 0.41), 0.036, 0.036)

# ---------------------------------------------------------------- 4. catenary insulator brackets (3 lanes: -3.3, 0, +3.3)
for lx in (-3.3, 0.0, 3.3):
    # Steel drop bracket bolted to underside of truss
    dark.box((lx, 0.0, Z_BEAM_BOT - 0.08), (0.36, 0.88, 0.08), bevel=0.008)
    for dy in (-0.28, 0.28):
        # Ribbed porcelain insulator stack
        ins.cyl((lx, dy, Z_BEAM_BOT - 0.26), 0.072, 0.072, 0.26, segs=12)
        for rz in (-0.18, -0.26, -0.34):
            ins.cyl((lx, dy, Z_BEAM_BOT + rz), 0.105, 0.082, 0.04, segs=12)
        # Drop rod + wire clamp
        trim.cyl((lx, dy, Z_BEAM_BOT - 0.44), 0.024, 0.024, 0.14, segs=8)
    dark.box((lx, 0.0, Z_BEAM_BOT - 0.48), (0.12, 0.68, 0.055), bevel=0.006)

# ---------------------------------------------------------------- 5. overhead sign mounting frame (front face, Blender -Y -> glTF +Z)
# Matches bpSign in runner.js (PlaneGeometry 7.92 x 1.14 centered at y=6.42, z=0.72 in glTF)
SIGN_W, SIGN_H = 8.10, 1.26
SIGN_Z = 6.42
SIGN_Y = -0.68  # Blender -Y = glTF +Z (facing incoming runner)
FRAME_T = 0.095
FRAME_D = 0.11

# Outer perimeter bezel of sign frame
dark.box((0.0, SIGN_Y, SIGN_Z + SIGN_H * 0.5), (SIGN_W + FRAME_T, FRAME_D, FRAME_T))
dark.box((0.0, SIGN_Y, SIGN_Z - SIGN_H * 0.5), (SIGN_W + FRAME_T, FRAME_D, FRAME_T))
dark.box((-SIGN_W * 0.5, SIGN_Y, SIGN_Z), (FRAME_T, FRAME_D, SIGN_H + FRAME_T))
dark.box((SIGN_W * 0.5, SIGN_Y, SIGN_Z), (FRAME_T, FRAME_D, SIGN_H + FRAME_T))
# Dark matte backing plate behind the CanvasTexture sign
sign_back.box((0.0, SIGN_Y + 0.035, SIGN_Z), (SIGN_W - 0.04, 0.04, SIGN_H - 0.04))
# Heavy standoff arms connecting frame cleanly into truss front chord
for sx_arm in (-3.6, -1.2, 1.2, 3.6):
    for sz_arm in (Z_BEAM_BOT, Z_BEAM_TOP):
        trim.strut((sx_arm, -Y_HALF, sz_arm), (sx_arm, SIGN_Y + 0.04, max(SIGN_Z - SIGN_H * 0.42, min(SIGN_Z + SIGN_H * 0.42, sz_arm))), 0.072, 0.072)

# ---------------------------------------------------------------- 6. top railway signal beacon housings
for bx in (-X_MID, 0.0, X_MID):
    # Signal mounting pedestal
    dark.cyl((bx, -0.18, Z_BEAM_TOP + 0.22), 0.065, 0.055, 0.24, segs=10)
    # Hooded railway signal head housing
    dark.box((bx, -0.22, Z_BEAM_TOP + 0.36), (0.38, 0.28, 0.24), bevel=0.02)
    # Sun-visor hoods front & back
    trim.box((bx, -0.38, Z_BEAM_TOP + 0.45), (0.34, 0.14, 0.03))
    trim.box((bx, -0.06, Z_BEAM_TOP + 0.45), (0.34, 0.14, 0.03))
    # Glowing signal lenses (front & back)
    neon.cyl((bx, -0.35, Z_BEAM_TOP + 0.36), 0.088, 0.088, 0.045, segs=12, rot_euler=(math.pi / 2, 0, 0))
    neon.cyl((bx, -0.09, Z_BEAM_TOP + 0.36), 0.088, 0.088, 0.045, segs=12, rot_euler=(math.pi / 2, 0, 0))

# Outer beacon corner marker lamps halfway up pillar
for sx in (-1, 1):
    for lz in (2.2, 3.6):
        neon.box((sx * (X_IN - 0.06), -Y_HALF + 0.04, lz), (0.055, 0.075, 0.58))
        neon.box((sx * (X_IN - 0.06), Y_HALF - 0.04, lz), (0.055, 0.075, 0.58))

# ---------------------------------------------------------------- 7. M_PortalNeon continuous trim strips
for sx in (-1, 1):
    for cy in (-Y_HALF - 0.015, Y_HALF + 0.015):
        # Inner pillar continuous vertical neon rail
        neon.strut((sx * (X_IN - 0.04), cy, Z_BASE + 0.10), (sx * (X_IN - 0.04), cy, 4.55), 0.092, 0.065)
        # Angled knee-brace neon strip hugging inner arch curve
        neon.strut((sx * (X_IN - 0.04), cy, 4.48), (sx * 3.56, cy, Z_BEAM_BOT - 0.04), 0.095, 0.065)
        # Outer pillar slim accent ribs (upper half for cyber-railway silhouette)
        neon.strut((sx * (X_OUT + 0.025), cy, 2.75), (sx * (X_OUT + 0.025), cy, Z_BEAM_TOP - 0.06), 0.058, 0.052)

# Overhead gantry continuous lower & upper neon rails (front & back)
for cy in (-Y_HALF - 0.02, Y_HALF + 0.02):
    neon.box((0.0, cy, Z_BEAM_BOT - 0.06), (7.30, 0.07, 0.095))
    neon.box((0.0, cy, Z_BEAM_TOP + 0.05), (X_OUT * 2 + 0.18, 0.07, 0.088))

# Slim neon halo border hugging front sign bezel
neon.box((0.0, SIGN_Y - 0.052, SIGN_Z + SIGN_H * 0.5 + 0.01), (SIGN_W + 0.14, 0.036, 0.048))
neon.box((0.0, SIGN_Y - 0.052, SIGN_Z - SIGN_H * 0.5 - 0.01), (SIGN_W + 0.14, 0.036, 0.048))
neon.box((-SIGN_W * 0.5 - 0.01, SIGN_Y - 0.052, SIGN_Z), (0.048, 0.036, SIGN_H + 0.14))
neon.box((SIGN_W * 0.5 + 0.01, SIGN_Y - 0.052, SIGN_Z), (0.048, 0.036, SIGN_H + 0.14))

# Finalize meshes
objs = [
    dark.finalize("Portal_SteelDark"),
    trim.finalize("Portal_SteelTrim"),
    conc.finalize("Portal_Concrete"),
    warn.finalize("Portal_Warning"),
    ins.finalize("Portal_Insulators"),
    sign_back.finalize("Portal_SignBack"),
    neon.finalize("Portal_Neon"),
]

# Print mesh stats
total_tris = 0
for o in objs:
    me = o.data
    tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
    total_tris += tris
    print(f"[portal] {o.name}: verts={len(me.vertices)} tris={tris}")
print(f"[portal] TOTAL tris={total_tris}")

# Bounds check
all_min = Vector((1e9, 1e9, 1e9))
all_max = Vector((-1e9, -1e9, -1e9))
for o in objs:
    for v in o.bound_box:
        wv = o.matrix_world @ Vector(v)
        all_min.x = min(all_min.x, wv.x)
        all_min.y = min(all_min.y, wv.y)
        all_min.z = min(all_min.z, wv.z)
        all_max.x = max(all_max.x, wv.x)
        all_max.y = max(all_max.y, wv.y)
        all_max.z = max(all_max.z, wv.z)
print(f"[portal] BOUNDS min={tuple(round(x, 3) for x in all_min)} max={tuple(round(x, 3) for x in all_max)}")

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
print(f"[portal] exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

# Optional KHR_mesh_quantization pass via repo's @gltf-transform/functions (keeps GLB <= 250 KB, zero extra decoder)
import shutil, subprocess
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
        print(f"[portal] quantized {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")
    else:
        print(f"[portal] quantize skipped: {res.stderr.strip()}")

# ---------------------------------------------------------------- studio render verification (3 views)
# Use Cycles CPU with low samples for accurate metallic steel + glowing neon emission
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

# Clean dark-blue railway studio backdrop
world = bpy.data.worlds.new("StudioWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.018, 0.028, 0.068, 1.0)
bg.inputs[1].default_value = 0.85

# Studio ground plane (subtle matte dark slate to show footings resting at z=0)
ground_me = bpy.data.meshes.new("StudioFloor")
gm = bmesh.new()
bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=24.0)
gm.to_mesh(ground_me)
gm.free()
ground_obj = bpy.data.objects.new("StudioFloor", ground_me)
ground_mat = make_mat("M_Floor", (0.04, 0.055, 0.095), metallic=0.1, roughness=0.72)
ground_obj.data.materials.append(ground_mat)
scene.collection.objects.link(ground_obj)

# Key + Fill + Rim lights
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

add_area_light("Key", (9.5, -10.5, 11.0), (0.0, 0.0, 3.6), 4200.0, (1.0, 0.92, 0.82), size=7.0)
add_area_light("Fill", (-10.0, -9.0, 6.0), (0.0, 0.0, 3.6), 1900.0, (0.55, 0.78, 1.0), size=8.0)
add_area_light("Rim", (0.0, 11.5, 8.5), (0.0, 0.0, 4.0), 3400.0, (0.18, 0.95, 0.90), size=9.0)

cam_data = bpy.data.cameras.new("Cam")
cam_data.lens = 35
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

def look_at(obj, loc, target):
    obj.location = Vector(loc)
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

views = [
    ("portal_front.png", (0.0, -17.2, 4.1), (0.0, 0.0, 3.85), 35),
    ("portal_side.png", (19.0, -3.8, 4.1), (0.0, 0.0, 3.75), 30),
    ("portal_angle.png", (11.5, -13.6, 5.1), (0.0, 0.0, 3.85), 32),
]
for fname, loc, tgt, lens in views:
    cam_data.lens = lens
    look_at(cam, loc, tgt)
    scene.render.filepath = os.path.join(OUT_REV, fname)
    bpy.ops.render.render(write_still=True)
    print(f"[portal] rendered {scene.render.filepath}")
