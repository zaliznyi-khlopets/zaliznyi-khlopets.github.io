"""Build sculpted Hero Props GLB + 3 studio verification renders.

Exports FOUR clearly named top-level nodes inside ONE compact GLB (public/models/hero_props.glb):
  - SantaHat:     origin at bottom center of scalloped fur brim cuff (Kirill & Coach in winter).
  - PrimeCrown:   origin at bottom center of royal flared band (tarpan_prime skin).
  - CoachCap:     origin at bottom center of sweatband (Coach non-winter athletic cap).
  - CoachWhistle: origin at chamber center (Coach metallic pea-whistle + lanyard stub).

Coordinate conventions (matches build_iron_armor.py & hero.js headYaw = Math.PI):
  Blender +X -> glTF +X (right)
  Blender -Y -> glTF +Z (FRONT: brow, visor, crown central diamond gem)
  Blender +Y -> glTF -Z (REAR: Santa hat drooping tail, Coach cap snapback cutout)
  Blender +Z -> glTF +Y (UP)

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools/blender/build_hero_props.py
"""
import os
import math
import shutil
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "hero_props.glb")
OUT_REV = os.path.join(ROOT, "docs", "review", "q2-hero-hats-auras")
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


# SantaHat
M_SANTA_VELVET = make_mat("M_SantaVelvet", (0.62, 0.025, 0.032), metallic=0.02, roughness=0.72)
M_SANTA_FUR = make_mat("M_SantaFur", (0.94, 0.96, 1.0), metallic=0.0, roughness=0.86, emission=(0.70, 0.78, 0.95), emission_strength=0.05)
M_PROP_GOLD = make_mat("M_PropGold", (0.95, 0.72, 0.14), metallic=0.90, roughness=0.20, emission=(0.32, 0.20, 0.02), emission_strength=0.14)

# PrimeCrown
M_CROWN_GOLD = make_mat("M_CrownGold", (0.96, 0.74, 0.16), metallic=0.94, roughness=0.15, emission=(0.34, 0.20, 0.02), emission_strength=0.16)
M_CROWN_TRIM = make_mat("M_CrownTrim", (0.08, 0.10, 0.16), metallic=0.88, roughness=0.28)
M_PRIME_CYAN = make_mat("M_PrimeCyan", (0.0, 0.96, 0.84), metallic=0.08, roughness=0.08, emission=(0.0, 0.96, 0.84), emission_strength=4.2)
M_PRIME_AMBER = make_mat("M_PrimeAmber", (1.0, 0.58, 0.06), metallic=0.12, roughness=0.12, emission=(1.0, 0.54, 0.05), emission_strength=2.2)

# CoachCap
M_CAP_RED = make_mat("M_CapRed", (0.64, 0.045, 0.040), metallic=0.02, roughness=0.68)
M_CAP_NAVY = make_mat("M_CapNavy", (0.028, 0.052, 0.155), metallic=0.04, roughness=0.62)
M_CAP_STITCH = make_mat("M_CapStitch", (0.78, 0.09, 0.07), metallic=0.02, roughness=0.56)

# CoachWhistle
M_WHISTLE_STEEL = make_mat("M_WhistleSteel", (0.82, 0.85, 0.90), metallic=0.96, roughness=0.16)
M_WHISTLE_DARK = make_mat("M_WhistleDark", (0.03, 0.04, 0.06), metallic=0.25, roughness=0.65)
M_WHISTLE_CORD = make_mat("M_WhistleCord", (0.62, 0.04, 0.04), metallic=0.0, roughness=0.80)

ALL_MATS = [
    M_SANTA_VELVET, M_SANTA_FUR, M_PROP_GOLD,
    M_CROWN_GOLD, M_CROWN_TRIM, M_PRIME_CYAN, M_PRIME_AMBER,
    M_CAP_RED, M_CAP_NAVY, M_CAP_STITCH,
    M_WHISTLE_STEEL, M_WHISTLE_DARK, M_WHISTLE_CORD,
]


