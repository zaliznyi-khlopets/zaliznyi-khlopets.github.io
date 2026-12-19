"""Build the Ukrainian railway Turbo-Jetpack ("Турбо-ранець") GLB + 3 studio verification renders.

Coordinate conventions (matches build_rail_skate.py):
  Blender +X -> glTF +X (right)
  Blender +Y -> glTF -Z (forward, flush against Kirill's back)
  Blender -Y -> glTF +Z (rear, facing chase camera!)
  Blender +Z -> glTF +Y (up)

Single Source of Truth:
  Origin (0, 0, 0) = inner back-mount center (flat contact face at Blender y = 0.0 / glTF z = 0.0).
  Entire jetpack extends into Blender -Y (glTF +Z).

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools/blender/build_jetpack.py
"""
import os
import math
import shutil
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "jetpack.glb")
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


M_BODY = make_mat("M_JetBody", (0.06, 0.10, 0.22), metallic=0.84, roughness=0.28)
M_METAL = make_mat("M_JetMetal", (0.28, 0.32, 0.38), metallic=0.92, roughness=0.26)
M_GOLD = make_mat(
    "M_JetGold",
    (1.0, 0.80, 0.18),
    metallic=0.88,
    roughness=0.22,
    emission=(1.0, 0.72, 0.10),
    emission_strength=0.22,
)
M_NEON = make_mat(
    "M_JetNeon",
    (0.0, 0.96, 0.83),
    metallic=0.0,
    roughness=0.10,
    emission=(0.0, 0.96, 0.83),
    emission_strength=4.5,
)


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

    def box(self, center, size, mat, rot_euler=(0.0, 0.0, 0.0), bevel=0.005, seg=1, smooth=False):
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

    def lathe(self, profile_rz, center, mat, segs=20, rot_euler=(0.0, 0.0, 0.0), cap_top=False, cap_bot=False, smooth=True):
        """Revolve a list of (radius, z) points around local Z axis."""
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
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r, mat, bevel=0.0, smooth=smooth)

    def hollow_ring(self, r_inner, r_outer, thickness, center, mat, segs=24, rot_euler=(0.0, 0.0, 0.0), bevel_r=0.003, smooth=True):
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
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._finish_sub(sub, t @ r, mat, bevel=0.0, smooth=smooth)

    def airfoil_wing(self, root_pts, tip_pts, mat, mirror_x=False):
        """Loft a beveled swept winglet between root and tip closed polygons."""
        sub = bmesh.new()
        sx = -1.0 if mirror_x else 1.0
        rv = [sub.verts.new((p[0] * sx, p[1], p[2])) for p in root_pts]
        tv = [sub.verts.new((p[0] * sx, p[1], p[2])) for p in tip_pts]
        n = len(rv)
        for i in range(n):
            ni = (i + 1) % n
            if mirror_x:
                sub.faces.new((rv[ni], rv[i], tv[i], tv[ni]))
            else:
                sub.faces.new((rv[i], rv[ni], tv[ni], tv[i]))
        sub.faces.new(rv if mirror_x else list(reversed(rv)))
        sub.faces.new(list(reversed(tv)) if mirror_x else tv)
        self._finish_sub(sub, Matrix.Identity(4), mat, bevel=0.0, smooth=False)

    def pipe(self, pts, radius, mat, segs=10):
        """Sweep a tubular hydraulic conduit along a 3D polyline."""
        sub = bmesh.new()
        rings = []
        for idx, p in enumerate(pts):
            pv = Vector(p)
            if idx == 0:
                tang = (Vector(pts[1]) - pv).normalized()
            elif idx == len(pts) - 1:
                tang = (pv - Vector(pts[-2])).normalized()
            else:
                tang = (Vector(pts[idx + 1]) - Vector(pts[idx - 1])).normalized()
            up = Vector((0.0, 1.0, 0.0)) if abs(tang.y) < 0.9 else Vector((1.0, 0.0, 0.0))
            x_ax = up.cross(tang).normalized()
            y_ax = tang.cross(x_ax).normalized()
            ring = []
            for i in range(segs):
                a = (i / segs) * math.tau
                off = (x_ax * math.cos(a) + y_ax * math.sin(a)) * radius
                ring.append(sub.verts.new(pv + off))
            rings.append(ring)
        for j in range(len(rings) - 1):
            r0, r1 = rings[j], rings[j + 1]
            for i in range(segs):
                ni = (i + 1) % segs
                sub.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
        sub.faces.new(list(reversed(rings[0])))
        sub.faces.new(rings[-1])
        self._finish_sub(sub, Matrix.Identity(4), mat, bevel=0.0, smooth=True)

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


