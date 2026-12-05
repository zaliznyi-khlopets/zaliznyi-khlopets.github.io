# Сборка мультяшного Кирилла: Quaternius Universal Base Characters + UAL1/UAL2 (CC0) -> одна GLB.
#
#   blender -b --python tools/blender/build_kirill.py -- --vendor <папка vendor> --out <raw.glb>
#
# Дальше сжатие (meshopt + webp) делает tools/blender/build.sh. Скрипт детерминированный: те же входы -> тот же файл.
# Система координат Blender: Z вверх, персонаж смотрит в -Y, его левая рука в +X. В glTF это Y вверх, взгляд +Z.
import bpy, bmesh, sys, os, math
from mathutils import Vector, Quaternion, Matrix, kdtree
from bpy_extras import anim_utils

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
opt = {argv[i][2:]: argv[i + 1] for i in range(0, len(argv) - 1, 2) if argv[i].startswith("--")}
VENDOR = opt["vendor"]
OUT = opt["out"]
HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.join(VENDOR, "Universal Base Characters_Standard_", "Universal Base Characters[Standard]")
BODY_GLTF = os.path.join(BASE, "Base Characters", "Godot - UE", "Superhero_Male_FullBody.gltf")
HAIR = opt.get("hair", "Hair_SimpleParted")
HAIR_GLTF = os.path.join(BASE, "Hairstyles", "Rigged to Head Bone", "glTF (Godot -Unreal)", HAIR + ".gltf")
UAL = [
    os.path.join(VENDOR, "Universal Animation Library_Standard_", "Universal Animation Library[Standard]", "Unreal-Godot", "UAL1_Standard.glb"),
    os.path.join(VENDOR, "Universal Animation Library 2_Standard_", "Universal Animation Library 2[Standard]", "Unreal-Godot", "UAL2_Standard.glb"),
]
PRINT_PNG = os.path.join(HERE, "shirt_print.png")

HEIGHT = 1.90       # рост вместе с волосами, м
HEAD_SCALE = 1.42   # мультяшная голова
EYE_SCALE = 1.22    # глаза вместе с веками крупнее
ARM_SHEAR = 0.0     # сдвиг рук морфом выключен: морф не умеет поворачивать, пальцы растягиваются (см. CHARACTER.md)
LEG_SHEAR = 0.04    # морф: стопы шире на 190 кг
CLIP_ARM_OUT = 17   # градусов отведения плеча, запечённых во все клипы (руки вниз — не прилипают к бокам)
FPS = 30
SMILE = {"mouth_dz": 0.036, "corner_x": 0.024}  # от кончика носа, м (масштаб исходной модели)
BASE_BULK = 0.16   # доля морфа heavy, уже «вшитая» в базовую фигуру

# Палитра — из DESIGN.md (shirt, night) + кожа/волосы по референсу.
COL = {
    "skin": "#F1C3A0", "shirt": "#FFD23F", "shorts": "#151925", "sock": "#F2F0EA",
    "shoe": "#1B2A57", "sole": "#F7F5EE", "hair": "#D2AC72", "brow": "#C29B62",
}
ROUGH = {"skin": 0.62, "shirt": 0.88, "shorts": 0.8, "sock": 0.9, "shoe": 0.55, "sole": 0.7, "hair": 0.75, "brow": 0.8}
# толщина ткани над кожей (м): даёт подгибку-кромку на рукавах, подоле, горловине, шортах
THICK = {"skin": 0.0, "shirt": 0.011, "shorts": 0.006, "sock": 0.002, "shoe": 0.02, "sole": 0.026}


def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c) + (1.0,)


def gauss(x, mu, s):
    return math.exp(-0.5 * ((x - mu) / s) ** 2)


