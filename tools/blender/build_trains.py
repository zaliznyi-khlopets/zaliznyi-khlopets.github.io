# Парк поїздів і реквізит гри «Залізний хлопець» — усе своє, скриптом, без сторонніх ассетів.
#   blender -b --factory-startup --python tools/blender/build_trains.py -- --out <dir>
# Пише <dir>/park_raw.glb (поїзди + залізничний реквізит) і <dir>/items_raw.glb (бонуси й «шкідливе»).
# Стиль: іграшковий low-poly, кольори у вершинах (COLOR_0), два матеріали на модель:
#   M_Paint — фарба (у грі MeshStandard з vertexColors), M_Glow — фари, вікна, вогні (у грі без світла, toneMapped=false).
# Осі (glTF): Y вгору, перед поїзда в +Z, центр колії x=0, голівка рейки y=0, центр по довжині z=0.
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[argv.index('--out') + 1] if '--out' in argv else os.path.abspath('.')

# ---------- кольори (sRGB hex → лінійні) ----------
def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (1.0,)

C = {k: lin(v) for k, v in dict(
    # «Тарпан» (ЕКр1): срібло, помаранчево-червона лінія й «підборіддя», темна стрічка вікон
    silver='#C9CED6', silver_d='#9AA1AD', tarpan_red='#F0502D', glass='#141A2C', glass_hi='#2B3A66',
    # електричка (ЕР9): два зелені, жовтий лоб, червона смуга
    er_green='#2F6B45', er_green_l='#5E9B5F', er_yellow='#F2C230', er_red='#C8372D',
    # електровоз (за мотивами ЧС): синій, кремова смуга
    loco_blue='#2B57A6', loco_blue_d='#1E3D78', cream='#F1E3B8',
    # тепловоз-маневровик (за мотивами ЧМЕ3): помаранчевий, кремова смуга, жовті поручні
    diesel='#E5672A', diesel_d='#B44A1C', rail_yel='#FFD23F',
    # пасажирський вагон: темно-зелений, кремова лінія
    coach='#24523C', coach_d='#183A2A',
    # вантажні
    box='#8A3B26', box_d='#652A1B', tank='#2C3038', tank_band='#E8DCC0', wood='#8C6440', wood_d='#5F4129',
    # спільне
    roof='#6E7480', roof_d='#4A4F59', under='#1A1D24', bogie='#23262E', wheel='#3A3E48', steel='#8D939E',
    white='#EEF1FA', black='#0B0D12', concrete='#8E9096', concrete_d='#6B6D73', hazard='#FFD23F', hazard_k='#14161C',
    # вогні
    head='#FFF4D6', tail='#FF3B2F', win='#FFD49A', win2='#FFE6B8', sig_red='#FF3B2F', sig_green='#35E08B', sig_yel='#FFC43A',
    lamp='#FFB861',
    # їжа і бонуси
    water='#7CC8F2', water_cap='#2B6FD6', label='#EEF1FA', broc='#3FA34D', broc_d='#2A7A37', stem='#9CCB6B',
    dumb='#2A2E38', dumb_y='#FFD23F', shoe='#1E2A55', sole='#F2EEE4', shoe_y='#FFD23F',
    bun='#E0A050', bun_top='#D08A3A', patty='#5A3220', cheese='#FFC93A', lettuce='#6CC04A', tomato='#E0402F',
    sausage='#C2502E', mustard='#F2C230', can='#E8542E', can_top='#C9CED6', foil='#C8CCD4', wrap='#F1E3C0', meat='#9A5A32',
).items()}

GLOW = 'glow'

def V(x, y, z):
    """glTF-координати (x праворуч, y вгору, z уперед) → Blender (x, -z, y)."""
    return Vector((x, -z, y))

