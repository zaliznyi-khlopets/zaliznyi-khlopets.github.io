# Кирилл S3c: тело Quaternius (нормальная анатомия на 90 кг, как у S3) + голова со скана (узнаваемое лицо S3b).
#
#   blender -b --python tools/blender/build_kirill_q.py -- --vendor <vendor> --head <scan_raw.glb> --out <raw.glb>
#           [--ref ref2.png] [--preview <dir>]
#
# scan_raw.glb — выход build_kirill_scan.py с --noclips 1 (голова, морф heavy, веса).
# Шея и голова тела удаляются до ворота, шея скана уходит под ворот футболки — шва не видно.
# Морф heavy у головы — свой (щёки, второй подбородок скана); на 90 кг под челюстью вырезается шея.
# ref2.png (prep_ref.py) — картинка для текстуры головы: лицо с фото, волосы — фактура волос с той же картинки.
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_kirill as K  # noqa: E402

opt = K.opt
LIFT = 0.045    # м на 90 кг (на 190 — меньше): голова выше над воротом — между подбородком и воротом видна шея
SINK = 0.06     # м: шея скана ниже самого узкого места — её низ уходит под ворот футболки


def parts(me):
    a = me.attributes["part"]
    pv = {}
    for p in me.polygons:
        for i in p.vertices: pv[i] = a.data[p.index].value
    return pv


def import_head(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = set(bpy.data.objects) - before
    arm = next(o for o in new if o.type == 'ARMATURE')
    mesh = max((o for o in new if o.type == 'MESH'), key=lambda o: len(o.data.vertices))  # в файле бывает служебная икосфера
    mw = mesh.matrix_world.copy()
    mesh.parent = None
    for m in list(mesh.modifiers): mesh.modifiers.remove(m)
    mesh.data.transform(mw, shape_keys=True)
    mesh.matrix_world = Matrix()
    # нормали из glTF — «свои» у каждой вершины и после выреза шеи смотрят как у старой формы (тёмные полосы под
    # челюстью): убираем, нормали считаются по новой форме, гладко
    bpy.ops.object.select_all(action='DESELECT'); mesh.select_set(True); bpy.context.view_layer.objects.active = mesh
    if mesh.data.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
    mesh.data.shade_smooth()
    return arm, mesh


def bisect_keep_above(bm, z, faces):
    geom = list(faces) + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
    bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=(0, 0, z), plane_no=(0, 0, 1))


def srgb2lin(c):
    c = np.asarray(c, float)
    return np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)


# низ подбородка на ref2 (T-поза ×2, prep_ref.py), строка px. На фото шеи не видно — подбородок упирается
# в ворот; ниже этой строки на модели — чистая кожа шеи, а не растянутый подбородок с фото.
ROW_MOUTH, ROW_CHIN_END = 330, 428   # рот и подбородок до тёмной полосы щетины под ним
HAIR_UP = 0.006   # м: объём короткой стрижки над черепом (без него голова читается лысой)


def hair_line(zw, hh, ny):
    """Нижняя граница волос по направлению нормали: спереди — линия лба (её даёт фото), на висках — над ушами,
    на затылке — до верха шеи."""
    return zw + hh * np.interp(ny, [-1.0, -0.3, 0.0, 0.3, 1.0], [0.5, 0.42, 0.18, -0.45, -0.6])


