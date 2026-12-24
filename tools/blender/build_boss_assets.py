"""Build industrial railway boss assets inside one compact GLB + 3 studio renders.

Top-level nodes in public/models/world/boss_assets.glb:
  1. BossBeacon        (origin at collar base z=0; ~0.58 m x 0.58 m x 0.62 m)
     Industrial railway hazard siren strobe housing with bolted flange collar, ribbed dark-steel
     housing, protective wire cage, sloped visor hood, glowing red-amber dome lens & internal rotor.
  2. BossLockBar       (origin at rear bulkhead attachment center; ~2.76 m wide x 0.84 m tall)
     Heavy armored railway blockade beam with diagonal yellow/black hazard plates, bolted bulkhead
     clamp brackets, twin caged red/amber beacons, and 4 removable sculpted padlock units
     (BossLockUnit_0..3) toggled individually by syncLocks() in src/game/boss.js.
  3. BossGate          (origin at ground center z=0; ~2.98 m wide x 4.18 m tall)
     Single-lane station checkpoint gantry with concrete anchor pads, flanged steel lattice
     stanchions, angled gusset braces, recessed dark bezel sized for the 2.60 x 0.85 CanvasTexture
     sign at glTF (0, 3.35, 0.105) (zero z-fighting), and dedicated M_BossGateAccent strips/beacons.
  4. BossWinterGarland (origin at center of rear roof edge; ~2.74 m wide)
     Catenary holiday bulb cable with metal sockets & colored rounded globes (mounted if WINTER).

Coordinate conventions (Blender Z-up -> glTF Y-up, export_yup=True):
  Blender +X -> glTF +X
  Blender +Y -> glTF -Z (into bulkhead / away from player)
  Blender -Y -> glTF +Z (facing player camera)
  Blender +Z -> glTF +Y (up)

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools/blender/build_boss_assets.py
"""
import math
import os
import shutil
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "world", "boss_assets.glb")
OUT_REV = os.path.join(ROOT, "docs", "review", "q1-bosses-visuals")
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


M_CONCRETE = make_mat("M_BossConcrete", (0.24, 0.25, 0.28), metallic=0.02, roughness=0.90)
M_STEEL = make_mat("M_BossSteel", (0.17, 0.21, 0.28), metallic=0.84, roughness=0.34)
M_STEEL_DARK = make_mat("M_BossSteelDark", (0.06, 0.075, 0.11), metallic=0.86, roughness=0.45)
M_BEZEL = make_mat("M_BossBezel", (0.026, 0.033, 0.052), metallic=0.40, roughness=0.52)
M_CHROME = make_mat("M_BossChrome", (0.76, 0.80, 0.86), metallic=0.96, roughness=0.18)
M_HAZARD_Y = make_mat(
    "M_BossHazardY",
    (1.0, 0.78, 0.12),
    metallic=0.08,
    roughness=0.40,
    emission=(1.0, 0.70, 0.06),
    emission_strength=0.22,
)
M_HAZARD_B = make_mat("M_BossHazardB", (0.032, 0.036, 0.044), metallic=0.18, roughness=0.58)
M_LOCK_GOLD = make_mat(
    "M_BossLockGold",
    (0.95, 0.70, 0.14),
    metallic=0.88,
    roughness=0.24,
    emission=(0.55, 0.34, 0.03),
    emission_strength=0.18,
)

# Dedicated emissive materials referenced by name in src/game/boss.js
M_BOSS_RED = make_mat(
    "M_BossRed",
    (0.95, 0.06, 0.04),
    metallic=0.0,
    roughness=0.14,
    emission=(1.0, 0.08, 0.04),
    emission_strength=2.9,
)
M_BOSS_AMBER = make_mat(
    "M_BossAmber",
    (1.0, 0.56, 0.05),
    metallic=0.0,
    roughness=0.14,
    emission=(1.0, 0.55, 0.04),
    emission_strength=2.7,
)
M_BOSS_GATE_ACCENT = make_mat(
    "M_BossGateAccent",
    (1.0, 0.14, 0.10),
    metallic=0.0,
    roughness=0.14,
    emission=(1.0, 0.16, 0.10),
    emission_strength=3.0,
)