mb = MultiBuilder([M_BODY, M_METAL, M_GOLD, M_NEON])

# ---------------------------------------------------------------- 1. Back-mount harness plate (flush at Blender y = 0.0)
# Main beveled backplate spanning between the twin tanks
mb.box((0.0, -0.022, 0.015), (0.31, 0.044, 0.34), M_BODY, bevel=0.012, seg=2, smooth=True)
# Lower waist support lip
mb.box((0.0, -0.032, -0.145), (0.24, 0.048, 0.068), M_METAL, bevel=0.010, seg=2, smooth=True)
# Upper contoured yoke spanning shoulder mount width
mb.box((0.0, -0.028, 0.165), (0.38, 0.046, 0.072), M_METAL, bevel=0.012, seg=2, smooth=True)
# Gold mounting rivets on upper yoke
for rx in (-0.155, -0.085, 0.085, 0.155):
    mb.cyl((rx, -0.052, 0.165), 0.011, 0.010, 0.014, M_GOLD, segs=8, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=False)
# Compact curved shoulder harness anchor pads (never protrude far forward)
for sx in (-1, 1):
    mb.box((sx * 0.145, 0.004, 0.205), (0.056, 0.044, 0.028), M_GOLD, rot_euler=(0.25, 0.0, sx * -0.10), bevel=0.006, seg=1, smooth=True)
    mb.box((sx * 0.155, -0.002, -0.125), (0.048, 0.036, 0.038), M_METAL, bevel=0.006, seg=1, smooth=True)

# ---------------------------------------------------------------- 2. Twin contoured pressurized fuel tanks + domes + clamps
TANK_X = 0.148
TANK_Y = -0.118

# Lathe profile for sleek contoured pressurized fuel cylinder with rounded dome caps
tank_profile = [
    (0.012, -0.205),
    (0.045, -0.194),
    (0.071, -0.172),
    (0.084, -0.144),
    (0.090, -0.105),
    (0.092,  0.000),
    (0.090,  0.115),
    (0.083,  0.156),
    (0.068,  0.192),
    (0.044,  0.218),
    (0.012,  0.232),
]

clamp_band_profile = [
    (0.096, -0.020),
    (0.101, -0.014),
    (0.101,  0.014),
    (0.096,  0.020),
]

# Sculpted De Laval bell thruster nozzle (hollow flared skirt)
bell_outer = [
    (0.052,  0.015),
    (0.044, -0.015),
    (0.050, -0.045),
    (0.068, -0.088),
    (0.088, -0.128),
    (0.094, -0.142),
]

for sx in (-1, 1):
    tx = sx * TANK_X
    # Main pressurized tank shell
    mb.lathe(tank_profile, (tx, TANK_Y, 0.015), M_BODY, segs=22, cap_top=True, cap_bot=True, smooth=True)

    # Top dome metallic cap finial + pressure valve
    mb.cyl((tx, TANK_Y, 0.252), 0.036, 0.022, 0.026, M_METAL, segs=14, smooth=True)
    mb.cyl((tx, TANK_Y, 0.268), 0.016, 0.016, 0.014, M_GOLD, segs=8, smooth=False)

    # Two brushed gold clamp bands hugging tank waist (true hollow rings)
    for cz in (-0.072, 0.110):
        mb.hollow_ring(0.088, 0.101, 0.038, (tx, TANK_Y, cz), M_GOLD, segs=24, bevel_r=0.006, smooth=True)
        # Side bolt clamp block connecting band to harness
        mb.box((tx - sx * 0.082, TANK_Y + 0.022, cz), (0.026, 0.040, 0.028), M_METAL, bevel=0.005, seg=1, smooth=True)

    # Rear recessed glowing cyan fuel pressure sight-strip (boldly legible from chase cam!)
    mb.box((tx, TANK_Y - 0.090, 0.018), (0.034, 0.018, 0.145), M_METAL, bevel=0.004, seg=1, smooth=False)
    mb.box((tx, TANK_Y - 0.098, 0.018), (0.018, 0.012, 0.122), M_NEON, bevel=0.002, seg=1, smooth=False)

    # Flared De Laval bell thruster nozzle mounted smoothly under each tank
    noz_z = -0.175
    mb.lathe(bell_outer, (tx, TANK_Y, noz_z), M_METAL, segs=20, cap_top=True, cap_bot=False, smooth=True)
    # Outer heat-shield collar ring in gold near throat
    mb.hollow_ring(0.044, 0.062, 0.032, (tx, TANK_Y, noz_z - 0.010), M_GOLD, segs=22, bevel_r=0.005, smooth=True)
    # Bottom lip reinforcement ring
    mb.hollow_ring(0.084, 0.097, 0.020, (tx, TANK_Y, noz_z - 0.135), M_BODY, segs=22, bevel_r=0.004, smooth=True)
    # Inner glowing cyan exhaust ring + plasma core inside bell nozzle
    mb.hollow_ring(0.046, 0.082, 0.014, (tx, TANK_Y, noz_z - 0.122), M_NEON, segs=20, bevel_r=0.002, smooth=True)
    mb.cyl((tx, TANK_Y, noz_z - 0.098), 0.048, 0.036, 0.026, M_NEON, segs=16, smooth=True)

    # Hydraulic fuel feed pipe arching from central spine manifold into upper tank dome
    mb.pipe([
        (sx * 0.048, -0.095, 0.145),
        (sx * 0.095, -0.118, 0.178),
        (tx, TANK_Y, 0.195),
    ], 0.013, M_METAL, segs=8)

