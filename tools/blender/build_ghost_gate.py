"""Build the sleek futuristic holographic railway record-pace GhostGate arch (.glb) + studio renders.

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools/blender/build_ghost_gate.py
"""
import os
import math
import shutil
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "world", "ghost_gate.glb")
OUT_REV = os.path.join(ROOT, "docs", "review", "q3-ghost-retention")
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


# Sleek dark titanium + satin gunmetal + composite pad + swappable emissive accent
M_TITANIUM = make_mat("M_GhostTitanium", (0.078, 0.098, 0.142), metallic=0.86, roughness=0.28)
M_TRIM = make_mat("M_GhostTrim", (0.20, 0.245, 0.325), metallic=0.78, roughness=0.36)
M_PAD = make_mat("M_GhostPad", (0.165, 0.185, 0.228), metallic=0.08, roughness=0.82)
M_ACCENT = make_mat(
    "M_GhostAccent",
    (0.0, 0.96, 0.83),
    metallic=0.0,
    roughness=0.14,
    emission=(0.0, 0.96, 0.83),
    emission_strength=5.5,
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
        r_mat = (
            Matrix.Rotation(rot_euler[2], 4, 'Z')
            @ Matrix.Rotation(rot_euler[1], 4, 'Y')
            @ Matrix.Rotation(rot_euler[0], 4, 'X')
        )
        t_mat = Matrix.Translation(Vector(center))
        self._add_bm_transformed(sub, t_mat @ r_mat @ s_mat, bevel=bevel, seg=seg, smooth=smooth)

    def strut(self, p0, p1, w, d=None, bevel=0.0, seg=1):
        """Rectangular chamfered member connecting p0 -> p1."""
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
        self._add_bm_transformed(sub, Matrix.Translation(mid) @ rot @ s_mat, bevel=bevel, seg=seg, smooth=False)

    def prism_loft(self, rings, bevel=0.0, seg=1, smooth=False):
        """Loft a closed loop across ordered 3D vertex rings (equal count)."""
        sub = bmesh.new()
        v_rings = [[sub.verts.new(Vector(p)) for p in ring] for ring in rings]
        n = len(v_rings[0])
        for i in range(len(v_rings) - 1):
            r0, r1 = v_rings[i], v_rings[i + 1]
            for j in range(n):
                jn = (j + 1) % n
                sub.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
        # Cap bottom & top
        sub.faces.new(list(reversed(v_rings[0])))
        sub.faces.new(v_rings[-1])
        bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
        self._add_bm_transformed(sub, Matrix.Identity(4), bevel=bevel, seg=seg, smooth=smooth)

    def chamfer_oct_ring(self, cx, cy, z, hx, hy, ch):
        """8-point chamfered rectangle loop at elevation z."""
        chx = min(ch, hx * 0.45)
        chy = min(ch, hy * 0.45)
        return [
            (cx - hx + chx, cy - hy, z),
            (cx + hx - chx, cy - hy, z),
            (cx + hx, cy - hy + chy, z),
            (cx + hx, cy + hy - chy, z),
            (cx + hx - chx, cy + hy, z),
            (cx - hx + chx, cy + hy, z),
            (cx - hx, cy + hy - chy, z),
            (cx - hx, cy - hy + chy, z),
        ]

    def finalize(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        obj = bpy.data.objects.new(name, me)
        obj.data.materials.append(self.mat)
        scene.collection.objects.link(obj)
        return obj


ti = Builder(M_TITANIUM)
trim = Builder(M_TRIM)
pad = Builder(M_PAD)
accent = Builder(M_ACCENT)

# ---------------------------------------------------------------- dimensions (Blender Z-up)
# Matches src/game/ghost.js: SIDE_X = LANE * 1.48 = 4.884, BANNER_Y = 5.45, ARCH_W = 8.4, ARCH_H = 1.56
# Blender -Y exports to glTF +Z (facing the incoming runner).
PX = 4.884
BANNER_Z = 5.45
ARCH_W = 8.40
ARCH_H = 1.56

# ---------------------------------------------------------------- 1. stepped ground projector pads (z = 0.0 .. 0.42)
for sx in (-1, 1):
    cx = sx * PX
    # Lower matte composite concrete slab resting flush at z = 0
    pad.prism_loft([
        pad.chamfer_oct_ring(cx, 0.0, 0.00, 0.46, 0.72, 0.14),
        pad.chamfer_oct_ring(cx, 0.0, 0.14, 0.43, 0.68, 0.13),
    ])
    # Second recessed concrete curb tier
    pad.prism_loft([
        pad.chamfer_oct_ring(cx, 0.0, 0.14, 0.37, 0.58, 0.10),
        pad.chamfer_oct_ring(cx, 0.0, 0.25, 0.34, 0.54, 0.09),
    ])
    # Dark titanium projector deck cap
    ti.prism_loft([
        ti.chamfer_oct_ring(cx, 0.0, 0.25, 0.31, 0.50, 0.08),
        ti.chamfer_oct_ring(cx, 0.0, 0.38, 0.28, 0.45, 0.075),
    ])
    # Continuous glowing rim strip wrapping the projector plinth
    ring_lo = accent.chamfer_oct_ring(cx, 0.0, 0.265, 0.325, 0.515, 0.082)
    ring_hi = accent.chamfer_oct_ring(cx, 0.0, 0.305, 0.325, 0.515, 0.082)
    for i in range(len(ring_lo)):
        p0 = ring_lo[i]
        p1 = ring_lo[(i + 1) % len(ring_lo)]
        mid = ((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, 0.285)
        accent.strut((p0[0], p0[1], 0.285), (p1[0], p1[1], 0.285), 0.032, 0.044)
    # Upward-facing holographic emitter pad strip on inner edge facing tracks
    ex = cx - sx * 0.31
    accent.box((ex, 0.0, 0.262), (0.048, 0.72, 0.022))
    # Subtle side satin anchor plates on front & back of pad
    for sy in (-1, 1):
        trim.box((cx, sy * 0.51, 0.19), (0.34, 0.045, 0.09), bevel=0.008)

# ---------------------------------------------------------------- 2. sleek chamfered dark titanium pylon towers
for sx in (-1, 1):
    cx = sx * PX
    # Sculpted tapered monolithic core rising cleanly from pad (z=0.37) to cap (z=6.32)
    # Inner face stays at ~±4.68..4.73, outer face at ~±5.08..5.03 -> ~10.16 m outer main span!
    ti.prism_loft([
        ti.chamfer_oct_ring(cx, 0.0, 0.37, 0.21, 0.39, 0.065),
        ti.chamfer_oct_ring(cx - sx * 0.02, 0.0, 1.90, 0.19, 0.34, 0.060),
        ti.chamfer_oct_ring(cx - sx * 0.03, 0.0, 4.10, 0.175, 0.29, 0.055),
        ti.chamfer_oct_ring(cx - sx * 0.04, 0.0, 5.72, 0.165, 0.255, 0.050),
        ti.chamfer_oct_ring(cx - sx * 0.04, 0.0, 6.26, 0.155, 0.225, 0.045),
    ])

    # Recessed front & back gunmetal cheek armor plates (leave crisp vertical center channel for emissive blade)
    for sy in (-1, 1):
        # Twin angled cheek ribs flanking the vertical neon rail
        for dx_off in (-0.095, 0.095):
            trim.strut(
                (cx + dx_off, sy * 0.36, 0.42),
                (cx - sx * 0.04 + dx_off * 0.85, sy * 0.235, 6.18),
                0.068,
                0.048,
                bevel=0.008,
            )
        # Continuous razor-thin glowing accent blade down front & back center channel
        accent.strut(
            (cx, sy * 0.378, 0.40),
            (cx - sx * 0.04, sy * 0.252, 6.22),
            0.042,
            0.036,
        )

    # Inner vertical holographic rail + chevron pace ticks facing the runner tracks
    in_x_bot = cx - sx * 0.215
    in_x_top = cx - sx * 0.205
    accent.strut((in_x_bot, 0.0, 0.42), (in_x_top, 0.0, 4.25), 0.045, 0.088)
    for kz in (1.35, 2.25, 3.15):
        # Angled subtle pace-chevron fin ribs along lower inner mast
        t_x = cx - sx * 0.215
        for sy in (-1, 1):
            trim.strut((t_x, sy * 0.14, kz - 0.10), (t_x - sx * 0.015, sy * 0.03, kz + 0.12), 0.032, 0.052)
            accent.strut((t_x - sx * 0.012, sy * 0.13, kz - 0.06), (t_x - sx * 0.025, sy * 0.035, kz + 0.12), 0.018, 0.026)

    # Outer sleek aerodynamic stabilizer fin (cyber-rail winglet near upper shoulder)
    fin_base_x = cx + sx * 0.165
    fin_rings = [
        [
            (fin_base_x, -0.15, 3.65),
            (fin_base_x + sx * 0.03, -0.05, 3.65),
            (fin_base_x + sx * 0.03, 0.05, 3.65),
            (fin_base_x, 0.15, 3.65),
        ],
        [
            (fin_base_x + sx * 0.14, -0.14, 4.55),
            (fin_base_x + sx * 0.22, -0.04, 4.55),
            (fin_base_x + sx * 0.22, 0.04, 4.55),
            (fin_base_x + sx * 0.14, 0.14, 4.55),
        ],
        [
            (fin_base_x + sx * 0.18, -0.11, 6.08),
            (fin_base_x + sx * 0.24, -0.03, 6.08),
            (fin_base_x + sx * 0.24, 0.03, 6.08),
            (fin_base_x + sx * 0.18, 0.11, 6.08),
        ],
        [
            (cx - sx * 0.02 + sx * 0.14, -0.09, 6.46),
            (cx - sx * 0.02 + sx * 0.18, -0.025, 6.46),
            (cx - sx * 0.02 + sx * 0.18, 0.025, 6.46),
            (cx - sx * 0.02 + sx * 0.14, 0.09, 6.46),
        ],
    ]
    ti.prism_loft(fin_rings, bevel=0.006)
    # Glowing outer winglet trailing edge strip
    accent.strut((fin_base_x + sx * 0.03, 0.0, 3.68), (fin_base_x + sx * 0.228, 0.0, 4.55), 0.032, 0.052)
    accent.strut((fin_base_x + sx * 0.228, 0.0, 4.55), (fin_base_x + sx * 0.248, 0.0, 6.08), 0.032, 0.052)
    accent.strut((fin_base_x + sx * 0.248, 0.0, 6.08), (cx - sx * 0.02 + sx * 0.188, 0.0, 6.45), 0.028, 0.044)

    # Pylon chamfered top cap + subtle emitter dome collar
    ti.prism_loft([
        ti.chamfer_oct_ring(cx - sx * 0.04, 0.0, 6.26, 0.185, 0.255, 0.048),
        ti.chamfer_oct_ring(cx - sx * 0.04, 0.0, 6.40, 0.145, 0.205, 0.040),
    ])
    accent.box((cx - sx * 0.04, 0.0, 6.415), (0.14, 0.24, 0.036))

# ---------------------------------------------------------------- 3. angled shoulder haunches & side bezel bridges
# Overhead bezel frame inner hole: 8.48 x 1.64 (x = ±4.24, z = 4.63 .. 6.27)
# Outer bezel perimeter: 8.70 x 1.86 (x = ±4.35, z = 4.52 .. 6.38)
BEZ_X_IN = 4.24
BEZ_X_OUT = 4.35
BEZ_Z_BOT_IN = BANNER_Z - 0.82   # 4.63
BEZ_Z_TOP_IN = BANNER_Z + 0.82   # 6.27
BEZ_Z_BOT_OUT = BEZ_Z_BOT_IN - 0.11  # 4.52
BEZ_Z_TOP_OUT = BEZ_Z_TOP_IN + 0.11  # 6.38
BEZ_DEPTH = 0.24

for sx in (-1, 1):
    # Swept lower angled shoulder haunch from inner pylon up to underside of bezel
    p_leg = (sx * 4.70, 0.0, 3.82)
    p_mid = (sx * 4.18, 0.0, 4.40)
    p_bez = (sx * 3.80, 0.0, BEZ_Z_BOT_OUT + 0.02)
    ti.strut(p_leg, p_mid, 0.19, 0.28, bevel=0.018)
    ti.strut(p_mid, p_bez, 0.17, 0.26, bevel=0.016)
    # Continuous glowing accent strip along inner underside of haunch
    accent.strut((sx * 4.63, 0.0, 3.80), (sx * 4.12, 0.0, 4.34), 0.046, 0.14)
    accent.strut((sx * 4.12, 0.0, 4.34), (sx * 3.74, 0.0, BEZ_Z_BOT_OUT - 0.04), 0.046, 0.14)
    # Front/back slim accent ribs hugging haunch bevel
    for sy in (-1, 1):
        accent.strut((sx * 4.67, sy * 0.145, 3.88), (sx * 3.84, sy * 0.135, BEZ_Z_BOT_OUT - 0.01), 0.032, 0.028)

    # Upper & mid cantilever bridges linking pylon tower to side edge of hollow bezel
    ti.strut((sx * 4.72, 0.0, 6.18), (sx * BEZ_X_OUT, 0.0, 6.26), 0.14, 0.24, bevel=0.012)
    trim.strut((sx * 4.74, 0.0, 5.45), (sx * BEZ_X_OUT, 0.0, 5.45), 0.11, 0.20, bevel=0.01)
    trim.strut((sx * 4.73, 0.0, 4.62), (sx * BEZ_X_OUT, 0.0, 4.62), 0.12, 0.22, bevel=0.01)
    # Accent pulse strips inside side gap
    accent.strut((sx * 4.64, 0.0, 5.45), (sx * (BEZ_X_OUT + 0.03), 0.0, 5.45), 0.035, 0.12)

# ---------------------------------------------------------------- 4. hollow slim overhead bezel frame (ZERO backing plate!)
# Top and bottom chamfered titanium bars
bar_w = BEZ_X_OUT * 2.0
bar_h = BEZ_Z_BOT_IN - BEZ_Z_BOT_OUT
side_h = BEZ_Z_TOP_OUT - BEZ_Z_BOT_OUT
ti.box((0.0, 0.0, (BEZ_Z_TOP_IN + BEZ_Z_TOP_OUT) * 0.5), (bar_w, BEZ_DEPTH, bar_h), bevel=0.016)
ti.box((0.0, 0.0, (BEZ_Z_BOT_IN + BEZ_Z_BOT_OUT) * 0.5), (bar_w, BEZ_DEPTH, bar_h), bevel=0.016)
# Left and right vertical bezel stiles
for sx in (-1, 1):
    ti.box((sx * (BEZ_X_IN + BEZ_X_OUT) * 0.5, 0.0, BANNER_Z), (bar_h, BEZ_DEPTH, side_h), bevel=0.016)
    # Sleek satin corner clamp brackets gripping the 4 corners of the bezel
    for sz_sign in (-1, 1):
        cz = BANNER_Z + sz_sign * (BEZ_Z_TOP_OUT - BANNER_Z - 0.03)
        trim.box((sx * (BEZ_X_OUT - 0.10), 0.0, cz), (0.34, BEZ_DEPTH + 0.04, 0.16), bevel=0.01)
        trim.box((sx * (BEZ_X_OUT - 0.02), 0.0, BANNER_Z + sz_sign * 0.72), (0.14, BEZ_DEPTH + 0.04, 0.32), bevel=0.01)

# Glowing M_GhostAccent halo strips on front (-Y) and back (+Y) of the hollow bezel
for sy in (-1, 1):
    ay = sy * (BEZ_DEPTH * 0.5 + 0.008)
    accent.box((0.0, ay, BEZ_Z_TOP_OUT - 0.015), (bar_w + 0.04, 0.032, 0.042))
    accent.box((0.0, ay, BEZ_Z_BOT_OUT + 0.015), (bar_w + 0.04, 0.032, 0.042))
    for sx in (-1, 1):
        accent.box((sx * (BEZ_X_OUT - 0.015), ay, BANNER_Z), (0.042, 0.032, side_h + 0.02))

# Sleek low-profile arched crown ridge sitting cleanly over top bezel (max z ~ 6.50 m)
crown_rings = [
    [(-4.65, -0.09, 6.32), (4.65, -0.09, 6.32), (4.65, 0.09, 6.32), (-4.65, 0.09, 6.32)],
    [(-3.40, -0.065, 6.46), (3.40, -0.065, 6.46), (3.40, 0.065, 6.46), (-3.40, 0.065, 6.46)],
]
trim.prism_loft(crown_rings, bevel=0.008)
accent.box((0.0, 0.0, 6.482), (6.40, 0.055, 0.032))

# Compact center timing-node beacon pod on crown
ti.box((0.0, 0.0, 6.515), (0.58, 0.19, 0.085), bevel=0.012)
for sy in (-1, 1):
    accent.box((0.0, sy * 0.10, 6.515), (0.42, 0.026, 0.038))

# Finalize meshes
objs = [
    ti.finalize("GhostGate_Titanium"),
    trim.finalize("GhostGate_Trim"),
    pad.finalize("GhostGate_Pads"),
    accent.finalize("GhostGate_Accent"),
]

total_tris = 0
for o in objs:
    me = o.data
    tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
    total_tris += tris
    print(f"[ghost_gate] {o.name}: verts={len(me.vertices)} tris={tris}")
print(f"[ghost_gate] TOTAL tris={total_tris}")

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
print(f"[ghost_gate] BOUNDS min={tuple(round(x, 3) for x in all_min)} max={tuple(round(x, 3) for x in all_max)}")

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
print(f"[ghost_gate] exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

# Apply KHR_mesh_quantization via repo's @gltf-transform/functions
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
        print(f"[ghost_gate] quantized {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")
    else:
        print(f"[ghost_gate] quantize skipped: {res.stderr.strip()}")

# ---------------------------------------------------------------- studio renders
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
bg.inputs[0].default_value = (0.015, 0.025, 0.058, 1.0)
bg.inputs[1].default_value = 0.85

# Studio floor resting cleanly at z = 0
ground_me = bpy.data.meshes.new("StudioFloor")
gm = bmesh.new()
bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=24.0)
gm.to_mesh(ground_me)
gm.free()
ground_obj = bpy.data.objects.new("StudioFloor", ground_me)
ground_mat = make_mat("M_Floor", (0.036, 0.048, 0.088), metallic=0.12, roughness=0.68)
ground_obj.data.materials.append(ground_mat)
scene.collection.objects.link(ground_obj)

# Subtle translucent preview banner plane only for studio renders (NOT exported in GLB!)
bm_prev = bmesh.new()
v0 = bm_prev.verts.new((-ARCH_W * 0.5, 0.0, BANNER_Z - ARCH_H * 0.5))
v1 = bm_prev.verts.new((ARCH_W * 0.5, 0.0, BANNER_Z - ARCH_H * 0.5))
v2 = bm_prev.verts.new((ARCH_W * 0.5, 0.0, BANNER_Z + ARCH_H * 0.5))
v3 = bm_prev.verts.new((-ARCH_W * 0.5, 0.0, BANNER_Z + ARCH_H * 0.5))
bm_prev.faces.new((v0, v1, v2, v3))
prev_me = bpy.data.meshes.new("PreviewBanner")
bm_prev.to_mesh(prev_me)
bm_prev.free()
prev_obj = bpy.data.objects.new("PreviewBanner", prev_me)
prev_mat = make_mat("M_PrevBanner", (0.03, 0.06, 0.14), metallic=0.0, roughness=0.25, emission=(0.02, 0.14, 0.18), emission_strength=0.65)
prev_mat.blend_method = 'BLEND' if hasattr(prev_mat, 'blend_method') else 'OPAQUE'
bsdf_prev = prev_mat.node_tree.nodes.get("Principled BSDF")
bsdf_prev.inputs["Alpha"].default_value = 0.55
prev_obj.data.materials.append(prev_mat)
scene.collection.objects.link(prev_obj)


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


add_area_light("Key", (9.0, -10.5, 10.5), (0.0, 0.0, 3.2), 4200.0, (0.94, 0.96, 1.0), size=7.0)
add_area_light("Fill", (-10.0, -8.5, 5.5), (0.0, 0.0, 3.2), 2000.0, (0.50, 0.80, 1.0), size=8.0)
add_area_light("Rim", (0.0, 11.0, 8.0), (0.0, 0.0, 3.6), 3400.0, (0.12, 0.96, 0.88), size=9.0)

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam


def look_at(obj, loc, target):
    obj.location = Vector(loc)
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


views = [
    ("ghost_gate_front.png", (0.0, -15.4, 3.45), (0.0, 0.0, 3.30), 35),
    ("ghost_gate_angle.png", (10.4, -12.0, 4.45), (0.0, 0.0, 3.25), 32),
]
for fname, loc, tgt, lens in views:
    cam_data.lens = lens
    look_at(cam, loc, tgt)
    scene.render.filepath = os.path.join(OUT_REV, fname)
    bpy.ops.render.render(write_still=True)
    print(f"[ghost_gate] rendered {scene.render.filepath}")