# Holiday garland bulbs (used if WINTER)
M_WINTER_R = make_mat("M_WinterRed", (1.0, 0.26, 0.22), 0.0, 0.14, (1.0, 0.26, 0.22), 3.6)
M_WINTER_G = make_mat("M_WinterGold", (1.0, 0.82, 0.24), 0.0, 0.14, (1.0, 0.82, 0.24), 3.6)
M_WINTER_E = make_mat("M_WinterGreen", (0.20, 0.88, 0.54), 0.0, 0.14, (0.20, 0.88, 0.54), 3.6)
M_WINTER_C = make_mat("M_WinterCyan", (0.0, 0.94, 0.84), 0.0, 0.14, (0.0, 0.94, 0.84), 3.6)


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
        r = (
            Matrix.Rotation(rot_euler[2], 4, 'Z')
            @ Matrix.Rotation(rot_euler[1], 4, 'Y')
            @ Matrix.Rotation(rot_euler[0], 4, 'X')
        )
        t = Matrix.Translation(Vector(center))
        self._add_bm(sub, t @ r @ s, bevel=bevel, seg=seg, smooth=smooth)

    def cyl(self, center, r1, r2, depth, segs=12, rot_euler=(0.0, 0.0, 0.0), smooth=True, cap=True):
        sub = bmesh.new()
        bmesh.ops.create_cone(
            sub, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth
        )
        r = (
            Matrix.Rotation(rot_euler[2], 4, 'Z')
            @ Matrix.Rotation(rot_euler[1], 4, 'Y')
            @ Matrix.Rotation(rot_euler[0], 4, 'X')
        )
        t = Matrix.Translation(Vector(center))
        self._add_bm(sub, t @ r, smooth=smooth)

    def sphere(self, center, r, u=12, v=8, scale=(1.0, 1.0, 1.0), smooth=True):
        sub = bmesh.new()
        bmesh.ops.create_uvsphere(sub, u_segments=u, v_segments=v, radius=r)
        s = Matrix.Diagonal((*scale, 1.0))
        self._add_bm(sub, Matrix.Translation(Vector(center)) @ s, smooth=smooth)

    def dome(self, center, r, h, u=16, v=6, smooth=True):
        """Half UV sphere rising along +Z from center."""
        sub = bmesh.new()
        bmesh.ops.create_uvsphere(sub, u_segments=u, v_segments=v * 2, radius=1.0)
        for vert in list(sub.verts):
            if vert.co.z < -0.02:
                sub.verts.remove(vert)
            else:
                vert.co.x *= r
                vert.co.y *= r
                vert.co.z = max(0.0, vert.co.z) * h
        bmesh.ops.contextual_create(sub, geom=[e for e in sub.edges if len(e.link_faces) == 1])
        self._add_bm(sub, Matrix.Translation(Vector(center)), smooth=smooth)

    def tube_path(self, pts, radius, segs=6, smooth=True, cap=True):
        vecs = [Vector(p) for p in pts]
        rings = []
        for i, p in enumerate(vecs):
            if i == 0:
                tan = (vecs[1] - vecs[0]).normalized()
            elif i == len(vecs) - 1:
                tan = (vecs[-1] - vecs[-2]).normalized()
            else:
                tan = ((vecs[i + 1] - p).normalized() + (p - vecs[i - 1]).normalized()).normalized()
            up = Vector((0.0, 0.0, 1.0)) if abs(tan.z) < 0.9 else Vector((0.0, 1.0, 0.0))
            x_ax = up.cross(tan).normalized()
            y_ax = tan.cross(x_ax).normalized()
            ring = []
            for j in range(segs):
                a = j * 2.0 * math.pi / segs
                ring.append(self.bm.verts.new(p + (x_ax * math.cos(a) + y_ax * math.sin(a)) * radius))
            rings.append(ring)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(segs):
                jn = (j + 1) % segs
                self.bm.faces.new((r0[j], r0[jn], r1[jn], r1[j])).smooth = smooth
        if cap:
            self.bm.faces.new(list(reversed(rings[0]))).smooth = False
            self.bm.faces.new(rings[-1]).smooth = False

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

    def arc_ring(self, center, r_in, r_out, z_bot, z_top, a0, a1, segs=12):
        cx, cy = center[0], center[1]
        pts_bi, pts_bo, pts_ti, pts_to = [], [], [], []
        for i in range(segs + 1):
            a = a0 + (a1 - a0) * (i / segs)
            ca, sa = math.cos(a), math.sin(a)
            pts_bi.append(self.bm.verts.new((cx + ca * r_in, cy + sa * r_in, z_bot)))
            pts_bo.append(self.bm.verts.new((cx + ca * r_out, cy + sa * r_out, z_bot)))
            pts_ti.append(self.bm.verts.new((cx + ca * r_in, cy + sa * r_in, z_top)))
            pts_to.append(self.bm.verts.new((cx + ca * r_out, cy + sa * r_out, z_top)))
        for i in range(segs):
            self.bm.faces.new((pts_ti[i], pts_to[i], pts_to[i + 1], pts_ti[i + 1])).smooth = False
            self.bm.faces.new((pts_bo[i], pts_bi[i], pts_bi[i + 1], pts_bo[i + 1])).smooth = False
            self.bm.faces.new((pts_bo[i], pts_bo[i + 1], pts_to[i + 1], pts_to[i])).smooth = True
            self.bm.faces.new((pts_bi[i + 1], pts_bi[i], pts_ti[i], pts_ti[i + 1])).smooth = True
        self.bm.faces.new((pts_bi[0], pts_bo[0], pts_to[0], pts_ti[0])).smooth = False
        self.bm.faces.new((pts_bo[-1], pts_bi[-1], pts_ti[-1], pts_to[-1])).smooth = False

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