# ---------------------------------------------------------------- 3. Central spine manifold + recessed cyan core gauge
mb.box((0.0, -0.105, 0.035), (0.116, 0.115, 0.305), M_METAL, bevel=0.014, seg=2, smooth=True)
# Upper angled aero cowl / stabilizer crest over manifold
mb.box((0.0, -0.120, 0.210), (0.102, 0.088, 0.085), M_BODY, rot_euler=(0.35, 0.0, 0.0), bevel=0.012, seg=2, smooth=True)
mb.box((0.0, -0.158, 0.212), (0.022, 0.016, 0.062), M_NEON, rot_euler=(0.35, 0.0, 0.0), bevel=0.002, seg=1, smooth=False)

# Recessed glowing cyan circular reactor core gauge on the rear of the spine manifold
gauge_y = -0.166
gauge_z = 0.052
# Outer chamfered gold hollow bezel ring (open center so neon core shines brightly!)
mb.hollow_ring(
    0.037,
    0.056,
    0.026,
    (0.0, gauge_y, gauge_z),
    M_GOLD,
    segs=24,
    rot_euler=(math.pi * 0.5, 0.0, 0.0),
    bevel_r=0.005,
    smooth=True,
)
# Dark recessed housing cavity behind bezel
mb.cyl((0.0, gauge_y + 0.005, gauge_z), 0.040, 0.040, 0.012, M_BODY, segs=20, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=True)
# Glowing cyan core lens + inner ring shining brightly through the open gold bezel!
mb.hollow_ring(
    0.022,
    0.036,
    0.014,
    (0.0, gauge_y - 0.006, gauge_z),
    M_NEON,
    segs=22,
    rot_euler=(math.pi * 0.5, 0.0, 0.0),
    bevel_r=0.002,
    smooth=True,
)
mb.cyl((0.0, gauge_y - 0.008, gauge_z), 0.020, 0.017, 0.012, M_NEON, segs=18, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=True)

# Lower railway chevron badge plate beneath core gauge
mb.box((0.0, -0.164, -0.055), (0.072, 0.016, 0.026), M_GOLD, bevel=0.004, seg=1, smooth=False)
mb.box((0.0, -0.168, -0.088), (0.052, 0.014, 0.018), M_NEON, bevel=0.002, seg=1, smooth=False)