def retex_head(sc, ref_path, size, z_neck=-9.0, z_chin=None):
    """Своя развёртка и текстура только для головы. В развёртке скана лицо занимало ~80 px, а макушка и виски —
    сырые пятна TRELLIS. Здесь: лицо — проекция фронтальной картинки (ref2: ×2 и брови); волосы — по всей голове
    с объёмом и фактурой; кожа вне проекции — чистый тон с той же картинки; под челюстью — тень, чтобы подбородок
    не сливался с шеей. Совмещение с картинкой: строка ушей (самая широкая) и макушка — по X и Z отдельно."""
    me = sc.data
    co = np.array([v.co[:] for v in me.vertices])
    top_m = co[:, 2].max()
    best = (0, 0, 0)
    for z in np.arange(top_m - 0.30, top_m, 0.002):
        sel = co[np.abs(co[:, 2] - z) < 0.002]
        if len(sel) > 2 and np.ptp(sel[:, 0]) > best[0]:
            best = (np.ptp(sel[:, 0]), (sel[:, 0].max() + sel[:, 0].min()) / 2, z)
    hw_m, cx_m, zw_m = best
    hh = top_m - zw_m
    ssn = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))

    # объём стрижки: вершины в зоне волос — наружу по нормали, во всех формах одинаково
    vn = np.array([v.normal[:] for v in me.vertices])
    hw_v = ssn(-0.01, 0.015, co[:, 2] - hair_line(zw_m, hh, vn[:, 1])) * ssn(-0.3, 0.2, vn[:, 2] + 0.25)
    off = vn * (HAIR_UP * hw_v)[:, None]
    for kb in (me.shape_keys.key_blocks if me.shape_keys else []):
        for d, o in zip(kb.data, off): d.co += Vector(o)
    for v, o in zip(me.vertices, off): v.co += Vector(o)

    img = bpy.data.images.load(ref_path)
    W, Hh = img.size
    px = np.array(img.pixels[:]).reshape(Hh, W, 4)[::-1]
    mask = px[:, :, :3].max(2) > 0.1
    rows = np.nonzero(mask.any(1))[0]
    t_img, b_img = rows[0], rows[-1]
    win = int(0.115 * (b_img - t_img))
    widths = []
    for r in range(t_img, t_img + win):
        idx = np.nonzero(mask[r])[0]
        widths.append((idx.max() - idx.min() + 1, (idx.max() + idx.min()) / 2) if len(idx) else (0, 0))
    i_w = int(np.argmax([w for w, _ in widths]))
    hw_i, cx_i = widths[i_w]
    r_w = t_img + i_w
    sx = hw_m / hw_i                                   # м на пиксель по X
    sz = (top_m - zw_m) / max(1, r_w - t_img)          # и по Z (голова скана шире картинки: headwide)
    print(f"REPORT retex: {sx * 1000:.2f} / {sz * 1000:.2f} mm/px, ears z {zw_m:.3f}, top {top_m:.3f}")
    q = lambda f: int(f * hw_i)
    cx = int(cx_i)
    # фактура волос — кусок самих волос с фото над чёлкой: макушка, виски и чёлка — один материал
    tile = px[t_img + q(0.12): t_img + q(0.26), cx - q(0.3): cx + q(0.3), :3]
    th, tw = tile.shape[:2]
    tmean = tile.reshape(-1, 3).mean(0)
    hair = np.percentile(tile.reshape(-1, 3), 65, axis=0)   # тон как у чёлки на свету (среднее темнит корнями)
    ch = np.concatenate([px[r_w + q(0.15): r_w + q(0.35), cx + s * q(0.3) - q(0.07): cx + s * q(0.3) + q(0.07), :3].reshape(-1, 3)
                         for s in (-1, 1)])
    skin = np.median(ch, 0)
    print(f"REPORT retex colors: hair {np.round(hair, 3)} skin {np.round(skin, 3)} (sRGB)")

    old_uv = me.uv_layers.active.name
    new_uv = me.uv_layers.new(name="head")
    me.uv_layers.active = new_uv
    # сферическая развёртка одним куском, шов на затылке: у smart_project под челюстью были островки в пару
    # пикселей — в уменьшенных копиях текстуры (mip) в них затекали волосы соседних островков («борода»)
    cy_h = (co[:, 1].max() + co[:, 1].min()) / 2
    lp = np.array([me.vertices[l.vertex_index].co[:] for l in me.loops])
    d = lp - np.array([cx_m, cy_h, zw_m])
    u = 0.5 + np.arctan2(d[:, 0], -d[:, 1]) / (2 * math.pi)
    v = 0.5 + np.arctan2(d[:, 2], np.hypot(d[:, 0], d[:, 1])) / math.pi
    for p in me.polygons:   # грань через шов: все углы — на одну сторону (полоска на затылке, там волосы)
        s_ = slice(p.loop_start, p.loop_start + p.loop_total)
        if np.ptp(u[s_]) > 0.5: u[s_] = np.where(u[s_] < 0.5, 1.0, u[s_])
    new_uv.data.foreach_set("uv", np.c_[u * 0.996 + 0.002, v * 0.996 + 0.002].ravel())

    mat = me.materials[0]
    nt = mat.node_tree; N = nt.nodes; Lk = nt.links.new
    out = next(n for n in N if n.type == 'OUTPUT_MATERIAL')
    bsdf = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    old_tex = next(n for n in N if n.type == 'TEX_IMAGE')
    tc = N.new("ShaderNodeTexCoord")
    geo = N.new("ShaderNodeNewGeometry")
    em = N.new("ShaderNodeEmission"); Lk(em.outputs[0], out.inputs["Surface"])
    tgt = N.new("ShaderNodeTexImage"); N.active = tgt
    sce = bpy.context.scene
    sce.render.engine = 'CYCLES'; sce.cycles.samples = 1; sce.cycles.device = 'CPU'
    sce.render.bake.margin = 16

    def bake(sock, name):
        im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
        im.colorspace_settings.name = 'Non-Color'
        tgt.image = im; Lk(sock, em.inputs[0])
        bpy.ops.object.bake(type='EMIT')
        return np.array(im.pixels[:]).reshape(-1, 4)

    for kb in (me.shape_keys.key_blocks if me.shape_keys else []): kb.value = 0.0   # печём по форме 90 кг (в файле скана heavy = 1)
    P = bake(tc.outputs["Object"], "pos")[:, :3]
    Nn = bake(geo.outputs["Normal"], "nrm")[:, :3]
    used = np.abs(P).sum(1) > 1e-6
    # проекция картинки: колонка c = cx_i + (x - cx_m)/sx, строка r = r_w - (z - zw_m)/sz
    c = cx_i + (P[:, 0] - cx_m) / sx
    r = r_w - (P[:, 2] - zw_m) / sz
    z_mouth = zw_m - (ROW_MOUTH - r_w) * sz
    if z_chin is not None:   # низ лица: от рта до угла челюсти модели (фото по вертикали длиннее лица скана)
        low = P[:, 2] < z_mouth
        r[low] = ROW_MOUTH + (z_mouth - P[low, 2]) * (ROW_CHIN_END - ROW_MOUTH) / max(1e-3, z_mouth - z_chin)
        print(f"REPORT retex chin: mouth z {z_mouth:.3f} -> jaw z {z_chin:.3f}")
    print(f"REPORT retex chin: photo chin end -> z {zw_m - (ROW_CHIN_END - r_w) * sz:.3f}")
    ci = np.clip(c.astype(int), 0, W - 2); ri = np.clip(r.astype(int), 0, Hh - 2)
    fc = np.clip(c - ci, 0, 1)[:, None]; fr = np.clip(r - ri, 0, 1)[:, None]
    I = px[:, :, :3]
    proj = (I[ri, ci] * (1 - fc) + I[ri, ci + 1] * fc) * (1 - fr) + (I[ri + 1, ci] * (1 - fc) + I[ri + 1, ci + 1] * fc) * fr
    # фото — на всё, что смотрит вперёд, до щёк (по колонке картинки, не по нормали: у глаз, ноздрей и подбородка
    # нормали «гуляют», и маска по нормали выбивала в них дыры с ровной кожей — глаза выглядели закрытыми)
    lat = np.abs(c - cx_i) / (hw_i / 2)
    face_k = ssn(0.02, 0.35, -Nn[:, 1]) * ssn(0.02, 0.08, proj.max(1)) * ssn(z_neck - 0.01, z_neck + 0.01, P[:, 2]) \
        * ssn(ROW_CHIN_END + 4, ROW_CHIN_END - 16, r) * ssn(0.95, 0.6, lat) \
        * (1 - (1 - ssn(-0.6, -0.35, Nn[:, 2])) * ssn(z_mouth, z_mouth - 0.02, P[:, 2]))   # низ челюсти (не веки)
    # с фото — только край роста волос (1 см): выше волосы везде одни и те же, иначе чёлка в студийном свете
    # фото светлее остальной головы
    face_k *= ssn(0.012, 0.004, P[:, 2] - hair_line(zw_m, hh, Nn[:, 1]))
    # щетина на фото снята на 190 кг: на маленьком подбородке 90 кг она сжимается в тёмную «эспаньолку» —
    # ниже губы фото наполовину уходит в тон кожи (лёгкая щетина остаётся)
    stub = ssn(ROW_MOUTH + 10, ROW_MOUTH + 34, r)[:, None] * 0.85
    proj = proj * (1 - stub) + skin[None, :] * (proj.mean(1, keepdims=True) / skin.mean()) ** 0.5 * stub
    hair_w = ssn(-0.008, 0.008, P[:, 2] - hair_line(zw_m, hh, Nn[:, 1]))
    # волосы: кусок фото, разложенный по голове (долгота/широта в масштабе фото, зеркальный повтор — без швов),
    # свет сверху как на фото
    dP = P - np.array([cx_m, cy_h, zw_m])
    rh = hw_m / 2
    lon = np.arctan2(dP[:, 0], -dP[:, 1]) * rh / sx
    lat = -np.arctan2(dP[:, 2], np.hypot(dP[:, 0], dP[:, 1])) * rh / sz
    mirror = lambda x, n: np.clip(np.where(np.mod(x, 2 * n) < n, np.mod(x, 2 * n), 2 * n - 1 - np.mod(x, 2 * n)), 0, n - 1).astype(int)
    side = tile[mirror(lat, th), mirror(lon, tw)]
    top = tile[mirror(dP[:, 1] / sz + 0.37 * th, th), mirror(dP[:, 0] / sx + 0.29 * tw, tw)]   # макушка — сверху (у полюса долгота сходится в «звезду»)
    wt = ssn(0.55, 0.85, Nn[:, 2])[:, None]
    strands = ((side * (1 - wt) + top * wt) / tmean[None, :]) ** 0.6
    hcol = hair[None, :] * strands * (0.80 + 0.22 * np.clip(Nn[:, 2], 0, 1))[:, None]
    fill = (skin * 1.05)[None, :] * (1 - hair_w[:, None]) + hcol * hair_w[:, None]
    # спереди фото, где оно есть; волосы на лбу — тоже фото (чёлка), выше — наши волосы
    col = proj * face_k[:, None] + fill * (1 - face_k[:, None])
    # подбородок отделён от шеи: мягкая тень на нижней стороне челюсти
    jaw = ssn(-0.15, -0.6, Nn[:, 2]) * ssn(zw_m - 0.25 * hh, zw_m - 0.6 * hh, P[:, 2]) * ssn(z_neck - 0.02, z_neck + 0.03, P[:, 2])
    col *= (1 - 0.12 * jaw)[:, None]
    print(f"REPORT retex: face {np.mean(face_k[used] > 0.5) * 100:.1f}%, hair {np.mean(hair_w[used] > 0.5) * 100:.1f}% of head texels")
    if opt.get("preview"):   # отладка: R — фото, G — волосы, B — тень челюсти
        dbg = bpy.data.images.new("dbg", size, size, alpha=False)
        dd = np.ones((size * size, 4)); dd[:, 0] = face_k; dd[:, 1] = hair_w; dd[:, 2] = jaw
        dbg.pixels[:] = dd.ravel(); dbg.filepath_raw = os.path.join(opt["preview"], "dbg_masks.png"); dbg.file_format = 'PNG'; dbg.save()
    tex = bpy.data.images.new("Kirill_head", size, size, alpha=False)
    pxo = np.ones((size * size, 4)); pxo[:, :3] = np.clip(col, 0, 1)
    tex.pixels[:] = pxo.ravel()

    Lk(bsdf.outputs[0], out.inputs["Surface"])
    old_tex.image = tex
    for l in list(old_tex.inputs[0].links): nt.links.remove(l)
    for n in (tc, geo, em, tgt): N.remove(n)
    me.uv_layers.remove(me.uv_layers[old_uv])
    N.active = old_tex                     # Workbench показывает активный узел картинки
    if opt.get("preview"):
        os.makedirs(opt["preview"], exist_ok=True)
        tex.filepath_raw = os.path.join(opt["preview"], "head_tex.png"); tex.file_format = 'PNG'; tex.save()
    tex.pack()