def make_root(name, parent=None, loc=(0.0, 0.0, 0.0)):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    if parent is not None:
        e.parent = parent
    scene.collection.objects.link(e)
    return e


def collect_meshes(root):
    out = []
    for c in root.children:
        if c.type == 'MESH':
            out.append(c)
        out.extend(collect_meshes(c))
    return out


def collect_objects(root):
    out = [root]
    for c in root.children:
        out.extend(collect_objects(c))
    return out


def node_bounds(root):
    bpy.context.view_layer.update()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    total_tris = 0
    for o in collect_meshes(root):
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


def add_hazard_stripes(haz_y, haz_b, x0, x1, y_face, z_mid, stripe_w=0.14, h=0.22, depth=0.025, tilt=0.45):
    """Add crisp diagonal hazard stripes along an X-spanning plate facing -Y."""
    cx = x0 + stripe_w * 0.5
    idx = 0
    while cx < x1 - stripe_w * 0.15:
        b = haz_y if idx % 2 == 0 else haz_b
        b.box((cx, y_face, z_mid), (stripe_w * 0.88, depth, h), rot_euler=(0.0, tilt, 0.0))
        cx += stripe_w
        idx += 1


# ---------------------------------------------------------------- 1. BossBeacon
def build_boss_beacon():
    """Sculpted industrial railway hazard siren strobe housing (origin at collar bottom z=0)."""
    root = make_root("BossBeacon")
    steel = Builder(M_STEEL)
    steel_d = Builder(M_STEEL_DARK)
    chrome = Builder(M_CHROME)
    haz_y = Builder(M_HAZARD_Y)
    haz_b = Builder(M_HAZARD_B)
    red = Builder(M_BOSS_RED)
    amber = Builder(M_BOSS_AMBER)

    # Heavy octagonal mounting flange plate seated cleanly on z=0
    steel_d.cyl((0.0, 0.0, 0.024), 0.29, 0.28, 0.048, segs=8, smooth=False)
    steel.cyl((0.0, 0.0, 0.056), 0.265, 0.25, 0.028, segs=12)
    # 6 hex mounting bolts on flange collar
    for i in range(6):
        a = i * math.pi / 3.0 + math.pi / 6.0
        bx, by = math.cos(a) * 0.232, math.sin(a) * 0.232
        chrome.cyl((bx, by, 0.068), 0.020, 0.020, 0.032, segs=6, smooth=False)

    # Tapered ribbed dark-steel motor housing skirt
    steel_d.cyl((0.0, 0.0, 0.122), 0.225, 0.205, 0.11, segs=12)
    # 8 vertical cooling fins around lower motor skirt (cleanly below waist ring!)
    for i in range(8):
        a = i * math.pi / 4.0
        steel.box(
            (math.cos(a) * 0.212, math.sin(a) * 0.212, 0.118),
            (0.026, 0.036, 0.088),
            rot_euler=(0.0, 0.0, a),
        )

    # Hazard waist band ring sitting cleanly above fins (z=0.180..0.222, zero clipping!)
    for i in range(12):
        a0 = i * (2.0 * math.pi / 12.0)
        a1 = a0 + (2.0 * math.pi / 12.0) - 0.035
        (haz_y if i % 2 == 0 else haz_b).arc_ring((0.0, 0.0), 0.190, 0.218, 0.180, 0.222, a0, a1, segs=2)

    # Heavy upper lens seat collar
    steel.cyl((0.0, 0.0, 0.238), 0.222, 0.210, 0.032, segs=12)

    # Glowing cylindrical lens core + dome top (slightly stepped Fresnel ring bands!)
    red.cyl((0.0, 0.0, 0.345), 0.148, 0.140, 0.19, segs=14)
    red.dome((0.0, 0.0, 0.435), 0.140, 0.115, u=14, v=5)
    # Ribbed amber reflector rings for crisp industrial strobe read
    amber.arc_ring((0.0, 0.0), 0.134, 0.158, 0.315, 0.348, 0.0, math.pi * 2.0, segs=14)
    amber.arc_ring((0.0, 0.0), 0.130, 0.154, 0.395, 0.422, 0.0, math.pi * 2.0, segs=14)
    # Bright amber inner strobe crown cap on top of red dome
    amber.cyl((0.0, 0.0, 0.548), 0.068, 0.052, 0.024, segs=10)

    # Protective 6-ribbed dark-steel cage around the dome
    for i in range(6):
        a = i * math.pi / 3.0
        ca, sa = math.cos(a), math.sin(a)
        pts = [
            (ca * 0.196, sa * 0.196, 0.238),
            (ca * 0.202, sa * 0.202, 0.365),
            (ca * 0.184, sa * 0.184, 0.475),
            (ca * 0.124, sa * 0.124, 0.556),
        ]
        steel_d.tube_path(pts, 0.015, segs=5)

    # Mid horizontal protective cage hoop
    steel.arc_ring((0.0, 0.0), 0.186, 0.208, 0.372, 0.394, 0.0, math.pi * 2.0, segs=14)

    # Sleek tapered visor hood integrated tightly against upper cage ribs
    steel_d.arc_ring((0.0, 0.0), 0.168, 0.228, 0.472, 0.506, -math.pi * 0.82, -math.pi * 0.18, segs=10)
    steel.arc_ring((0.0, 0.0), 0.160, 0.214, 0.506, 0.522, -math.pi * 0.78, -math.pi * 0.22, segs=8)
    # Crown ring cap + center lifting bolt
    steel_d.cyl((0.0, 0.0, 0.575), 0.132, 0.095, 0.044, segs=10)
    chrome.cyl((0.0, 0.0, 0.606), 0.036, 0.036, 0.030, segs=6, smooth=False)

    # Cable conduit stub on rear (+Y side) for grounded industrial detail
    steel.cyl((0.0, 0.23, 0.115), 0.038, 0.034, 0.09, segs=8, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    parts = [
        steel.finalize("BossBeacon_Steel", root),
        steel_d.finalize("BossBeacon_SteelDark", root),
        chrome.finalize("BossBeacon_Chrome", root),
        haz_y.finalize("BossBeacon_HazardY", root),
        haz_b.finalize("BossBeacon_HazardB", root),
        red.finalize("BossBeacon_LensRed", root),
        amber.finalize("BossBeacon_LensAmber", root),
    ]
    return root, [p for p in parts if p is not None]


# ---------------------------------------------------------------- 2. BossLockBar
def build_padlock_unit(parent, name, x_off):
    """Sculpted removable heavy steel padlock module mounted at x_off on the blockade beam."""
    unit = make_root(name, parent=parent, loc=(x_off, -0.175, -0.02))
    steel_d = Builder(M_STEEL_DARK)
    chrome = Builder(M_CHROME)
    gold = Builder(M_LOCK_GOLD)
    haz_b = Builder(M_HAZARD_B)
    amber = Builder(M_BOSS_AMBER)

    # Beam eye-lug loop anchoring shackle
    steel_d.box((0.0, 0.055, 0.135), (0.14, 0.09, 0.08), bevel=0.01)
    # Curved thick chrome U-shackle dropping into armored lock body
    shackle_pts = []
    for k in range(9):
        t = k / 8.0
        a = math.pi * t
        shackle_pts.append((math.cos(a) * 0.095, -0.025, 0.095 + math.sin(a) * 0.115))
    shackle_pts.insert(0, (0.095, -0.025, 0.01))
    shackle_pts.append((-0.095, -0.025, 0.01))
    chrome.tube_path(shackle_pts, 0.024, segs=6)

    # Armored padlock casing (beveled dark steel shell + crisp gold front armor plate)
    steel_d.box((0.0, -0.025, -0.095), (0.31, 0.14, 0.30), bevel=0.018, seg=1)
    gold.box((0.0, -0.092, -0.095), (0.255, 0.032, 0.235))
    # Corner rivets on front gold armor plate
    for sx in (-1, 1):
        for sz in (-1, 1):
            chrome.cyl((sx * 0.096, -0.110, -0.095 + sz * 0.085), 0.014, 0.014, 0.018, segs=6, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=False)
    # Recessed dark keyhole slot + top lock-status LED bar
    haz_b.cyl((0.0, -0.110, -0.072), 0.028, 0.028, 0.018, segs=8, rot_euler=(math.pi * 0.5, 0.0, 0.0))
    haz_b.box((0.0, -0.110, -0.118), (0.020, 0.018, 0.072))
    amber.box((0.0, -0.110, 0.012), (0.135, 0.016, 0.026))
    # Protective bottom rubber/steel bumper guard
    steel_d.box((0.0, -0.025, -0.252), (0.33, 0.155, 0.042), bevel=0.008)

    parts = [
        steel_d.finalize(f"{name}_SteelDark", unit),
        chrome.finalize(f"{name}_Chrome", unit),
        gold.finalize(f"{name}_Gold", unit),
        haz_b.finalize(f"{name}_Keyhole", unit),
        amber.finalize(f"{name}_Led", unit),
    ]
    return unit, [p for p in parts if p is not None]


def build_boss_lock_bar():
    """Armored railway blockade beam across rear of Boss 2 wagon (origin at bulkhead center)."""
    root = make_root("BossLockBar")
    steel = Builder(M_STEEL)
    steel_d = Builder(M_STEEL_DARK)
    chrome = Builder(M_CHROME)
    haz_y = Builder(M_HAZARD_Y)
    haz_b = Builder(M_HAZARD_B)
    red = Builder(M_BOSS_RED)
    amber = Builder(M_BOSS_AMBER)

    # Heavy horizontal boxed steel girder (2.68 m wide, protruding y=+0.02..-0.20 toward camera)
    steel_d.box((0.0, -0.09, 0.0), (2.68, 0.18, 0.34), bevel=0.018)
    # Upper and lower protruding steel I-beam flange lips
    steel.box((0.0, -0.115, 0.182), (2.74, 0.24, 0.056), bevel=0.010)
    steel.box((0.0, -0.115, -0.182), (2.74, 0.24, 0.056), bevel=0.010)

    # Recessed diagonal yellow/black hazard plates inlaid strictly inside the I-beam web!
    add_hazard_stripes(haz_y, haz_b, -1.18, -0.96, -0.185, 0.0, stripe_w=0.072, h=0.22, depth=0.018, tilt=0.36)
    add_hazard_stripes(haz_y, haz_b, 0.96, 1.18, -0.185, 0.0, stripe_w=0.072, h=0.22, depth=0.018, tilt=0.36)
    # Thin caution edge bar running along the top lip
    add_hazard_stripes(haz_y, haz_b, -1.10, 1.10, -0.236, 0.182, stripe_w=0.14, h=0.042, depth=0.016, tilt=0.0)

    # Center armored latch backing frame behind the 4 padlocks
    steel.box((0.0, -0.105, -0.01), (2.00, 0.15, 0.44), bevel=0.016)
    steel_d.box((0.0, -0.145, -0.01), (1.88, 0.08, 0.36), bevel=0.012)

    # Heavy left & right bolted bulkhead clamp brackets reaching back (+Y) to seat into wagon face
    for sx in (-1, 1):
        cx = sx * 1.24
        steel.box((cx, -0.02, 0.0), (0.28, 0.34, 0.56), bevel=0.018)
        steel_d.box((cx, 0.08, 0.0), (0.34, 0.12, 0.64), bevel=0.014)
        # Diagonal reinforcement gussets tying clamp into horizontal girder
        steel_d.strut((cx - sx * 0.12, -0.13, 0.25), (cx - sx * 0.44, -0.13, 0.19), 0.052, 0.085)
        steel_d.strut((cx - sx * 0.12, -0.13, -0.25), (cx - sx * 0.44, -0.13, -0.19), 0.052, 0.085)
        # 4 hex anchor bolts on clamp front face
        for bx in (-0.08, 0.08):
            for bz in (-0.21, 0.21):
                chrome.cyl((cx + bx, -0.196, bz), 0.020, 0.020, 0.028, segs=6, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=False)

        # Twin caged glowing warning beacons atop outer clamp brackets (left red, right amber)
        bx_pos = cx
        steel_d.cyl((bx_pos, -0.09, 0.305), 0.125, 0.115, 0.06, segs=10)
        steel.cyl((bx_pos, -0.09, 0.342), 0.132, 0.132, 0.024, segs=10)
        lens = red if sx < 0 else amber
        lens.cyl((bx_pos, -0.09, 0.41), 0.086, 0.082, 0.12, segs=10)
        lens.dome((bx_pos, -0.09, 0.468), 0.082, 0.072, u=10, v=4)
        for a_i in range(4):
            ang = a_i * (math.pi * 0.5) + math.pi * 0.25
            rx = bx_pos + math.cos(ang) * 0.112
            ry = -0.09 + math.sin(ang) * 0.112
            steel_d.strut(
                (rx, ry, 0.35),
                (bx_pos + math.cos(ang) * 0.098, -0.09 + math.sin(ang) * 0.098, 0.54),
                0.014,
                round_segs=5,
            )
        steel_d.cyl((bx_pos, -0.09, 0.555), 0.105, 0.07, 0.032, segs=8)

    # Central glowing warning light strip on upper brow rail
    red.box((-0.42, -0.228, 0.215), (0.62, 0.028, 0.028))
    amber.box((0.42, -0.228, 0.215), (0.62, 0.028, 0.028))

    parts = [
        steel.finalize("BossLockBar_Steel", root),
        steel_d.finalize("BossLockBar_SteelDark", root),
        chrome.finalize("BossLockBar_Chrome", root),
        haz_y.finalize("BossLockBar_HazardY", root),
        haz_b.finalize("BossLockBar_HazardB", root),
        red.finalize("BossLockBar_BeaconRed", root),
        amber.finalize("BossLockBar_BeaconAmber", root),
    ]

    # 4 individual sculpted padlock modules sharing mesh datablocks (tiny GLB, toggled by syncLocks()!)
    lock_xs = [-0.75, -0.25, 0.25, 0.75]
    _, tpl_parts = build_padlock_unit(root, "BossLockUnit_0", lock_xs[0])
    parts.extend(tpl_parts)
    for i, lx in enumerate(lock_xs[1:], start=1):
        unit = make_root(f"BossLockUnit_{i}", parent=root, loc=(lx, -0.175, -0.02))
        for src in tpl_parts:
            dup = bpy.data.objects.new(src.name.replace("BossLockUnit_0", f"BossLockUnit_{i}"), src.data)
            dup.parent = unit
            scene.collection.objects.link(dup)
            parts.append(dup)

    return root, [p for p in parts if p is not None]


# ---------------------------------------------------------------- 3. BossGate
def build_boss_gate():
    """Industrial single-lane checkpoint gantry (~2.98 m wide x ~4.18 m tall).
    Sign recess clear opening (facing player = Blender -Y = glTF +Z):
      x: -1.32 .. +1.32 (2.64 m wide, fits 2.60 m sign)
      z:  2.91 ..  3.79 (0.88 m tall, fits 0.85 m sign, center z=3.35 m)
      backplate front face at Blender y = -0.05 (glTF z = +0.05)
      bezel outer lip extends to Blender y = -0.155 (glTF z = +0.155)
      boss.js mounts sign mesh at glTF (0, 3.35, 0.105) -> zero z-fighting!
    """
    root = make_root("BossGate")
    conc = Builder(M_CONCRETE)
    steel = Builder(M_STEEL)
    steel_d = Builder(M_STEEL_DARK)
    bezel = Builder(M_BEZEL)
    chrome = Builder(M_CHROME)
    accent = Builder(M_BOSS_GATE_ACCENT)

    for sx in (-1, 1):
        cx = sx * 1.29
        # Stepped concrete anchor pads sitting flush on ballast (outer edge +-1.49 -> 2.98 m wide)
        conc.box((cx, 0.0, 0.08), (0.40, 0.56, 0.20), bevel=0.02)
        conc.box((cx, 0.0, 0.21), (0.34, 0.48, 0.08), bevel=0.015)
        # Base steel flange plate & 4 hex anchor bolts
        steel_d.box((cx, 0.0, 0.27), (0.30, 0.44, 0.04))
        for bx in (-0.10, 0.10):
            for by in (-0.16, 0.16):
                chrome.cyl((cx + bx, by, 0.305), 0.020, 0.020, 0.036, segs=6, smooth=False)

        # Twin vertical flanged lattice stanchion chords (z = 0.29 .. 2.86)
        for sy in (-1, 1):
            cy = sy * 0.14
            steel.box((cx, cy, 1.575), (0.095, 0.095, 2.57))
            steel_d.box((cx + sx * 0.055, cy, 1.575), (0.032, 0.115, 2.57))

        # Horizontal tie rungs & diagonal Warren lattice bracing
        z_levels = [0.40, 0.90, 1.40, 1.90, 2.40, 2.82]
        for i, zl in enumerate(z_levels):
            steel_d.box((cx, 0.0, zl), (0.11, 0.34, 0.055))
            if i < len(z_levels) - 1:
                zn = z_levels[i + 1]
                y0, y1 = (-0.13, 0.13) if i % 2 == 0 else (0.13, -0.13)
                steel_d.strut((cx, y0, zl), (cx, y1, zn), 0.036, 0.036)
                steel.strut((cx, -y0, zl), (cx, -y1, zn), 0.026, 0.026)

        # Heavy shoulder haunch brace gusset angling into bottom of sign gantry
        steel_d.box((cx, 0.0, 2.85), (0.28, 0.38, 0.10))
        steel.strut((cx - sx * 0.04, 0.0, 2.26), (cx - sx * 0.42, 0.0, 2.86), 0.066, 0.21)
        steel_d.strut((cx - sx * 0.04, -0.13, 2.31), (cx - sx * 0.35, -0.13, 2.84), 0.034, 0.034)
        steel_d.strut((cx - sx * 0.04, 0.13, 2.31), (cx - sx * 0.35, 0.13, 2.84), 0.034, 0.034)

        # Dedicated M_BossGateAccent strips facing approach camera & inner lane edge
        accent.box((cx, -0.198, 1.56), (0.044, 0.024, 2.44))
        accent.box((cx - sx * 0.072, -0.135, 1.56), (0.024, 0.032, 2.44))
        accent.box((cx, -0.285, 0.10), (0.28, 0.024, 0.055))

    # Recessed dark bezel box (clear opening 2.64 x 0.88 at z=2.91..3.79, center z=3.35)
    # Backplate front face at y=-0.05 (glTF z=+0.05)
    bezel.box((0.0, 0.02, 3.35), (2.78, 0.14, 0.96))
    # Rear stiffening vertical ribs on backplate (+Y side)
    for rx in (-1.10, -0.55, 0.0, 0.55, 1.10):
        steel_d.box((rx, 0.125, 3.35), (0.06, 0.07, 0.98))
    # 4 chamfered bezel lip bars protruding forward to y=-0.155 (glTF z=+0.155)
    bezel.box((0.0, -0.10, 3.835), (2.82, 0.11, 0.09), bevel=0.012)   # top
    bezel.box((0.0, -0.10, 2.865), (2.82, 0.11, 0.09), bevel=0.012)   # bottom
    bezel.box((-1.365, -0.10, 3.35), (0.09, 0.11, 0.90), bevel=0.012) # left
    bezel.box((1.365, -0.10, 3.35), (0.09, 0.11, 0.90), bevel=0.012)  # right
    # Overhead steel gantry brow hood & chin beam
    steel.box((0.0, -0.02, 3.915), (2.94, 0.34, 0.075), bevel=0.014)
    steel_d.box((0.0, 0.01, 2.795), (2.82, 0.28, 0.065), bevel=0.010)
    # Corner bolted gusset clamps on bezel corners
    for sx in (-1, 1):
        for sz in (2.87, 3.83):
            steel.box((sx * 1.36, -0.16, sz), (0.14, 0.036, 0.14), bevel=0.008)

    # Dedicated glowing brow & chin bars framing the sign
    accent.box((0.0, -0.162, 3.882), (2.64, 0.028, 0.036))
    accent.box((0.0, -0.162, 2.818), (2.64, 0.028, 0.036))

    # Twin caged checkpoint beacons atop gantry hood (tinted per lane via M_BossGateAccent!)
    for sx in (-1, 1):
        bx = sx * 1.16
        steel_d.cyl((bx, -0.02, 3.98), 0.13, 0.115, 0.065, segs=10)
        steel.cyl((bx, -0.02, 4.02), 0.136, 0.136, 0.024, segs=10)
        accent.cyl((bx, -0.02, 4.085), 0.086, 0.080, 0.11, segs=10)
        accent.dome((bx, -0.02, 4.138), 0.080, 0.072, u=10, v=4)
        for a_i in range(4):
            ang = a_i * (math.pi * 0.5) + math.pi * 0.25
            rx = bx + math.cos(ang) * 0.112
            ry = -0.02 + math.sin(ang) * 0.112
            steel_d.strut(
                (rx, ry, 4.03),
                (bx + math.cos(ang) * 0.098, -0.02 + math.sin(ang) * 0.098, 4.205),
                0.014,
                round_segs=5,
            )
        steel_d.cyl((bx, -0.02, 4.215), 0.106, 0.068, 0.032, segs=8)

    parts = [
        conc.finalize("BossGate_Concrete", root),
        steel.finalize("BossGate_Steel", root),
        steel_d.finalize("BossGate_SteelDark", root),
        bezel.finalize("BossGate_Bezel", root),
        chrome.finalize("BossGate_Chrome", root),
        accent.finalize("BossGate_Accent", root),
    ]
    return root, [p for p in parts if p is not None]


# ---------------------------------------------------------------- 4. BossWinterGarland
def build_winter_garland():
    """Holiday catenary bulb cable with metal sockets & colored glass globes (mounted if WINTER)."""
    root = make_root("BossWinterGarland")
    wire = Builder(M_STEEL_DARK)
    chrome = Builder(M_CHROME)
    bulbs = [Builder(M_WINTER_R), Builder(M_WINTER_G), Builder(M_WINTER_E), Builder(M_WINTER_C)]

    pts = []
    segs = 14
    for i in range(segs + 1):
        t = i / segs
        x = -1.36 + 2.72 * t
        z = 0.06 - math.sin(t * math.pi) * 0.28
        pts.append((x, 0.0, z))
    wire.tube_path(pts, 0.016, segs=5)

    # End clamp anchors
    for sx in (-1, 1):
        wire.box((sx * 1.38, 0.02, 0.06), (0.08, 0.09, 0.08), bevel=0.008)

    for i in range(9):
        t = (i + 0.5) / 9.0
        x = -1.32 + 2.64 * t
        z = 0.06 - math.sin(t * math.pi) * 0.28
        chrome.cyl((x, 0.0, z - 0.036), 0.026, 0.022, 0.044, segs=6)
        bulbs[i % 4].sphere((x, 0.0, z - 0.105), 0.058, u=8, v=5, scale=(0.92, 0.92, 1.18))

    parts = [
        wire.finalize("BossWinterGarland_Wire", root),
        chrome.finalize("BossWinterGarland_Sockets", root),
        bulbs[0].finalize("BossWinterGarland_Red", root),
        bulbs[1].finalize("BossWinterGarland_Gold", root),
        bulbs[2].finalize("BossWinterGarland_Green", root),
        bulbs[3].finalize("BossWinterGarland_Cyan", root),
    ]
    return root, [p for p in parts if p is not None]


beacon_root, beacon_parts = build_boss_beacon()
lock_root, lock_parts = build_boss_lock_bar()
gate_root, gate_parts = build_boss_gate()
garland_root, garland_parts = build_winter_garland()

all_roots = [beacon_root, lock_root, gate_root, garland_root]
all_objs = []
for r in all_roots:
    all_objs.extend(collect_objects(r))

total_tris = 0
for r in all_roots:
    mn, mx, tris = node_bounds(r)
    total_tris += tris
    print(f"[boss_assets] {r.name}: tris={tris} bounds min={tuple(round(x, 3) for x in mn)} max={tuple(round(x, 3) for x in mx)}")
print(f"[boss_assets] TOTAL tris={total_tris}")

# ---------------------------------------------------------------- export GLB
bpy.ops.object.select_all(action='DESELECT')
for o in all_objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = beacon_root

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
print(f"[boss_assets] exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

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
        print(f"[boss_assets] quantized {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")
    else:
        print(f"[boss_assets] quantize skipped: {res.stderr.strip()}")

# ---------------------------------------------------------------- studio render verification (3 views)
if os.environ.get("SKIP_RENDER") == "1":
    print("[boss_assets] SKIP_RENDER=1, skipping Cycles renders.")
    raise SystemExit(0)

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
bg.inputs[1].default_value = 0.90

ground_me = bpy.data.meshes.new("StudioFloor")
gm = bmesh.new()
bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=18.0)
gm.to_mesh(ground_me)
gm.free()
ground_obj = bpy.data.objects.new("StudioFloor", ground_me)
ground_obj.location = (0.0, 0.0, -0.015)
ground_obj.data.materials.append(make_mat("M_Floor", (0.045, 0.060, 0.095), metallic=0.10, roughness=0.72))
scene.collection.objects.link(ground_obj)


def add_area_light(name, loc, target, energy, color, size=4.0):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy
    ld.color = color
    ld.size = size
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = Vector(loc)
    lo.rotation_euler = (Vector(target) - lo.location).to_track_quat('-Z', 'Y').to_euler()
    return lo


key_l = add_area_light("Key", (5.5, -6.5, 5.8), (0.0, 0.0, 0.8), 1400.0, (1.0, 0.94, 0.86), size=4.5)
fill_l = add_area_light("Fill", (-6.0, -2.5, 4.0), (0.0, 0.0, 0.8), 750.0, (0.55, 0.80, 1.0), size=6.0)
rim_l = add_area_light("Rim", (0.0, 6.5, 5.0), (0.0, 0.0, 1.0), 1100.0, (0.20, 0.95, 0.90), size=5.5)

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam


def set_only(target_roots):
    keep = set()
    for tr in target_roots:
        for o in collect_objects(tr):
            keep.add(o)
    for o in all_objs:
        o.hide_render = o not in keep


def render_view(fname, target_roots, loc, tgt, lens=38, energy_scale=1.0, floor_z=-0.015):
    set_only(target_roots)
    ground_obj.location = (0.0, 0.0, floor_z)
    key_l.data.energy = 1400.0 * energy_scale
    fill_l.data.energy = 750.0 * energy_scale
    rim_l.data.energy = 1100.0 * energy_scale
    cam_data.lens = lens
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT_REV, fname)
    bpy.ops.render.render(write_still=True)
    print(f"[boss_assets] rendered {scene.render.filepath}")


# 1. BossBeacon close-up 3/4 view
render_view("boss_beacon_angle.png", [beacon_root], (0.85, -1.25, 0.72), (0.0, 0.0, 0.28), lens=44, energy_scale=0.18, floor_z=-0.005)

# 2. BossLockBar close-up 3/4 view (raise above floor to display padlocks cleanly!)
render_view("boss_lock_angle.png", [lock_root], (1.85, -3.55, 0.65), (0.0, -0.10, 0.04), lens=38, energy_scale=0.45, floor_z=-0.65)

# 3. BossGate 3/4 view with temporary preview sign plate (NOT exported!)
mock_sign_b = Builder(make_mat("M_MockSign", (0.14, 0.025, 0.022), 0.04, 0.4, (0.85, 0.16, 0.12), 0.45))
mock_sign_b.box((0.0, -0.105, 3.35), (2.60, 0.012, 0.85))
mock_sign = mock_sign_b.finalize("MockSignPreview", gate_root)
render_view("boss_gate_angle.png", [gate_root], (3.9, -6.9, 3.0), (0.0, 0.0, 2.0), lens=32, energy_scale=1.10, floor_z=-0.015)
mock_sign.hide_render = True