# ---------------------------------------------------------------- 4. Swept aerodynamic side winglets + bold yellow/cyan stripe
for sx in (-1, 1):
    # Main gunmetal swept fin (root attached cleanly inside outer tank flank)
    root_poly = [
        (0.215, -0.105,  0.130),
        (0.215, -0.140,  0.130),
        (0.215, -0.136, -0.042),
        (0.215, -0.102, -0.042),
    ]
    tip_poly = [
        (0.415, -0.155,  0.180),
        (0.415, -0.175,  0.177),
        (0.415, -0.173,  0.088),
        (0.415, -0.154,  0.088),
    ]
    mb.airfoil_wing(root_poly, tip_poly, M_BODY, mirror_x=(sx < 0))

    # Bold yellow railway stripe cleanly capping the upper swept edge
    y_root = [
        (0.215, -0.103,  0.146),
        (0.215, -0.142,  0.146),
        (0.215, -0.141,  0.118),
        (0.215, -0.104,  0.118),
    ]
    y_tip = [
        (0.417, -0.154,  0.194),
        (0.417, -0.177,  0.191),
        (0.417, -0.176,  0.168),
        (0.417, -0.154,  0.169),
    ]
    mb.airfoil_wing(y_root, y_tip, M_GOLD, mirror_x=(sx < 0))

    # Sleek tapered cyan aerodynamic wingtip navigation pod matching tip edge
    p_root = [
        (0.415, -0.154,  0.192),
        (0.415, -0.177,  0.189),
        (0.415, -0.174,  0.090),
        (0.415, -0.154,  0.090),
    ]
    p_tip = [
        (0.432, -0.158,  0.190),
        (0.432, -0.173,  0.188),
        (0.432, -0.171,  0.096),
        (0.432, -0.158,  0.096),
    ]
    mb.airfoil_wing(p_root, p_tip, M_NEON, mirror_x=(sx < 0))

    # Small lower stabilizer strake fin angling down/out beside nozzle
    l_root = [
        (0.222, -0.100, -0.058),
        (0.222, -0.140, -0.058),
        (0.222, -0.136, -0.132),
        (0.222, -0.098, -0.132),
    ]
    l_tip = [
        (0.302, -0.132, -0.095),
        (0.302, -0.158, -0.095),
        (0.302, -0.155, -0.150),
        (0.302, -0.130, -0.150),
    ]
    mb.airfoil_wing(l_root, l_tip, M_METAL, mirror_x=(sx < 0))

# Finalize single clean object
jp_obj = mb.finalize("TurboJetpack")

# Stats & bounds
me = jp_obj.data
tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
all_min = Vector((1e9, 1e9, 1e9))
all_max = Vector((-1e9, -1e9, -1e9))
for v in jp_obj.bound_box:
    wv = jp_obj.matrix_world @ Vector(v)
    all_min.x = min(all_min.x, wv.x)
    all_min.y = min(all_min.y, wv.y)
    all_min.z = min(all_min.z, wv.z)
    all_max.x = max(all_max.x, wv.x)
    all_max.y = max(all_max.y, wv.y)
    all_max.z = max(all_max.z, wv.z)
print(f"[jetpack] verts={len(me.vertices)} tris={tris}")
print(f"[jetpack] Blender BOUNDS min={tuple(round(x, 4) for x in all_min)} max={tuple(round(x, 4) for x in all_max)}")
print(f"[jetpack] glTF depth (+Z rear) = {-all_min.y:.4f} m (mount face at z={-all_max.y:.4f} m)")

# ---------------------------------------------------------------- export GLB
bpy.ops.object.select_all(action='DESELECT')
jp_obj.select_set(True)
bpy.context.view_layer.objects.active = jp_obj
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
print(f"[jetpack] exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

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
        print(f"[jetpack] quantized {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")
    else:
        print(f"[jetpack] quantize skipped: {res.stderr.strip()}")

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

add_area_light("Key", (1.2, -1.6, 1.0), (0.0, -0.10, 0.0), 95.0, (1.0, 0.95, 0.88), size=1.6)
add_area_light("Fill", (-1.5, -1.0, 0.4), (0.0, -0.10, 0.0), 55.0, (0.58, 0.82, 1.0), size=2.0)
add_area_light("Rim", (0.2, 1.4, 1.2), (0.0, -0.05, 0.0), 80.0, (0.20, 0.95, 0.90), size=2.0)
add_area_light("Under", (0.0, -0.8, -1.3), (0.0, -0.12, -0.18), 45.0, (0.45, 0.95, 0.92), size=1.5)

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

def look_at(obj, loc, target):
    obj.location = Vector(loc)
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()

views = [
    ("jetpack_angle.png", (0.95, -1.15, 0.42), (0.0, -0.10, -0.02), 45),
    ("jetpack_back.png", (0.0, -1.42, 0.02), (0.0, -0.10, -0.02), 45),
    ("jetpack_side.png", (1.35, -0.10, 0.02), (0.0, -0.10, -0.02), 45),
]
for fname, loc, tgt, lens in views:
    cam_data.lens = lens
    look_at(cam, loc, tgt)
    scene.render.filepath = os.path.join(OUT_REV, fname)
    bpy.ops.render.render(write_still=True)
    print(f"[jetpack] rendered {scene.render.filepath}")