# ---------------------------------------------------------------- bmesh multi-material builder
class MultiBuilder:
    def __init__(self, mats):
        self.mats = mats
        self.mat_idx = {m.name: i for i, m in enumerate(mats)}
        self.bm = bmesh.new()

    def _finish_sub(self, sub, mat4, mat, bevel=0.0, seg=1, smooth=True):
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
        mi = self.mat_idx[mat.name]
        vm = {v: self.bm.verts.new(mat4 @ v.co) for v in sub.verts}
        for f in sub.faces:
            try:
                nf = self.bm.faces.new([vm[v] for v in f.verts])
                nf.smooth = smooth
                nf.material_index = mi
            except ValueError:
                pass
        sub.free()

    def box(self, center, size, mat, rot_euler=(0.0, 0.0, 0.0), bevel=0.002, seg=1, smooth=True):
        sub = bmesh.new()
        bmesh.ops.create_cube(sub, size=1.0)
        s = Matrix.Diagonal((*size, 1.0))
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r @ s, mat, bevel=bevel, seg=seg, smooth=smooth)

    def cyl(self, center, r1, r2, depth, mat, segs=18, rot_euler=(0.0, 0.0, 0.0), smooth=True, cap=True):
        sub = bmesh.new()
        bmesh.ops.create_cone(sub, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r, mat, bevel=0.0, smooth=smooth)

    def sphere(self, center, radius, mat, segs=16, rings=10, scale=(1.0, 1.0, 1.0), rot_euler=(0.0, 0.0, 0.0), smooth=True, disp_fn=None):
        sub = bmesh.new()
        bmesh.ops.create_uvsphere(sub, u_segments=segs, v_segments=rings, radius=radius)
        if disp_fn is not None:
            for v in sub.verts:
                v.co = v.co * disp_fn(v.co)
        s = Matrix.Diagonal((*scale, 1.0))
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r @ s, mat, bevel=0.0, smooth=smooth)

    def icosphere(self, center, radius, mat, subdivisions=2, scale=(1.0, 1.0, 1.0), smooth=True, disp_fn=None):
        sub = bmesh.new()
        bmesh.ops.create_icosphere(sub, subdivisions=subdivisions, radius=radius)
        if disp_fn is not None:
            for v in sub.verts:
                v.co = v.co * disp_fn(v.co)
        s = Matrix.Diagonal((*scale, 1.0))
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ s, mat, bevel=0.0, smooth=smooth)

    def hollow_torus(self, r_major, r_minor, center, mat, seg_maj=24, seg_min=10, scale=(1.0, 1.0, 1.0), rot_euler=(0.0, 0.0, 0.0), smooth=True):
        sub = bmesh.new()
        rings = []
        for i in range(seg_maj):
            a = (i / seg_maj) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            ring = []
            for j in range(seg_min):
                b = (j / seg_min) * math.tau
                cb, sb = math.cos(b), math.sin(b)
                rr = r_major + cb * r_minor
                ring.append(sub.verts.new((ca * rr, sa * rr, sb * r_minor)))
            rings.append(ring)
        for i in range(seg_maj):
            r0, r1 = rings[i], rings[(i + 1) % seg_maj]
            for j in range(seg_min):
                nj = (j + 1) % seg_min
                sub.faces.new((r0[j], r1[j], r1[nj], r0[nj]))
        s = Matrix.Diagonal((*scale, 1.0))
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r @ s, mat, bevel=0.0, smooth=smooth)

    def sweep_tube(self, frames, mat, segs=18, cap_start=False, cap_end=False, smooth=True):
        """frames: list of (pos Vector, rx float, ry float, n_vec Vector, b_vec Vector, pinch_fn(angle)->float)."""
        sub = bmesh.new()
        rings = []
        for pos, rx, ry, nv, bv, pinch in frames:
            ring = []
            for i in range(segs):
                a = (i / segs) * math.tau
                k = pinch(a) if pinch else 1.0
                p = pos + nv * (math.cos(a) * rx * k) + bv * (math.sin(a) * ry * k)
                ring.append(sub.verts.new(p))
            rings.append(ring)
        for j in range(len(rings) - 1):
            r0, r1 = rings[j], rings[j + 1]
            for i in range(segs):
                ni = (i + 1) % segs
                sub.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
        if cap_start:
            sub.faces.new(list(reversed(rings[0])))
        if cap_end:
            sub.faces.new(rings[-1])
        self._finish_sub(sub, Matrix.Identity(4), mat, bevel=0.0, smooth=smooth)

    def loft_closed(self, rings_xyz, mat, cap_bot=False, cap_top=False, smooth=True):
        sub = bmesh.new()
        vrings = [[sub.verts.new(p) for p in ring] for ring in rings_xyz]
        n = len(vrings[0])
        for j in range(len(vrings) - 1):
            r0, r1 = vrings[j], vrings[j + 1]
            for i in range(n):
                ni = (i + 1) % n
                sub.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
        if cap_bot:
            sub.faces.new(list(reversed(vrings[0])))
        if cap_top:
            sub.faces.new(vrings[-1])
        self._finish_sub(sub, Matrix.Identity(4), mat, bevel=0.0, smooth=smooth)

    def add_octa_gem(self, center, rx, ry, rz, mat, rot_euler=(0.0, 0.0, 0.0)):
        """Crisp faceted kite/diamond gem."""
        sub = bmesh.new()
        # Table + girdle + culet style diamond oriented with main face pointing toward -Y (front)
        t_y = -ry
        g_y = -ry * 0.25
        b_y = ry * 0.55
        table = [
            sub.verts.new((0.0, t_y, rz * 0.62)),
            sub.verts.new((rx * 0.56, t_y, 0.0)),
            sub.verts.new((0.0, t_y, -rz * 0.62)),
            sub.verts.new((-rx * 0.56, t_y, 0.0)),
        ]
        girdle = [
            sub.verts.new((0.0, g_y, rz)),
            sub.verts.new((rx, g_y, 0.0)),
            sub.verts.new((0.0, g_y, -rz)),
            sub.verts.new((-rx, g_y, 0.0)),
        ]
        back = sub.verts.new((0.0, b_y, 0.0))
        sub.faces.new(table)
        for i in range(4):
            ni = (i + 1) % 4
            sub.faces.new((table[i], girdle[i], girdle[ni], table[ni]))
            sub.faces.new((girdle[i], back, girdle[ni]))
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r, mat, bevel=0.0, smooth=False)

    def finalize(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        obj = bpy.data.objects.new(name, me)
        used = {p.material_index for p in me.polygons}
        remap = {}
        for old_idx in sorted(used):
            remap[old_idx] = len(obj.data.materials)
            obj.data.materials.append(self.mats[old_idx])
        for p in me.polygons:
            p.material_index = remap[p.material_index]
        scene.collection.objects.link(obj)
        return obj


def bezier3(p0, p1, p2, p3, t):
    u = 1.0 - t
    return p0 * (u ** 3) + p1 * (3.0 * u * u * t) + p2 * (3.0 * u * t * t) + p3 * (t ** 3)


def bezier3_tan(p0, p1, p2, p3, t):
    u = 1.0 - t
    return (p1 - p0) * (3.0 * u * u) + (p2 - p1) * (6.0 * u * t) + (p3 - p2) * (3.0 * t * t)


def parallel_transport(points, tangents, init_n=Vector((1.0, 0.0, 0.0))):
    n_prev = init_n.copy()
    n_prev = (n_prev - tangents[0] * n_prev.dot(tangents[0])).normalized()
    frames_nb = []
    for i, t in enumerate(tangents):
        if i == 0:
            n = n_prev
        else:
            q = tangents[i - 1].rotation_difference(t)
            n = (q @ n_prev)
            n = (n - t * n.dot(t)).normalized()
            n_prev = n
        b = t.cross(n).normalized()
        frames_nb.append((n, b))
    return frames_nb


# ================================================================
# NODE 1: SantaHat (front = -Y, drooping tail = +Y, up = +Z)
# ================================================================
sh = MultiBuilder(ALL_MATS)

# 1a. Scalloped puffy white faux-fur brim cuff (multi-lobe organic loft, NOT a plain torus!)
BRIM_MAJ = 36
BRIM_MIN = 10
BRIM_RX = 0.162
BRIM_RY = 0.178
BRIM_CZ = 0.036

sub_fur = bmesh.new()
fur_rings = []
for i in range(BRIM_MAJ):
    a = (i / BRIM_MAJ) * math.tau
    ca, sa = math.cos(a), math.sin(a)
    # 12 primary plush pillowy puffs + secondary subtle organic wave
    scallop = 1.0 + 0.17 * math.cos(a * 12.0) + 0.06 * math.sin(a * 7.0 + 0.6)
    z_wave = 0.008 * math.sin(a * 12.0 + 0.35) + 0.005 * math.cos(a * 2.0)
    # Slightly thicker cuff in front & sides for a lush silhouette
    tube_r_rad = 0.044 * scallop
    tube_r_z = 0.046 * (0.94 + 0.14 * math.sin(a * 12.0))
    # Slight organic dip over forehead (-Y) and snug lift at ears/nape
    cx = ca * BRIM_RX
    cy = sa * BRIM_RY
    cz = BRIM_CZ + z_wave - 0.008 * (-sa if sa < 0 else 0.0)
    ring = []
    for j in range(BRIM_MIN):
        b = (j / BRIM_MIN) * math.tau
        cb, sb = math.cos(b), math.sin(b)
        # Flatter soft inner face so head fits comfortably without clipping
        rad_k = 0.72 if cb < 0 else 1.08
        rr_x = cx + ca * cb * tube_r_rad * rad_k
        rr_y = cy + sa * cb * tube_r_rad * rad_k
        rr_z = cz + sb * tube_r_z
        ring.append(sub_fur.verts.new((rr_x, rr_y, rr_z)))
    fur_rings.append(ring)

for i in range(BRIM_MAJ):
    r0, r1 = fur_rings[i], fur_rings[(i + 1) % BRIM_MAJ]
    for j in range(BRIM_MIN):
        nj = (j + 1) % BRIM_MIN
        sub_fur.faces.new((r0[j], r1[j], r1[nj], r0[nj]))
sh._finish_sub(sub_fur, Matrix.Identity(4), M_SANTA_FUR, bevel=0.0, smooth=True)

# 1b. Gold stitching accent band tucked cleanly along upper fur seam
band_sub = bmesh.new()
BAND_MAJ = 32
BAND_MIN = 6
band_rings = []
for i in range(BAND_MAJ):
    a = (i / BAND_MAJ) * math.tau
    ca, sa = math.cos(a), math.sin(a)
    cx = ca * 0.156
    cy = sa * 0.172
    cz = 0.072 + 0.004 * math.sin(a * 12.0 + 0.35) - 0.006 * (-sa if sa < 0 else 0.0)
    ring = []
    for j in range(BAND_MIN):
        b = (j / BAND_MIN) * math.tau
        cb, sb = math.cos(b), math.sin(b)
        ring.append(band_sub.verts.new((cx + ca * cb * 0.011, cy + sa * cb * 0.011, cz + sb * 0.010)))
    band_rings.append(ring)
for i in range(BAND_MAJ):
    r0, r1 = band_rings[i], band_rings[(i + 1) % BAND_MAJ]
    for j in range(BAND_MIN):
        nj = (j + 1) % BAND_MIN
        band_sub.faces.new((r0[j], r1[j], r1[nj], r0[nj]))
sh._finish_sub(band_sub, Matrix.Identity(4), M_PROP_GOLD, bevel=0.0, smooth=True)

# 1c. Plush contoured red velvet stocking cap sweeping cleanly to the side (-X) and drooping back (+Y)
# Swinging slightly sideways makes the playful tail & fluffy pom-pom read vividly from BOTH 3/4 front AND chase camera!
p0 = Vector((0.0, 0.0, 0.054))
p1 = Vector((-0.020, 0.010, 0.258))
p2 = Vector((-0.145, 0.155, 0.278))
p3 = Vector((-0.205, 0.240, 0.088))

STEPS = 17
pts = [bezier3(p0, p1, p2, p3, i / (STEPS - 1)) for i in range(STEPS)]
tans = [bezier3_tan(p0, p1, p2, p3, i / (STEPS - 1)).normalized() for i in range(STEPS)]
nbs = parallel_transport(pts, tans, init_n=Vector((1.0, 0.0, 0.0)))

frames = []
for i in range(STEPS):
    t = i / (STEPS - 1)
    # Full snug dome over skull (0..0.30), then graceful early taper into jaunty drooping tail
    if t < 0.28:
        u = t / 0.28
        rx = 0.156 * (1.0 - 0.12 * (u ** 1.6))
        ry = 0.172 * (1.0 - 0.14 * (u ** 1.6))
    else:
        u = (t - 0.28) / 0.72
        rx = 0.137 * ((1.0 - u) ** 0.95)
        ry = 0.148 * ((1.0 - u) ** 0.95)
    rx = max(0.018, rx)
    ry = max(0.018, ry)
    nv, bv = nbs[i]
    # Subtle soft velvet crease folds mid-bend so it reads like real cloth
    fold_amp = 0.055 * math.sin(t * math.pi)
    def pinch_fn(a, fa=fold_amp, tt=t):
        return 1.0 + fa * math.cos(a * 4.0 + tt * 2.2) + fa * 0.42 * math.sin(a * 7.0 - tt * 1.4)
    frames.append((pts[i], rx, ry, nv, bv, pinch_fn))

sh.sweep_tube(frames, M_SANTA_VELVET, segs=20, cap_start=True, cap_end=True, smooth=True)

# 1d. Fluffy sculpted pom-pom at drooping tail tip (slightly larger so it pops in chase cam!)
def pom_disp(co):
    l = co.length
    if l < 1e-5:
        return 1.0
    nx, ny, nz = co.x / l, co.y / l, co.z / l
    return 1.0 + 0.12 * math.sin(nx * 9.0) * math.cos(ny * 8.0) + 0.09 * math.sin(nz * 10.0 + 1.1)

sh.icosphere(p3 + Vector((-0.012, 0.012, -0.020)), 0.064, M_SANTA_FUR, subdivisions=2, smooth=True, disp_fn=pom_disp)

santa_obj = sh.finalize("SantaHat")


# ================================================================
# NODE 2: PrimeCrown (front diamond gem = -Y, up = +Z)
# ================================================================
cr = MultiBuilder(ALL_MATS)

CROWN_SEGS = 40
OVAL_X = 0.150
OVAL_Y = 0.165
SPIRE_COUNT = 5
# Front hero spire centered at angle = -pi/2 (-Y in Blender -> +Z in glTF)
FRONT_ANG = -math.pi * 0.5


def crown_top_z(a):
    """Continuous royal silhouette: 5 tall spires linked by gracefully curved saddle arches."""
    best = 0.0
    rel_ang = 0.0
    for i in range(SPIRE_COUNT):
        sa = FRONT_ANG + (i / SPIRE_COUNT) * math.tau
        d = abs(math.atan2(math.sin(a - sa), math.cos(a - sa)))
        # Height hierarchy: front hero spire tallest, side spires medium, rear spires regal
        if i == 0:
            h_pk = 0.196
            w_pk = 0.42
        elif i in (1, 4):
            h_pk = 0.148
            w_pk = 0.36
        else:
            h_pk = 0.132
            w_pk = 0.34
        # Smooth gothic lancet arch profile
        u = max(0.0, 1.0 - d / w_pk)
        h = (u ** 1.75) * (h_pk - 0.072)
        if h > best:
            best = h
            rel_ang = d
    # Crisp slight dip between spires down to waisted gallery height
    return 0.072 + best


def crown_flare(z):
    # Subtle royal outward flare toward top rim & spire tips
    t = max(0.0, z) / 0.196
    return 1.0 + 0.22 * (t ** 1.65)


# 2a. Build solid double-walled sculpted royal crown body (outer face + inner face + top bevel + bottom rim)
OUT_THICK = 0.008
IN_THICK = -0.011
sub_cr = bmesh.new()
Z_ROWS = 7
outer_grid, inner_grid = [], []

for row in range(Z_ROWS):
    v = row / (Z_ROWS - 1)
    orow, irow = [], []
    for i in range(CROWN_SEGS):
        a = (i / CROWN_SEGS) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        zmax = crown_top_z(a)
        z = v * zmax
        # Sculpted horizontal molding bulge near base (v~0.08) and upper collar (v~0.42 on base band)
        molding = 0.0
        if z < 0.022:
            molding = 0.008 * math.sin((z / 0.022) * math.pi)
        elif 0.056 <= z <= 0.082:
            molding = 0.007 * math.sin(((z - 0.056) / 0.026) * math.pi)
        fl = crown_flare(z)
        # Keep spire tips tapering sharply to a neat crest thickness
        tip_taper = 1.0 - 0.45 * (v ** 3.0) if zmax > 0.10 else 1.0
        ox = ca * (OVAL_X * fl + OUT_THICK * tip_taper + molding)
        oy = sa * (OVAL_Y * fl + OUT_THICK * tip_taper + molding)
        ix = ca * (OVAL_X * fl + IN_THICK * tip_taper)
        iy = sa * (OVAL_Y * fl + IN_THICK * tip_taper)
        orow.append(sub_cr.verts.new((ox, oy, z)))
        irow.append(sub_cr.verts.new((ix, iy, z)))
    outer_grid.append(orow)
    inner_grid.append(irow)

for row in range(Z_ROWS - 1):
    for i in range(CROWN_SEGS):
        ni = (i + 1) % CROWN_SEGS
        sub_cr.faces.new((outer_grid[row][i], outer_grid[row][ni], outer_grid[row + 1][ni], outer_grid[row + 1][i]))
        sub_cr.faces.new((inner_grid[row][ni], inner_grid[row][i], inner_grid[row + 1][i], inner_grid[row + 1][ni]))

# Cap top & bottom rims cleanly so there are ZERO open edges from any angle
for i in range(CROWN_SEGS):
    ni = (i + 1) % CROWN_SEGS
    sub_cr.faces.new((outer_grid[Z_ROWS - 1][i], outer_grid[Z_ROWS - 1][ni], inner_grid[Z_ROWS - 1][ni], inner_grid[Z_ROWS - 1][i]))
    sub_cr.faces.new((inner_grid[0][i], inner_grid[0][ni], outer_grid[0][ni], outer_grid[0][i]))

cr._finish_sub(sub_cr, Matrix.Identity(4), M_CROWN_GOLD, bevel=0.0, smooth=True)

# 2b. Subtle dark gunmetal contrast band framed crisply between lower & upper gold moldings
sub_tr = bmesh.new()
tr_rings = []
for z_lo, r_off in [(0.022, 0.0096), (0.054, 0.0096), (0.054, 0.002), (0.022, 0.002)]:
    ring = []
    fl = crown_flare(z_lo)
    for i in range(CROWN_SEGS):
        a = (i / CROWN_SEGS) * math.tau
        ring.append(sub_tr.verts.new((math.cos(a) * (OVAL_X * fl + r_off), math.sin(a) * (OVAL_Y * fl + r_off), z_lo)))
    tr_rings.append(ring)
for j in range(4):
    r0, r1 = tr_rings[j], tr_rings[(j + 1) % 4]
    for i in range(CROWN_SEGS):
        ni = (i + 1) % CROWN_SEGS
        sub_tr.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
cr._finish_sub(sub_tr, Matrix.Identity(4), M_CROWN_TRIM, bevel=0.0, smooth=True)

# 2c. Finial orbs + sleek vertical tapered crest inlay on all 5 spires
for i in range(SPIRE_COUNT):
    sa = FRONT_ANG + (i / SPIRE_COUNT) * math.tau
    ca, sa_sin = math.cos(sa), math.sin(sa)
    h_pk = 0.196 if i == 0 else (0.148 if i in (1, 4) else 0.132)
    fl = crown_flare(h_pk)
    tx, ty = ca * OVAL_X * fl, sa_sin * OVAL_Y * fl
    # Collar ring under finial bead
    cr.cyl((tx, ty, h_pk + 0.002), 0.015, 0.010, 0.012, M_CROWN_GOLD, segs=12, smooth=True)
    # Finial orb (crisp glowing cyan jewel atop hero spire, warm gold pearls on flanking spires)
    orb_r = 0.0155 if i == 0 else 0.013
    cr.sphere((tx, ty, h_pk + 0.016), orb_r, M_PRIME_CYAN if i == 0 else M_CROWN_GOLD, segs=12, rings=8, scale=(1.0, 1.0, 1.18), smooth=True)
    # Sleek tapered ridge hugging the spire outer slope cleanly (zero bottom poke-out!)
    if i == 0:
        cr.add_octa_gem((0.0, -(OVAL_Y * crown_flare(0.118) + 0.009), 0.122), 0.0085, 0.011, 0.038, M_PRIME_CYAN, rot_euler=(-0.19, 0.0, 0.0))
    else:
        fl_m = crown_flare(0.088)
        rm_x, rm_y = ca * (OVAL_X * fl_m + 0.006), sa_sin * (OVAL_Y * fl_m + 0.006)
        sp_mid = Vector(((rm_x + tx) * 0.5, (rm_y + ty) * 0.5, (0.080 + h_pk) * 0.5))
        cr.box(sp_mid, (0.008, 0.009, (h_pk - 0.078) * 0.72), M_CROWN_GOLD,
               rot_euler=(0.18 * sa_sin, -0.18 * ca, sa + math.pi * 0.5), bevel=0.002, seg=1, smooth=False)

# 2d. Recessed glowing cyan central diamond gem + faceted gold bezel frame on FRONT (-Y)
gf = crown_flare(0.044)
gem_y = -(OVAL_Y * gf + 0.010)
# Outer gold bezel diamond frame
cr.add_octa_gem((0.0, gem_y + 0.004, 0.046), 0.036, 0.016, 0.044, M_CROWN_GOLD, rot_euler=(-0.10, 0.0, 0.0))
# Glowing cyan kite-cut diamond seated proudly in bezel center
cr.add_octa_gem((0.0, gem_y - 0.004, 0.046), 0.025, 0.017, 0.032, M_PRIME_CYAN, rot_euler=(-0.10, 0.0, 0.0))

# 2e. Alternating amber & cyan bezel-set accent studs all around the band (visible from rear chase camera too!)
stud_angles_deg = [-90 + d for d in (38, 76, 114, 152, 180, -152, -114, -76, -38)]
for idx, deg in enumerate(stud_angles_deg):
    a = math.radians(deg)
    ca, sa_sin = math.cos(a), math.sin(a)
    fl_s = crown_flare(0.038)
    sx = ca * (OVAL_X * fl_s + 0.006)
    sy = sa_sin * (OVAL_Y * fl_s + 0.006)
    # Gold collar bezel oriented radially outward
    rot_s = (math.pi * 0.5, 0.0, a + math.pi * 0.5)
    is_rear_center = (deg == 90)  # -90 + 180 = +90 (+Y rear center!)
    cr.cyl((sx, sy, 0.038), 0.017 if is_rear_center else 0.013, 0.014 if is_rear_center else 0.010, 0.012, M_CROWN_GOLD, segs=10, rot_euler=rot_s, smooth=True)
    stud_mat = M_PRIME_CYAN if (idx % 2 == 0 or is_rear_center) else M_PRIME_AMBER
    cr.sphere((sx + ca * 0.005, sy + sa_sin * 0.005, 0.038), 0.011 if is_rear_center else 0.0085, stud_mat, segs=10, rings=6, smooth=True)

crown_obj = cr.finalize("PrimeCrown")


# ================================================================
# NODE 3: CoachCap (front curved visor = -Y, rear cutout = +Y, up = +Z)
# ================================================================
cc = MultiBuilder(ALL_MATS)

CAP_RX = 0.144
CAP_RY = 0.160
CAP_H = 0.146
CAP_WALL = 0.008
A_SEGS = 30
Z_RINGS = 8

# Build solid double-walled 6-panel athletic dome with a TRUE rear snapback cutout arch (+Y around angle +pi/2)
CUTOUT_HALF = math.radians(24)  # ±24 deg centered at +pi/2 (back)
CUTOUT_Z = 0.056


def cap_profile_r(phi_ang, elev_t):
    """elev_t in [0..1] from base edge to crown top. Smooth rounded athletic baseball cap dome."""
    is_front = -math.sin(phi_ang)  # +1 at front (-Y), -1 at back (+Y)
    p_exp = 0.62 - 0.07 * max(0.0, is_front)
    r_k = math.cos(elev_t * math.pi * 0.5) ** p_exp
    # Subtle 6-panel fullness lobe between seam ribs
    panel_bump = 1.0 + 0.014 * abs(math.sin((phi_ang + math.pi * 0.5) * 3.0)) * (1.0 - elev_t * 0.7)
    z = math.sin(elev_t * math.pi * 0.5) * CAP_H
    z += 0.008 * max(0.0, is_front) * math.sin(elev_t * math.pi)
    return CAP_RX * r_k * panel_bump, CAP_RY * r_k * panel_bump, z


def in_cutout(a, elev_t):
    d = abs(math.atan2(math.sin(a - math.pi * 0.5), math.cos(a - math.pi * 0.5)))
    if d >= CUTOUT_HALF:
        return False
    # Smooth arch top
    arch_z = CUTOUT_Z * math.cos((d / CUTOUT_HALF) * math.pi * 0.48)
    z_approx = math.sin(elev_t * math.pi * 0.5) * CAP_H
    return z_approx < arch_z


sub_cap = bmesh.new()
o_grid, i_grid = [], []
for j in range(Z_RINGS):
    et = j / (Z_RINGS - 1)
    # Clamp top ring slightly shy of singularity for clean quads
    if j == Z_RINGS - 1:
        et = 0.96
    orow, irow = [], []
    for i in range(A_SEGS):
        a = (i / A_SEGS) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        rx, ry, z = cap_profile_r(a, et)
        orow.append(sub_cap.verts.new((ca * rx, sa * ry, z)))
        irow.append(sub_cap.verts.new((ca * max(0.008, rx - CAP_WALL), sa * max(0.008, ry - CAP_WALL), max(0.0, z - CAP_WALL * 0.5))))
    o_grid.append(orow)
    i_grid.append(irow)

# Mark quads outside rear snapback arch
active = [[False] * A_SEGS for _ in range(Z_RINGS - 1)]
for j in range(Z_RINGS - 1):
    et_mid = (j + 0.5) / (Z_RINGS - 1)
    for i in range(A_SEGS):
        a_mid = ((i + 0.5) / A_SEGS) * math.tau
        active[j][i] = not in_cutout(a_mid, et_mid)

for j in range(Z_RINGS - 1):
    for i in range(A_SEGS):
        if not active[j][i]:
            continue
        ni = (i + 1) % A_SEGS
        sub_cap.faces.new((o_grid[j][i], o_grid[j][ni], o_grid[j + 1][ni], o_grid[j + 1][i]))
        sub_cap.faces.new((i_grid[j][ni], i_grid[j][i], i_grid[j + 1][i], i_grid[j + 1][ni]))
        # Finish cutout & base thickness edges so the shell looks solid everywhere!
        if j == 0 or not active[j - 1][i]:
            sub_cap.faces.new((i_grid[j][i], i_grid[j][ni], o_grid[j][ni], o_grid[j][i]))
        if j + 1 < Z_RINGS - 1 and not active[j + 1][i]:
            sub_cap.faces.new((o_grid[j + 1][i], o_grid[j + 1][ni], i_grid[j + 1][ni], i_grid[j + 1][i]))
        prev_i = (i - 1) % A_SEGS
        if not active[j][prev_i]:
            sub_cap.faces.new((o_grid[j][i], o_grid[j + 1][i], i_grid[j + 1][i], i_grid[j][i]))
        if not active[j][ni]:
            sub_cap.faces.new((i_grid[j][ni], i_grid[j + 1][ni], o_grid[j + 1][ni], o_grid[j][ni]))

# Close top aperture around button
o_top = sub_cap.verts.new((0.0, 0.0, CAP_H + 0.002))
i_top = sub_cap.verts.new((0.0, 0.0, CAP_H - CAP_WALL * 0.5))
for i in range(A_SEGS):
    ni = (i + 1) % A_SEGS
    sub_cap.faces.new((o_grid[Z_RINGS - 1][i], o_grid[Z_RINGS - 1][ni], o_top))
    sub_cap.faces.new((i_grid[Z_RINGS - 1][ni], i_grid[Z_RINGS - 1][i], i_top))

cc._finish_sub(sub_cap, Matrix.Identity(4), M_CAP_RED, bevel=0.0, smooth=True)

# 3b. Raised sewn seam ridges radiating down the 6 panel joins (hugs smooth dome cleanly right up to button)
for p_idx in range(6):
    a = -math.pi * 0.5 + (p_idx / 6) * math.tau + math.pi / 6.0  # offset so front panel is clean & wide for emblem!
    ca, sa = math.cos(a), math.sin(a)
    rib_pts = []
    for k in range(10):
        et = 0.06 + (k / 9) * 0.90
        if in_cutout(a, et):
            continue
        rx, ry, z = cap_profile_r(a, et)
        rib_pts.append(Vector((ca * (rx + 0.0014), sa * (ry + 0.0014), z + 0.0005)))
    if len(rib_pts) >= 3:
        tans = []
        for k in range(len(rib_pts)):
            if k == 0:
                tans.append((rib_pts[1] - rib_pts[0]).normalized())
            elif k == len(rib_pts) - 1:
                tans.append((rib_pts[-1] - rib_pts[-2]).normalized())
            else:
                tans.append((rib_pts[k + 1] - rib_pts[k - 1]).normalized())
        nbs_r = parallel_transport(rib_pts, tans, init_n=Vector((-sa, ca, 0.0)))
        frames_r = [(rib_pts[k], 0.0024, 0.0018, nbs_r[k][0], nbs_r[k][1], None) for k in range(len(rib_pts))]
        cc.sweep_tube(frames_r, M_CAP_STITCH, segs=6, cap_start=True, cap_end=True, smooth=True)

# 3c. Lower dark navy sweatband trim (respecting rear cutout!)
sub_sw = bmesh.new()
sw_o, sw_i = [], []
for et_s, h_s, r_out in [(0.0, 0.0, 0.004), (0.14, 0.021, 0.003)]:
    orow, irow = [], []
    for i in range(A_SEGS):
        a = (i / A_SEGS) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        rx, ry, _ = cap_profile_r(a, et_s)
        orow.append(sub_sw.verts.new((ca * (rx + r_out), sa * (ry + r_out), h_s)))
        irow.append(sub_sw.verts.new((ca * (rx - 0.002), sa * (ry - 0.002), h_s)))
    sw_o.append(orow)
    sw_i.append(irow)
for i in range(A_SEGS):
    a_mid = ((i + 0.5) / A_SEGS) * math.tau
    if abs(math.atan2(math.sin(a_mid - math.pi * 0.5), math.cos(a_mid - math.pi * 0.5))) < CUTOUT_HALF:
        continue
    ni = (i + 1) % A_SEGS
    sub_sw.faces.new((sw_o[0][i], sw_o[0][ni], sw_o[1][ni], sw_o[1][i]))
    sub_sw.faces.new((sw_i[0][ni], sw_i[0][i], sw_i[1][i], sw_i[1][ni]))
    sub_sw.faces.new((sw_o[1][i], sw_o[1][ni], sw_i[1][ni], sw_i[1][i]))
    sub_sw.faces.new((sw_i[0][i], sw_i[0][ni], sw_o[0][ni], sw_o[0][i]))
cc._finish_sub(sub_sw, Matrix.Identity(4), M_CAP_NAVY, bevel=0.0, smooth=True)

# 3d. Rear adjustable navy strap crossing the snapback cutout + gold buckle clasp
cc.box((0.0, CAP_RY * 0.96, 0.015), (0.140, 0.012, 0.022), M_CAP_NAVY, bevel=0.002, seg=1, smooth=True)
cc.box((0.018, CAP_RY * 0.99, 0.015), (0.026, 0.015, 0.024), M_PROP_GOLD, bevel=0.002, seg=1, smooth=False)

# 3e. Curved athletic navy visor/brim projecting forward (-Y) with realistic lateral arch!
sub_br = bmesh.new()
W_SEGS = 14
L_SEGS = 6
BRIM_HALF_W = 0.132
BRIM_LEN = 0.128
BRIM_THICK = 0.010

top_g, bot_g = [], []
for li in range(L_SEGS):
    lt = li / (L_SEGS - 1)  # 0 at brow attachment, 1 at visor front tip
    trow, brow = [], []
    # Width rounds gently toward a classic curved tip
    w_k = math.cos(lt * math.pi * 0.36) if lt > 0.2 else 1.0
    for wi in range(W_SEGS):
        wt = (wi / (W_SEGS - 1)) * 2.0 - 1.0  # -1..+1 across brow
        # Root wraps tightly along the oval forehead edge (-Y)
        ang = -math.pi * 0.5 + wt * math.radians(52)
        root_x = math.cos(ang) * (CAP_RX + 0.001)
        root_y = math.sin(ang) * (CAP_RY + 0.001)
        # Tip extends forward smoothly along -Y with curved front nose
        tip_x = wt * BRIM_HALF_W * w_k * 0.86
        tip_y = -(CAP_RY + BRIM_LEN * (1.0 - 0.18 * (wt * wt)))
        x = root_x + (tip_x - root_x) * lt
        y = root_y + (tip_y - root_y) * lt
        # Classic curved visor arch: peaks in center, sweeps down at edges, pitches forward slightly
        arch_z = 0.018 * (1.0 - wt * wt) * (0.45 + 0.55 * lt)
        drop_z = -0.024 * (wt * wt) - 0.018 * lt
        z = 0.018 + arch_z + drop_z
        t_cur = BRIM_THICK * (1.0 - 0.30 * lt)
        trow.append(sub_br.verts.new((x, y, z + t_cur * 0.5)))
        brow.append(sub_br.verts.new((x, y, z - t_cur * 0.5)))
    top_g.append(trow)
    bot_g.append(brow)

for li in range(L_SEGS - 1):
    for wi in range(W_SEGS - 1):
        sub_br.faces.new((top_g[li][wi], top_g[li][wi + 1], top_g[li + 1][wi + 1], top_g[li + 1][wi]))
        sub_br.faces.new((bot_g[li][wi + 1], bot_g[li][wi], bot_g[li + 1][wi], bot_g[li + 1][wi + 1]))
for wi in range(W_SEGS - 1):
    sub_br.faces.new((top_g[L_SEGS - 1][wi], top_g[L_SEGS - 1][wi + 1], bot_g[L_SEGS - 1][wi + 1], bot_g[L_SEGS - 1][wi]))
    sub_br.faces.new((bot_g[0][wi], bot_g[0][wi + 1], top_g[0][wi + 1], top_g[0][wi]))
for li in range(L_SEGS - 1):
    sub_br.faces.new((bot_g[li][0], top_g[li][0], top_g[li + 1][0], bot_g[li + 1][0]))
    sub_br.faces.new((top_g[li][W_SEGS - 1], bot_g[li][W_SEGS - 1], bot_g[li + 1][W_SEGS - 1], top_g[li + 1][W_SEGS - 1]))
cc._finish_sub(sub_br, Matrix.Identity(4), M_CAP_NAVY, bevel=0.0, smooth=True)

# 3f. Gold squatchee top button & flush contoured front athletic shield emblem (NO real-show logos!)
cc.sphere((0.0, 0.0, CAP_H + 0.007), 0.017, M_PROP_GOLD, segs=12, rings=7, scale=(1.0, 1.0, 0.62), smooth=True)
# Flush symmetrical diamond/chevron badge hugging exact front panel slope!
et_em = 0.36
_, fy0, fz0 = cap_profile_r(-math.pi * 0.5, et_em - 0.05)
_, fy1, fz1 = cap_profile_r(-math.pi * 0.5, et_em + 0.05)
_, fy, fz = cap_profile_r(-math.pi * 0.5, et_em)
slope_ang = math.atan2(fy0 - fy1, fz1 - fz0)
ny_em = -math.cos(slope_ang)
nz_em = math.sin(slope_ang)
em_c = Vector((0.0, -fy, fz))
def add_cap_diamond(offset, rx, ry, rz, mat, bevel=0.002):
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    # Scale first, roll 45° around local normal Y axis, THEN pitch backward by -slope_ang around X!
    s = Matrix.Diagonal((rx, ry, rz, 1.0))
    ry_roll = Matrix.Rotation(math.pi * 0.25, 4, 'Y')
    rx_pitch = Matrix.Rotation(-slope_ang, 4, 'X')
    t = Matrix.Translation(em_c + Vector((0.0, ny_em * offset, nz_em * offset)))
    cc._finish_sub(sub, t @ rx_pitch @ ry_roll @ s, mat, bevel=bevel, seg=1, smooth=False)
add_cap_diamond(0.003, 0.044, 0.008, 0.044, M_PROP_GOLD, bevel=0.003)
add_cap_diamond(0.006, 0.031, 0.007, 0.031, M_CAP_NAVY, bevel=0.002)
add_cap_diamond(0.009, 0.015, 0.006, 0.015, M_PROP_GOLD, bevel=0.001)

cap_obj = cc.finalize("CoachCap")


# ================================================================
# NODE 4: CoachWhistle (classic metallic pea-whistle + finger ring + lanyard stub)
# Scaled cleanly ~1.35x real-life so silhouette & metal glint read crisply at mobile 390x844
# ================================================================
cw = MultiBuilder(ALL_MATS)

# 4a. Rounded metallic drum chamber (axis along X)
CHAMBER_R = 0.026
CHAMBER_W = 0.032
cw.cyl((0.0, 0.0, 0.0), CHAMBER_R, CHAMBER_R, CHAMBER_W, M_WHISTLE_STEEL, segs=22, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)
# Raised chamfered cheek rims on both flat sides for true machined pea-whistle silhouette
for sx in (-1, 1):
    cw.hollow_torus(CHAMBER_R * 0.88, 0.0038, (sx * (CHAMBER_W * 0.5 + 0.001), 0.0, 0.0), M_WHISTLE_STEEL, seg_maj=22, seg_min=8, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)
    # Recessed side cap medallion
    cw.cyl((sx * (CHAMBER_W * 0.5 + 0.002), 0.0, 0.0), 0.012, 0.010, 0.004, M_PROP_GOLD, segs=16, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)

# 4b. Sculpted tapered mouthpiece extending toward -Y/+Z (classic beak angle)
mp_rings = [
    [(-0.0155, -0.012, 0.024), (0.0155, -0.012, 0.024), (0.0155, -0.024, 0.004), (-0.0155, -0.024, 0.004)],
    [(-0.0145, -0.032, 0.031), (0.0145, -0.032, 0.031), (0.0145, -0.038, 0.014), (-0.0145, -0.038, 0.014)],
    [(-0.0130, -0.056, 0.037), (0.0130, -0.056, 0.037), (0.0130, -0.060, 0.024), (-0.0130, -0.060, 0.024)],
]
sub_mp = bmesh.new()
vr = [[sub_mp.verts.new(p) for p in ring] for ring in mp_rings]
for j in range(len(vr) - 1):
    r0, r1 = vr[j], vr[j + 1]
    for i in range(4):
        ni = (i + 1) % 4
        sub_mp.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
sub_mp.faces.new(list(reversed(vr[0])))
sub_mp.faces.new(vr[-1])
cw._finish_sub(sub_mp, Matrix.Identity(4), M_WHISTLE_STEEL, bevel=0.0028, seg=2, smooth=True)

# Raised mouthpiece lip rim at tip
cw.box((0.0, -0.059, 0.030), (0.029, 0.009, 0.018), M_WHISTLE_STEEL, rot_euler=(-0.32, 0.0, 0.0), bevel=0.0022, seg=1, smooth=True)
# Dark recessed fipple air-slot notch on top throat!
cw.box((0.0, -0.020, 0.024), (0.019, 0.013, 0.008), M_WHISTLE_DARK, rot_euler=(-0.22, 0.0, 0.0), bevel=0.001, seg=1, smooth=False)

# 4c. Rear mounting eyelet boss + hollow steel finger-ring loop
cw.cyl((0.0, 0.028, 0.008), 0.007, 0.007, 0.012, M_WHISTLE_STEEL, segs=12, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)
cw.hollow_torus(0.015, 0.0034, (0.0, 0.044, 0.015), M_WHISTLE_STEEL, seg_maj=18, seg_min=8, rot_euler=(0.15, math.pi * 0.5, 0.0), smooth=True)

# 4d. Short natural curved braided red lanyard stub rising toward Coach's neck with gold crimp ferrule
cw.cyl((0.0, 0.049, 0.032), 0.0082, 0.0070, 0.016, M_PROP_GOLD, segs=12, rot_euler=(-0.18, 0.0, 0.0), smooth=True)
for sx in (-1, 1):
    cord_pts = [
        Vector((sx * 0.0035, 0.050, 0.038)),
        Vector((sx * 0.012, 0.055, 0.064)),
        Vector((sx * 0.019, 0.068, 0.090)),
        Vector((sx * 0.020, 0.088, 0.114)),
    ]
    tans_c = [
        (cord_pts[1] - cord_pts[0]).normalized(),
        (cord_pts[2] - cord_pts[0]).normalized(),
        (cord_pts[3] - cord_pts[1]).normalized(),
        (cord_pts[3] - cord_pts[2]).normalized(),
    ]
    nbs_c = parallel_transport(cord_pts, tans_c, init_n=Vector((1.0, 0.0, 0.0)))
    cw.sweep_tube([(cord_pts[k], 0.0042, 0.0042, nbs_c[k][0], nbs_c[k][1], None) for k in range(4)],
                  M_WHISTLE_CORD, segs=8, cap_start=True, cap_end=True, smooth=True)

whistle_obj = cw.finalize("CoachWhistle")


# ---------------------------------------------------------------- stats & bounds
all_objs = [santa_obj, crown_obj, cap_obj, whistle_obj]
total_tris = 0
for o in all_objs:
    me = o.data
    tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
    total_tris += tris
    bmin = Vector((min(v[0] for v in o.bound_box), min(v[1] for v in o.bound_box), min(v[2] for v in o.bound_box)))
    bmax = Vector((max(v[0] for v in o.bound_box), max(v[1] for v in o.bound_box), max(v[2] for v in o.bound_box)))
    print(f"[hero_props] {o.name}: verts={len(me.vertices)} tris={tris} min={tuple(round(x, 3) for x in bmin)} max={tuple(round(x, 3) for x in bmax)}")
print(f"[hero_props] TOTAL tris={total_tris}")

# ---------------------------------------------------------------- export GLB (all nodes centered at 0,0,0)
bpy.ops.object.select_all(action='DESELECT')
for o in all_objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = santa_obj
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
print(f"[hero_props] exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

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
        print(f"[hero_props] quantized {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")
    else:
        print(f"[hero_props] quantize skipped: {res.stderr.strip()}")

if os.environ.get("SKIP_RENDER") == "1":
    print("[hero_props] SKIP_RENDER=1, skipping Cycles renders.")
    raise SystemExit(0)

# ---------------------------------------------------------------- studio render verification (3 views)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 28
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
bg.inputs[1].default_value = 0.92


def add_area_light(name, loc, target, energy, color, size=1.4):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy
    ld.color = color
    ld.size = size
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = Vector(loc)
    lo.rotation_euler = (Vector(target) - lo.location).to_track_quat('-Z', 'Y').to_euler()
    return lo


add_area_light("Key", (1.2, -1.35, 1.05), (0.0, 0.0, 0.12), 40.0, (1.0, 0.95, 0.88), size=1.4)
add_area_light("Fill", (-1.3, -0.75, 0.65), (0.0, 0.0, 0.12), 20.0, (0.58, 0.82, 1.0), size=1.8)
add_area_light("Rim", (0.15, 1.45, 0.95), (0.0, 0.0, 0.14), 48.0, (0.20, 0.95, 0.90), size=1.8)

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam


def show_only(objs):
    keep = set(objs)
    for o in all_objs:
        o.hide_render = o not in keep


def render_shot(fname, loc, tgt, lens=44):
    cam_data.lens = lens
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT_REV, fname)
    bpy.ops.render.render(write_still=True)
    print(f"[hero_props] rendered {scene.render.filepath}")


# 1. SantaHat & PrimeCrown side-by-side 3/4 view (from -X side so Santa's sweeping tail & fluffy pom-pom show cleanly!)
santa_obj.location = Vector((-0.26, 0.0, 0.0))
crown_obj.location = Vector((0.28, 0.0, 0.02))
show_only([santa_obj, crown_obj])
render_shot("props_santa_crown.png", (-0.68, -1.06, 0.44), (-0.01, 0.04, 0.12), lens=42)

# 2. CoachCap & CoachWhistle 3/4 view
cap_obj.location = Vector((-0.14, 0.0, 0.0))
whistle_obj.location = Vector((0.22, -0.02, 0.06))
whistle_obj.rotation_euler = (0.0, 0.0, 0.55)
show_only([cap_obj, whistle_obj])
render_shot("props_coach.png", (0.36, -0.82, 0.30), (0.03, -0.01, 0.08), lens=46)

# 3. Clean side profile of all 4 props with zero overlap
santa_obj.location = Vector((0.0, -0.78, 0.0))
crown_obj.location = Vector((0.0, -0.15, 0.03))
cap_obj.location = Vector((0.0, 0.38, 0.0))
whistle_obj.location = Vector((0.0, 0.78, 0.08))
whistle_obj.rotation_euler = (0.0, 0.0, 0.0)
show_only([santa_obj, crown_obj, cap_obj, whistle_obj])
render_shot("props_side.png", (2.15, 0.02, 0.18), (0.0, 0.02, 0.12), lens=38)