def graft_head(arm, body, path):
    """Голова скана на тело Quaternius без видимого шва: шея и голова тела удаляются до ворота футболки,
    шея скана опускается под ворот (как настоящая шея в футболке) и внизу подгоняется по ширине ворота —
    отдельно в базовой форме и в heavy, поэтому на любом весе шея сидит в вороте."""
    me = body.data
    clav = K.bone_head(arm, "clavicle_l")
    sarm, sc = import_head(path)
    mw = sarm.matrix_world
    sn = mw @ sarm.data.bones["neck_01"].head_local
    sh = mw @ sarm.data.bones["Head"].head_local
    sco = np.array([v.co[:] for v in sc.data.vertices])
    def width(co, z, eps=0.003):
        r = co[np.abs(co[:, 2] - z) < eps]
        return np.ptp(r[:, 0]) if len(r) > 4 else 9.0
    zn = min(np.arange(sn.z, sh.z + 0.03, 0.004), key=lambda z: width(sco, z))   # самое узкое место шеи скана
    wn = width(sco, zn)
    zs = zn
    while zs - 0.004 > zn - SINK and width(sco, zs - 0.004) < 1.3 * wn: zs -= 0.004   # вниз по шее, но не на плечи
    top_s = sco[:, 2].max()
    top_q = max(v.co.z for v in me.vertices)

    # 1. тело: убрать голову, волосы, брови, глаза и кожу шеи (до ворота)
    skin_i = next(i for i, m in enumerate(me.materials) if m.name.startswith("M_Skin"))
    shirt_i = next(i for i, m in enumerate(me.materials) if m.name.startswith("M_Shirt"))
    bm = bmesh.new(); bm.from_mesh(me)
    pl = bm.faces.layers.int["part"]
    kill = [f for f in bm.faces if f[pl] in (2, 3, 4) or (f[pl] == 1 and f.material_index == skin_i and
            abs(f.calc_center_median().x) < 0.16 and f.calc_center_median().z > clav.z - 0.12)]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.verts.index_update()
    collar = sorted({v.index for f in bm.faces if f.material_index == shirt_i for v in f.verts
                     if v.is_boundary and abs(v.co.x) < 0.2 and v.co.z > clav.z - 0.12})
    bm.to_mesh(me); bm.free()
    kq = me.shape_keys.key_blocks

    def collar_ring(block):
        c = np.array([block.data[i].co[:] for i in collar])
        return Vector((c[:, 0].mean(), (c[:, 1].max() + c[:, 1].min()) / 2, c[:, 2].min())), np.ptp(c[:, 0]), np.ptp(c[:, 1])

    # 2. скан: оставить выше линии на SINK ниже узкого места шеи
    sme = sc.data
    bm = bmesh.new(); bm.from_mesh(sme)
    # glTF режет вершины по швам развёртки; развёртка всё равно новая (retex_head) — сшиваем, иначе вырез шеи рвёт швы
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bisect_keep_above(bm, zs, bm.faces[:])
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < zs], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    # низ головы (шея, подбородок) у скана редкий: при вырезе шеи длинные треугольники рвутся в «струны» —
    # уплотняем (формы и веса интерполируются вместе с вершинами)
    low = {e for f in bm.faces if f.calc_center_median().z < zn + 0.075 for e in f.edges}
    bmesh.ops.subdivide_edges(bm, edges=list(low), cuts=2, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(sme); bm.free()

    # 3. масштаб по высоте головы над воротом; низ шеи — в ворот, в каждой форме по своей ширине ворота
    cb, wc, dc = collar_ring(kq["Basis"])
    k = (top_q - cb.z) / (top_s - zs) * float(opt.get("headk", 0.8))
    def scan_ring(block):
        c = np.array([d.co[:] for d in block.data])
        r = c[c[:, 2] < zs + 0.004]
        return Vector(((r[:, 0].max() + r[:, 0].min()) / 2, (r[:, 1].max() + r[:, 1].min()) / 2, zs)), np.ptp(r[:, 0]), np.ptp(r[:, 1])
    blocks = sme.shape_keys.key_blocks
    base_c = scan_ring(blocks["Basis"])[0]
    M = Matrix.Translation(cb + Vector((0, 0, -0.02))) @ Matrix.Scale(k, 4) @ Matrix.Translation(-base_c)
    rings = {kb.name: scan_ring(kb) for kb in blocks}
    sme.transform(M, shape_keys=True)
    z0 = cb.z - 0.02                                      # под самой низкой точкой ворота (спереди)
    zn_t = (M @ Vector((0, 0, zn))).z                     # узкое место шеи скана после масштаба
    band = 0.10
    # шея скана своей формы (иначе подбородок расплывается в широкую шею); ворот тела обжимает шею
    cvs = np.array([kq["Basis"].data[i].co[:] for i in collar])
    from mathutils import kdtree
    kd = kdtree.KDTree(len(cvs))
    for i, cc in enumerate(cvs): kd.insert(cc, i)
    kd.balance()
    near = [(i, K.smoothstep(0.06, 0.0, kd.find(v.co)[2])) for i, v in enumerate(me.vertices)
            if abs(v.co.x) < 0.3 and v.co.z > clav.z - 0.2]
    near = [(i, t) for i, t in near if t > 0]
    def tighten(name, nw, nd):
        qc, qw, qd = collar_ring(kq[name])
        fx, fy = 1.04 * nw / qw, 1.04 * nd / qd     # ворот — чуть шире шеи
        qb = kq[name]
        for i, t in near:
            d = qb.data[i]
            d.co.x = qc.x + (d.co.x - qc.x) * (1 + (fx - 1) * t)
            d.co.y = qc.y + (d.co.y - qc.y) * (1 + (fy - 1) * t)
        if name == "Basis":
            for i, t in near: me.vertices[i].co = qb.data[i].co
        print(f"REPORT graft {name}: collar {qw:.3f}x{qd:.3f} -> neck {nw:.3f}x{nd:.3f} (x{fx:.2f} y{fy:.2f})")
    for kb in blocks:
        qc, qw, qd = collar_ring(kq[kb.name])
        _, sw, sd = rings[kb.name]
        sc_c = M @ rings[kb.name][0]
        off = qc - cb                                        # ворот на 190 кг сдвинут относительно 90 кг
        for d in kb.data:                                    # низ шеи идёт за воротом
            t = K.smoothstep(z0 + band, z0, d.co.z)
            if t > 0: d.co += off * t
            # голова целиком выше узкого места шеи поднимается, тянется только полоса шеи под ним:
            # у скана на 190 кг шеи нет (подбородок сразу на вороте), на 90 кг шея должна быть видна
            lift = LIFT if kb.name == "Basis" else LIFT * 0.45
            d.co.z += lift * min(1.0, max(0.0, (d.co.z - z0) / max(1e-3, zn_t - z0)))
        if kb.name != "Basis": tighten(kb.name, sw * k, sd * k)
    # 90 кг: второй подбородок скана висит до ворота — вырезаем под ним шею (на 190 кг он остаётся)
    bd = blocks["Basis"].data
    cn = np.array([d.co[:] for d in bd])
    zj = zn_t + LIFT
    ring = cn[np.abs(cn[:, 2] - (zj - 0.01)) < 0.006]
    rn = np.ptp(ring[:, 0]) / 2                              # шея круглая: радиус по ширине
    cy = ring[:, 1].max() - rn                               # ось шеи: от затылочной стороны на радиус
    cxn = (ring[:, 0].max() + ring[:, 0].min()) / 2
    # шея — эллиптический цилиндр; низ челюсти — гладкая поверхность от цилиндра к краю челюсти, по углу и высоте
    # каждой вершины. Сами вершины скана здесь шумные: если их просто сдвигать, низ челюсти мнётся в «бороду».
    nb_all = [[] for _ in bd]
    for e in sme.edges:
        a_, b_ = e.vertices
        nb_all[a_].append(b_); nb_all[b_].append(a_)
    pit = [i for i, d in enumerate(bd) if zj - 0.01 < d.co.z < zj + 0.07 and d.co.y < cy - 0.6 * rn]
    for _ in range(12):   # ямка под нижней губой у скана — провал от тени щетины на фото
        cur = {i: bd[i].co.copy() for i in pit}
        for i in pit:
            w = K.smoothstep(zj + 0.07, zj + 0.045, cur[i].z)
            if w > 0 and nb_all[i]:
                avg = sum((cur.get(j, bd[j].co) for j in nb_all[i]), Vector()) / len(nb_all[i])
                bd[i].co = cur[i].lerp(avg, 0.6 * w)
    def front_ang(phi):   # угол от направления «вперёд» (-Y)
        return math.atan2(math.cos(phi), -math.sin(phi))
    def zjv(phi):         # линия челюсти: у подбородка zj, к углу челюсти (сбоку) выше на 3,5 см
        return zj + 0.035 * K.smoothstep(0.0, math.pi / 2, abs(front_ang(phi)))
    def rcyl(phi):
        return 1 / math.sqrt((math.cos(phi) / rn) ** 2 + (math.sin(phi) / (0.92 * rn)) ** 2)
    BT, BB = 0.015, 0.008  # переход: от края челюсти (zjv + BT) до шеи (zjv - BB)
    cnp = np.array([d.co[:] for d in bd])
    phis = np.arctan2(cnp[:, 1] - cy, cnp[:, 0] - cxn)
    rads = np.hypot(cnp[:, 0] - cxn, cnp[:, 1] - cy)
    zts = np.array([zjv(f) for f in phis]) + BT
    bins = np.linspace(-math.pi, math.pi, 73)
    mid = (bins[:-1] + bins[1:]) / 2
    Rb = np.full(72, np.nan)
    for k_ in range(72):   # край челюсти по углу: радиус поверхности на высоте края
        sel = (phis >= bins[k_]) & (phis < bins[k_ + 1]) & (np.abs(cnp[:, 2] - zts) < 0.004)
        if sel.any(): Rb[k_] = np.median(rads[sel])
    ok = ~np.isnan(Rb)
    Rb = np.interp(mid, mid[ok], Rb[ok], period=2 * math.pi)
    for _ in range(3): Rb = (np.roll(Rb, 1) + 2 * Rb + np.roll(Rb, -1)) / 4
    carved = 0
    for d, phi, zt in zip(bd, phis, zts):
        if d.co.z >= zt: continue
        t = max(0.0, (d.co.z - (zt - BT - BB)) / (BT + BB))
        g = 1 - math.sqrt(max(0.0, 1 - t * t))   # вогнутый угол: шея отвесно, под челюстью почти горизонтально
        rc = rcyl(phi)
        rr = rc + (max(rc, np.interp(phi, mid, Rb, period=2 * math.pi)) - rc) * g
        d.co.x = cxn + rr * math.cos(phi); d.co.y = cy + rr * math.sin(phi)
        carved += 1
    # край челюсти: скруглить (шумные вершины скана над краем и почти горизонтальный низ под ним дают «рваную» линию)
    edge = [i for i in range(len(bd)) if abs(cnp[i, 2] - zts[i]) < 0.012]
    for _ in range(8):
        cur = {i: bd[i].co.copy() for i in edge}
        for i in edge:
            w = 1 - abs(cur[i].z - zts[i]) / 0.012
            if w > 0 and nb_all[i]:
                avg = sum((cur.get(j, bd[j].co) for j in nb_all[i]), Vector()) / len(nb_all[i])
                bd[i].co = cur[i].lerp(avg, 0.5 * K.smoothstep(0, 1, w))
    print(f"REPORT neck carve: jaw z {zj:.3f}, neck r {rn:.3f}, {carved} verts")
    cn2 = np.array([d.co[:] for d in bd])
    r2 = cn2[np.abs(cn2[:, 2] - (z0 + 0.015)) < 0.005]
    tighten("Basis", np.ptp(r2[:, 0]), np.ptp(r2[:, 1]))
    for v, d in zip(sme.vertices, blocks["Basis"].data): v.co = d.co
    # текстура — после всех правок формы: вырезанная шея получает кожу, а не подбородок с фото
    if opt.get("ref"):
        retex_head(sc, opt["ref"], int(opt.get("tex", 1024)), z_neck=zj - 0.005, z_chin=zj + 0.008)
    print(f"REPORT graft: collar z {cb.z:.3f}, scan cut {zs:.3f}, head scale {k:.3f}")

    # 4. кожа тела (руки, ноги) — тон шеи со скана
    img = next(n for n in sme.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE').image
    uv = sme.uv_layers.active.data
    w_, h_ = img.size
    P = np.array(img.pixels[:]).reshape(h_, w_, 4)
    cols = np.array([P[min(h_ - 1, int(uv[li].uv[1] * h_)), min(w_ - 1, int(uv[li].uv[0] * w_)), :3]
                     for p in sme.polygons if z0 + 0.03 < p.center.z < z0 + 0.08 for li in p.loop_indices])
    sat = (cols.max(1) - cols.min(1)) / np.maximum(cols.max(1), 1e-4)
    skin = np.median(cols[sat < 0.5], 0)   # байтовая картинка: pixels в sRGB
    lin = tuple(((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92 for c in skin) + (1.0,)
    sk = me.materials[skin_i]
    sk.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = lin
    sk.diffuse_color = lin
    print(f"REPORT neck skin sRGB {np.round(skin, 3)}")

    # 5. слить (развёртки сливаются по имени: у головы она должна называться как у тела, иначе UV пропадут)
    for l in list(sme.uv_layers)[1:]: sme.uv_layers.remove(l)
    sme.uv_layers[0].name = me.uv_layers.active.name
    sme.attributes.new("part", 'INT', 'FACE')   # голова скана — part 5
    for p in sme.polygons: sme.attributes["part"].data[p.index].value = 5
    for o in list(bpy.data.objects):
        if o not in (arm, body, sc): bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    sc.select_set(True); body.select_set(True); bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    me.update()


# ---------------------------------------------------------------- превью (Workbench)
def preview(arm, body, out):
    os.makedirs(out, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'; sh.color_type = 'TEXTURE'; sh.show_cavity = True; sh.cavity_type = 'WORLD'
    sh.show_shadows = True; sh.shadow_intensity = 0.3
    sc.display.render_aa = '8'
    sc.view_settings.view_transform = 'Standard'
    cam_d = bpy.data.cameras.new("cam"); cam_d.type = 'ORTHO'
    cam = bpy.data.objects.new("cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
    hz = K.bone_head(arm, "Head").z + 0.08
    key = body.data.shape_keys.key_blocks["heavy"]
    for kg, hv in (("190", 1.0), ("90", 0.0)):
        key.value = hv
        for name, deg, scale, z, res in (("face", 0, 0.5, hz, (600, 600)), ("face34", 35, 0.5, hz, (600, 600)),
                                         ("faceside", 90, 0.5, hz, (600, 600)),
                                         ("body", 0, 2.25, 1.0, (520, 900)), ("bodyside", 90, 2.25, 1.0, (520, 900))):
            a = math.radians(deg)
            cam_d.ortho_scale = scale
            cam.location = Vector((math.sin(a) * 6, -math.cos(a) * 6, z))
            cam.rotation_euler = (math.radians(90), 0, a)
            sc.render.resolution_x, sc.render.resolution_y = res
            sc.render.filepath = os.path.join(out, f"{name}-{kg}.png")
            bpy.ops.render.render(write_still=True)
    sh.color_type = 'SINGLE'; sh.single_color = (0.8, 0.8, 0.8); sh.show_backface_culling = True
    key.value = 0.0
    for name, deg in (("solid-front", 0), ("solid-34", 40), ("solid-side", 90)):
        a = math.radians(deg)
        cam_d.ortho_scale = 0.45
        cam.location = Vector((math.sin(a) * 6, -math.cos(a) * 6, hz - 0.05))
        cam.rotation_euler = (math.radians(90), 0, a)
        sc.render.resolution_x, sc.render.resolution_y = 600, 600
        sc.render.filepath = os.path.join(out, f"{name}-90.png")
        bpy.ops.render.render(write_still=True)
    print("OK preview", out)


def main():
    K.reset()
    arm, body = K.build_base()
    s = K.cartoonify(arm, body)
    L = K.dress(arm, body)
    K.add_heavy(arm, body, L)
    graft_head(arm, body, opt["head"])
    if opt.get("preview"):
        preview(arm, body, opt["preview"]); return
    K.build_clips(arm, s)
    K.report(arm, body)
    if opt.get("blend"): bpy.ops.wm.save_as_mainfile(filepath=opt["blend"])
    K.export(arm, body)
    print("OK", K.OUT)


main()
