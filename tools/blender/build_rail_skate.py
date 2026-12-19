"""Build the Ukrainian railway skateboard ("Рейковий скейт") GLB + 3 studio verification renders.

Coordinate conventions:
  Blender Z-up -> glTF Y-up (export_yup=True):
    Blender +X -> glTF +X (right)
    Blender +Y -> glTF -Z (forward / nose, running direction)
    Blender -Y -> glTF +Z (rear / tail, camera side)
    Blender +Z -> glTF +Y (up)

Single Source of Truth:
  DECK_TOP_Y = 0.17 m (flat central deck top surface in glTF Y / Blender Z)
  Wheel bottoms sit flush at y = 0.000 m.

Usage:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" -b --python tools/blender/build_rail_skate.py
"""
import os
import math
import shutil
import subprocess
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "rail_skate.glb")
OUT_REV = os.path.join(ROOT, "docs", "review", "p2-skate")
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(OUT_REV, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- dimensions (Single Source of Truth)
DECK_TOP_Z = 0.170       # Exact height of central grip tape surface (glTF DECK_TOP_Y)
DECK_THICK = 0.024       # Layered plywood/carbon core thickness
HALF_LEN = 0.790         # Total length = 1.58 m
HALF_WID = 0.340         # Total width  = 0.68 m (wide cruiser so 190 kg & 90 kg shoes sit inside edges)
FLAT_Y = 0.420           # Flat wheelbase from -0.420 to +0.420
KICK_RISE = 0.098        # Upturned nose & tail kicktail height at tips
CONCAVE_RISE = 0.018     # Subtle side-edge concave rise
WHEEL_Y = 0.395          # Truck/axle longitudinal offset from center
WHEEL_X = 0.288          # Wheel center lateral offset
WHEEL_R = 0.056          # Wheel outer radius -> rests flush at z = 0.000
WHEEL_W = 0.070          # Wide cruiser/rail urethane wheel width
DECK_BOT_Z = DECK_TOP_Z - DECK_THICK  # 0.146 m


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


M_GRIP = make_mat("M_SkateGrip", (0.045, 0.052, 0.068), metallic=0.02, roughness=0.92)
M_PLY = make_mat("M_SkatePly", (0.48, 0.34, 0.16), metallic=0.06, roughness=0.55)
M_DECK = make_mat("M_SkateDeck", (0.045, 0.095, 0.235), metallic=0.72, roughness=0.26)
M_METAL = make_mat("M_SkateMetal", (0.64, 0.69, 0.76), metallic=0.92, roughness=0.24)
M_GUNMETAL = make_mat("M_SkateGunmetal", (0.12, 0.14, 0.18), metallic=0.86, roughness=0.34)
M_WHEEL = make_mat("M_SkateWheel", (0.80, 0.87, 0.94), metallic=0.04, roughness=0.28)
M_STRIPE = make_mat(
    "M_SkateStripe",
    (1.0, 0.82, 0.20),
    metallic=0.18,
    roughness=0.32,
    emission=(1.0, 0.78, 0.12),
    emission_strength=0.45,
)
M_NEON = make_mat(
    "M_SkateNeon",
    (0.0, 0.96, 0.83),
    metallic=0.0,
    roughness=0.12,
    emission=(0.0, 0.96, 0.83),
    emission_strength=4.2,
)


# ---------------------------------------------------------------- deck surface math
def deck_half_width(y):
    """Classic popsicle skateboard outline with smooth rounded nose/tail and subtle waist."""
    ay = abs(y)
    straight_end = HALF_LEN - HALF_WID  # 0.510
    if ay >= HALF_LEN:
        return 0.0
    if ay > straight_end:
        t = (ay - straight_end) / HALF_WID
        return HALF_WID * math.sqrt(max(0.0, 1.0 - t * t))
    waist = 0.008 * math.cos((ay / straight_end) * math.pi * 0.5)
    return HALF_WID - waist


def kick_z(y):
    """Smooth quadratic kicktail lift outside the flat wheelbase."""
    ay = abs(y)
    if ay <= FLAT_Y:
        return 0.0
    t = min(1.0, (ay - FLAT_Y) / (HALF_LEN - FLAT_Y))
    return KICK_RISE * (t * t * (0.82 + 0.18 * t))


def concave_z(x, y):
    """Gentle concave rising toward the rails, fading smoothly on the nose/tail curve."""
    straight_end = HALF_LEN - HALF_WID
    hw = max(0.05, deck_half_width(y))
    nx = min(1.0, abs(x) / hw)
    # Fade concave cleanly across the rounded nose/tail so tips stay perfectly smooth with no dip
    if abs(y) > straight_end:
        tf = min(1.0, (abs(y) - straight_end) / HALF_WID)
        tip_fade = (1.0 - tf) ** 1.8
    else:
        tip_fade = 1.0
    return CONCAVE_RISE * (nx ** 2.2) * tip_fade


def deck_top_at(x, y):
    return DECK_TOP_Z + kick_z(y) + concave_z(x, y)


def kick_slope_angle(y):
    """Approximate pitch angle (rad) of kicktail at longitudinal coordinate y."""
    dy = 0.01
    dz = kick_z(y + dy) - kick_z(y - dy)
    return math.atan2(dz, 2.0 * dy)


# ---------------------------------------------------------------- mesh builder helpers
class Builder:
    def __init__(self, mat):
        self.mat = mat
        self.bm = bmesh.new()

    def _add_bm(self, sub, mat4, bevel=0.0, seg=1, smooth=True):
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

    def cyl(self, center, r1, r2, depth, segs=20, rot_euler=(0.0, 0.0, 0.0), smooth=True, cap=True):
        sub = bmesh.new()
        bmesh.ops.create_cone(sub, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
        r = Matrix.Rotation(rot_euler[2], 4, 'Z') @ Matrix.Rotation(rot_euler[1], 4, 'Y') @ Matrix.Rotation(rot_euler[0], 4, 'X')
        t = Matrix.Translation(Vector(center))
        self._add_bm(sub, t @ r, bevel=0.0, smooth=smooth)

    def strut(self, p0, p1, r1, r2=None, segs=12, smooth=True):
        if r2 is None:
            r2 = r1
        a, b = Vector(p0), Vector(p1)
        vec = b - a
        ln = vec.length
        if ln < 1e-4:
            return
        mid = (a + b) * 0.5
        z_ax = vec.normalized()
        up = Vector((0.0, 0.0, 1.0)) if abs(z_ax.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        x_ax = up.cross(z_ax).normalized()
        y_ax = z_ax.cross(x_ax).normalized()
        rot = Matrix((
            (x_ax.x, y_ax.x, z_ax.x, 0.0),
            (x_ax.y, y_ax.y, z_ax.y, 0.0),
            (x_ax.z, y_ax.z, z_ax.z, 0.0),
            (0.0, 0.0, 0.0, 1.0),
        ))
        sub = bmesh.new()
        bmesh.ops.create_cone(sub, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=ln)
        self._add_bm(sub, Matrix.Translation(mid) @ rot, smooth=smooth)

    def deck_strip(self, ys, xs_fracs, z_offset_bot, z_offset_top, side_only=False):
        """Build a solid curved shell conforming to the popsicle deck outline, concave, and kicktails."""
        ny = len(ys)
        nx = len(xs_fracs)
        top_grid = []
        bot_grid = []
        for y in ys:
            hw = deck_half_width(y)
            t_row, b_row = [], []
            for fx in xs_fracs:
                x = fx * hw
                zt = deck_top_at(x, y)
                t_row.append(self.bm.verts.new((x, y, zt + z_offset_top)))
                b_row.append(self.bm.verts.new((x, y, zt + z_offset_bot)))
            top_grid.append(t_row)
            bot_grid.append(b_row)
        if not side_only:
            for j in range(ny - 1):
                for i in range(nx - 1):
                    ft = self.bm.faces.new((top_grid[j][i], top_grid[j][i + 1], top_grid[j + 1][i + 1], top_grid[j + 1][i]))
                    ft.smooth = True
                    fb = self.bm.faces.new((bot_grid[j][i + 1], bot_grid[j][i], bot_grid[j + 1][i], bot_grid[j + 1][i + 1]))
                    fb.smooth = True
        # Stitch outer perimeter edges
        for j in range(ny - 1):
            # Left edge
            fl = self.bm.faces.new((bot_grid[j][0], top_grid[j][0], top_grid[j + 1][0], bot_grid[j + 1][0]))
            fl.smooth = True
            # Right edge
            fr = self.bm.faces.new((top_grid[j][nx - 1], bot_grid[j][nx - 1], bot_grid[j + 1][nx - 1], top_grid[j + 1][nx - 1]))
            fr.smooth = True
        for i in range(nx - 1):
            # Tail end (j=0)
            f0 = self.bm.faces.new((top_grid[0][i], bot_grid[0][i], bot_grid[0][i + 1], top_grid[0][i + 1]))
            f0.smooth = True
            # Nose end (j=ny-1)
            f1 = self.bm.faces.new((bot_grid[ny - 1][i], top_grid[ny - 1][i], top_grid[ny - 1][i + 1], bot_grid[ny - 1][i + 1]))
            f1.smooth = True

    def ribbon_on_deck(self, pts_xy, thickness=0.0028, z_lift=0.0005, bottom=False):
        """Extrude a thin strip / chevron polygon directly onto the curved deck surface."""
        top_vs = []
        bot_vs = []
        for x, y in pts_xy:
            z0 = deck_top_at(x, y) - (DECK_THICK if bottom else 0.0)
            if bottom:
                zt = z0 - z_lift
                zb = z0 - z_lift - thickness
            else:
                zb = z0 + z_lift
                zt = z0 + z_lift + thickness
            top_vs.append(self.bm.verts.new((x, y, zt)))
            bot_vs.append(self.bm.verts.new((x, y, zb)))
        n = len(pts_xy)
        # Convex/simple quad or fan strip handled as a single face when 4 verts
        if n == 4:
            ft = self.bm.faces.new(top_vs)
            fb = self.bm.faces.new(list(reversed(bot_vs)))
            ft.smooth = False
            fb.smooth = False
        else:
            ft = self.bm.faces.new(top_vs)
            fb = self.bm.faces.new(list(reversed(bot_vs)))
            ft.smooth = False
            fb.smooth = False
        for i in range(n):
            j = (i + 1) % n
            f = self.bm.faces.new((bot_vs[i], bot_vs[j], top_vs[j], top_vs[i]))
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


grip = Builder(M_GRIP)
ply = Builder(M_PLY)
deck = Builder(M_DECK)
metal = Builder(M_METAL)
gun = Builder(M_GUNMETAL)
wheel = Builder(M_WHEEL)
stripe = Builder(M_STRIPE)
neon = Builder(M_NEON)

# ---------------------------------------------------------------- 1. layered curved deck (grip + ply core + metallic underside)
# Smooth cosine spacing near tips for silky semicircular silhouette with zero apex faceting
ys = []
N_Y = 44
for i in range(N_Y + 1):
    u = -1.0 + 2.0 * i / N_Y
    y = math.sin(u * math.pi * 0.5) * (HALF_LEN - 0.002)
    ys.append(y)
xs_fracs = [-1.0, -0.90, -0.76, -0.58, -0.38, -0.18, 0.0, 0.18, 0.38, 0.58, 0.76, 0.90, 1.0]

# Top matte dark grip tape layer (0.000 .. -0.0045)
grip.deck_strip(ys, xs_fracs, -0.0045, 0.0)
# Warm laminated maple/carbon plywood core edge (-0.0045 .. -0.0195)
ply.deck_strip(ys, xs_fracs, -0.0195, -0.0045)
# Glossy midnight-blue metallic underside graphic shell (-0.0195 .. -DECK_THICK)
deck.deck_strip(ys, xs_fracs, -DECK_THICK, -0.0195)

# Glowing cyan slim perimeter rail inset slightly along the middle plywood bevel (clean Tron-railway edge)
def add_rail_strip(b, y0, y1, side, width=0.007, z_mid=-0.012, h=0.006, segs=12):
    for i in range(segs):
        ya = y0 + (y1 - y0) * (i / segs)
        yb = y0 + (y1 - y0) * ((i + 1) / segs)
        xa = side * (deck_half_width(ya) + 0.002)
        xb = side * (deck_half_width(yb) + 0.002)
        za = deck_top_at(xa, ya) + z_mid
        zb = deck_top_at(xb, yb) + z_mid
        dx, dy, dz = xb - xa, yb - ya, zb - za
        ln = math.sqrt(dx * dx + dy * dy + dz * dz)
        if ln < 1e-4:
            continue
        mid = ((xa + xb) * 0.5, (ya + yb) * 0.5, (za + zb) * 0.5)
        yaw = math.atan2(dy, dx) - math.pi * 0.5
        pitch = math.atan2(dz, math.sqrt(dx * dx + dy * dy))
        b.box(mid, (width, ln + 0.003, h), rot_euler=(pitch, 0.0, yaw))

for side in (-1, 1):
    add_rail_strip(neon, -0.52, 0.52, side, width=0.009, z_mid=-0.012, h=0.0065, segs=16)

# ---------------------------------------------------------------- 2. top grip tape railway stripe & chevrons (pointing toward nose +Y)
# Center dual-rail stripes along the flat wheelbase + kicktail
for i in range(22):
    ya = -0.66 + (1.32) * (i / 22)
    yb = -0.66 + (1.32) * ((i + 1) / 22)
    if abs(ya) < 0.055 and abs(yb) < 0.055:
        continue
    # Bold center yellow railway spine
    stripe.ribbon_on_deck([(-0.024, ya), (0.024, ya), (0.024, yb), (-0.024, yb)], thickness=0.0022, z_lift=0.0005)
    # Flanking slim cyan glowing rails
    for sx in (-1, 1):
        neon.ribbon_on_deck([(sx * 0.044, ya), (sx * 0.062, ya), (sx * 0.062, yb), (sx * 0.044, yb)], thickness=0.0024, z_lift=0.0006)

# Bold yellow nose/tail directional chevrons hugging the curved deck seamlessly (segmented strips)
def add_chevron(b, y_center, half_w=0.140, thick=0.036, depth=0.082, bottom=False, segs=4):
    for sx in (-1, 1):
        for s in range(segs):
            t0 = s / segs
            t1 = (s + 1) / segs
            x0 = sx * half_w * t0
            x1 = sx * half_w * t1
            y0_top = y_center + depth * (0.55 - t0)
            y1_top = y_center + depth * (0.55 - t1)
            pts = [
                (x0, y0_top),
                (x1, y1_top),
                (x1, y1_top - thick),
                (x0, y0_top - thick),
            ]
            if sx == -1:
                pts.reverse()
            b.ribbon_on_deck(pts, thickness=0.0024, z_lift=0.0008, bottom=bottom)

add_chevron(stripe, 0.56, half_w=0.128, thick=0.034, depth=0.072)
add_chevron(neon, 0.45, half_w=0.108, thick=0.024, depth=0.056)
add_chevron(stripe, -0.54, half_w=0.128, thick=0.034, depth=0.072)

# Center diamond rail emblem right between Kirill's feet
stripe.ribbon_on_deck([(0.0, 0.09), (0.075, 0.0), (0.0, -0.09), (-0.075, 0.0)], thickness=0.0024, z_lift=0.0007)
neon.ribbon_on_deck([(0.0, 0.052), (0.042, 0.0), (0.0, -0.052), (-0.042, 0.0)], thickness=0.0028, z_lift=0.0010)

# ---------------------------------------------------------------- 3. underside metallic graphic accents
for i in range(18):
    ya = -0.58 + 1.16 * (i / 18)
    yb = -0.58 + 1.16 * ((i + 1) / 18)
    for sx in (-1, 1):
        stripe.ribbon_on_deck([(sx * 0.09, ya), (sx * 0.132, ya), (sx * 0.132, yb), (sx * 0.09, yb)], thickness=0.0024, z_lift=0.0006, bottom=True)
    neon.ribbon_on_deck([(-0.020, ya), (0.020, ya), (0.020, yb), (-0.020, yb)], thickness=0.0026, z_lift=0.0007, bottom=True)

add_chevron(stripe, 0.16, half_w=0.168, thick=0.042, depth=0.088, bottom=True)
add_chevron(stripe, -0.10, half_w=0.168, thick=0.042, depth=0.088, bottom=True)

# ---------------------------------------------------------------- 4. sculpted metal trucks + hardware bolts + 4 wheels
for sy in (-1, 1):
    ty = sy * WHEEL_Y
    # Baseplate flush against bottom of flat deck section
    gun.box((0.0, ty, DECK_BOT_Z - 0.008), (0.125, 0.145, 0.016), bevel=0.003, seg=1, smooth=False)
    # 4 mounting bolt heads visible on top grip tape & nuts under baseplate
    for bx in (-0.040, 0.040):
        for by in (-0.046, 0.046):
            metal.cyl((bx, ty + by, DECK_TOP_Z + 0.0025), 0.0085, 0.007, 0.006, segs=6, smooth=False)
            metal.cyl((bx, ty + by, DECK_BOT_Z - 0.018), 0.009, 0.009, 0.008, segs=6, smooth=False)

    # Pivot cup housing angled inward toward board center
    pivot_y = ty + sy * 0.042
    gun.strut((0.0, pivot_y, DECK_BOT_Z - 0.010), (0.0, ty, WHEEL_R + 0.012), 0.024, 0.018, segs=10)
    # Kingpin bolt & urethane yellow bushings
    king_base = (0.0, ty - sy * 0.025, DECK_BOT_Z - 0.012)
    king_tip = (0.0, ty - sy * 0.002, WHEEL_R - 0.012)
    metal.strut(king_base, king_tip, 0.012, 0.012, segs=8)
    stripe.strut((0.0, ty - sy * 0.019, DECK_BOT_Z - 0.032), (0.0, ty - sy * 0.012, WHEEL_R + 0.022), 0.023, 0.021, segs=12)
    # Hex kingpin locknut
    metal.cyl((0.0, ty - sy * 0.002, WHEEL_R - 0.006), 0.018, 0.018, 0.014, segs=6, smooth=False)

    # Sculpted wide T-hanger casting wrapping axle
    metal.box((0.0, ty, WHEEL_R + 0.006), (0.37, 0.052, 0.034), bevel=0.008, seg=2, smooth=True)
    # Tapered hanger arms out toward wheel bearings
    for sx in (-1, 1):
        metal.strut((sx * 0.14, ty, WHEEL_R + 0.003), (sx * 0.258, ty, WHEEL_R), 0.026, 0.018, segs=12)
    # Continuous steel axle rod
    metal.cyl((0.0, ty, WHEEL_R), 0.011, 0.011, 0.665, segs=10, rot_euler=(0.0, math.pi * 0.5, 0.0))

    # 2 wide urethane wheels per truck (flush at z = 0.000!)
    for sx in (-1, 1):
        wx = sx * WHEEL_X
        # Build beveled urethane wheel profile via lathe/cone segments
        half_w = WHEEL_W * 0.5
        # Main flat riding tread cylinder
        wheel.cyl((wx, ty, WHEEL_R), WHEEL_R, WHEEL_R, WHEEL_W * 0.68, segs=24, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)
        # Rounded inner/outer shoulders
        wheel.cyl((wx + sx * WHEEL_W * 0.40, ty, WHEEL_R), WHEEL_R * 0.84 if sx < 0 else WHEEL_R, WHEEL_R if sx < 0 else WHEEL_R * 0.84, WHEEL_W * 0.16, segs=24, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)
        wheel.cyl((wx - sx * WHEEL_W * 0.40, ty, WHEEL_R), WHEEL_R if sx < 0 else WHEEL_R * 0.84, WHEEL_R * 0.84 if sx < 0 else WHEEL_R, WHEEL_W * 0.16, segs=24, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)
        # Glowing cyan rim accent ring on the outer wheel face
        outer_x = wx + sx * (half_w - 0.002)
        neon.cyl((outer_x, ty, WHEEL_R), WHEEL_R * 0.64, WHEEL_R * 0.64, 0.006, segs=20, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)
        # Recessed dark bearing core + shiny steel axle nut
        gun.cyl((outer_x + sx * 0.001, ty, WHEEL_R), WHEEL_R * 0.42, WHEEL_R * 0.42, 0.008, segs=16, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)
        metal.cyl((outer_x + sx * 0.007, ty, WHEEL_R), 0.015, 0.014, 0.012, segs=6, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=False)
        # Inner bearing cap
        inner_x = wx - sx * (half_w - 0.001)
        gun.cyl((inner_x, ty, WHEEL_R), WHEEL_R * 0.42, WHEEL_R * 0.42, 0.006, segs=12, rot_euler=(0.0, math.pi * 0.5, 0.0), smooth=True)

# ---------------------------------------------------------------- 5. compact twin rear rail-boost thruster nozzles (strictly under tail -Y)
for sx in (-1, 1):
    tx = sx * 0.125
    y_front = -0.495
    y_back = -0.675
    z_front = deck_top_at(tx, y_front) - DECK_THICK - 0.042
    z_back = deck_top_at(tx, y_back) - DECK_THICK - 0.040
    # Main cylindrical gunmetal turbine housing
    gun.strut((tx, y_front, z_front), (tx, y_back + 0.026, z_back), 0.032, 0.040, segs=16)
    # Gold collar band near exhaust lip
    stripe.strut((tx, y_back + 0.028, z_back), (tx, y_back + 0.012, z_back), 0.043, 0.044, segs=16)
    # Open hollow exhaust rim ring (no solid black cap blocking the plasma!)
    gun.cyl((tx, y_back + 0.004, z_back), 0.047, 0.042, 0.024, segs=16, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=True, cap=False)
    # Bright glowing cyan plasma exhaust disc clearly visible from behind & underneath
    neon.cyl((tx, y_back - 0.006, z_back), 0.037, 0.033, 0.010, segs=16, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=True, cap=True)
    # Inner hot core tip peeking slightly out
    neon.cyl((tx, y_back - 0.013, z_back), 0.020, 0.014, 0.010, segs=12, rot_euler=(math.pi * 0.5, 0.0, 0.0), smooth=True, cap=True)
    # Short vertical mount pillar strictly BELOW deck bottom (never pokes through grip tape!)
    pod_top_z = deck_top_at(tx, -0.535) - DECK_THICK - 0.004
    gun.strut((tx, -0.535, z_front + 0.016), (tx, -0.535, pod_top_z), 0.020, 0.024, segs=8)
    gun.strut((tx, -0.605, z_back + 0.018), (tx, -0.605, deck_top_at(tx, -0.605) - DECK_THICK - 0.005), 0.016, 0.020, segs=8)

# Twin slim bridge brace tying both thruster pods together (well below deck bottom)
gun.box((0.0, -0.545, deck_top_at(0.0, -0.545) - DECK_THICK - 0.034), (0.25, 0.040, 0.020), bevel=0.004)

# Finalize meshes
objs = [
    grip.finalize("Skate_Grip"),
    ply.finalize("Skate_Ply"),
    deck.finalize("Skate_Deck"),
    metal.finalize("Skate_Metal"),
    gun.finalize("Skate_Gunmetal"),
    wheel.finalize("Skate_Wheels"),
    stripe.finalize("Skate_Stripe"),
    neon.finalize("Skate_Neon"),
]

# Stats & bounds
total_tris = 0
all_min = Vector((1e9, 1e9, 1e9))
all_max = Vector((-1e9, -1e9, -1e9))
for o in objs:
    me = o.data
    tris = sum(max(1, len(p.vertices) - 2) for p in me.polygons)
    total_tris += tris
    print(f"[skate] {o.name}: verts={len(me.vertices)} tris={tris}")
    for v in o.bound_box:
        wv = o.matrix_world @ Vector(v)
        all_min.x = min(all_min.x, wv.x)
        all_min.y = min(all_min.y, wv.y)
        all_min.z = min(all_min.z, wv.z)
        all_max.x = max(all_max.x, wv.x)
        all_max.y = max(all_max.y, wv.y)
        all_max.z = max(all_max.z, wv.z)
print(f"[skate] TOTAL tris={total_tris}")
print(f"[skate] BOUNDS min={tuple(round(x, 4) for x in all_min)} max={tuple(round(x, 4) for x in all_max)}")
print(f"[skate] EXACT DECK_TOP_Y={DECK_TOP_Z:.3f} m (central flat top surface)")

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
print(f"[skate] exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

# KHR_mesh_quantization pass via repo's @gltf-transform/functions (compact, zero extra decoder needed)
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
        print(f"[skate] quantized {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")
    else:
        print(f"[skate] quantize skipped: {res.stderr.strip()}")

# ---------------------------------------------------------------- studio render verification (3 views)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 28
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
bg.inputs[1].default_value = 0.9

# Matte slate floor at z = 0 to prove wheels rest flush
ground_me = bpy.data.meshes.new("StudioFloor")
gm = bmesh.new()
bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=8.0)
gm.to_mesh(ground_me)
gm.free()
ground_obj = bpy.data.objects.new("StudioFloor", ground_me)
ground_mat = make_mat("M_Floor", (0.05, 0.068, 0.11), metallic=0.12, roughness=0.68)
ground_obj.data.materials.append(ground_mat)
scene.collection.objects.link(ground_obj)

def add_area_light(name, loc, target, energy, color, size=2.0):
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

add_area_light("Key", (1.6, -1.5, 2.2), (0.0, 0.0, 0.14), 120.0, (1.0, 0.95, 0.88), size=1.8)
add_area_light("Fill", (-1.8, 1.2, 1.2), (0.0, 0.0, 0.14), 60.0, (0.58, 0.82, 1.0), size=2.2)
add_area_light("Rim", (0.0, 1.8, 1.5), (0.0, 0.0, 0.16), 95.0, (0.20, 0.95, 0.90), size=2.4)
# Soft upward bounce light only visible on bottom view render
under_light = add_area_light("Under", (0.4, -0.6, -1.4), (0.0, 0.0, 0.12), 0.0, (0.82, 0.90, 1.0), size=2.0)

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

def look_at(obj, loc, target):
    obj.location = Vector(loc)
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

views = [
    ("skate_top_angle.png", (1.35, -1.48, 0.92), (0.0, -0.02, 0.13), 42, True, 0.0),
    ("skate_side.png", (2.15, 0.0, 0.19), (0.0, 0.0, 0.135), 48, True, 0.0),
    ("skate_bottom_angle.png", (1.28, -1.35, -0.82), (0.0, -0.05, 0.11), 40, False, 130.0),
]
for fname, loc, tgt, lens, show_floor, under_e in views:
    ground_obj.hide_render = not show_floor
    under_light.data.energy = under_e
    cam_data.lens = lens
    look_at(cam, loc, tgt)
    scene.render.filepath = os.path.join(OUT_REV, fname)
    bpy.ops.render.render(write_still=True)
    print(f"[skate] rendered {scene.render.filepath}")
