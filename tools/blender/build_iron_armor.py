"""Build the Iron Armor ("Залізна броня") GLB + 3 studio verification renders.

Exports TWO clearly named top-level nodes inside one GLB:
  - IronHelmet: centered at (0, 0, 0), generously encloses Kirill's Head (0.279 x 0.306 x 0.316 m).
  - IronTorso:  inner back-mount face at Blender y = 0.0 / glTF z = 0.0, protruding to Blender -Y / glTF +Z
                up to ARMOR_CARAPACE_DEPTH (exact printed depth synced to src/game/gear.js).

Coordinate conventions (matches build_rail_skate.py & build_jetpack.py):
  Blender +X -> glTF +X (right)
  Blender +Y -> glTF -Z (forward / Kirill's face / front)
  Blender -Y -> glTF +Z (rear / Kirill's back / chase camera side!)
  Blender +Z -> glTF +Y (up)

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools/blender/build_iron_armor.py
"""
import os
import math
import shutil
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "iron_armor.glb")
OUT_REV = os.path.join(ROOT, "docs", "review", "p3-jetpack-armor")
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


M_CRIMSON = make_mat("M_ArmorCrimson", (0.64, 0.055, 0.085), metallic=0.90, roughness=0.18, emission=(0.24, 0.01, 0.02), emission_strength=0.14)
M_GOLD = make_mat("M_ArmorGold", (0.94, 0.72, 0.14), metallic=0.92, roughness=0.16, emission=(0.35, 0.22, 0.02), emission_strength=0.16)
M_STEEL = make_mat("M_ArmorSteel", (0.14, 0.16, 0.21), metallic=0.90, roughness=0.30)
M_ARC = make_mat(
    "M_ArmorArc",
    (0.0, 0.96, 0.83),
    metallic=0.0,
    roughness=0.08,
    emission=(0.0, 0.96, 0.83),
    emission_strength=5.2,
)
ALL_MATS = [M_CRIMSON, M_GOLD, M_STEEL, M_ARC]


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
            nf = self.bm.faces.new([vm[v] for v in f.verts])
            nf.smooth = smooth
            nf.material_index = mi
        sub.free()

    def box(self, center, size, mat, rot_euler=(0.0, 0.0, 0.0), bevel=0.005, seg=1, smooth=True):
        sub = bmesh.new()
        bmesh.ops.create_cube(sub, size=1.0)
        s = Matrix.Diagonal((*size, 1.0))
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r @ s, mat, bevel=bevel, seg=seg, smooth=smooth)

    def cyl(self, center, r1, r2, depth, mat, segs=20, rot_euler=(0.0, 0.0, 0.0), smooth=True, cap=True):
        sub = bmesh.new()
        bmesh.ops.create_cone(sub, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r, mat, bevel=0.0, smooth=smooth)

    def hollow_ring(self, r_inner, r_outer, thickness, center, mat, segs=24, rot_euler=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0), bevel_r=0.003, smooth=True):
        """Revolve a closed beveled rectangular cross-section to produce a true hollow bezel/ring."""
        sub = bmesh.new()
        ht = thickness * 0.5
        br = min(bevel_r, (r_outer - r_inner) * 0.35, ht * 0.45)
        profile = [
            (r_inner + br, -ht),
            (r_outer - br, -ht),
            (r_outer,      -ht + br),
            (r_outer,       ht - br),
            (r_outer - br,  ht),
            (r_inner + br,  ht),
            (r_inner,       ht - br),
            (r_inner,      -ht + br),
        ]
        rings = []
        for r, z in profile:
            ring = []
            for i in range(segs):
                a = (i / segs) * math.tau
                ring.append(sub.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
            rings.append(ring)
        np = len(rings)
        for j in range(np):
            r0, r1 = rings[j], rings[(j + 1) % np]
            for i in range(segs):
                ni = (i + 1) % segs
                sub.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
        s = Matrix.Diagonal((*scale, 1.0))
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r @ s, mat, bevel=0.0, smooth=smooth)

    def lathe(self, profile_rz, center, mat, segs=22, rot_euler=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0), cap_top=False, cap_bot=False, smooth=True):
        sub = bmesh.new()
        rings = []
        for r, z in profile_rz:
            ring = []
            for i in range(segs):
                a = (i / segs) * math.tau
                ring.append(sub.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
            rings.append(ring)
        for j in range(len(rings) - 1):
            r0, r1 = rings[j], rings[j + 1]
            for i in range(segs):
                ni = (i + 1) % segs
                sub.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
        if cap_bot and profile_rz[0][0] > 1e-4:
            sub.faces.new(list(reversed(rings[0])))
        if cap_top and profile_rz[-1][0] > 1e-4:
            sub.faces.new(rings[-1])
        s = Matrix.Diagonal((*scale, 1.0))
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r @ s, mat, bevel=0.0, smooth=smooth)

    def slab_loft(self, rings_xyz, mat, cap_bot=True, cap_top=True, smooth=True):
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

    def curved_shell_patch(self, z_levels, ang_list, radial_fn, thickness, mat, smooth=True):
        """Build a solid curved armor plate hugging a cylindrical/ellipsoidal surface."""
        sub = bmesh.new()
        outer_grid, inner_grid = [], []
        for z in z_levels:
            orow, irow = [], []
            for a in ang_list:
                rx, ry, ysh = radial_fn(z, a)
                ca, sa = math.cos(a), math.sin(a)
                ox, oy = ca * (rx + thickness), ysh + sa * (ry + thickness)
                ix, iy = ca * (rx - 0.006), ysh + sa * (ry - 0.006)
                orow.append(sub.verts.new((ox, oy, z)))
                irow.append(sub.verts.new((ix, iy, z)))
            outer_grid.append(orow)
            inner_grid.append(irow)
        nz, na = len(z_levels), len(ang_list)
        for j in range(nz - 1):
            for i in range(na - 1):
                sub.faces.new((outer_grid[j][i], outer_grid[j][i + 1], outer_grid[j + 1][i + 1], outer_grid[j + 1][i]))
                sub.faces.new((inner_grid[j][i + 1], inner_grid[j][i], inner_grid[j + 1][i], inner_grid[j + 1][i + 1]))
        for j in range(nz - 1):
            sub.faces.new((inner_grid[j][0], outer_grid[j][0], outer_grid[j + 1][0], inner_grid[j + 1][0]))
            sub.faces.new((outer_grid[j][na - 1], inner_grid[j][na - 1], inner_grid[j + 1][na - 1], outer_grid[j + 1][na - 1]))
        for i in range(na - 1):
            sub.faces.new((outer_grid[0][i], inner_grid[0][i], inner_grid[0][i + 1], outer_grid[0][i + 1]))
            sub.faces.new((inner_grid[nz - 1][i], outer_grid[nz - 1][i], outer_grid[nz - 1][i + 1], inner_grid[nz - 1][i + 1]))
        self._finish_sub(sub, Matrix.Identity(4), mat, bevel=0.0, smooth=smooth)

    def finalize(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        obj = bpy.data.objects.new(name, me)
        for m in self.mats:
            obj.data.materials.append(m)
        scene.collection.objects.link(obj)
        return obj


# ================================================================
# NODE 1: IronHelmet (centered at 0,0,0; encloses 0.279 x 0.306 x 0.316 m Head)
# Forward/visor = Blender +Y (glTF -Z); Rear/occipital = Blender -Y (glTF +Z)
# ================================================================
hb = MultiBuilder(ALL_MATS)

# Parametric helmet dome radius lookup so every armor plate hugs the helmet seamlessly!
levels = [
    (-0.168, 0.134, 0.158, 0.136,  0.012),
    (-0.132, 0.158, 0.178, 0.160,  0.008),
    (-0.075, 0.173, 0.186, 0.178,  0.002),
    (-0.010, 0.179, 0.189, 0.186, -0.002),
    ( 0.058, 0.174, 0.184, 0.184, -0.004),
    ( 0.118, 0.156, 0.166, 0.166, -0.006),
    ( 0.162, 0.118, 0.128, 0.128, -0.008),
    ( 0.188, 0.062, 0.070, 0.070, -0.008),
]

def dome_r(z, a):
    if z <= levels[0][0]:
        _, rx, ryf, ryb, ysh = levels[0]
    elif z >= levels[-1][0]:
        _, rx, ryf, ryb, ysh = levels[-1]
    else:
        for i in range(len(levels) - 1):
            z0, rx0, rf0, rb0, ys0 = levels[i]
            z1, rx1, rf1, rb1, ys1 = levels[i + 1]
            if z0 <= z <= z1:
                t = (z - z0) / (z1 - z0)
                rx = rx0 + (rx1 - rx0) * t
                ryf = rf0 + (rf1 - rf0) * t
                ryb = rb0 + (rb1 - rb0) * t
                ysh = ys0 + (ys1 - ys0) * t
                break
    ry = ryf if math.sin(a) >= 0 else ryb
    return rx, ry, ysh

helmet_rings = []
SEGS = 24
for z, rx, ryf, ryb, ysh in levels:
    ring = []
    for i in range(SEGS):
        a = (i / SEGS) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        ry = ryf if sa >= 0 else ryb
        ring.append((ca * rx, ysh + sa * ry, z))
    helmet_rings.append(ring)
hb.slab_loft(helmet_rings, M_CRIMSON, cap_bot=True, cap_top=True, smooth=True)

# Contoured GOLD faceplate hugging the front (+Y around angle +pi/2)
front_angs = [math.radians(a) for a in range(32, 149, 12)]
# Upper gold brow shell
hb.curved_shell_patch([0.042, 0.078, 0.112], front_angs, dome_r, 0.012, M_GOLD, smooth=True)
# Lower gold cheek/chin faceplate wrapping smoothly under visor
hb.curved_shell_patch([-0.145, -0.095, -0.048, -0.014], [math.radians(a) for a in range(38, 143, 12)], dome_r, 0.011, M_GOLD, smooth=True)
# Central nose-bridge gold strip dividing the glowing visor eyes
hb.curved_shell_patch([-0.016, 0.016, 0.044], [math.radians(a) for a in range(83, 98, 7)], dome_r, 0.013, M_GOLD, smooth=True)
# Recessed dark visor band + glowing cyan visor slit hugging front curvature
hb.curved_shell_patch([-0.014, 0.015, 0.042], [math.radians(a) for a in range(44, 137, 10)], dome_r, 0.007, M_STEEL, smooth=True)
hb.curved_shell_patch([0.004, 0.024], [math.radians(a) for a in range(52, 82, 8)], dome_r, 0.013, M_ARC, smooth=False)
hb.curved_shell_patch([0.004, 0.024], [math.radians(a) for a in range(98, 129, 8)], dome_r, 0.013, M_ARC, smooth=False)

# Contoured REAR occipital gold armor panel + recessed steel vent band (angle -pi/2 = -90 deg!)
rear_angs = [math.radians(a) for a in range(-136, -43, 12)]
hb.curved_shell_patch([0.022, 0.072, 0.116], rear_angs, dome_r, 0.011, M_GOLD, smooth=True)
hb.curved_shell_patch([-0.092, -0.042, 0.010], [math.radians(a) for a in range(-128, -51, 12)], dome_r, 0.010, M_STEEL, smooth=True)
# Twin sleek glowing cyan rear vents facing chase camera (-Y)!
hb.curved_shell_patch([-0.072, -0.010], [math.radians(-108), math.radians(-100)], dome_r, 0.015, M_ARC, smooth=False)
hb.curved_shell_patch([-0.072, -0.010], [math.radians(-80), math.radians(-72)], dome_r, 0.015, M_ARC, smooth=False)

# Sleek contoured gold top crest fin hugging the dome top profile (front-to-back)
crest_pts = [
    (-0.022, -0.140, 0.116),
    ( 0.022, -0.140, 0.116),
    ( 0.022,  0.130, 0.116),
    (-0.022,  0.130, 0.116),
]
crest_top = [
    (-0.016, -0.125, 0.194),
    ( 0.016, -0.125, 0.194),
    ( 0.016,  0.118, 0.200),
    (-0.016,  0.118, 0.200),
]
sub_c = bmesh.new()
cv0 = [sub_c.verts.new(p) for p in crest_pts]
cv1 = [sub_c.verts.new(p) for p in crest_top]
for i in range(4):
    ni = (i + 1) % 4
    sub_c.faces.new((cv0[i], cv0[ni], cv1[ni], cv1[i]))
sub_c.faces.new(list(reversed(cv0)))
sub_c.faces.new(cv1)
hb._finish_sub(sub_c, Matrix.Identity(4), M_GOLD, bevel=0.005, seg=1, smooth=True)
# Subtle glowing cyan spine strip running along the rear half of the crest
hb.curved_shell_patch([0.110, 0.156], [math.radians(-94), math.radians(-86)], dome_r, 0.016, M_ARC, smooth=False)

# Sleek temple accent strips hugging sides seamlessly back to ear pods
for sx in (-1, 1):
    ang_base = 0 if sx > 0 else 180
    angs = [math.radians(ang_base + da) for da in range(-38, 12, 10)]
    hb.curved_shell_patch([0.044, 0.068], angs, dome_r, 0.010, M_GOLD, smooth=True)

# Layered circular gold & gunmetal ear pods with glowing cyan trim ring
for sx in (-1, 1):
    ex = sx * 0.180
    hb.cyl((ex, -0.002, -0.004), 0.056, 0.048, 0.028, M_GOLD, segs=20, rot_euler=(0.0, sx * math.pi * 0.5, 0.0), smooth=True)
    hb.hollow_ring(0.026, 0.042, 0.010, (ex + sx * 0.015, -0.002, -0.004), M_STEEL, segs=18, rot_euler=(0.0, sx * math.pi * 0.5, 0.0), bevel_r=0.002, smooth=True)
    hb.cyl((ex + sx * 0.017, -0.002, -0.004), 0.025, 0.023, 0.008, M_ARC, segs=16, rot_euler=(0.0, sx * math.pi * 0.5, 0.0), smooth=True)

helmet_obj = hb.finalize("IronHelmet")


# ================================================================
# NODE 2: IronTorso (mount origin at 0,0,0; carapace protrudes Blender -Y -> glTF +Z)
# ================================================================
tb = MultiBuilder(ALL_MATS)

# Sculpted V-tapered crimson dorsal carapace shell (rear faces Blender -Y / glTF +Z)
carapace_rings = [
    (-0.228, 0.130, -0.068, 0.000),  # tapered waist base
    (-0.140, 0.172, -0.082, 0.000),  # lower lats
    (-0.020, 0.214, -0.092, 0.000),  # mid back
    ( 0.095, 0.250, -0.094, 0.000),  # upper scapulae broad armor
    ( 0.180, 0.242, -0.084, 0.000),  # trapezius flare
    ( 0.240, 0.178, -0.064, 0.000),  # collar bevel
]
c_vrings = []
for z, hw, by, fy in carapace_rings:
    pts = [
        (-hw * 0.88, fy, z),
        (-hw,        fy + by * 0.28, z),
        (-hw * 0.90, by * 0.84, z),
        (-hw * 0.52, by * 0.98, z),
        ( 0.0,       by, z),
        ( hw * 0.52, by * 0.98, z),
        ( hw * 0.90, by * 0.84, z),
        ( hw,        fy + by * 0.28, z),
        ( hw * 0.88, fy, z),
    ]
    c_vrings.append(pts)
tb.slab_loft(c_vrings, M_CRIMSON, cap_bot=True, cap_top=True, smooth=True)

# Side angled armor rib trims framing the crimson carapace
for sx in (-1, 1):
    tb.box((sx * 0.205, -0.056, 0.055), (0.054, 0.054, 0.210), M_CRIMSON, rot_euler=(0.04, sx * 0.18, sx * -0.18), bevel=0.010, seg=2, smooth=True)
    tb.box((sx * 0.190, -0.072, 0.135), (0.050, 0.036, 0.068), M_GOLD, rot_euler=(-0.10, sx * 0.22, sx * -0.15), bevel=0.008, seg=1, smooth=True)

# Articulated overlapping gold spine plates hugging center back (above & below arc reactor)
for i, (sz, sw, sy) in enumerate([
    (-0.185, 0.088, -0.078),
    (-0.120, 0.102, -0.086),
    (-0.055, 0.114, -0.092),
    ( 0.160, 0.126, -0.090),
    ( 0.215, 0.116, -0.076),
]):
    tb.box((0.0, sy, sz), (sw, 0.028, 0.048), M_GOLD, rot_euler=(0.14 if i >= 3 else -0.10, 0.0, 0.0), bevel=0.007, seg=1, smooth=True)

# Collar armor cowl + sculpted trapezius bridge struts into shoulder pauldrons
tb.box((0.0, -0.044, 0.252), (0.210, 0.060, 0.042), M_STEEL, rot_euler=(0.24, 0.0, 0.0), bevel=0.009, seg=2, smooth=True)
tb.box((0.0, -0.076, 0.248), (0.140, 0.018, 0.020), M_GOLD, rot_euler=(0.24, 0.0, 0.0), bevel=0.004, seg=1, smooth=True)
for sx in (-1, 1):
    tb.box((sx * 0.188, 0.032, 0.246), (0.155, 0.118, 0.056), M_CRIMSON, rot_euler=(0.08, sx * 0.28, sx * -0.08), bevel=0.012, seg=2, smooth=True)

# Recessed glowing cyan Arc-Reactor ring + core on upper back (TRUE HOLLOW BEZEL — zero gold cover!)
ARC_Y = -0.092
ARC_Z = 0.056
# Dark machined gunmetal backing cavity
tb.cyl((0.0, ARC_Y + 0.006, ARC_Z), 0.104, 0.098, 0.016, M_STEEL, segs=24, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=True)
# Chamfered gold hollow outer bezel ring (open center!)
tb.hollow_ring(
    0.070,
    0.098,
    0.022,
    (0.0, ARC_Y - 0.006, ARC_Z),
    M_GOLD,
    segs=24,
    rot_euler=(math.pi * 0.5, 0.0, 0.0),
    bevel_r=0.005,
    smooth=True,
)
# Glowing cyan outer energy ring clearly visible through the open bezel
tb.hollow_ring(
    0.045,
    0.068,
    0.014,
    (0.0, ARC_Y - 0.007, ARC_Z),
    M_ARC,
    segs=22,
    rot_euler=(math.pi * 0.5, 0.0, 0.0),
    bevel_r=0.002,
    smooth=True,
)
# Recessed dark separator ring + blazing cyan central core!
tb.hollow_ring(
    0.033,
    0.045,
    0.012,
    (0.0, ARC_Y - 0.003, ARC_Z),
    M_STEEL,
    segs=20,
    rot_euler=(math.pi * 0.5, 0.0, 0.0),
    bevel_r=0.002,
    smooth=True,
)
tb.cyl((0.0, ARC_Y - 0.009, ARC_Z), 0.033, 0.029, 0.014, M_ARC, segs=20, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=True)

# 6 tiny radiating gunmetal bezel clamp spokes around outer rim (never block cyan rings!)
for i in range(6):
    a = (i / 6) * math.tau + math.pi / 6
    tb.box(
        (math.cos(a) * 0.086, ARC_Y - 0.015, ARC_Z + math.sin(a) * 0.086),
        (0.014, 0.012, 0.022),
        M_STEEL,
        rot_euler=(0.0, -a + math.pi * 0.5, 0.0),
        bevel=0.002,
        seg=1,
        smooth=False,
    )

# Sleek layered sculpted shoulder pauldrons shifted forward & higher to cleanly cap 190 kg shoulders
for sx in (-1, 1):
    px = sx * 0.288
    py = 0.098
    pz = 0.228
    rot_p = (0.04, sx * 0.54, sx * -0.06)
    # Inner gunmetal shoulder hinge socket connecting trapezius strut into pauldron
    tb.box((sx * 0.232, 0.064, 0.222), (0.092, 0.112, 0.080), M_STEEL, rot_euler=(0.0, sx * 0.26, 0.0), bevel=0.012, seg=2, smooth=True)
    # Sculpted crimson upper pauldron shell (wider front-to-back to fully cover heavy deltoids)
    tb.lathe(
        [
            (0.014, 0.070),
            (0.066, 0.062),
            (0.110, 0.036),
            (0.132, 0.002),
            (0.125, -0.034),
            (0.100, -0.054),
        ],
        (px, py, pz),
        M_CRIMSON,
        segs=22,
        rot_euler=rot_p,
        scale=(1.04, 1.18, 0.90),
        cap_top=True,
        cap_bot=True,
        smooth=True,
    )
    # Overlapping hollow gold flange lip hugging bottom edge cleanly (zero clipping!)
    tb.hollow_ring(
        0.108,
        0.136,
        0.024,
        (px, py, pz - 0.028),
        M_GOLD,
        segs=22,
        rot_euler=rot_p,
        scale=(1.05, 1.19, 1.0),
        bevel_r=0.004,
        smooth=True,
    )
    # Clean flush cyan rim accent seated cleanly just behind the rear edge of the gold flange (zero dome poke-through!)
    tb.hollow_ring(
        0.118,
        0.138,
        0.008,
        (px, py, pz - 0.012),
        M_ARC,
        segs=22,
        rot_euler=rot_p,
        scale=(1.05, 1.19, 1.0),
        bevel_r=0.001,
        smooth=False,
    )

# Integrated sleek dorsal thruster vents tucked snugly into lower carapace flanks
for sx in (-1, 1):
    vx = sx * 0.130
    vy = -0.072
    vz = -0.130
    tb.box((vx, vy, vz), (0.072, 0.046, 0.106), M_STEEL, rot_euler=(-0.28, sx * 0.10, 0.0), bevel=0.010, seg=2, smooth=True)
    tb.box((vx, vy - 0.010, vz - 0.044), (0.076, 0.042, 0.022), M_GOLD, rot_euler=(-0.28, sx * 0.10, 0.0), bevel=0.005, seg=1, smooth=False)
    tb.box((vx, vy - 0.018, vz - 0.052), (0.048, 0.028, 0.014), M_ARC, rot_euler=(-0.28, sx * 0.10, 0.0), bevel=0.002, seg=1, smooth=False)

torso_obj = tb.finalize("IronTorso")

# Stats & bounds
total_tris = 0
for o in (helmet_obj, torso_obj):
    me = o.data
    tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
    total_tris += tris
    bmin = Vector((min(v[0] for v in o.bound_box), min(v[1] for v in o.bound_box), min(v[2] for v in o.bound_box)))
    bmax = Vector((max(v[0] for v in o.bound_box), max(v[1] for v in o.bound_box), max(v[2] for v in o.bound_box)))
    print(f"[armor] {o.name}: verts={len(me.vertices)} tris={tris} min={tuple(round(x, 3) for x in bmin)} max={tuple(round(x, 3) for x in bmax)}")
print(f"[armor] TOTAL tris={total_tris}")
print(f"[armor] IronTorso glTF depth (+Z) = {-min(v[1] for v in torso_obj.bound_box):.4f} m")

# ---------------------------------------------------------------- export GLB (both nodes at local origin 0,0,0)
bpy.ops.object.select_all(action='DESELECT')
helmet_obj.select_set(True)
torso_obj.select_set(True)
bpy.context.view_layer.objects.active = torso_obj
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
print(f"[armor] exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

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
        print(f"[armor] quantized {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")
    else:
        print(f"[armor] quantize skipped: {res.stderr.strip()}")

# ---------------------------------------------------------------- studio render verification (3 views)
helmet_obj.location = Vector((0.0, 0.03, 0.44))

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 28
scene.cycles.sample_clamp_indirect = 3.0
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = False
scene.render.resolution_x = 960
scene.render.resolution_y = 700
scene.render.film_transparent = False
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

world = bpy.data.worlds.new("StudioWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.018, 0.028, 0.068, 1.0)
bg.inputs[1].default_value = 0.9

def add_area_light(name, loc, target, energy, color, size=1.8):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy
    ld.color = color
    ld.size = size
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = Vector(loc)
    lo.rotation_euler = (Vector(target) - lo.location).to_track_quat('-Z', 'Y').to_euler()
    return lo

add_area_light("Key", (1.3, -1.5, 1.2), (0.0, 0.0, 0.22), 115.0, (1.0, 0.95, 0.88), size=1.8)
add_area_light("Fill", (-1.5, -0.9, 0.7), (0.0, 0.0, 0.22), 62.0, (0.58, 0.82, 1.0), size=2.2)
add_area_light("Rim", (0.2, 1.6, 1.3), (0.0, 0.0, 0.25), 95.0, (0.20, 0.95, 0.90), size=2.2)

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

def look_at(obj, loc, target):
    obj.location = Vector(loc)
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()

views = [
    ("armor_angle.png", (1.28, -1.42, 0.56), (0.0, -0.02, 0.22), 38),
    ("armor_back.png", (0.0, -1.88, 0.24), (0.0, -0.02, 0.22), 38),
    ("armor_side.png", (1.88, 0.0, 0.22), (0.0, 0.0, 0.22), 38),
]
for fname, loc, tgt, lens in views:
    cam_data.lens = lens
    look_at(cam, loc, tgt)
    scene.render.filepath = os.path.join(OUT_REV, fname)
    bpy.ops.render.render(write_still=True)
    print(f"[armor] rendered {scene.render.filepath}")