# ---------- матеріали ----------
def make_mat(name, glow=False):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    attr = nt.nodes.new('ShaderNodeVertexColor'); attr.layer_name = 'Color'
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.55
    if glow:
        nt.links.new(attr.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = 1.0
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return m

MAT_PAINT = make_mat('M_Paint')
MAT_GLOW = make_mat('M_Glow', glow=True)

# ---------- деталь = окремий bmesh, фарбується і з'єднується в модель ----------
class Model:
    def __init__(self, name, coll):
        self.name = name; self.parts = []; self.coll = coll

    def _emit(self, bm, color, smooth_angle=None):
        """color: кортеж, 'glow:<ключ>' або функція(face)->(колір, glow)."""
        layer = bm.loops.layers.float_color.get('Color') or bm.loops.layers.float_color.new('Color')
        for f in bm.faces:
            if callable(color):
                col, g = color(f)
            elif isinstance(color, str) and color.startswith('glow:'):
                col, g = C[color[5:]], True
            else:
                col, g = (C[color] if isinstance(color, str) else color), False
            f.material_index = 1 if g else 0
            for l in f.loops: l[layer] = col
        me = bpy.data.meshes.new(f'{self.name}_p{len(self.parts)}')
        bm.normal_update(); bm.to_mesh(me); bm.free()
        me.materials.append(MAT_PAINT); me.materials.append(MAT_GLOW)
        for p in me.polygons: p.use_smooth = smooth_angle is not None
        if smooth_angle is not None:
            me.set_sharp_from_angle(angle=math.radians(smooth_angle))
        ob = bpy.data.objects.new(me.name, me); self.coll.objects.link(ob)
        self.parts.append(ob)
        return ob

    # --- примітиви ---
    def box(self, c, s, color, bevel=0.0, seg=1, smooth=None):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co = V(c[0] + v.co.x * s[0], c[1] + v.co.z * s[1], c[2] - v.co.y * s[2])
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, affect='EDGES', profile=0.5, clamp_overlap=True)
        return self._emit(bm, color, smooth if smooth is not None else (40 if bevel > 0 else None))

    def beam(self, p0, p1, w, h, color):
        """Брус від p0 до p1 (glTF-координати), переріз w×h."""
        a, b = V(*p0), V(*p1); d = b - a; L = d.length
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
        z = d.normalized(); up = Vector((0, 0, 1)) if abs(z.z) < 0.9 else Vector((1, 0, 0))
        x = up.cross(z).normalized(); y = z.cross(x)
        M = Matrix((x * w, y * h, z * L)).transposed()
        for v in bm.verts: v.co = (a + b) / 2 + M @ v.co
        return self._emit(bm, color)

    def cyl(self, c, r, depth, color, axis='z', seg=12, r2=None, smooth=30, cap=True):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=depth)
        # create_cone дає вісь Blender Z (= glTF Y); повертаємо під потрібну вісь glTF
        rot = {'y': Matrix.Identity(3), 'z': Matrix.Rotation(math.pi / 2, 3, 'X'), 'x': Matrix.Rotation(math.pi / 2, 3, 'Y')}[axis]
        for v in bm.verts: v.co = rot @ v.co + V(*c)
        return self._emit(bm, color, smooth)

    def sphere(self, c, r, color, scale=(1, 1, 1), seg=12, rings=8, smooth=60):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
        for v in bm.verts:
            v.co = V(c[0] + v.co.x * r * scale[0], c[1] + v.co.z * r * scale[1], c[2] - v.co.y * r * scale[2])
        return self._emit(bm, color, smooth)

    def loft(self, rings, color, cap0=True, cap1=True, smooth=None):
        """rings: список кілець однакової довжини, точки в glTF-координатах; між кільцями — квадри."""
        bm = bmesh.new()
        vs = [[bm.verts.new(V(*p)) for p in ring] for ring in rings]
        n = len(rings[0])
        for a, b in zip(vs, vs[1:]):
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((a[i], a[j], b[j], b[i]))
        if cap0: bm.faces.new(list(reversed(vs[0])))
        if cap1: bm.faces.new(vs[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self._emit(bm, color, smooth)

    def done(self, extras):
        bpy.ops.object.select_all(action='DESELECT')
        for o in self.parts: o.select_set(True)
        bpy.context.view_layer.objects.active = self.parts[0]
        bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        ob.name = self.name; ob.data.name = self.name
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        for k, v in extras.items(): ob[k] = v
        ca = ob.data.color_attributes
        ca.active_color = ca['Color']; ca.render_color_index = ca.active_color_index   # иначе экспортёр не пишет COLOR_0
        # перевірка: модель не провалюється під рейку (крім коліс, що стоять на y=0)
        return ob

# ---------- переріз кузова (glTF x,y) ----------
def section(w, y0, ys, roof_h, breaks=(), roof_seg=6, inset=0.06):
    """Кільце: низ → правий бік (з розломами для смуг) → дах-еліпс → лівий бік. Проти годинникової, якщо дивитись з +Z."""
    hw = w / 2
    pts = [(-hw + inset, y0), (hw - inset, y0), (hw, y0 + 0.12)]
    for y in sorted(breaks): pts.append((hw, y))
    pts.append((hw, ys))
    for k in range(1, roof_seg):
        t = k / roof_seg * math.pi
        pts.append((hw * math.cos(t) ** 1 * (1 if math.cos(t) >= 0 else 1), ys + roof_h * math.sin(t) ** 0.7))
    pts.append((-hw, ys))
    for y in sorted(breaks, reverse=True): pts.append((-hw, y))
    pts.append((-hw, y0 + 0.12))
    return pts

def ring_at(sec, z, sx=1.0, sy=1.0, dy=0.0, y_ref=0.0):
    return [(x * sx, y_ref + (y - y_ref) * sy + dy, z) for x, y in sec]

def band(y, bands, default):
    for lo, hi, col in bands:
        if lo <= y < hi: return col
    return default

def face_center(f):
    c = f.calc_center_median(); return Vector((c.x, c.z, -c.y))   # назад у glTF

def face_normal(f):
    n = f.normal; return Vector((n.x, n.z, -n.y))

# ---------- спільні вузли ----------
def bogie(m, z, axles=2, base=2.2, wr=0.46, w=2.4):
    m.box((0, 0.62, z), (w * 0.86, 0.36, base + 1.1), 'bogie', bevel=0.05)
    for i in range(axles):
        az = z + (i - (axles - 1) / 2) * base / max(axles - 1, 1)
        for sx in (-1, 1):
            m.cyl((sx * 0.78, wr, az), wr, 0.16, 'wheel', axis='x', seg=14)
            m.cyl((sx * 0.87, wr, az), wr * 0.55, 0.06, 'steel', axis='x', seg=10)
        m.cyl((0, wr, az), 0.09, 1.5, 'under', axis='x', seg=6, smooth=None)

def coupler(m, z, dirz, y=1.02):
    m.box((0, y, z + dirz * 0.25), (0.34, 0.28, 0.5), 'under', bevel=0.04)
    for sx in (-0.85, 0.85):
        m.cyl((sx, y + 0.04, z + dirz * 0.18), 0.17, 0.36, 'steel', axis='z', seg=10)

def pantograph(m, z, y_roof, raised=0.9, flip=False):
    s = -1 if flip else 1
    m.box((0, y_roof + 0.06, z), (1.3, 0.12, 1.5), 'roof_d', bevel=0.03)
    for sx in (-0.55, 0.55):
        m.cyl((sx, y_roof + 0.22, z + 0.55), 0.07, 0.26, 'white', axis='y', seg=8)   # ізолятори
        m.cyl((sx, y_roof + 0.22, z - 0.55), 0.07, 0.26, 'white', axis='y', seg=8)
    knee = (0, y_roof + 0.2 + raised * 0.55, z - s * 0.85)
    top = (0, y_roof + 0.2 + raised, z + s * 0.05)
    m.beam((0, y_roof + 0.16, z + s * 0.5), knee, 0.09, 0.09, 'steel')
    m.beam(knee, top, 0.07, 0.07, 'steel')
    m.beam((-0.9, top[1], top[2]), (0.9, top[1], top[2]), 0.12, 0.08, 'steel')
    m.beam((-0.9, top[1] - 0.02, top[2] - 0.12), (0.9, top[1] - 0.02, top[2] - 0.12), 0.06, 0.05, 'black')

def side_windows(m, L, y0, y1, z0, z1, n, glow_key, gap=0.18, w=2.9, depth=0.05, skip=()):
    span = (z1 - z0) / n
    for i in range(n):
        if i in skip: continue
        zc = z0 + span * (i + 0.5)
        for sx in (-1, 1):
            m.box((sx * (w / 2 + depth / 2 - 0.01), (y0 + y1) / 2, zc), (depth, y1 - y0, span - gap), glow_key, bevel=0.03)

def door(m, z, w=2.9, y0=0.95, y1=3.0, width=1.0, color='coach_d', glass='glass'):
    for sx in (-1, 1):
        m.box((sx * (w / 2 + 0.02), (y0 + y1) / 2, z), (0.04, y1 - y0, width), color, bevel=0.02)
        m.box((sx * (w / 2 + 0.045), y1 - 0.55, z), (0.02, 0.7, width * 0.55), glass)

def ladder(m, x, z, y0, y1, side=1):
    for zz in (z - 0.2, z + 0.2):
        m.box((x, (y0 + y1) / 2, zz), (0.05, y1 - y0, 0.05), 'rail_yel')
    y = y0 + 0.15
    while y < y1:
        m.box((x, y, z), (0.04, 0.04, 0.4), 'rail_yel'); y += 0.35

def underframe(m, L, w=2.9, y=1.0):
    m.box((0, y, 0), (w * 0.92, 0.3, L - 0.6), 'under')
    m.box((0, y - 0.32, 0), (w * 0.5, 0.36, L * 0.45), 'under', bevel=0.05)   # ящики обладнання

# ================= ПОЇЗДИ =================
W = 2.9; Y0 = 1.0; YS = 3.15; RH = 0.42      # ширина, низ кузова, верх боковини, висота даху

def tarpan_head(coll):
    """ЕКр1 «Тарпан», головний вагон. Найдетальніша модель: довгий скошений ніс, кабіна, пантограф."""
    L = 16.0; m = Model('tarpan_head', coll)
    sec = section(W, Y0, YS, RH, breaks=(1.55, 1.75, 1.95, 2.75, 2.92))
    nose = 4.4; zb = L / 2 - nose
    def tarpan_col(f):
        c = face_center(f); n = face_normal(f); y, z = c.y, c.z
        if z > zb + 0.3:                       # ніс
            if n.z > 0.25 and 2.0 < y < 3.25 and n.y > -0.2: return C['glass'], False   # велике лобове скло
            if y < 1.62: return C['tarpan_red'], False                                    # «підборіддя»
            if 1.62 <= y < 1.95 and n.z > 0.55: return C['black'], False                   # решітка між фарами
            return C['silver'], False
        if y < 1.55: return C['silver_d'], False
        if 1.55 <= y < 1.75: return C['tarpan_red'], False
        if 1.95 <= y < 2.75: return C['glass'], False
        if 2.75 <= y < 2.92: return C['tarpan_red'], False
        if y > YS + 0.05: return C['roof'], False
        return C['silver'], False
    rings = [ring_at(sec, -L / 2)]
    rings.append(ring_at(sec, zb))
    steps = 9
    for k in range(1, steps + 1):
        t = k / steps; e = t ** 1.6
        sx = 1 - 0.38 * t ** 2.2               # звужується в плані
        sy = 1 - 0.58 * e                      # дах лягає вниз — скошене лобове
        rings.append(ring_at(sec, zb + nose * t, sx=sx, sy=sy, y_ref=Y0, dy=0.04 * t))
    m.loft(rings, tarpan_col, smooth=34)
    # фари: дві пари у «підборідді» + верхній прожектор над склом
    for sx in (-0.62, 0.62):
        m.box((sx, 1.78, L / 2 - 0.12), (0.42, 0.14, 0.12), 'glow:head', bevel=0.03)
        m.box((sx * 1.12, 1.48, L / 2 - 0.25), (0.18, 0.1, 0.1), 'glow:tail', bevel=0.02)
    m.box((0, 2.62, L / 2 - 1.2), (0.5, 0.12, 0.16), 'glow:head', bevel=0.03)
    # склоочисники на склі
    for sx in (-0.4, 0.4):
        m.beam((sx, 2.25, L / 2 - 1.55), (sx + 0.25, 2.75, L / 2 - 2.2), 0.04, 0.04, 'black')
    # спідниця й обтічник
    m.box((0, 0.82, L / 2 - 0.6), (W * 0.82, 0.3, 1.4), 'tarpan_red', bevel=0.08)
    # вікна салону світяться (смуга скла вже темна — додаємо теплі вікна поверх)
    side_windows(m, L, 2.0, 2.7, -L / 2 + 0.8, zb - 1.6, 5, 'glow:win', gap=0.35, depth=0.04)
    door(m, zb - 0.8, y0=1.05, y1=2.95, width=0.9, color='silver_d', glass='glass')
    # кабінна дверка-сходинки під склом
    underframe(m, L - 2.5)
    m.box((0, 0.98, -1.0), (W * 0.95, 0.5, L - 5.5), 'under')
    bogie(m, -L / 2 + 2.4); bogie(m, zb - 0.6)
    coupler(m, -L / 2, -1)
    # дах: пантограф, кондиціонери
    pantograph(m, -1.5, YS + RH * 0.96, raised=1.0)
    m.box((0, YS + RH + 0.08, -5.2), (1.7, 0.26, 2.2), 'roof_d', bevel=0.1)
    m.box((0, YS + RH + 0.05, 2.3), (1.6, 0.2, 2.6), 'roof_d', bevel=0.1)
    return m.done(dict(kind='tarpan', length=L, width=W, height=YS + RH, runnable=1, coupler_front=0, coupler_rear=-L / 2))

def tarpan_car(coll):
    L = 15.0; m = Model('tarpan_car', coll)
    sec = section(W, Y0, YS, RH, breaks=(1.55, 1.75, 1.95, 2.75, 2.92))
    def col(f):
        c = face_center(f); y = c.y
        if abs(face_normal(f).z) > 0.7: return C['silver_d'], False
        return band(y, [(0, 1.55, C['silver_d']), (1.55, 1.75, C['tarpan_red']), (1.95, 2.75, C['glass']),
                        (2.75, 2.92, C['tarpan_red']), (YS + 0.05, 9, C['roof'])], C['silver']), False
    m.loft([ring_at(sec, -L / 2), ring_at(sec, L / 2)], col, smooth=34)
    side_windows(m, L, 2.0, 2.7, -L / 2 + 1.6, L / 2 - 1.6, 6, 'glow:win', gap=0.35, depth=0.04)
    door(m, -L / 2 + 0.9, y0=1.05, y1=2.95, width=0.9, color='silver_d'); door(m, L / 2 - 0.9, y0=1.05, y1=2.95, width=0.9, color='silver_d')
    underframe(m, L); bogie(m, -L / 2 + 2.3); bogie(m, L / 2 - 2.3)
    coupler(m, -L / 2, -1); coupler(m, L / 2, 1)
    m.box((0, YS + RH + 0.06, 0), (1.7, 0.24, 2.4), 'roof_d', bevel=0.1)
    return m.done(dict(kind='tarpan_car', length=L, width=W, height=YS + RH, runnable=1, coupler_front=L / 2, coupler_rear=-L / 2))

def er_head(coll):
    """Електричка за мотивами ЕР9: пласкі «лоб» і дві шибки, прожектор-«брова», жовтий лоб з червоною смугою."""
    L = 14.5; m = Model('elektrychka_head', coll)
    sec = section(W, Y0, YS, RH, breaks=(1.7, 1.85, 2.05, 2.75))
    def col(f):
        c = face_center(f); n = face_normal(f); y, z = c.y, c.z
        if z > L / 2 - 0.05 and n.z > 0.5:                     # лоб кабіни
            if y < 1.55: return C['er_red'], False
            if 1.55 <= y < 1.75: return C['er_yellow'], False
            return C['er_yellow'], False
        if abs(n.z) > 0.7: return C['er_green'], False
        return band(y, [(0, 1.7, C['er_green']), (1.7, 1.85, C['er_red']), (1.85, 2.05, C['er_green']),
                        (2.05, 2.75, C['er_green_l']), (YS + 0.05, 9, C['roof'])], C['er_green_l']), False
    front = L / 2
    rings = [ring_at(sec, -L / 2), ring_at(sec, front - 0.55)]
    rings.append(ring_at(sec, front - 0.2, sx=0.985, sy=0.985, y_ref=Y0))
    rings.append(ring_at(sec, front, sx=0.95, sy=0.96, y_ref=Y0))
    m.loft(rings, col, smooth=28)
    # дві лобові шибки, рамка
    for sx in (-0.62, 0.62):
        m.box((sx, 2.55, front + 0.01), (1.05, 0.9, 0.06), 'glass', bevel=0.05)
    m.box((0, 2.55, front + 0.02), (0.14, 1.0, 0.05), 'er_yellow')
    # «брова»-прожектор над шибками
    m.box((0, 3.38, front - 0.15), (0.9, 0.34, 0.5), 'er_yellow', bevel=0.12)
    m.cyl((0, 3.38, front + 0.11), 0.17, 0.05, 'glow:head', axis='z', seg=14)
    # буферні вогні
    for sx in (-1, 1):
        m.cyl((sx * 0.95, 1.55, front + 0.03), 0.13, 0.08, 'glow:head', axis='z', seg=12)
        m.cyl((sx * 0.95, 1.28, front + 0.03), 0.09, 0.06, 'glow:tail', axis='z', seg=10)
    m.box((0, 1.05, front + 0.12), (W * 0.95, 0.24, 0.24), 'black', bevel=0.04)   # бампер
    side_windows(m, L, 2.12, 2.7, -L / 2 + 1.4, front - 2.6, 5, 'glow:win2', gap=0.3, depth=0.04)
    for sx in (-1, 1):   # бокові вікна кабіни
        m.box((sx * (W / 2 + 0.01), 2.45, front - 1.0), (0.05, 0.6, 0.8), 'glass', bevel=0.03)
    door(m, front - 1.9, y0=1.05, y1=2.95, width=1.0, color='er_green', glass='glass')
    door(m, -L / 2 + 0.9, y0=1.05, y1=2.95, width=1.0, color='er_green', glass='glass')
    underframe(m, L); bogie(m, -L / 2 + 2.3); bogie(m, front - 2.4)
    coupler(m, -L / 2, -1); coupler(m, front, 1)
    m.box((0, YS + RH + 0.05, -2.0), (1.4, 0.2, 3.0), 'roof_d', bevel=0.08)
    return m.done(dict(kind='elektrychka', length=L, width=W, height=YS + RH, runnable=1, coupler_front=front, coupler_rear=-L / 2))

def er_car(coll):
    L = 14.0; m = Model('elektrychka_car', coll)
    sec = section(W, Y0, YS, RH, breaks=(1.7, 1.85, 2.05, 2.75))
    def col(f):
        c = face_center(f)
        if abs(face_normal(f).z) > 0.7: return C['er_green'], False
        return band(c.y, [(0, 1.7, C['er_green']), (1.7, 1.85, C['er_red']), (1.85, 2.05, C['er_green']),
                          (2.05, 2.75, C['er_green_l']), (YS + 0.05, 9, C['roof'])], C['er_green_l']), False
    m.loft([ring_at(sec, -L / 2), ring_at(sec, L / 2)], col, smooth=28)
    side_windows(m, L, 2.12, 2.7, -L / 2 + 1.6, L / 2 - 1.6, 6, 'glow:win2', gap=0.3, depth=0.04)
    door(m, -L / 2 + 0.9, y0=1.05, y1=2.95, width=1.0, color='er_green'); door(m, L / 2 - 0.9, y0=1.05, y1=2.95, width=1.0, color='er_green')
    underframe(m, L); bogie(m, -L / 2 + 2.3); bogie(m, L / 2 - 2.3)
    coupler(m, -L / 2, -1); coupler(m, L / 2, 1)
    pantograph(m, 2.5, YS + RH * 0.96, raised=0.95, flip=True)
    return m.done(dict(kind='elektrychka_car', length=L, width=W, height=YS + RH, runnable=1, coupler_front=L / 2, coupler_rear=-L / 2))

def loco_electric(coll):
    """Пасажирський електровоз за мотивами ЧС: заокруглена «морда», два пантографи, синій з кремовою смугою."""
    L = 14.0; m = Model('loco_electric', coll)
    sec = section(W, Y0, YS, RH, breaks=(1.9, 2.2))
    def col(f):
        c = face_center(f); n = face_normal(f); y, z = c.y, c.z
        if abs(z) > L / 2 - 1.5 and n.z * math.copysign(1, z) > 0.35 and 2.35 < y < 3.15: return C['glass'], False
        if y > YS + 0.05: return C['roof'], False
        return band(y, [(0, 1.45, C['loco_blue_d']), (1.9, 2.2, C['cream'])], C['loco_blue']), False
    nose = 1.4; rings = []
    for k in range(6, 0, -1):                  # задня кабіна (дзеркально)
        t = k / 6; rings.append(ring_at(sec, -L / 2 + nose * (1 - t), sx=1 - 0.22 * t ** 2.5, sy=1 - 0.12 * t ** 2, y_ref=Y0))
    for k in range(0, 7):                       # передня
        t = k / 6; rings.append(ring_at(sec, L / 2 - nose * (1 - t), sx=1 - 0.22 * t ** 2.5, sy=1 - 0.12 * t ** 2, y_ref=Y0))
    m.loft(rings, col, smooth=36)
    for zs in (1, -1):
        zf = zs * (L / 2 - 0.02)
        for sx in (-1, 1):
            m.cyl((sx * 0.8, 1.55, zf), 0.15, 0.08, 'glow:head' if zs > 0 else 'glow:tail', axis='z', seg=12)
        m.cyl((0, 3.28, zf - zs * 0.15), 0.18, 0.08, 'glow:head' if zs > 0 else 'roof_d', axis='z', seg=14)
        m.box((0, 1.05, zf + zs * 0.12), (W * 0.9, 0.24, 0.24), 'black', bevel=0.04)
        coupler(m, zs * L / 2, zs)
    for sx in (-1, 1):
        for zz in (-4.2, -2.2, 0, 2.2, 4.2):   # жалюзі
            m.box((sx * (W / 2 + 0.01), 2.6, zz), (0.04, 0.55, 1.2), 'loco_blue_d', bevel=0.02)
    door(m, L / 2 - 2.0, y0=1.1, y1=2.9, width=0.7, color='loco_blue_d')
    door(m, -L / 2 + 2.0, y0=1.1, y1=2.9, width=0.7, color='loco_blue_d')
    underframe(m, L); bogie(m, -L / 2 + 3.2, axles=3, base=3.2); bogie(m, L / 2 - 3.2, axles=3, base=3.2)
    pantograph(m, -3.2, YS + RH * 0.96, raised=0.6); pantograph(m, 3.2, YS + RH * 0.96, raised=1.0, flip=True)
    m.box((0, YS + RH + 0.04, 0), (1.2, 0.2, 2.4), 'roof_d', bevel=0.06)
    return m.done(dict(kind='loco_electric', length=L, width=W, height=YS + RH, runnable=1, coupler_front=L / 2, coupler_rear=-L / 2))

def loco_diesel(coll):
    """Маневровий тепловоз за мотивами ЧМЕ3: довгий капот, висока кабіна ближче до хвоста, жовті поручні."""
    L = 11.5; m = Model('loco_diesel', coll)
    deck = 1.35
    m.box((0, deck - 0.2, 0), (W, 0.4, L), 'diesel_d', bevel=0.05)          # рама
    for zz in (-L / 2 + 0.25, L / 2 - 0.25):                                   # «зебра» на торцях рами
        for i in range(6):
            m.box((-1.25 + i * 0.5, deck - 0.2, zz + (0.21 if zz > 0 else -0.21)), (0.25, 0.36, 0.02), 'hazard' if i % 2 else 'hazard_k')
    hood_w, hood_h = 2.0, 3.0
    hood = section(hood_w, deck, hood_h - 0.25, 0.25, breaks=(2.1, 2.3), roof_seg=4, inset=0.0)
    def hood_col(f):
        c = face_center(f); return band(c.y, [(2.1, 2.3, C['cream'])], C['diesel']), False
    zc0, zc1 = -L / 2 + 2.2, -L / 2 + 4.6                                       # кабіна
    m.loft([ring_at(hood, zc1), ring_at(hood, L / 2 - 0.4)], hood_col, smooth=30)    # довгий капот
    m.loft([ring_at(hood, -L / 2 + 0.4), ring_at(hood, zc0)], hood_col, smooth=30)   # короткий
    cab = section(W, deck, 3.75, 0.25, breaks=(2.1, 2.3, 2.6), roof_seg=4)
    def cab_col(f):
        c = face_center(f); n = face_normal(f)
        if 2.6 < c.y < 3.6 and (abs(n.z) > 0.6 or abs(n.x) > 0.6): return C['glass'], False
        if c.y > 3.75: return C['white'], False
        return band(c.y, [(2.1, 2.3, C['cream'])], C['diesel']), False
    m.loft([ring_at(cab, zc0), ring_at(cab, zc1)], cab_col, smooth=30)
    # передній торець капота: решітка, фари, буфери
    m.box((0, 2.3, L / 2 - 0.38), (1.5, 1.0, 0.05), 'diesel_d', bevel=0.03)
    for i in range(5): m.box((0, 1.95 + i * 0.17, L / 2 - 0.35), (1.3, 0.05, 0.04), 'black')
    m.cyl((0, 2.98, L / 2 - 0.36), 0.16, 0.08, 'glow:head', axis='z', seg=12)
    for sx in (-1, 1):
        m.cyl((sx * 1.0, 1.65, L / 2 - 0.02), 0.13, 0.08, 'glow:head', axis='z', seg=12)
        m.cyl((sx * 1.0, 1.65, -L / 2 + 0.02), 0.13, 0.08, 'glow:tail', axis='z', seg=12)
        # поручні вздовж капота
        m.beam((sx * 1.3, deck + 0.95, zc1 + 0.1), (sx * 1.3, deck + 0.95, L / 2 - 0.3), 0.05, 0.05, 'rail_yel')
        for zz in (zc1 + 0.2, (zc1 + L / 2) / 2, L / 2 - 0.4):
            m.box((sx * 1.3, deck + 0.48, zz), (0.05, 0.95, 0.05), 'rail_yel')
        ladder(m, sx * 1.46, L / 2 - 0.5, 0.45, deck, sx)
    m.cyl((0.2, 3.35, 1.0), 0.17, 0.7, 'black', axis='y', seg=10)            # вихлоп
    for zs in (-1, 1):
        coupler(m, zs * L / 2, zs, y=1.1)
    bogie(m, -L / 2 + 2.6, axles=3, base=2.6, wr=0.5); bogie(m, L / 2 - 2.6, axles=3, base=2.6, wr=0.5)
    m.box((0, deck - 0.55, 0), (1.6, 0.5, 2.0), 'under', bevel=0.05)          # паливний бак
    return m.done(dict(kind='loco_diesel', length=L, width=W, height=3.95, runnable=0, coupler_front=L / 2, coupler_rear=-L / 2))

def coach(coll):
    """Пасажирський вагон: темно-зелений, кремова лінія, теплі вікна, тамбури з дверима."""
    L = 16.0; m = Model('coach', coll)
    sec = section(W, Y0, YS, RH, breaks=(1.85, 1.95, 2.85, 2.95))
    def col(f):
        c = face_center(f)
        if abs(face_normal(f).z) > 0.7: return C['coach_d'], False
        return band(c.y, [(0, 1.3, C['coach_d']), (1.85, 1.95, C['cream']), (2.85, 2.95, C['cream']),
                          (YS + 0.05, 9, C['roof'])], C['coach']), False
    m.loft([ring_at(sec, -L / 2), ring_at(sec, L / 2)], col, smooth=30)
    # вікна: частина темні (купе сплять), щоб не було «гірлянди»
    span = (L - 3.6) / 9
    for i in range(9):
        zc = -L / 2 + 1.8 + span * (i + 0.5)
        for sx in (-1, 1):
            lit = (i * 7 + (sx > 0) * 3) % 5 not in (1,)
            m.box((sx * (W / 2 + 0.015), 2.4, zc), (0.05, 0.8, span - 0.38), 'glow:win' if lit else 'glass', bevel=0.04)
    door(m, -L / 2 + 0.9, y0=1.05, y1=2.95, width=0.9); door(m, L / 2 - 0.9, y0=1.05, y1=2.95, width=0.9)
    for zz in (-L / 2 + 0.05, L / 2 - 0.05):    # гармошки-переходи
        m.box((0, 2.2, zz + (0.15 if zz > 0 else -0.15)), (1.6, 2.2, 0.3), 'black', bevel=0.06)
    for i in range(5):
        m.cyl((0, YS + RH + 0.05, -L / 2 + 2.5 + i * 2.75), 0.22, 0.25, 'roof_d', axis='y', seg=8)  # дефлектори
    underframe(m, L); bogie(m, -L / 2 + 2.4); bogie(m, L / 2 - 2.4)
    coupler(m, -L / 2, -1); coupler(m, L / 2, 1)
    return m.done(dict(kind='coach', length=L, width=W, height=YS + RH, runnable=1, coupler_front=L / 2, coupler_rear=-L / 2))

def boxcar(coll):
    L = 12.0; m = Model('boxcar', coll)
    H = 3.35
    sec = section(W, Y0, H, 0.22, roof_seg=4)
    def col(f):
        c = face_center(f)
        if c.y > H + 0.02: return C['roof'], False
        return C['box'], False
    m.loft([ring_at(sec, -L / 2), ring_at(sec, L / 2)], col, smooth=25)
    for sx in (-1, 1):
        for i in range(13):                     # ребра жорсткості
            zz = -L / 2 + 0.4 + i * (L - 0.8) / 12
            if abs(zz) < 1.1: continue
            m.box((sx * (W / 2 + 0.03), (Y0 + H) / 2, zz), (0.06, H - Y0 - 0.1, 0.12), 'box_d')
        m.box((sx * (W / 2 + 0.05), (Y0 + H) / 2 - 0.05, 0), (0.06, H - Y0 - 0.2, 2.0), 'box_d', bevel=0.03)   # двері
        m.beam((sx * (W / 2 + 0.09), H - 0.1, -1.3), (sx * (W / 2 + 0.09), H - 0.1, 1.3), 0.06, 0.08, 'steel')   # напрямна
        m.box((sx * (W / 2 + 0.09), 2.0, 0.6), (0.05, 0.5, 0.12), 'cream')                                    # пломба-«етикетка»
        ladder(m, sx * (W / 2 + 0.05), L / 2 - 0.45, Y0 + 0.1, H, sx)
    for zs in (-1, 1):
        for i in range(5):
            m.box((0, Y0 + 0.4 + i * 0.5, zs * (L / 2 + 0.03)), (W - 0.3, 0.08, 0.06), 'box_d')
    underframe(m, L); bogie(m, -L / 2 + 2.0, base=1.85); bogie(m, L / 2 - 2.0, base=1.85)
    coupler(m, -L / 2, -1); coupler(m, L / 2, 1)
    return m.done(dict(kind='boxcar', length=L, width=W, height=H + 0.22, runnable=1, coupler_front=L / 2, coupler_rear=-L / 2))

def tank(coll):
    L = 11.0; m = Model('tank', coll)
    deck = 1.3; r = 1.3; yc = deck + r + 0.05; tl = L - 2.2
    m.box((0, deck - 0.12, 0), (2.6, 0.26, L - 0.4), 'under')
    # бочка з опуклими днищами
    def col(f):
        c = face_center(f)
        if abs(c.z) < 0.35: return C['tank_band'], False
        return C['tank'], False
    rings = []
    for k in range(5):                         # заднє днище
        a = (1 - k / 4) * math.pi / 2; z = -tl / 2 - math.sin(a) * 0.55; rr = r * math.cos(a) ** 0.6 + 0.001
        rings.append([(rr * math.cos(t), yc + rr * math.sin(t), z) for t in (i / 16 * 2 * math.pi for i in range(16))])
    for z in (-0.35, 0.35):
        rings.append([(r * math.cos(t), yc + r * math.sin(t), z) for t in (i / 16 * 2 * math.pi for i in range(16))])
    for k in range(5):
        a = k / 4 * math.pi / 2; z = tl / 2 + math.sin(a) * 0.55; rr = r * math.cos(a) ** 0.6 + 0.001
        rings.append([(rr * math.cos(t), yc + rr * math.sin(t), z) for t in (i / 16 * 2 * math.pi for i in range(16))])
    m.loft(rings, col, smooth=50)
    m.cyl((0, yc + r + 0.15, 0), 0.45, 0.4, 'tank', axis='y', seg=14)          # горловина
    m.cyl((0, yc + r + 0.37, 0), 0.5, 0.06, 'steel', axis='y', seg=14)
    for zz in (-tl / 2 + 0.4, tl / 2 - 0.4):                                     # бандажі
        m.cyl((0, yc, zz), r + 0.03, 0.12, 'black', axis='z', seg=16)
    m.box((0, yc + r + 0.02, 0), (1.6, 0.06, 1.3), 'steel')                     # майданчик
    for sx in (-1, 1):
        m.beam((sx * 0.8, yc + r + 0.6, -0.65), (sx * 0.8, yc + r + 0.6, 0.65), 0.04, 0.04, 'rail_yel')
        ladder(m, sx * 1.42, 0.0, deck, yc + r - 0.1, sx)
    underframe(m, L, w=2.7, y=deck - 0.35); bogie(m, -L / 2 + 1.9, base=1.85); bogie(m, L / 2 - 1.9, base=1.85)
    coupler(m, -L / 2, -1); coupler(m, L / 2, 1)
    return m.done(dict(kind='tank', length=L, width=2.7, height=yc + r + 0.4, runnable=0, coupler_front=L / 2, coupler_rear=-L / 2))

def flatcar(coll):
    """Платформа з пакетом шпал — низька, на неї можна застрибнути й бігти."""
    L = 12.0; m = Model('flatcar', coll)
    deck = 1.25
    m.box((0, deck - 0.15, 0), (W, 0.3, L), 'wood', bevel=0.03)
    for i in range(16):
        m.box((0, deck + 0.005, -L / 2 + 0.375 + i * 0.75), (W - 0.06, 0.02, 0.06), 'wood_d')
    m.box((0, deck - 0.45, 0), (W * 0.9, 0.35, L - 0.3), 'under')
    for sx in (-1, 1):
        m.box((sx * (W / 2 - 0.05), deck - 0.2, 0), (0.12, 0.42, L), 'box_d')
        for i in range(6):                     # стійки
            m.box((sx * (W / 2 - 0.05), deck + 0.3, -L / 2 + 1 + i * 2), (0.1, 0.6, 0.1), 'steel')
    for k, zz in enumerate((-3.0, 0.0, 3.0)):  # пакети шпал (2 шари: верх ≈ 1,62 — на нього застрибують)
        for j in range(2):
            m.box((0, deck + 0.1 + j * 0.18, zz), (2.4, 0.16, 0.28 + 0.0 * k), 'wood_d', bevel=0.02)
            m.box((0, deck + 0.1 + j * 0.18, zz + 0.32), (2.4, 0.16, 0.28), 'wood', bevel=0.02)
    underframe(m, L, y=deck - 0.55); bogie(m, -L / 2 + 2.0, base=1.85); bogie(m, L / 2 - 2.0, base=1.85)
    coupler(m, -L / 2, -1, y=deck - 0.3); coupler(m, L / 2, 1, y=deck - 0.3)
    return m.done(dict(kind='flatcar', length=L, width=W, height=deck + 0.55, deck=deck, runnable=1, coupler_front=L / 2, coupler_rear=-L / 2))

# ================= ЗАЛІЗНИЧНИЙ РЕКВІЗИТ =================
def signal_dwarf(coll):
    """Карликовий світлофор у колії: через нього стрибають. Висота 1,05."""
    m = Model('signal_dwarf', coll)
    m.box((0, 0.12, 0), (0.9, 0.24, 0.7), 'concrete_d', bevel=0.04)
    m.box((0, 0.62, 0), (0.62, 0.86, 0.5), 'black', bevel=0.12, seg=2)
    for i, key in enumerate(('glow:sig_red', 'glow:sig_yel')):
        m.cyl((0, 0.84 - i * 0.36, 0.26), 0.12, 0.06, key, axis='z', seg=14)
        m.cyl((0, 0.84 - i * 0.36, 0.3), 0.17, 0.08, 'black', axis='z', seg=14, r2=0.15, cap=False)
    m.box((0, 0.62, -0.27), (0.8, 0.95, 0.04), 'white', bevel=0.02)        # біла «табличка» ззаду (видно здалеку)
    for i in range(4):
        m.box((0, 0.27 + i * 0.22, -0.3), (0.82, 0.1, 0.03), 'sig_red' if i % 2 == 0 else 'white')
    return m.done(dict(kind='signal_dwarf', length=0.7, width=0.9, height=1.06, runnable=0))

def signal_mast(coll):
    """Щогловий світлофор між коліями (декор і «табло» станції): червоний / зелений перемикає гра."""
    m = Model('signal_mast', coll)
    m.cyl((0, 3.0, 0), 0.12, 6.0, 'steel', axis='y', seg=10)
    m.box((0, 0.25, 0), (0.8, 0.5, 0.8), 'concrete_d', bevel=0.05)
    m.box((0, 5.0, 0.18), (0.6, 1.6, 0.36), 'black', bevel=0.12, seg=2)
    for i, key in enumerate(('glow:sig_green', 'glow:sig_yel', 'glow:sig_red')):
        m.cyl((0, 5.5 - i * 0.5, 0.38), 0.14, 0.05, key, axis='z', seg=14)
        m.cyl((0, 5.56 - i * 0.5, 0.44), 0.2, 0.16, 'black', axis='z', seg=12, r2=0.18, cap=False)
    m.box((0, 5.0, -0.02), (0.9, 2.0, 0.04), 'black', bevel=0.2, seg=2)    # щит
    ladder(m, 0.0, -0.25, 0.5, 4.2)
    return m.done(dict(kind='signal_mast', height=6.2, runnable=0))

def catenary_mast(coll):
    """Опора контактної мережі (бетон) з консоллю на колію: стоїть збоку, консоль у +X."""
    m = Model('catenary_mast', coll)
    m.cyl((0, 4.1, 0), 0.2, 8.2, 'concrete', axis='y', seg=8, r2=0.14, smooth=None)
    m.box((0, 0.3, 0), (0.7, 0.6, 0.7), 'concrete_d')
    m.beam((0, 6.9, 0), (3.6, 6.9, 0), 0.1, 0.1, 'steel')
    m.beam((0, 7.6, 0), (3.6, 6.95, 0), 0.06, 0.06, 'steel')
    for x in (0.4, 3.3):
        m.cyl((x, 6.65, 0), 0.08, 0.4, 'white', axis='y', seg=8)
    m.beam((3.3, 6.45, 0), (3.3, 6.0, 0), 0.03, 0.03, 'steel')
    return m.done(dict(kind='catenary_mast', height=8.2, arm=3.6, runnable=0))

def catenary_low(coll):
    """«Контактна мережа на ремонті»: провисла балка з ізоляторами на 1,25 м — під неї тільки підкатом."""
    m = Model('catenary_low', coll)
    for sx in (-1.55, 1.55):
        m.cyl((sx, 2.6, 0), 0.1, 5.2, 'steel', axis='y', seg=8)
        m.box((sx, 0.15, 0), (0.5, 0.3, 0.5), 'concrete_d')
    m.beam((-1.55, 5.1, 0), (1.55, 5.1, 0), 0.14, 0.14, 'steel')
    for sx in (-1.0, 0.0, 1.0):                # підвіси
        m.beam((sx, 5.05, 0), (sx, 1.62, 0), 0.025, 0.025, 'steel')
        m.cyl((sx, 1.85, 0), 0.09, 0.4, 'white', axis='y', seg=8)
    # сама балка: жовто-чорні смуги, видно здалеку
    n = 8
    for i in range(n):
        x0 = -1.55 + i * 3.1 / n
        m.box((x0 + 3.1 / n / 2, 1.42, 0), (3.1 / n, 0.32, 0.22), 'hazard' if i % 2 == 0 else 'hazard_k')
    m.box((0, 1.0, 0.13), (0.9, 0.5, 0.04), 'white', bevel=0.03)          # табличка «обережно» (знак)
    m.box((0, 1.0, 0.16), (0.12, 0.3, 0.02), 'sig_red')
    for x in (-1.2, 1.2):
        m.cyl((x, 1.42, 0.13), 0.08, 0.04, 'glow:sig_red', axis='z', seg=10)
    return m.done(dict(kind='catenary_low', width=3.1, bottom=1.26, top=1.58, runnable=0))

def ramp(coll):
    """Дерев'яна вантажна рампа на дах вагона: 7 м, від 0 до 3,57 м. Вищий край у −Z (бігти від +Z до −Z)."""
    m = Model('ramp', coll)
    L, H, Wd = 7.0, 3.57, 2.5
    top = [(-Wd / 2, 0.0, L / 2), (Wd / 2, 0.0, L / 2), (Wd / 2, H, -L / 2), (-Wd / 2, H, -L / 2)]
    m.loft([[(-Wd / 2, 0.0, L / 2), (Wd / 2, 0.0, L / 2), (Wd / 2, 0.0, L / 2 - 0.01), (-Wd / 2, 0.0, L / 2 - 0.01)],
            [(-Wd / 2, H - 0.25, -L / 2), (Wd / 2, H - 0.25, -L / 2), (Wd / 2, H, -L / 2), (-Wd / 2, H, -L / 2)]], 'wood', smooth=None)
    for i in range(14):                        # дошки
        t = (i + 0.5) / 14
        y = H * (1 - t) ; z = -L / 2 + L * t
        m.beam((-Wd / 2, y + 0.02, z), (Wd / 2, y + 0.02, z), 0.06, 0.06, 'wood_d')
    for sx in (-1, 1):
        m.beam((sx * Wd / 2, 0.05, L / 2), (sx * Wd / 2, H + 0.05, -L / 2), 0.12, 0.2, 'hazard')
        for zz in (-L / 2 + 0.3, -L / 2 + 2.5, L / 2 - 2.6):
            yy = H * (L / 2 - zz) / L
            m.box((sx * (Wd / 2 - 0.15), yy / 2, zz), (0.18, yy, 0.18), 'wood_d')
    return m.done(dict(kind='ramp', length=L, height=H, width=Wd, runnable=1))

def lamp_post(coll):
    """Ліхтар перону з натрієвою лампою (лампа — M_Glow, ореол додає гра)."""
    m = Model('lamp_post', coll)
    m.cyl((0, 2.6, 0), 0.07, 5.2, 'roof_d', axis='y', seg=8)
    m.box((0, 0.1, 0), (0.4, 0.2, 0.4), 'concrete_d')
    m.beam((0, 5.15, 0), (0.85, 5.3, 0), 0.06, 0.06, 'roof_d')
    m.box((0.95, 5.25, 0), (0.55, 0.14, 0.32), 'black', bevel=0.04)
    m.box((0.95, 5.16, 0), (0.42, 0.05, 0.22), 'glow:lamp')
    return m.done(dict(kind='lamp_post', height=5.4, head_x=0.95, head_y=5.15, runnable=0))

# ================= БОНУСИ ТА ЇЖА (items.glb) =================
def water(coll):
    m = Model('item_water', coll)
    m.cyl((0, 0.32, 0), 0.17, 0.5, 'water', axis='y', seg=14)
    m.cyl((0, 0.62, 0), 0.17, 0.12, 'water', axis='y', seg=14, r2=0.08)
    m.cyl((0, 0.72, 0), 0.085, 0.1, 'water_cap', axis='y', seg=12)
    m.cyl((0, 0.3, 0), 0.178, 0.18, 'label', axis='y', seg=14, cap=False)
    m.cyl((0, 0.3, 0), 0.18, 0.05, 'water_cap', axis='y', seg=14, cap=False)
    return m.done(dict(kind='water', effect=-1.5))

def broccoli(coll):
    m = Model('item_broccoli', coll)
    m.cyl((0, 0.2, 0), 0.08, 0.4, 'stem', axis='y', seg=8, r2=0.11)
    for (x, y, z, r) in ((0, 0.55, 0, 0.2), (0.17, 0.48, 0.05, 0.15), (-0.17, 0.48, -0.03, 0.15), (0.04, 0.47, 0.17, 0.14),
                         (-0.05, 0.47, -0.17, 0.14), (0.12, 0.62, -0.1, 0.12), (-0.11, 0.63, 0.1, 0.12)):
        m.sphere((x, y, z), r, 'broc' if r > 0.13 else 'broc_d', seg=8, rings=6)
    return m.done(dict(kind='broccoli', effect=-2.0))

def dumbbell(coll):
    m = Model('item_dumbbell', coll)
    m.cyl((0, 0.35, 0), 0.05, 0.75, 'steel', axis='x', seg=8)
    for sx in (-1, 1):
        m.cyl((sx * 0.3, 0.35, 0), 0.24, 0.16, 'dumb', axis='x', seg=6, smooth=None)
        m.cyl((sx * 0.3, 0.35, 0), 0.245, 0.04, 'dumb_y', axis='x', seg=6, smooth=None)
    return m.done(dict(kind='dumbbell', effect=-3.0))

def sneaker(coll):
    m = Model('item_sneakers', coll)
    for sx, dz in ((-0.17, 0.0), (0.17, 0.08)):
        m.box((sx, 0.08, dz), (0.24, 0.16, 0.62), 'sole', bevel=0.06, seg=2)
        m.box((sx, 0.27, dz - 0.06), (0.22, 0.24, 0.46), 'shoe', bevel=0.08, seg=2)
        m.box((sx, 0.42, dz - 0.18), (0.2, 0.18, 0.2), 'shoe', bevel=0.06, seg=2)
        m.beam((sx + 0.115, 0.22, dz + 0.12), (sx + 0.115, 0.34, dz - 0.22), 0.01, 0.05, 'shoe_y')
        m.beam((sx - 0.115, 0.22, dz + 0.12), (sx - 0.115, 0.34, dz - 0.22), 0.01, 0.05, 'shoe_y')
    return m.done(dict(kind='sneakers', effect=0))

def burger(coll):
    m = Model('item_burger', coll)
    m.cyl((0, 0.08, 0), 0.32, 0.12, 'bun', axis='y', seg=16, r2=0.3)
    m.cyl((0, 0.18, 0), 0.34, 0.08, 'patty', axis='y', seg=16)
    m.box((0, 0.235, 0), (0.56, 0.03, 0.56), 'cheese')
    m.cyl((0, 0.27, 0), 0.35, 0.04, 'lettuce', axis='y', seg=10)
    m.cyl((0, 0.31, 0), 0.28, 0.04, 'tomato', axis='y', seg=12)
    m.sphere((0, 0.34, 0), 0.33, 'bun_top', scale=(1, 0.62, 1), seg=16, rings=8)
    for (x, z) in ((0.1, 0.05), (-0.08, 0.12), (0.02, -0.12), (-0.14, -0.04)):
        m.sphere((x, 0.53, z), 0.025, 'sole', seg=6, rings=4)
    return m.done(dict(kind='burger', effect=3.0))

def hotdog(coll):
    m = Model('item_hotdog', coll)
    m.sphere((0, 0.14, 0), 0.4, 'bun', scale=(0.42, 0.32, 1.0), seg=12, rings=8)
    m.cyl((0, 0.24, 0), 0.085, 0.95, 'sausage', axis='z', seg=10)
    m.sphere((0, 0.24, 0.47), 0.085, 'sausage', seg=8, rings=6); m.sphere((0, 0.24, -0.47), 0.085, 'sausage', seg=8, rings=6)
    for i in range(6):
        z0 = -0.35 + i * 0.14
        m.beam((-0.05, 0.33, z0), (0.05, 0.33, z0 + 0.12), 0.035, 0.02, 'mustard')
    return m.done(dict(kind='hotdog', effect=2.0))

def soda(coll):
    m = Model('item_soda', coll)
    m.cyl((0, 0.32, 0), 0.17, 0.55, 'can', axis='y', seg=14)
    m.cyl((0, 0.62, 0), 0.17, 0.05, 'can_top', axis='y', seg=14, r2=0.14)
    m.cyl((0, 0.04, 0), 0.15, 0.05, 'can_top', axis='y', seg=14, r2=0.17)
    m.cyl((0, 0.36, 0), 0.172, 0.12, 'white', axis='y', seg=14, cap=False)
    m.cyl((0.04, 0.78, 0), 0.025, 0.36, 'white', axis='y', seg=6)   # трубочка
    return m.done(dict(kind='soda', effect=2.5))

def shawarma(coll):
    m = Model('item_shawarma', coll)
    m.cyl((0, 0.36, 0), 0.19, 0.62, 'wrap', axis='y', seg=12, r2=0.17)
    m.cyl((0, 0.22, 0), 0.2, 0.36, 'foil', axis='y', seg=12, r2=0.18)
    m.sphere((0, 0.68, 0), 0.17, 'meat', scale=(1, 0.5, 1), seg=10, rings=6)
    for (x, z, k) in ((0.08, 0.04, 'lettuce'), (-0.07, 0.06, 'tomato'), (0.0, -0.09, 'lettuce')):
        m.sphere((x, 0.72, z), 0.06, k, seg=6, rings=4)
    return m.done(dict(kind='shawarma', effect=3.5))

# ---------- збірка ----------
def build(builders, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global MAT_PAINT, MAT_GLOW
    MAT_PAINT = make_mat('M_Paint'); MAT_GLOW = make_mat('M_Glow', glow=True)
    coll = bpy.context.scene.collection
    obs = []
    for i, b in enumerate(builders):
        ob = b(coll)
        obs.append(ob)
        tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        print(f'REPORT {ob.name}: {tris} tris')
    # розкладаємо рядом у сцені (лише для зручності перегляду в Blender; у грі позиція вузла ігнорується)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_extras=True, export_yup=True,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_normals=True,
                              export_texcoords=False, export_tangents=False, export_materials='EXPORT', export_apply=True)
    print('OK', path)

os.makedirs(OUT, exist_ok=True)
build([tarpan_head, tarpan_car, er_head, er_car, loco_electric, loco_diesel, coach, boxcar, tank, flatcar,
       signal_dwarf, signal_mast, catenary_mast, catenary_low, ramp, lamp_post], os.path.join(OUT, 'park_raw.glb'))
build([water, broccoli, dumbbell, sneaker, burger, hotdog, soda, shawarma], os.path.join(OUT, 'items_raw.glb'))