def smoothstep(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def ease(t):  # плавный разгон и торможение
    return 0.5 - 0.5 * math.cos(math.pi * min(1, max(0, t)))


# ---------------------------------------------------------------- импорт
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = FPS
    return sc


def import_gltf(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path, merge_vertices=True)
    new = set(bpy.data.objects) - before
    junk = [o for o in new if o.name.startswith("Icosphere")]
    new -= set(junk)
    for o in junk: bpy.data.objects.remove(o)
    return new


def build_base():
    objs = import_gltf(BODY_GLTF)
    arm = next(o for o in objs if o.type == 'ARMATURE')
    arm.name = "Kirill_Rig"; arm.data.name = "Kirill_Rig"
    meshes = [o for o in objs if o.type == 'MESH']
    hobjs = import_gltf(HAIR_GLTF)
    for o in hobjs:
        if o.type == 'MESH':
            o.parent = arm
            for m in o.modifiers:
                if m.type == 'ARMATURE': m.object = arm
            meshes.append(o)
    for o in hobjs:
        if o.type == 'ARMATURE': bpy.data.objects.remove(o)
    # концевые кости *_leaf_* в игре не нужны: их веса (кончики пальцев) отдаём родителям
    leaf_parent = {b.name: b.parent.name for b in arm.data.bones if "_leaf" in b.name}
    for o in meshes:
        for leaf, par in leaf_parent.items():
            g = o.vertex_groups.get(leaf)
            if not g: continue
            pg = o.vertex_groups.get(par) or o.vertex_groups.new(name=par)
            for v in o.data.vertices:
                for e in v.groups:
                    if e.group == g.index: pg.add([v.index], e.weight, 'ADD')
            o.vertex_groups.remove(g)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for eb in [eb for eb in arm.data.edit_bones if eb.name in leaf_parent]:
        arm.data.edit_bones.remove(eb)
    bpy.ops.object.mode_set(mode='OBJECT')
    body = next(o for o in meshes if o.data.materials and o.data.materials[0].name.startswith("MI_Superhero"))
    # части запоминаем атрибутом по материалу, потом материалы заменим
    part_of = {"MI_Superhero_Male": 1, "MI_Eyes": 2, "MI_Hair_1": 3}
    for o in meshes:
        me = o.data
        part = 4 if o is not body and "Hair" in o.name and o.name != "Eyebrows" else None
        a = me.attributes.new("part", 'INT', 'FACE')
        for p in me.polygons:
            mname = me.materials[p.material_index].name if me.materials else ""
            v = part or next((pv for k, pv in part_of.items() if mname.startswith(k)), 1)
            a.data[p.index].value = v
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = "Kirill"; body.data.name = "Kirill"
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    return arm, body


def vweights(obj):
    names = [g.name for g in obj.vertex_groups]
    return [{names[g.group]: g.weight for g in v.groups if g.weight > 1e-4} for v in obj.data.vertices]


def bone_head(arm, name):
    return arm.data.bones[name].head_local.copy()


def bone_tail(arm, name):
    return arm.data.bones[name].tail_local.copy()


# ---------------------------------------------------------------- форма тела
def smile(body, W):
    """Дружелюбное лицо: уголки рта и щёки чуть вверх, брови выше. Ориентиры ищем по геометрии головы."""
    me = body.data
    part = me.attributes["part"]
    pv = {}
    for p in me.polygons:
        for i in p.vertices: pv[i] = part.data[p.index].value
    head = [v for v, w in zip(me.vertices, W) if w.get("Head", 0) > 0.9 and pv.get(v.index) == 1]
    nose = min(head, key=lambda v: v.co.y).co.copy()          # самая передняя точка лица — кончик носа
    mz = nose.z - SMILE["mouth_dz"]
    for v in head:
        d = v.co - nose
        if d.y > 0.06: continue
        ax = abs(d.x)
        k = gauss(v.co.z, mz, 0.009) * gauss(ax, SMILE["corner_x"], 0.009)
        ch = gauss(v.co.z, mz + 0.022, 0.012) * gauss(ax, 0.034, 0.012)
        v.co.z += 0.0042 * k + 0.0018 * ch
        v.co.y += 0.0022 * k - 0.0016 * ch
    for v in me.vertices:
        if pv.get(v.index) == 3: v.co.z += 0.0055


def soften_face(body, W):
    """Мультяшнее: глаза с веками крупнее, мелкий рельеф лица сглажен. Полной перелепки нет."""
    me = body.data
    part = me.attributes["part"]
    pv = {}
    for p in me.polygons:
        for i in p.vertices: pv[i] = part.data[p.index].value
    eyes = [v.co.copy() for v in me.vertices if pv.get(v.index) == 2]
    cl = sum((c for c in eyes if c.x > 0), Vector()) / max(1, sum(1 for c in eyes if c.x > 0))
    cr = sum((c for c in eyes if c.x <= 0), Vector()) / max(1, sum(1 for c in eyes if c.x <= 0))
    for v, w in zip(me.vertices, W):
        if w.get("Head", 0) < 0.5: continue
        c = cl if v.co.x > 0 else cr
        k = 1.0 if pv.get(v.index) == 2 else gauss((v.co - c).length, 0, 0.022)
        v.co = c + (v.co - c) * (1 + (EYE_SCALE - 1) * k)
        if pv.get(v.index) == 1 and v.co.z > c.z:  # верхнее веко вверх — взгляд открытый, не хмурый
            v.co.z += 0.0022 * gauss((v.co - c).length, 0.012, 0.008)
    bm = bmesh.new(); bm.from_mesh(me)
    pl = bm.faces.layers.int["part"]
    face = set()
    for f in bm.faces:
        if f[pl] == 1: face.update(f.verts)
    face = [v for v in face if W[v.index].get("Head", 0) > 0.95 and not v.is_boundary
            and min((v.co - cl).length, (v.co - cr).length) > 0.03]
    for _ in range(3):
        bmesh.ops.smooth_vert(bm, verts=face, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me); bm.free()


def cartoonify(arm, body):
    me = body.data
    W = vweights(body)
    c = bone_head(arm, "Head")
    smile(body, W)
    soften_face(body, W)
    for v, w in zip(me.vertices, W):
        h = w.get("Head", 0.0)
        if h > 0: v.co = c + (v.co - c) * (1 + (HEAD_SCALE - 1) * h)
    # общий масштаб до роста 1.90
    s = HEIGHT / max(v.co.z for v in me.vertices)
    for v in me.vertices: v.co *= s
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for eb in arm.data.edit_bones:
        eb.head *= s; eb.tail *= s
    bpy.ops.object.mode_set(mode='OBJECT')
    # сгладить «супергеройский» рельеф (пресс, вены, бицепс) — мультяшная мягкая форма
    bm = bmesh.new(); bm.from_mesh(me)
    part = bm.faces.layers.int["part"]
    body_verts = set()
    for f in bm.faces:
        if f[part] == 1: body_verts.update(f.verts)
    soft = []
    for v in body_verts:
        w = W[v.index]
        hard = w.get("Head", 0) + sum(x for k, x in w.items() if k.startswith(("hand", "index", "middle", "ring", "pinky", "thumb")))
        if hard < 0.05: soft.append(v)
    soft = [v for v in soft if not v.is_boundary]
    for _ in range(5):
        bmesh.ops.smooth_vert(bm, verts=soft, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    torso = [v for v in soft if sum(W[v.index].get(n, 0) for n in ("pelvis", "spine_01", "spine_02", "spine_03")) > 0.5]
    for _ in range(6):  # остатки пресса и грудных — ещё мягче
        bmesh.ops.smooth_vert(bm, verts=torso, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me); bm.free()
    return s


# ---------------------------------------------------------------- одежда
SKIN, SHIRT, SHORTS, SOCK, SHOE, SOLE = "skin", "shirt", "shorts", "sock", "shoe", "sole"


def landmarks(arm):
    L = {}
    L["neck"] = bone_head(arm, "neck_01"); L["head"] = bone_head(arm, "Head")
    L["clav"] = bone_head(arm, "clavicle_l"); L["up"] = bone_head(arm, "upperarm_l"); L["elbow"] = bone_head(arm, "lowerarm_l")
    L["thigh"] = bone_head(arm, "thigh_l"); L["knee"] = bone_head(arm, "calf_l"); L["ankle"] = bone_head(arm, "foot_l")
    L["pelvis"] = bone_head(arm, "pelvis"); L["sp3"] = bone_head(arm, "spine_03"); L["sp2"] = bone_head(arm, "spine_02"); L["sp1"] = bone_head(arm, "spine_01")
    L["sleeve_x"] = L["up"].x + 0.42 * (L["elbow"].x - L["up"].x)
    L["hem_z"] = L["thigh"].z - 0.015  # выше паха: иначе футболка уходит между ног, как боди
    L["shorts_z"] = L["knee"].z + 0.07
    L["sock_z"] = L["ankle"].z + 0.075
    L["shoe_z"] = L["ankle"].z + 0.012
    L["sole_z"] = 0.038  # толстая игрушечная подошва
    L["neck_co"] = Vector((0, L["neck"].y, L["neck"].z + 0.015))
    L["neck_no"] = Vector((0, -0.42, 1)).normalized()
    return L


def classify(c, L):
    if (c - L["neck_co"]).dot(L["neck_no"]) > 0: return SKIN
    if abs(c.x) > L["sleeve_x"] and c.z > L["hem_z"]: return SKIN
    if c.z > L["hem_z"]: return SHIRT
    if c.z > L["shorts_z"]: return SHORTS
    if c.z > L["sock_z"]: return SKIN
    if c.z > L["shoe_z"]: return SOCK
    if c.z > L["sole_z"]: return SHOE
    return SOLE


def dress(arm, body):
    me = body.data
    L = landmarks(arm)
    bm = bmesh.new(); bm.from_mesh(me)
    part = bm.faces.layers.int["part"]
    deform = bm.verts.layers.deform.active
    names = [g.name for g in body.vertex_groups]
    gi = {n: i for i, n in enumerate(names)}

    def body_geom():
        fs = [f for f in bm.faces if f[part] == 1]
        es = {e for f in fs for e in f.edges}; vs = {v for f in fs for v in f.verts}
        return fs + list(es) + list(vs)

    # чистые кромки: режем сетку плоскостями
    planes = [(L["neck_co"], L["neck_no"])]
    for sx in (1, -1):
        planes.append((Vector((sx * L["sleeve_x"], 0, 0)), Vector((1, 0, 0))))
    for z in (L["hem_z"], L["shorts_z"], L["sock_z"], L["shoe_z"], L["sole_z"]):
        planes.append((Vector((0, 0, z)), Vector((0, 0, 1))))
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=body_geom(), dist=1e-5, plane_co=co, plane_no=no)

    # кроссовки: убрать пальцы ног, сделать обувь округлой
    foot = [v for v in bm.verts if v.co.z < L["shoe_z"] + 0.01 and any(f[part] == 1 for f in v.link_faces)]
    for _ in range(12):
        bmesh.ops.smooth_vert(bm, verts=foot, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=False)

    reg = {}
    for f in bm.faces:
        reg[f] = classify(f.calc_center_median(), L) if f[part] == 1 else {2: "eyes", 3: "brow", 4: "hair"}[f[part]]

    # толщина ткани: разрезать по границам регионов разной толщины, приподнять, перекрыть щель кромкой
    def th(r): return THICK.get(r, 0.0)
    border = [e for e in bm.edges if len(e.link_faces) == 2 and th(reg[e.link_faces[0]]) != th(reg[e.link_faces[1]])]
    bmesh.ops.split_edges(bm, edges=border)
    bm.normal_update()
    vreg = {}
    for f in bm.faces:
        for v in f.verts: vreg[v] = reg[f]
    bverts = [v for v in bm.verts if v.is_boundary and v in vreg]
    kd = kdtree.KDTree(len(bverts))
    for i, v in enumerate(bverts): kd.insert(v.co, i)
    kd.balance()
    twin = {}
    for v in bverts:
        for co, i, d in kd.find_range(v.co, 1e-6):
            u = bverts[i]
            if u is not v and th(vreg[u]) != th(vreg[v]): twin[v] = u
    new_co = {}
    for v, r in vreg.items():
        t = th(r)
        if t:
            n = v.normal.copy()
            if v.co.z < 0.012: n.z = max(n.z, 0.0)  # подошва не уходит под пол
            new_co[v] = v.co + n * t
    for v, co in new_co.items(): v.co = co
    caps = []
    for e in [e for e in bm.edges if e.is_boundary]:
        a, b = e.verts
        if a not in twin or b not in twin or th(vreg[a]) <= th(vreg[twin[a]]): continue
        lp = e.link_loops[0]
        v0, v1 = lp.vert, lp.link_loop_next.vert
        try:
            f = bm.faces.new((v1, v0, twin[v0], twin[v1]))
        except ValueError:
            continue
        reg[f] = vreg[a]; f[part] = 1; caps.append(f)
    bm.normal_update()

    # принт: грудь и спина — отдельные слои поверх футболки со своей развёрткой
    uv = bm.loops.layers.uv.active
    z_top = L["clav"].z - 0.055
    decal = []
    FW, FH = 0.25, 0.125    # физический размер верхней половины текстуры (грудь): надпись ≈ 21 см, на 190 кг целиком спереди
    BS = 0.36               # нижний левый квадрат (спина): знак ≈ 18 см
    for f in [f for f in bm.faces if reg[f] == SHIRT]:
        n = f.normal
        # по вертикали грань целиком в своей половине текстуры (иначе залезет в соседний рисунок),
        # по горизонтали хватит одной вершины: за краем u — прозрачные поля текстуры
        front = n.y < 0.3 and all(v.co.z > z_top - FH for v in f.verts) and any(v.co.z < z_top and abs(v.co.x) < FW / 2 for v in f.verts)
        back = n.y > 0.25 and all(z_top - BS < v.co.z < z_top for v in f.verts) and any(abs(v.co.x) < BS / 2 for v in f.verts)
        if front or back: decal.append((f, front))
    dup = bmesh.ops.duplicate(bm, geom=[f for f, _ in decal])
    fmap = dup["face_map"]
    moved = set()
    for f, front in decal:
        nf = fmap[f]
        reg[nf] = "print"
        for lp in nf.loops:
            co = lp.vert.co
            if front:
                lp[uv].uv = (0.5 + co.x / FW, 0.5 + 0.5 * (co.z - (z_top - FH)) / FH)
            else:
                lp[uv].uv = (0.25 - 0.5 * co.x / BS, 0.5 * (co.z - (z_top - BS)) / BS)
            if lp.vert not in moved:
                moved.add(lp.vert)
    bm.normal_update()
    for v in moved: v.co += v.normal * 0.0025
    for f in bm.faces:
        if f not in reg: reg[f] = SKIN

    # материалы
    order = [SKIN, SHIRT, SHORTS, SOCK, SHOE, SOLE, "hair", "brow", "eyes", "print"]
    for f in bm.faces:
        f.material_index = order.index(reg[f]); f.smooth = True
    me.materials.clear()  # сначала слоты, потом сетка: clear() обнуляет индексы граней
    for name in order: me.materials.append(make_material(name))
    bm.to_mesh(me); bm.free()
    return L


def make_material(name):
    m = bpy.data.materials.new("M_" + name.capitalize())
    m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes["Principled BSDF"]
    if name in COL:
        bsdf.inputs["Base Color"].default_value = srgb(COL[name])
        bsdf.inputs["Roughness"].default_value = ROUGH[name]
    elif name == "eyes":
        img = bpy.data.images.load(os.path.join(BASE, "Base Characters", "Textures", "T_Eye_Brown.png"))
        tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = img
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.25
    elif name == "print":
        img = bpy.data.images.load(PRINT_PNG)
        tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = img; tex.extension = 'EXTEND'  # glTF: CLAMP_TO_EDGE
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        rnd = nt.nodes.new("ShaderNodeMath"); rnd.operation = 'ROUND'
        nt.links.new(tex.outputs["Alpha"], rnd.inputs[0])
        nt.links.new(rnd.outputs[0], bsdf.inputs["Alpha"])
        bsdf.inputs["Roughness"].default_value = 0.8
    bsdf.inputs["Metallic"].default_value = 0.0
    m.use_backface_culling = True  # в glTF doubleSided=false: вдвое меньше работы фрагментам
    m.diffuse_color = srgb(COL[name]) if name in COL else ((0.9, 0.9, 0.9, 1) if name == "eyes" else (0.02, 0.02, 0.03, 1))
    return m


# ---------------------------------------------------------------- морф heavy (190 кг)
def closest_on_segment(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return a + ab * t


def add_heavy(arm, body, L):
    me = body.data
    W = vweights(body)
    body.shape_key_add(name="Basis", from_mix=False)
    sk = body.shape_key_add(name="heavy", from_mix=False)
    spine = sorted([bone_head(arm, n) for n in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01")], key=lambda v: v.z)

    def axis_y(z):
        for a, b in zip(spine, spine[1:]):
            if z <= b.z: return a.y + (b.y - a.y) * smoothstep(a.z, b.z, z) if b.z > a.z else a.y
        return spine[-1].y

    pz = L["pelvis"].z
    navel = pz + 0.13
    chest = L["sp3"].z + 0.02
    seg = {}
    for side in ("l", "r"):
        for b, nxt in (("upperarm", "lowerarm"), ("lowerarm", "hand"), ("thigh", "calf"), ("calf", "foot")):
            seg[f"{b}_{side}"] = (bone_head(arm, f"{b}_{side}"), bone_head(arm, f"{nxt}_{side}"))
    seg["neck_01"] = (bone_head(arm, "neck_01"), bone_head(arm, "Head"))
    amount = {"upperarm": 0.056, "lowerarm": 0.03, "thigh": 0.096, "calf": 0.055, "neck_01": 0.04}
    head = L["head"]

    def torso(co):
        d = Vector((co.x, co.y - axis_y(co.z), 0))
        if d.length < 1e-6: return Vector()
        d.normalize()
        front, back, side = max(0, -d.y), max(0, d.y), abs(d.x)
        z = co.z
        # «груша»: вверх длинный пологий переход в грудь и бока, вниз — полнее и короче, без колец и полок
        zc = navel - 0.03
        prof = gauss(z, zc, 0.30 if z > zc else 0.16)
        r = prof * (0.08 + 0.145 * front ** 1.1 + 0.055 * side + 0.06 * back)  # бока уже — там висят руки
        r += 0.07 * gauss(z, chest, 0.13) * front
        r += 0.06 * gauss(z, pz - 0.08, 0.12) * back
        r += 0.07 * gauss(z, pz - 0.05, 0.12) * side
        off = d * r
        off.z -= 0.03 * gauss(z, navel - 0.06, 0.12) * front ** 1.2  # низ живота мягко опускается
        off.z += 0.03 * gauss(z, chest + 0.12, 0.08)                  # плечи «округляются»
        return off

    def limb(co, name):
        a, b = seg[name]
        p = closest_on_segment(co, a, b)
        r = co - p
        if r.length < 1e-6: return Vector()
        r.normalize()
        k = amount[name.split("_")[0] if name != "neck_01" else name]
        if name.startswith(("thigh", "calf")):
            side = 1 if a.x > 0 else -1
            if r.x * side < 0: r.x *= 0.45         # меньше внутрь — бёдра не слипаются
            k *= smoothstep(b.z - 0.02, a.z, co.z) * 0.6 + 0.4 if name.startswith("calf") else 1
        return r * k

    def face(co):
        off = Vector()
        rel = co - head
        if rel.z < 0.09:  # щёки и второй подбородок
            off.x += 0.016 * math.copysign(1, rel.x) * gauss(rel.z, 0.06, 0.03) * smoothstep(0.02, 0.07, abs(rel.x))
            ch = gauss(rel.z, 0.02, 0.045) * smoothstep(0.02, -0.08, rel.y) * gauss(rel.x, 0, 0.07)  # мягкий второй подбородок
            off.y -= 0.016 * ch; off.z -= 0.008 * ch
        return off

    torso_bones = {"pelvis", "spine_01", "spine_02", "spine_03"}
    ARM_PARTS = ("upperarm", "lowerarm", "hand", "index", "middle", "ring", "pinky", "thumb")
    LEG_PARTS = ("thigh", "calf", "foot", "ball")
    x_sh = abs(bone_head(arm, "upperarm_l").x)
    hip_z = bone_head(arm, "thigh_l").z
    x_wr = abs(bone_head(arm, "hand_l").x)
    ank_z = bone_head(arm, "foot_l").z
    print(f"REPORT hand_r shear at heavy=1: {ARM_SHEAR * (x_wr - x_sh):.3f} m (bind +Z)")
    out = []
    for v, w in zip(me.vertices, W):
        co = v.co
        tot = sum(w.values()) or 1
        off = Vector()
        for name, x in w.items():
            x /= tot
            if name in torso_bones: off += torso(co) * x
            elif name.startswith("clavicle"): off += torso(co) * x * 0.7
            elif name.startswith("thigh"):
                # верх бедра плавно перенимает форму живота — иначе на подоле «карниз»
                t = 0.75 * smoothstep(seg[name][0].z - 0.24, seg[name][0].z + 0.02, co.z)
                off += (limb(co, name) * (1 - t) + torso(co) * t) * x
            elif name in seg: off += limb(co, name) * x
            elif name == "Head": off += face(co) * x
        sx = 1 if co.x > 0 else -1
        sfx = "_l" if sx > 0 else "_r"
        wa = sum(x for n, x in w.items() if n.endswith(sfx) and n.startswith(ARM_PARTS)) / tot
        if wa:  # bind-«вверх» у опущенной руки = «от тела»: сдвиг по Z растёт от плеча к кисти
            off.z += ARM_SHEAR * min(max(0.0, abs(co.x) - x_sh), x_wr - x_sh) * wa
        wl = sum(x for n, x in w.items() if n.endswith(sfx) and n.startswith(LEG_PARTS)) / tot
        if wl:
            off.x += sx * LEG_SHEAR * min(max(0.0, hip_z - co.z), hip_z - ank_z) * wl  # ниже щиколотки — как щиколотка
        out.append(co + off)
    # 90 кг на 190 см — не худой: базовая форма берёт часть «тяжёлой»
    for i, (v, co) in enumerate(zip(me.vertices, out)):
        base = v.co + (co - v.co) * BASE_BULK
        sk.data[i].co = co
        me.shape_keys.key_blocks["Basis"].data[i].co = base
        v.co = base
    sk.slider_min = 0.0; sk.slider_max = 1.0


# ---------------------------------------------------------------- анимации
class Rig:
    """Своя FK по rest-матрицам — чтобы строить позы в пространстве арматуры (aim/IK) без depsgraph."""

    def __init__(self, arm, loc_scale):
        self.arm = arm; self.s = loc_scale
        depth = lambda b: 0 if not b.parent else 1 + depth(b.parent)
        self.bones = [b.name for b in sorted(arm.data.bones, key=depth)]  # родители раньше детей
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}
        self.rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
        self.rel = {n: (self.rest[p].inverted() @ self.rest[n] if p else self.rest[n]) for n, p in self.parent.items()}
        self.length = {b.name: b.length for b in arm.data.bones}

    def fk(self, pose):
        M = {}
        for n in self.bones:  # bones идут от родителя к детям
            loc, rot = pose[n]
            B = Matrix.Translation(loc) @ rot.to_matrix().to_4x4()
            p = self.parent[n]
            M[n] = (M[p] if p else Matrix()) @ self.rel[n] @ B
        return M

    def frame_rot(self, M, n):
        p = self.parent[n]
        return ((M[p] if p else Matrix()) @ self.rel[n]).to_quaternion()

    def rotate_world(self, pose, n, q):
        """Повернуть кость n на q (в пространстве арматуры) вокруг её головы."""
        M = self.fk(pose)
        F = self.frame_rot(M, n)
        loc, rot = pose[n]
        pose[n] = (loc, F.inverted() @ q @ F @ rot)

    def aim(self, pose, n, target, amount=1.0):
        M = self.fk(pose)
        cur = (M[n].to_quaternion() @ Vector((0, 1, 0))).normalized()
        q = cur.rotation_difference(target.normalized())
        if amount < 1: q = Quaternion().slerp(q, amount)
        self.rotate_world(pose, n, q)

    def set_world_rot(self, pose, n, R):
        M = self.fk(pose)
        F = self.frame_rot(M, n)
        loc, _ = pose[n]
        pose[n] = (loc, F.inverted() @ R)

    def translate_world(self, pose, n, d):
        M = self.fk(pose)
        F = self.frame_rot(M, n)
        loc, rot = pose[n]
        pose[n] = (loc + F.inverted() @ d, rot)

    def head(self, pose, n):
        return self.fk(pose)[n].translation.copy()

    def two_bone_ik(self, pose, up, lo, end, target, pole):
        """Колено/локоть: up->lo->end в target, сгиб в сторону pole."""
        M = self.fk(pose)
        a = M[up].translation; la = self.length[up]; lb = self.length[lo]
        d = target - a
        dist = min(d.length, la + lb - 1e-4)
        d.normalize()
        cos_a = (la * la + dist * dist - lb * lb) / (2 * la * dist)
        ang = math.acos(max(-1, min(1, cos_a)))
        side = (pole - d * pole.dot(d)).normalized()
        knee = a + (d * math.cos(ang) + side * math.sin(ang)) * la
        self.aim(pose, up, knee - a)
        M = self.fk(pose)
        self.aim(pose, lo, target - M[lo].translation)


def channelbag(action):
    return anim_utils.action_get_channelbag_for_slot(action, action.slots[0])


class Clip:
    def __init__(self, action, rig):
        self.rig = rig
        self.fc = {}
        for f in channelbag(action).fcurves:
            if not f.data_path.startswith('pose.bones["'): continue
            bone = f.data_path.split('"')[1]; prop = f.data_path.rsplit(".", 1)[1]
            self.fc[(bone, prop, f.array_index)] = f
        self.start, self.end = action.frame_range

    def pose(self, t):
        t = min(max(t, self.start), self.end)
        P = {}
        for n in self.rig.bones:
            g = lambda prop, i, dv: self.fc[(n, prop, i)].evaluate(t) if (n, prop, i) in self.fc else dv
            loc = Vector([g("location", i, 0.0) for i in range(3)]) * self.rig.s
            rot = Quaternion([g("rotation_quaternion", i, 1.0 if i == 0 else 0.0) for i in range(4)]).normalized()
            P[n] = (loc, rot)
        return P


def blend(P, Q, a):
    if a <= 0: return {n: (l.copy(), r.copy()) for n, (l, r) in P.items()}
    if a >= 1: return {n: (l.copy(), r.copy()) for n, (l, r) in Q.items()}
    out = {}
    for n in P:
        l1, r1 = P[n]; l2, r2 = Q[n]
        if r1.dot(r2) < 0: r2 = -r2
        out[n] = (l1.lerp(l2, a), r1.slerp(r2, a))
    return out


def copy_bones(dst, src, prefixes):
    for n in dst:
        if n.startswith(prefixes): dst[n] = (src[n][0].copy(), src[n][1].copy())


def write_action(arm, name, frames):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    slot = act.slots.new(id_type='OBJECT', name=arm.name)
    layer = act.layers.new("Layer"); strip = layer.strips.new(type='KEYFRAME')
    cb = strip.channelbag(slot, ensure=True)
    for n in frames[0]:
        # смещения пишем только для root/pelvis: у остальных костей их в клипах нет
        props = (("location", 3), ("rotation_quaternion", 4)) if n in ("root", "pelvis") else (("rotation_quaternion", 4),)
        for prop, k in props:
            for i in range(k):
                vals = [(fr[n][0] if prop == "location" else fr[n][1])[i] for fr in frames]
                fc = cb.fcurves.new(f'pose.bones["{n}"].{prop}', index=i, group_name=n)
                fc.keyframe_points.add(len(vals))
                co = []
                for f, v in enumerate(vals): co += [f, v]
                fc.keyframe_points.foreach_set("co", co)
                for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
                fc.update()
    # непрерывность кватернионов (без переворотов знака между кадрами)
    return act


def fix_quat_sign(frames):
    for n in frames[0]:
        prev = frames[0][n][1]
        for fr in frames[1:]:
            l, r = fr[n]
            if prev.dot(r) < 0: fr[n] = (l, -r)
            prev = fr[n][1]
    return frames


def segment(clip, a, b, speed=1.0):
    n = max(2, int(round((b - a) / speed)) + 1)
    return [clip.pose(a + (b - a) * i / (n - 1)) for i in range(n)]


def concat(*segs, xfade=3):
    out = list(segs[0])
    for s in segs[1:]:
        k = min(xfade, len(out), len(s))
        for i in range(k):
            a = (i + 1) / (k + 1)
            out[len(out) - k + i] = blend(out[len(out) - k + i], s[i], ease(a))
        out += s[k:]
    return out


def build_clips(arm, s):
    before = set(bpy.data.objects)
    for p in UAL: bpy.ops.import_scene.gltf(filepath=p)
    for o in set(bpy.data.objects) - before: bpy.data.objects.remove(o)
    src = {a.name: a for a in bpy.data.actions}
    rig = Rig(arm, s)
    C = {k: Clip(src[k], rig) for k in (
        "Idle_Loop", "Jog_Fwd_Loop", "Sprint_Loop", "Jump_Start", "Jump_Land", "Slide_Start", "Slide_Loop", "Slide_Exit",
        "Hit_Knockback", "LayToIdle", "Crouch_Fwd_Loop", "Consume", "Sitting_Idle_Loop", "Hit_Chest")}
    full = lambda k: segment(C[k], C[k].start, C[k].end)
    idle0 = C["Idle_Loop"].pose(0)
    fist = C["Jog_Fwd_Loop"].pose(0)
    FINGERS = ("index", "middle", "ring", "pinky", "thumb")
    UP = Vector((0, 0, 1)); FWD = Vector((0, -1, 0))
    foot_l0, foot_r0 = rig.head(idle0, "foot_l"), rig.head(idle0, "foot_r")
    clips = {}

    clips["Idle"] = full("Idle_Loop")
    clips["Run"] = full("Jog_Fwd_Loop")
    clips["Sprint"] = full("Sprint_Loop")
    clips["Jump"] = concat(segment(C["Jump_Start"], 6, 40, 1.3), segment(C["Jump_Land"], 0, 26, 1.3), xfade=4)
    clips["Slide"] = concat(segment(C["Slide_Start"], 4, 25, 1.15), segment(C["Slide_Loop"], 0, 14, 1.15),
                            segment(C["Slide_Exit"], 0, 15, 1.15), xfade=3)
    clips["Fall"] = full("Hit_Knockback")
    clips["GetUp"] = full("LayToIdle")
    clips["Sneak"] = full("Crouch_Fwd_Loop")
    clips["Eat"] = full("Consume")
    clips["Sit"] = full("Sitting_Idle_Loop")

    # --- уклон на соседнюю колею: бег + крен корпуса + подскок, 0.4 с
    def strafe(sign):
        jog = C["Jog_Fwd_Loop"]; n = 13; out = []
        for i in range(n):
            t = i / (n - 1); P = jog.pose(jog.start + (jog.end - jog.start) * t * 0.6)
            k = math.sin(math.pi * t)
            rig.rotate_world(P, "pelvis", Quaternion(FWD, -sign * math.radians(13) * k))
            rig.rotate_world(P, "spine_02", Quaternion(FWD, sign * math.radians(6) * k))
            rig.rotate_world(P, "neck_01", Quaternion(FWD, sign * math.radians(5) * k))
            rig.translate_world(P, "pelvis", Vector((0, 0, 0.06 * k)))
            for side, sg in (("l", 1), ("r", -1)):  # руки разводятся для баланса
                rig.rotate_world(P, f"upperarm_{side}", Quaternion(FWD, sg * math.radians(18) * k))
            out.append(P)
        return out
    clips["StrafeL"] = strafe(1)
    clips["StrafeR"] = strafe(-1)

    # --- поза-конструктор: таз вниз/назад, наклон, ноги IK к исходным стопам
    def crouch(P, drop, back, lean, arms=None, fwd_arms=0.0):
        rig.translate_world(P, "pelvis", Vector((0, back, -drop)))
        rig.rotate_world(P, "spine_01", Quaternion(Vector((1, 0, 0)), math.radians(lean * 0.6)))
        rig.rotate_world(P, "spine_03", Quaternion(Vector((1, 0, 0)), math.radians(lean * 0.4)))
        rig.rotate_world(P, "neck_01", Quaternion(Vector((1, 0, 0)), -math.radians(lean * 0.5)))
        for side, tgt in (("l", foot_l0), ("r", foot_r0)):
            sx = 1 if side == "l" else -1
            foot_R = rig.fk(idle0)[f"foot_{side}"].to_quaternion()
            rig.two_bone_ik(P, f"thigh_{side}", f"calf_{side}", f"foot_{side}", tgt, Vector((sx * 0.25, -1, 0)))
            rig.set_world_rot(P, f"foot_{side}", foot_R)
        if arms:
            for side in ("l", "r"):
                sx = 1 if side == "l" else -1
                rig.aim(P, f"upperarm_{side}", Vector((sx * arms[0].x, arms[0].y, arms[0].z)))
                rig.aim(P, f"lowerarm_{side}", Vector((sx * arms[1].x, arms[1].y, arms[1].z)))
        return P

    # --- присед (тренировка): 1.2 с цикл
    sq = []
    for i in range(36):
        k = ease(1 - abs(1 - 2 * i / 36))
        P = C["Idle_Loop"].pose(i * 2)
        arm_dir = Vector((0.12, -1, -0.05)) * k + Vector((0.08, -0.15, -1)) * (1 - k)
        crouch(P, 0.40 * k, 0.13 * k, 28 * k, (arm_dir, arm_dir))
        sq.append(P)
    clips["Squat"] = sq

    # --- берпі: стоя -> упор присев -> планка -> упор присев -> прыжок руки вверх -> стоя (1.7 с)
    def pose_stand(): return blend(idle0, idle0, 0)
    def pose_low():
        return crouch(pose_stand(), 0.62, 0.10, 58, (Vector((0.15, -0.25, -1)), Vector((0.05, -0.1, -1))))
    def pose_plank():
        P = pose_stand()
        for side in ("l", "r"):
            sx = 1 if side == "l" else -1
            rig.aim(P, f"upperarm_{side}", Vector((sx * 0.12, -1, 0.0)))
            rig.aim(P, f"lowerarm_{side}", Vector((sx * 0.05, -1, 0.0)))
            M = rig.fk(P)
            rig.set_world_rot(P, f"foot_{side}", Quaternion(Vector((1, 0, 0)), math.radians(-35)) @ M[f"foot_{side}"].to_quaternion())
        # наклонить всё тело на 68° вперёд (кость root), потом поставить ладони в точку упора
        rig.rotate_world(P, "root", Quaternion(Vector((1, 0, 0)), math.radians(68)))
        # руки в пол: сдвинуть тело так, чтобы ладони стояли там же, где в упоре присев
        low = pose_low(); Ml = rig.fk(low); Mp = rig.fk(P)
        hand_low = (Ml["hand_l"].translation + Ml["hand_r"].translation) / 2
        hand_p = (Mp["hand_l"].translation + Mp["hand_r"].translation) / 2
        d = hand_low - hand_p
        rig.translate_world(P, "root", d)
        return P
    def pose_air():
        P = pose_stand()
        rig.translate_world(P, "pelvis", Vector((0, 0, 0.22)))
        for side in ("l", "r"):
            sx = 1 if side == "l" else -1
            rig.aim(P, f"upperarm_{side}", Vector((sx * 0.3, -0.1, 1)))
            rig.aim(P, f"lowerarm_{side}", Vector((sx * 0.2, -0.05, 1)))
            M = rig.fk(P)
            rig.set_world_rot(P, f"foot_{side}", Quaternion(Vector((1, 0, 0)), math.radians(-25)) @ M[f"foot_{side}"].to_quaternion())
        return P
    keys = [(0, pose_stand()), (9, pose_low()), (17, pose_plank()), (22, pose_plank()), (30, pose_low()),
            (39, pose_air()), (44, pose_stand()), (50, pose_stand())]
    bur = []
    for f in range(51):
        for (f0, P0), (f1, P1) in zip(keys, keys[1:]):
            if f0 <= f <= f1:
                bur.append(blend(P0, P1, ease((f - f0) / (f1 - f0)))); break
    clips["Burpee"] = bur

    # --- помахать правой рукой: 1.5 с цикл
    OPEN = {n: (Vector(), Quaternion()) for n in rig.bones if n.startswith(FINGERS)}  # rest = открытая ладонь
    wv = []
    for i in range(45):
        P = C["Idle_Loop"].pose(i)
        a = math.radians(26) * math.sin(2 * math.pi * i / 15)
        for n, v in OPEN.items():
            if n.endswith("_r"): P[n] = (v[0].copy(), v[1].copy())
        rig.aim(P, "upperarm_r", Vector((-0.86, -0.22, 0.46)))
        rig.aim(P, "lowerarm_r", Quaternion(Vector((0, -1, 0)), a) @ Vector((-0.12, -0.25, 1)))
        rig.rotate_world(P, "neck_01", Quaternion(Vector((0, 0, 1)), math.radians(-6)))
        wv.append(P)
    clips["Wave"] = wv

    # --- радость: руки «V» с кулаками, подпрыгивания, 1 с цикл
    ce = []
    for i in range(30):
        P = C["Idle_Loop"].pose(i)
        b = abs(math.sin(math.pi * i / 15))
        copy_bones(P, fist, tuple(f + "_" for f in FINGERS))
        crouch(P, 0.07 * (1 - b), 0.0, 4 * (1 - b))
        rig.translate_world(P, "pelvis", Vector((0, 0, 0.05 * b)))
        pump = math.radians(12) * math.sin(2 * math.pi * i / 15)
        for side in ("l", "r"):
            sx = 1 if side == "l" else -1
            rig.aim(P, f"upperarm_{side}", Quaternion(Vector((0, -1, 0)), -sx * pump) @ Vector((sx * 0.5, -0.12, 0.86)))
            rig.aim(P, f"lowerarm_{side}", Vector((sx * 0.22, -0.2, 0.95)))
        rig.rotate_world(P, "neck_01", Quaternion(Vector((1, 0, 0)), math.radians(-10)))
        ce.append(P)
    clips["Celebrate"] = ce

    # --- спіймав: вздрогнул -> руки вверх «здаюсь», дрожь; 1.4 с, последний кадр держать
    ca = []
    hit = C["Hit_Chest"]
    for i in range(42):
        P = hit.pose(min(i, hit.end))
        k = ease((i - 6) / 10)
        Q = blend(P, P, 0)
        for n, v in OPEN.items(): Q[n] = (v[0].copy(), v[1].copy())
        for side in ("l", "r"):
            sx = 1 if side == "l" else -1
            rig.aim(Q, f"upperarm_{side}", Vector((sx * 0.85, -0.25, 0.42)))
            rig.aim(Q, f"lowerarm_{side}", Vector((sx * 0.08, -0.15, 1)))
        rig.rotate_world(Q, "spine_02", Quaternion(Vector((1, 0, 0)), math.radians(-8)))
        rig.translate_world(Q, "pelvis", Vector((0, 0.03, -0.03)))
        tr = math.radians(1.6) * math.sin(i * 2.3) * (1 - ease((i - 30) / 12))
        rig.rotate_world(Q, "spine_03", Quaternion(Vector((0, 0, 1)), tr))
        ca.append(blend(P, Q, k))
    clips["Caught"] = ca

    # руки, опущенные вдоль тела, чуть отводим во всех клипах — на любой фигуре не прилипают к бокам
    for frames in clips.values():
        for P in frames:
            for side, sg in (("l", -1), ("r", 1)):
                M = rig.fk(P)
                d = (M[f"upperarm_{side}"].to_quaternion() @ Vector((0, 1, 0))).normalized()
                k = smoothstep(0.3, 0.9, -d.z)
                if k: rig.rotate_world(P, f"upperarm_{side}", Quaternion(Vector((0, 1, 0)), sg * math.radians(CLIP_ARM_OUT) * k))
    for name, frames in clips.items():
        write_action(arm, name, fix_quat_sign(frames))
    for a in src.values(): bpy.data.actions.remove(a)
    return list(clips)


# ---------------------------------------------------------------- экспорт
def export(arm, body):
    for o in list(bpy.data.objects):
        if o not in (arm, body): bpy.data.objects.remove(o)
    arm.animation_data_create(); arm.animation_data.action = None
    body.data.shape_keys.key_blocks["heavy"].value = 0.0
    want = dict(
        filepath=OUT, export_format='GLB', export_animation_mode='ACTIONS', export_animations=True,
        export_morph=True, export_morph_normal=True, export_morph_tangent=False, export_skins=True,
        export_def_bones=False, export_optimize_animation_size=True, export_image_format='WEBP',
        export_image_quality=88, export_yup=True, export_apply=False, export_texcoords=True, export_normals=True,
        export_tangents=False, export_materials='EXPORT', export_cameras=False, export_lights=False,
        export_extras=False, export_force_sampling=True, export_reset_pose_bones=True, export_anim_slide_to_zero=True,
        export_vertex_color='NONE', export_all_influences=False,
    )
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in props})


def report(arm, body):
    me = body.data
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    zs = [v.co.z for v in me.vertices]
    print(f"REPORT verts={len(me.vertices)} tris={tris} height={max(zs):.3f} bones={len(arm.data.bones)} "
          f"mats={[m.name for m in me.materials]} actions={[a.name for a in bpy.data.actions]}")


def main():
    reset()
    arm, body = build_base()
    stage = int(opt.get("stage", 99))
    if stage >= 1: s = cartoonify(arm, body)
    if stage < 2:
        bpy.ops.wm.save_as_mainfile(filepath=opt["blend"]); return
    L = dress(arm, body)
    add_heavy(arm, body, L)
    clips = build_clips(arm, s)
    report(arm, body)
    if opt.get("blend"): bpy.ops.wm.save_as_mainfile(filepath=opt["blend"])
    export(arm, body)
    print("OK", OUT)


if __name__ == "__main__":  # build_kirill_scan.py импортирует функции отсюда
    main()
