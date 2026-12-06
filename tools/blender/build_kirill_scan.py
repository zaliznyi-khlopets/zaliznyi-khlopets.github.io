# Кирилл по скану: меш из image-to-3D (TRELLIS, MIT) + скелет, клипы и морф из build_kirill.py (Quaternius CC0).
#
#   blender -b --python tools/blender/build_kirill_scan.py -- --vendor <vendor> --scan <scan.glb> --out <raw.glb>
#           [--rotz 0] [--tris 18000] [--blend debug.blend]
#   --scan self  — самопроверка: «сканом» служит тело S3 на 190 кг.
#
# Порядок: S3-тело и скелет (как раньше) -> скан к 1,90 м -> суставы скелета переносятся на скан по сечениям
# (одинаковый алгоритм меряет S3-тело и скан) -> веса -> поза «как у S3» применяется как rest (клипы UAL встают
# без ретаргета) -> рост 1,90 с головой -> морф: скан = 190 кг, базовая фигура — атлетичная по меркам -> клипы -> экспорт.
import bpy, sys, os, math
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_kirill as K  # noqa: E402

opt = K.opt
H = K.HEIGHT
# худое лицо: фото Кирилла после проекта (kirill-thin-face.png) переносится в пиксели T-позы по глазам и рту,
# дальше — та же проекция на голову, что и для основного лица. Точки размечены вручную по двум картинкам.
THIN_MARKS = [(113.75, 117.5), (158.75, 117.5), (136.0, 155.0)]   # фото: левый глаз, правый глаз, рот (px)
REF_MARKS = [(540.0, 118.3), (600.0, 117.3), (570.0, 166.0)]      # kirill-tripo-tpose.jpg: те же точки
THIN_OVAL = (136.0, 133.0, 44.0, 47.0)                            # лицо на фото без волос и ушей: центр, полуоси


def ssv(a, b, x):  # smoothstep для массивов
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(img, r):
    """Размытие картинки (H, W, C): три прохода окна 2r+1 по каждой оси ≈ гаусс."""
    out = img.astype(float)
    for ax in (0, 1):
        for _ in range(3):
            pad = [(0, 0)] * out.ndim; pad[ax] = (r + 1, r)
            c = np.cumsum(np.pad(out, pad, mode='edge'), axis=ax)
            hi = np.take(c, np.arange(2 * r + 1, c.shape[ax]), axis=ax)
            lo = np.take(c, np.arange(0, c.shape[ax] - 2 * r - 1), axis=ax)
            out = (hi - lo) / (2 * r + 1)
    return out


# ---------------------------------------------------------------- скан
def import_scan(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path, merge_vertices=True)
    new = set(bpy.data.objects) - before
    meshes = [o for o in new if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    scan = bpy.context.view_layer.objects.active
    for o in set(bpy.data.objects) - before - {scan}: bpy.data.objects.remove(o)
    scan.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return scan


def normalize(scan, rotz):
    me = scan.data
    if rotz: me.transform(Matrix.Rotation(math.radians(rotz), 4, 'Z'))
    co = np.array([v.co[:] for v in me.vertices])
    zmin, zmax = co[:, 2].min(), co[:, 2].max()
    s = H / (zmax - zmin)
    low = co[co[:, 2] < zmin + 0.12 * (zmax - zmin)]  # центр между стоп
    c = Vector(((low[:, 0].min() + low[:, 0].max()) / 2, (low[:, 1].min() + low[:, 1].max()) / 2, zmin))
    me.transform(Matrix.Scale(s, 4) @ Matrix.Translation(-c))
    me.update()


def silhouette_rows(mask):
    """Ширина и центр силуэта по строкам (строка 0 — верх)."""
    rows = []
    for r in mask:
        idx = np.nonzero(r)[0]
        rows.append((idx.max() - idx.min() + 1, (idx.max() + idx.min()) / 2) if len(idx) else (0, 0))
    return rows


def rewrap(scan, B, head_k=3.0):
    """Новая развёртка: у TRELLIS голове достаётся мало текселей — её острова крупнее в head_k раз."""
    me = scan.data
    old = me.uv_layers[0].name
    uv = me.uv_layers.new(name="bake")
    me.uv_layers.active = uv
    bpy.context.view_layer.objects.active = scan
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002)
    bpy.ops.object.mode_set(mode='OBJECT')
    lim = B.neck_z - 0.03
    for p in me.polygons:
        if p.center.z > lim:
            for li in p.loop_indices: uv.data[li].uv *= head_k
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, margin=0.003)
    bpy.ops.object.mode_set(mode='OBJECT')
    return old


def project_face(scan, B, ref_path, size):
    """Лицо из скана мягкое. Проецируем фронтальный референс на перед головы и запекаем в новую текстуру
    (своя развёртка, голова крупнее). Совмещение по силуэту головы: самая широкая строка (уши) в картинке и в скане."""
    old_uv = rewrap(scan, B)
    img = bpy.data.images.load(ref_path)
    W, Hh = img.size
    px = np.array(img.pixels[:]).reshape(Hh, W, 4)[::-1]           # строка 0 — верх
    mask = px[:, :, :3].max(2) > 0.1
    rows_any = np.nonzero(mask.any(1))[0]
    top, bot = rows_any[0], rows_any[-1]
    win = int(0.115 * (bot - top))                                 # окно головы: от макушки до подбородка
    sil = silhouette_rows(mask[top:top + win])
    i_w = int(np.argmax([w for w, _ in sil]))
    hw_img, cx_img = sil[i_w]
    co = np.array([v.co[:] for v in scan.data.vertices])
    ztop = co[:, 2].max()
    best = (0, 0, 0)
    for z in np.arange(ztop - 0.115 * H, ztop, 0.004):
        sel = co[np.abs(co[:, 2] - z) < 0.004]
        if len(sel) > 2 and np.ptp(sel[:, 0]) > best[0]:
            best = (np.ptp(sel[:, 0]), (sel[:, 0].max() + sel[:, 0].min()) / 2, z)
    hw_m, cx_m, zw_m = best
    s = hw_m / hw_img                                               # метров на пиксель
    # строка картинки r <-> z: r_w (самая широкая) <-> zw_m;  колонка c <-> x
    r_w = top + i_w
    print(f"REPORT face projection: {s * 1000:.2f} mm/px, head width {hw_m:.3f} m / {hw_img} px")
    mat = scan.data.materials[0]
    mat.name = "M_Kirill"
    nt = mat.node_tree
    old_tex = next(n for n in nt.nodes if n.type == 'TEX_IMAGE')
    bake = bpy.data.images.new("Kirill_tex", size, size, alpha=False)
    N = nt.nodes; Lk = nt.links.new
    uvn = N.new("ShaderNodeUVMap"); uvn.uv_map = old_uv; Lk(uvn.outputs[0], old_tex.inputs[0])
    tc = N.new("ShaderNodeTexCoord"); sep = N.new("ShaderNodeSeparateXYZ"); Lk(tc.outputs["Object"], sep.inputs[0])

    def lin(inp, a, b):  # a*inp + b
        m1 = N.new("ShaderNodeMath"); m1.operation = 'MULTIPLY_ADD'
        Lk(inp, m1.inputs[0]); m1.inputs[1].default_value = a; m1.inputs[2].default_value = b
        return m1.outputs[0]
    # u = (cx_img + (x - cx_m)/s) / W ;  v = 1 - (r_w - (z - zw_m)/s) / Hh
    u = lin(sep.outputs["X"], 1 / (s * W), (cx_img - cx_m / s) / W)
    v = lin(sep.outputs["Z"], 1 / (s * Hh), 1 - (r_w + zw_m / s) / Hh)
    comb = N.new("ShaderNodeCombineXYZ"); Lk(u, comb.inputs[0]); Lk(v, comb.inputs[1])
    ref = N.new("ShaderNodeTexImage"); ref.image = img; ref.extension = 'CLIP'; Lk(comb.outputs[0], ref.inputs[0])
    geo = N.new("ShaderNodeNewGeometry")
    dot = N.new("ShaderNodeVectorMath"); dot.operation = 'DOT_PRODUCT'
    Lk(geo.outputs["Normal"], dot.inputs[0]); dot.inputs[1].default_value = (0, -1, 0)
    face = N.new("ShaderNodeMapRange"); Lk(dot.outputs["Value"], face.inputs[0])
    face.inputs[1].default_value = 0.35; face.inputs[2].default_value = 0.75   # анфас -> 1, профиль -> 0
    zr = N.new("ShaderNodeMapRange"); Lk(sep.outputs["Z"], zr.inputs[0])
    zr.inputs[1].default_value = B.neck_z - 0.10; zr.inputs[2].default_value = B.neck_z - 0.07  # шея и ворот — с картинки, ниже — скан
    bw = N.new("ShaderNodeRGBToBW"); Lk(ref.outputs["Color"], bw.inputs[0])
    fg = N.new("ShaderNodeMapRange"); Lk(bw.outputs[0], fg.inputs[0])  # чёрный фон картинки не проецируем
    fg.inputs[1].default_value = 0.02; fg.inputs[2].default_value = 0.08
    k = N.new("ShaderNodeMath"); k.operation = 'MULTIPLY'; Lk(face.outputs[0], k.inputs[0]); Lk(zr.outputs[0], k.inputs[1])
    kfz = k
    k2 = N.new("ShaderNodeMath"); k2.operation = 'MULTIPLY'; Lk(k.outputs[0], k2.inputs[0]); Lk(fg.outputs[0], k2.inputs[1])
    k = k2
    mix = N.new("ShaderNodeMix"); mix.data_type = 'RGBA'
    Lk(k.outputs[0], mix.inputs["Factor"]); Lk(old_tex.outputs["Color"], mix.inputs[6]); Lk(ref.outputs["Color"], mix.inputs[7])
    em = N.new("ShaderNodeEmission"); Lk(mix.outputs[2], em.inputs[0])
    out = next(n for n in N if n.type == 'OUTPUT_MATERIAL')
    bsdf_link = out.inputs["Surface"].links[0].from_socket
    Lk(em.outputs[0], out.inputs["Surface"])
    tgt = N.new("ShaderNodeTexImage"); tgt.image = bake; N.active = tgt
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.device = 'CPU'
    sc.render.bake.margin = 32  # мипмапы: швы развёртки не темнеют вдали
    bpy.ops.object.select_all(action='DESELECT'); scan.select_set(True); bpy.context.view_layer.objects.active = scan
    bpy.ops.object.bake(type='EMIT')
    if opt.get("toon") == "1":
        # координаты точки в каждом текселе: зоны одежды и волос режем по высоте, а не только по цвету
        pos = bpy.data.images.new("pos", size, size, alpha=False, float_buffer=True)
        pos.colorspace_settings.name = 'Non-Color'
        tgt.image = pos
        Lk(tc.outputs["Object"], em.inputs[0])
        bpy.ops.object.bake(type='EMIT')
        nrm = bpy.data.images.new("nrm", size, size, alpha=False, float_buffer=True)
        nrm.colorspace_settings.name = 'Non-Color'
        tgt.image = nrm
        Lk(geo.outputs["Normal"], em.inputs[0])
        bpy.ops.object.bake(type='EMIT')
        tgt.image = bake
        cx = int(cx_img); q = lambda f: int(f * hw_img)
        hp = px[top + 6: top + 6 + q(0.2), cx - q(0.3): cx + q(0.3), :3].reshape(-1, 3)
        hp = hp[hp.max(1) > 0.15]                                   # без чёрного фона
        hair = np.median(hp, 0) * np.array([1.12, 1.06, 0.92])         # средний тон, теплее: русый, не седой
        cheeks = np.concatenate([px[r_w + q(0.15): r_w + q(0.35), cx + sx * q(0.3) - q(0.07): cx + sx * q(0.3) + q(0.07), :3].reshape(-1, 3) for sx in (-1, 1)])
        skin = np.median(cheeks, 0)
        print(f"REPORT ref colors: hair {hair.round(3)}, skin {skin.round(3)}")
        P = np.array(pos.pixels[:]).reshape(-1, 4)[:, :3]
        Nn = np.array(nrm.pixels[:]).reshape(-1, 4)[:, :3]
        toon(bake, P, Nn, B, hair, skin)
        shirt_print(bake, P, Nn, B)
        bpy.data.images.remove(pos); bpy.data.images.remove(nrm)
    if opt.get("thinref") and opt.get("thinout"):
        # вторая текстура: то же лицо с фото после похудения (альфа — где лицо); смешивает шейдер по морфу heavy
        ref.image = thin_face_image(opt["thinref"], px)
        a = N.new("ShaderNodeMath"); a.operation = 'MULTIPLY'; Lk(kfz.outputs[0], a.inputs[0]); Lk(ref.outputs["Alpha"], a.inputs[1])
        rgb_img = bpy.data.images.new("thin_rgb", size, size, alpha=False)
        a_img = bpy.data.images.new("thin_a", size, size, alpha=False); a_img.colorspace_settings.name = 'Non-Color'
        tgt.image = rgb_img; Lk(ref.outputs["Color"], em.inputs[0]); bpy.ops.object.bake(type='EMIT')
        tgt.image = a_img; Lk(a.outputs[0], em.inputs[0]); bpy.ops.object.bake(type='EMIT')
        tgt.image = bake
        rgba = np.array(rgb_img.pixels[:]).reshape(-1, 4)
        rgba[:, 3] = np.array(a_img.pixels[:]).reshape(-1, 4)[:, 0]
        th = bpy.data.images.new("Kirill_thin", size, size, alpha=True)
        th.pixels[:] = rgba.ravel()
        th.scale(size // 2, size // 2)   # фото лица мельче текстуры: половины хватает
        th.file_format = 'WEBP'
        th.save(filepath=opt["thinout"], quality=85)
        print(f"REPORT thin face: {(rgba[:, 3] > 0.5).sum()} texels, -> {opt['thinout']} {os.path.getsize(opt['thinout'])} B")
    # материал: та же PBR-сетка, цвет из запечённой текстуры на новой развёртке; матовый, без металла и карт скана
    Lk(bsdf_link, out.inputs["Surface"])
    bsdf = bsdf_link.node
    Lk(tgt.outputs["Color"], bsdf.inputs["Base Color"])
    for name, val in (("Metallic", 0.0), ("Roughness", 0.82)):
        for l in list(bsdf.inputs[name].links): nt.links.remove(l)
        bsdf.inputs[name].default_value = val
    if "Normal" in bsdf.inputs:
        for l in list(bsdf.inputs["Normal"].links): nt.links.remove(l)
    for n in (old_tex, uvn, ref): N.remove(n)
    scan.data.uv_layers.remove(scan.data.uv_layers[old_uv])
    bake.pack()
    return bake


def thin_face_image(path, ref_px):
    """Фото после похудения -> в пиксели T-позы (аффинно по глазам и рту), цвет подогнан к лицу T-позы.
    Альфа — овал лица на фото с мягким краем: волосы, уши и фон остаются от основной текстуры."""
    src = bpy.data.images.load(path)
    w, h = src.size
    P = np.array(src.pixels[:]).reshape(h, w, 4)[::-1, :, :3]          # строка 0 — верх
    Hh, W = ref_px.shape[:2]
    A = np.linalg.solve(np.c_[np.array(REF_MARKS), np.ones(3)], np.array(THIN_MARKS))  # [c r 1] @ A -> пиксель фото
    cc, rr = np.meshgrid(np.arange(W, dtype=float), np.arange(Hh, dtype=float))
    qc = cc * A[0, 0] + rr * A[1, 0] + A[2, 0]
    qr = cc * A[0, 1] + rr * A[1, 1] + A[2, 1]
    ox, oy, ax, ay = THIN_OVAL
    alpha = ssv(1.0, 0.55, ((qc - ox) / ax) ** 2 + ((qr - oy) / ay) ** 2)
    c0 = np.clip(np.floor(qc).astype(int), 0, w - 2); r0 = np.clip(np.floor(qr).astype(int), 0, h - 2)
    fc = np.clip(qc - c0, 0, 1)[..., None]; fr = np.clip(qr - r0, 0, 1)[..., None]
    col = (P[r0, c0] * (1 - fc) + P[r0, c0 + 1] * fc) * (1 - fr) + (P[r0 + 1, c0] * (1 - fc) + P[r0 + 1, c0 + 1] * fc) * fr
    # черты — с фото целиком, а тон кожи и крупный свет подгоняем к T-позе (отношение размытых картинок):
    # иначе уличное фото ложится бледной маской с видимым краем
    y0, y1 = int(max(0, np.nonzero(alpha.any(1))[0][0] - 40)), int(np.nonzero(alpha.any(1))[0][-1] + 40)
    x0, x1 = int(max(0, np.nonzero(alpha.any(0))[0][0] - 40)), int(np.nonzero(alpha.any(0))[0][-1] + 40)
    win = (slice(y0, y1), slice(x0, x1))
    base = ref_px[..., :3][win]
    col[win] = np.clip(col[win] * blur(base, 14) / np.maximum(blur(col[win], 14), 0.03), 0, 1)
    m = alpha > 0.5
    mu_s, mu_t = col[m].mean(0), ref_px[..., :3][m].mean(0)
    out = np.zeros((Hh, W, 4))
    out[..., :3] = col * (alpha > 0)[..., None]; out[..., 3] = alpha
    img = bpy.data.images.new("thin_ref", W, Hh, alpha=True)
    img.pixels[:] = out[::-1].ravel()
    print(f"REPORT thin photo -> ref: {m.sum()} px, color shift {np.round(mu_t - mu_s, 3)}")
    return img


def toon(img, pos, nrm, B, hair_col, skin_col):
    """Одежда — чистые цвета палитры DESIGN.md с мягкой светотенью скана, волосы — цвет с референса;
    кожа и лицо как есть. Зона = цвет текселя + высота его точки на теле (pos)."""
    px = np.array(img.pixels[:]).reshape(-1, 4)
    zz, yy = pos[:, 2], pos[:, 1]
    used = np.abs(pos).sum(1) > 1e-6                     # тексели вне островов развёртки не трогаем
    rgb = px[:, :3]
    mx, mn = rgb.max(1), rgb.min(1)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    r, g, b = rgb.T
    hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
    hexc = lambda hx: np.array([int(hx[i:i + 2], 16) / 255 for i in (1, 3, 5)])  # pixels байтовой картинки — в sRGB
    top = B.top
    head_y = np.median(yy[used & (zz > top - 0.1)])
    # подбородок и шея: светлая рыжеватая щетина по цвету близка к жёлтому — футболкой считаем только насыщенный жёлтый
    neck = used & (zz > B.neck_z - 0.06) & (zz < B.neck_z + 0.03) & (yy < head_y + 0.06)
    body = used & (zz < B.neck_z - 0.025)
    shirt = body & (zz > B.crotch) & (hue > 36) & (hue < 72) & (sat > 0.5) & (mx > 0.45) & ~(neck & (sat < 0.68))
    # шорты: от края (чуть выше колена) до пояса — всё, что на теле; выше и ниже — только тёмное (подгиб, тень)
    # руки в T-позе выше 1,2 м — по ширине не режем (бёдра на 190 кг шире подмышек)
    core = (zz > B.crotch - 0.075) & (zz < B.crotch + 0.2)
    rim = ((zz > B.crotch - 0.11) & (zz < B.crotch + 0.33)) & (mx < 0.35) & (sat < 0.55)
    shorts = used & (core | rim) & ~shirt
    shoes = used & (zz < 0.14) & (sat < 0.2) & (mx > 0.45)
    limbs = body & ~neck & ~shirt & ~shorts & ~shoes      # руки и ноги: кожа без потёков скана
    groups = [
        ("shirt", shirt, hexc(K.COL["shirt"]), 0.72, 1.0),
        ("shorts", shorts, hexc("#1C2130"), 0.72, 1.0),
        ("shoes", shoes, hexc("#F2F0EA"), 0.8, 1.0),
        ("skin", limbs, skin_col, 0.88, 1.0),
    ]
    # волосы: сверху и сзади цвет с картинки; спереди — спроецированная чёлка, переход плавный
    sm = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
    front = nrm[:, 1] < -0.25
    w_hair = np.where(front, sm(top - 0.075, top - 0.035, zz),
                      np.maximum(sm(top - 0.09, top - 0.06, zz), sm(top - 0.19, top - 0.16, zz) * (yy > head_y + 0.02)))
    w_hair = w_hair * used
    for name, m, col, lo, k in groups + [("hair", w_hair > 0.01, hair_col, 0.8, None)]:
        if not m.any(): continue
        ref = np.median(lum[m])
        shade = np.clip(lum[m] / ref, lo, 1.12) ** 0.6     # мягче, чем в скане: меньше «грязи»
        kk = (w_hair[m] if k is None else np.full(m.sum(), k))[:, None]
        rgb[m] = rgb[m] * (1 - kk) + col[None, :] * shade[:, None] * kk
        print(f"REPORT toon {name}: {m.sum() / used.sum() * 100:.1f}% of used texels")
    px[:, :3] = rgb
    img.pixels[:] = px.ravel()


PRINT_W, PRINT_H = 0.30, 0.15   # надпись на груди, м (верхняя половина shirt_print.png)
SIGN = 0.40                     # знак-рейки на спине, м (нижний левый квадрат)


def shirt_print(img, pos, nrm, B):
    """«ЗАЛІЗНИЙ ХЛОПЕЦЬ» на груди и знак на спине — плоская проекция спереди/сзади прямо в текстуру."""
    src = bpy.data.images.load(K.PRINT_PNG)
    pw, ph = src.size
    P = np.array(src.pixels[:]).reshape(ph, pw, 4)          # строка 0 — низ, как v
    px = np.array(img.pixels[:]).reshape(-1, 4)
    x, z = pos[:, 0], pos[:, 2]
    top = B.neck_z - 0.12
    jit = [(-0.25, -0.25), (0.25, -0.25), (-0.25, 0.25), (0.25, 0.25)]   # 4 выборки на тексель — без «лесенки»

    def sample(u, v, m):
        acc = np.zeros((m.sum(), 4))
        for dx, dy in jit:
            c = np.clip((u[m] * pw + dx).astype(int), 0, pw - 1)
            r = np.clip((v[m] * ph + dy).astype(int), 0, ph - 1)
            acc += P[r, c]
        return acc / len(jit)
    front = (nrm[:, 1] < -0.3) & (z < top) & (z > top - PRINT_H) & (np.abs(x) < PRINT_W / 2)
    back = (nrm[:, 1] > 0.3) & (z < top) & (z > top - SIGN) & (np.abs(x) < SIGN / 2)
    for m, u, v in ((front, 0.5 + x / PRINT_W, 0.5 + 0.5 * (z - (top - PRINT_H)) / PRINT_H),
                    (back, 0.25 - 0.5 * x / SIGN, 0.5 * (z - (top - SIGN)) / SIGN)):
        if not m.any(): continue
        s = sample(u, v, m)
        a = s[:, 3:4]
        px[m, :3] = px[m, :3] * (1 - a) + s[:, :3] * a
    img.pixels[:] = px.ravel()
    print(f"REPORT print: front {front.sum()} texels, back {back.sum()} texels")


def decimate(scan, tris):
    cur = sum(len(p.vertices) - 2 for p in scan.data.polygons)
    if cur <= tris: return
    m = scan.modifiers.new("dec", 'DECIMATE'); m.ratio = tris / cur
    bpy.context.view_layer.objects.active = scan
    bpy.ops.object.modifier_apply(modifier=m.name)


# ---------------------------------------------------------------- мерки по сечениям
class Body:
    """Облако точек тела в T-позе (Z вверх, лицом в -Y). Ориентиры ищутся одинаково для S3 и для скана."""

    def __init__(self, co):
        self.co = np.asarray(co, dtype=float)
        x, z = np.abs(self.co[:, 0]), self.co[:, 2]
        self.top = z.max()
        # подмышка: первый |x|, где вертикальный размах сечения (выше бёдер) меньше 0,3 м — дальше только рука
        up = self.co[z > 0.45 * self.top]
        ax = np.abs(up[:, 0])
        self.armpit_x = None
        for xb in np.arange(0.08, ax.max(), 0.01):
            sel = up[(ax > xb) & (ax < xb + 0.015)]
            if len(sel) > 3 and np.ptp(sel[:, 2]) < 0.30:
                self.armpit_x = xb; break
        self.tip_x = ax.max()
        arm = up[(ax > self.armpit_x) & (ax < self.armpit_x + 0.03)]
        self.shoulder_z = float(np.median(arm[:, 2]))
        # пах: самое нижнее z, где есть точки у оси x=0
        self.crotch = None
        for zb in np.arange(0.2 * self.top, 0.65 * self.top, 0.004):
            if np.any((np.abs(z - zb) < 0.004) & (x < 0.012)):
                self.crotch = zb; break
        # шея: самое узкое сечение между плечами и макушкой
        best = (9, None)
        for zb in np.arange(self.shoulder_z, self.top - 0.12, 0.005):
            sel = self.co[(np.abs(z - zb) < 0.005) & (x < self.armpit_x)]
            if len(sel) > 3:
                w = np.ptp(sel[:, 0])
                if w < best[0]: best = (w, zb)
        self.neck_z = best[1]
        self.zmarks = [0.0, self.crotch, self.shoulder_z, self.neck_z, self.top]
        self.xmarks = [0.0, self.armpit_x, self.tip_x]

    def slice(self, region, side, t):
        """Точки сечения: region torso|leg -> по z, arm -> по |x|. Возвращает bbox двух поперечных осей."""
        co = self.co
        x, z = co[:, 0], co[:, 2]
        for w in (0.008, 0.016, 0.03, 0.06):
            if region == "arm":
                m = (np.abs(np.abs(x) - t) < w) & (np.sign(x) == side) & (z > 0.45 * self.top)
                axes = (1, 2)
            else:
                m = (np.abs(z - t) < w)
                if t > self.crotch - 0.02: m &= np.abs(x) < self.armpit_x
                if region == "leg": m &= (np.sign(x) == side)
                axes = (0, 1)
            sel = co[m]
            if len(sel) >= 4:
                return axes, sel[:, axes].min(0), sel[:, axes].max(0)
        raise RuntimeError(f"empty slice {region} {side} {t}")


def remap(v, src, dst):
    return float(np.interp(v, src, dst))


def map_point(p, region, side, A, B):
    """Точка p в теле A -> соответствующая точка в теле B."""
    p = np.array(p[:])
    if region == "arm":
        ta = abs(p[0]); tb = remap(ta, A.xmarks, B.xmarks)
    else:
        ta = p[2]; tb = remap(ta, A.zmarks, B.zmarks)
    axes, amin, amax = A.slice(region, side, ta)
    _, bmin, bmax = B.slice(region, side, tb)
    rel = (p[list(axes)] - amin) / np.maximum(amax - amin, 1e-4)
    q = np.zeros(3)
    q[list(axes)] = bmin + rel * (bmax - bmin)
    if region == "arm": q[0] = side * tb
    else: q[2] = tb
    return Vector(q)


def region_of(name):
    side = 1 if name.endswith("_l") else (-1 if name.endswith("_r") else 0)
    if name.startswith(("upperarm", "lowerarm", "hand", "index", "middle", "ring", "pinky", "thumb")): return "arm", side
    if name.startswith(("thigh", "calf", "foot", "ball")): return "leg", side
    return "torso", 0


# ---------------------------------------------------------------- скелет на скан
KEEP_DIR = {"pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head"}


def fit_skeleton(arm, A, B):
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    ebs = arm.data.edit_bones
    old = {eb.name: (eb.head.copy(), eb.tail.copy(), eb.z_axis.copy()) for eb in ebs}
    new_head = {}
    for eb in ebs:
        if eb.name == "root": new_head[eb.name] = eb.head.copy(); continue
        r, s = region_of(eb.name)
        new_head[eb.name] = map_point(eb.head, r, s, A, B)
    moved = max((new_head[n] - old[n][0]).length for n in new_head)
    print(f"REPORT fit: max joint move {moved:.3f} m")
    for eb in ebs:
        h0, t0, z0 = old[eb.name]
        if eb.name == "root": continue  # корень остаётся как в S3: от него идут смещения клипов
        kids = [c for c in eb.children if c.use_connect]
        h = new_head[eb.name]
        if kids:
            t = new_head[kids[0].name]
        else:  # концевая кость: направление S3, длина масштабом региона
            r, s = region_of(eb.name)
            t = map_point(t0, r, s, A, B)
        if eb.name in KEEP_DIR:  # позвоночник и голова сохраняют наклон S3: иначе поза S3 наклонит голову скана
            t = h + (t0 - h0).normalized() * (t - h).length
        eb.head = h; eb.tail = t
        R = (t0 - h0).normalized().rotation_difference((t - h).normalized())
        eb.align_roll(R @ z0)
    bpy.ops.object.mode_set(mode='OBJECT')


def skin(arm, scan):
    bpy.ops.object.select_all(action='DESELECT')
    scan.select_set(True); arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    # bone heat не всегда находит решение для отдельных островков (глаза, мелкие куски скана):
    # такие вершины берут веса ближайшей взвешенной вершины
    vs = scan.data.vertices
    bad = [v.index for v in vs if not v.groups]
    good = [v for v in vs if v.groups]
    kd = K.kdtree.KDTree(len(good))
    for i, v in enumerate(good): kd.insert(v.co, i)
    kd.balance()
    for i in bad:
        src = good[kd.find(vs[i].co)[1]]
        for e in src.groups: scan.vertex_groups[e.group].add([i], e.weight, 'REPLACE')
    print(f"REPORT skin: vertices without weights {len(bad)} (copied from nearest)")


def pose_to_rest(arm, scan, rest_rot):
    """Повернуть кости как в rest S3 и применить как rest: клипы UAL (локальные повороты) встают без ретаргета."""
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    depth = lambda b: 0 if not b.parent else 1 + depth(b.parent)
    for pb in sorted(arm.pose.bones, key=depth):
        cur = pb.matrix.copy()
        pb.matrix = Matrix.LocRotScale(cur.translation, rest_rot[pb.name], Vector((1, 1, 1)))
        bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.objects.active = scan
    mod = next(m for m in scan.modifiers if m.type == 'ARMATURE')
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    m = scan.modifiers.new("Armature", 'ARMATURE'); m.object = arm
    ang = lambda q: min(q.angle, 2 * math.pi - q.angle)
    err = max(ang(b.matrix_local.to_quaternion().rotation_difference(rest_rot[b.name])) for b in arm.data.bones)
    print(f"REPORT rest rotation max diff vs S3: {math.degrees(err):.3f} deg")


def round_head(scan, B, it):
    """На голову скана ~250 вершин, рельеф бугристый — под боковым светом лицо в пятнах, глаза «щурятся».
    Голову подразбиваем (гуще и круглее), лицо сглаживаем; черты несёт текстура (проекция идёт после)."""
    import bmesh
    me = scan.data
    bm = bmesh.new(); bm.from_mesh(me)
    lim = B.neck_z - 0.02
    head_f = [f for f in bm.faces if f.calc_center_median().z > lim]
    edges = list({e for f in head_f for e in f.edges})
    bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1, use_grid_fill=True, smooth=1.0)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    head_v = [v for v in bm.verts if v.co.z > lim + 0.01]
    cy = sum(v.co.y for v in head_v) / len(head_v)
    face = [v for v in head_v if v.co.y < cy - 0.01 and v.co.z > lim + 0.03]   # перед головы, без шеи и ушей сзади
    for _ in range(it):
        bmesh.ops.smooth_vert(bm, verts=face, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    for _ in range(3):  # общий «мультяшный» обвод всей головы
        bmesh.ops.smooth_vert(bm, verts=head_v, factor=0.3, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    legs = [v for v in bm.verts if 0.12 < v.co.z < B.crotch - 0.08 and not v.is_boundary]   # складки-«вены» скана на голенях
    for _ in range(3):
        bmesh.ops.smooth_vert(bm, verts=legs, factor=0.4, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    for f in bm.faces: f.smooth = True
    bm.to_mesh(me); bm.free()
    print(f"REPORT round head: {len(head_v)} head verts, face {len(face)} x{it}; legs {len(legs)}")


def split_crotch(scan, zc):
    """TRELLIS сплавил шорты между бёдрами в одну перемычку — от паха почти до колен: в позах с разведёнными ногами
    она тянется юбкой. Режем её плоскостью x = 0 ниже паха и закрываем каждую штанину внутренней стенкой
    (стенки двух ног в rest-позе совпадают, как сомкнутые бёдра, и расходятся, когда ноги расходятся)."""
    import bmesh
    me = scan.data
    bm = bmesh.new(); bm.from_mesh(me)
    reg = [f for f in bm.faces if f.calc_center_median().z < zc and abs(f.calc_center_median().x) < 0.08]
    geom = reg + list({e for f in reg for e in f.edges}) + list({v for f in reg for v in f.verts})
    cut = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, 0), plane_no=(1, 0, 0), dist=1e-6)["geom_cut"]
    edges = [e for e in cut if isinstance(e, bmesh.types.BMEdge)]
    bmesh.ops.split_edges(bm, edges=edges)
    on = lambda v: abs(v.co.x) < 1e-5 and v.co.z < zc + 0.03
    bnd = [e for e in bm.edges if e.is_boundary and on(e.verts[0]) and on(e.verts[1])]
    uv = bm.loops.layers.uv.active
    walls = []
    for s in (1, -1):
        es = [e for e in bnd if (e.link_faces[0].calc_center_median().x > 0) == (s > 0)]
        adj = {}
        for e in es:
            for v in e.verts: adj.setdefault(v, []).append(e)
        ends = [v for v, l in adj.items() if len(l) == 1]
        if len(ends) != 2:
            print(f"REPORT crotch side {s}: {len(es)} cut edges, {len(ends)} chain ends -> wall skipped"); continue
        path, prev = [ends[0]], None
        while True:
            nxt = [e for e in adj[path[-1]] if e is not prev]
            if not nxt: break
            prev = nxt[0]; path.append(prev.other_vert(path[-1]))
        mid = min(path, key=lambda v: v.co.z)          # низ перемычки — точно ткань шорт
        l0 = next(l for l in mid.link_loops)
        f = bm.faces.new(path)
        f.normal_update()
        if f.normal.x * s > 0: f.normal_flip()           # стенка штанины смотрит к другой ноге
        for l in f.loops: l[uv].uv = l0[uv].uv.copy()    # один тексель шорт: стенка в тени между ног
        walls.append(f)
        print(f"REPORT crotch side {s}: wall of {len(path)} verts, z {min(v.co.z for v in path):.3f}..{zc:.3f}")
    tri = bmesh.ops.triangulate(bm, faces=walls)["faces"]
    for f in tri: f.smooth = True
    bm.to_mesh(me); bm.free()


LEG_PARTS = ("thigh", "calf", "foot", "ball")


def crotch_weights(scan, zc):
    """После разреза каждая сторона перемычки — только на своей ноге (bone heat смешал оба бедра почти 50/50)."""
    me = scan.data
    sx = np.zeros(len(me.vertices))
    for p in me.polygons:
        for i in p.vertices: sx[i] += p.center.x
    names = [g.name for g in scan.vertex_groups]
    n = 0
    for v in me.vertices:
        # пах над разрезом (спереди и сзади по центру): больше на тазу — иначе при поднятых бёдрах (GetUp, Burpee)
        # ткань висит полотном посередине между ними
        g = 0.6 * K.smoothstep(0.08, 0.02, abs(v.co.x)) * K.smoothstep(zc - 0.03, zc + 0.01, v.co.z) \
            * K.smoothstep(zc + 0.16, zc + 0.08, v.co.z)
        if g:
            ws = {names[x.group]: x.weight for x in v.groups}
            th = sum(w for nm, w in ws.items() if nm.startswith("thigh"))
            if th > 1e-3:
                for nm in list(ws):
                    if nm.startswith("thigh"): ws[nm] *= 1 - g
                ws["pelvis"] = ws.get("pelvis", 0.0) + th * g
                for nm, w in ws.items(): scan.vertex_groups[nm].add([v.index], w, 'REPLACE')
        k = K.smoothstep(zc + 0.06, zc - 0.02, v.co.z)  # выше паха не трогаем
        if not k: continue
        other = "_r" if sx[v.index] > 0 else "_l"
        ws = {names[g.group]: g.weight for g in v.groups}
        drop = {nm: w * k for nm, w in ws.items() if nm.endswith(other) and nm.startswith(LEG_PARTS)}
        if sum(drop.values()) < 1e-3: continue
        for nm, w in drop.items(): ws[nm] -= w
        tot = sum(ws.values())
        if tot < 1e-6: continue
        for nm, w in ws.items(): scan.vertex_groups[nm].add([v.index], w / tot, 'REPLACE')
        n += 1
    print(f"REPORT crotch weights: {n} vertices moved to their own leg")


def fit_height(arm, scan):
    """Мультяшная голова добавляет ~4 см: меш и скелет вместе масштабируются к росту H (с головой)."""
    me = scan.data
    top = max(v.co.z for v in me.vertices)
    k = H / top
    me.transform(Matrix.Scale(k, 4)); me.update()
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for eb in arm.data.edit_bones: eb.head *= k; eb.tail *= k
    bpy.ops.object.mode_set(mode='OBJECT')
    print(f"REPORT height {top:.3f} -> {H:.3f} (x{k:.4f})")


def chunky_shoes(arm, scan):
    """Кроссовки скана плоские, как тапочки: шире, носок длиннее, верх выше — белые «игрушечные» кроссовки."""
    W = K.vweights(scan)
    for side in ("l", "r"):
        ank, ball = K.bone_head(arm, f"foot_{side}"), K.bone_head(arm, f"ball_{side}")
        for v, w in zip(scan.data.vertices, W):
            if (v.co.x > 0) != (side == "l"): continue
            tot = sum(w.values()) or 1
            k = sum(x for nm, x in w.items() if nm in (f"foot_{side}", f"ball_{side}")) / tot
            k *= K.smoothstep(0.16, 0.10, v.co.z)
            if not k: continue
            c = v.co.copy()
            c.x += (c.x - ank.x) * 0.16 * k
            if c.y < ball.y: c.y += (c.y - ball.y) * 0.14 * k       # носок вперёд (перед — −Y)
            elif c.y > ank.y: c.y += (c.y - ank.y) * 0.08 * k       # пятка назад
            c.z += 0.014 * k * K.smoothstep(0.0, 0.03, v.co.z)      # толще подошва и выше верх, низ на земле
            v.co = c


# целевые радиусы рук и ног 90-килограммового Кирилла (м) в точках t = 0, .25, .5, .75, 1 вдоль кости;
# шорты ниже колена и рукава футболки — свободные, поэтому у бедра и плеча с запасом
LIMB = {"upperarm": ("lowerarm", (0.095, 0.090, 0.080, 0.062, 0.054)),   # рукав футболки свободный
        "lowerarm": ("hand", (0.048, 0.045, 0.041, 0.037, 0.034)),
        "thigh": ("calf", (0.125, 0.115, 0.107, 0.100, 0.095)),
        "calf": ("foot", (0.090, 0.072, 0.058, 0.048, 0.041))}
TORSO_B = ("pelvis", "spine_01", "spine_02", "spine_03", "clavicle_l", "clavicle_r")
ARM_PARTS = ("upperarm", "lowerarm", "hand", "index", "middle", "ring", "pinky", "thumb")


def athletic_base(arm, scan):
    """Скан = 190 кг (heavy). Базовая фигура (90 кг) — не «скан минус жир», а атлетичный силуэт по целевым меркам:
    грудь шире талии, живот плоский, руки и ноги ровные, шея и челюсть суше. Каждая часть тела сжимается к своей оси
    (позвоночник, кость руки или ноги) до целевого размера — по сечениям, поэтому форма задаётся мерками, а не тем,
    как висел жир. Больше скана фигура нигде не становится."""
    me = scan.data
    n = len(me.vertices)
    co = np.empty(n * 3); me.vertices.foreach_get("co", co); co = co.reshape(n, 3)
    W = K.vweights(scan)
    tot = np.array([sum(w.values()) or 1 for w in W])
    wb = lambda nm: np.array([w.get(nm, 0.0) for w in W]) / tot
    wsum = lambda pred: np.array([sum(x for k, x in w.items() if pred(k)) for w in W]) / tot
    bh = lambda nm: np.array(K.bone_head(arm, nm)[:])
    sp = sorted([bh(nm) for nm in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01")], key=lambda p: p[2])
    sz, sy = np.array([p[2] for p in sp]), np.array([p[1] for p in sp])
    hip, pz, sp3, up = bh("thigh_l")[2], bh("pelvis")[2], bh("spine_03")[2], bh("upperarm_l")[2]
    z = co[:, 2]
    wt, wa = wsum(lambda k: k in TORSO_B), wsum(lambda k: k.startswith(ARM_PARTS))
    # bone heat отдаёт бока груди и живота рукам: ниже подмышки это корпус (иначе бока тянет к оси руки, а футболка
    # остаётся «палаткой»)
    # рукав в T-позе не ниже up - 0,13: ниже — корпус; в полосе у подмышки корпус только ближе к оси, чем плечо
    xs = bh("upperarm_l")[0]
    low = np.maximum(ssv(up - 0.12, up - 0.22, z), ssv(up - 0.03, up - 0.13, z) * ssv(xs + 0.06, xs - 0.02, np.abs(co[:, 0])))
    wt = wt + wa * low
    arm_k = 1 - low

    # ---- корпус: полуширина, глубина вперёд и назад от оси позвоночника — по сечениям
    cy = np.interp(z, sz, sy); dy = co[:, 1] - cy
    tm = wa * arm_k < 0.2                       # всё сечение, кроме рук (и бёдра у таза — шорты)
    bins = np.arange(hip - 0.12, up + 0.09, 0.02)
    meas = np.full((len(bins), 3), np.nan)
    for i, b in enumerate(bins):
        s = tm & (np.abs(z - b) < 0.015)
        f, k = s & (dy < 0), s & (dy > 0)
        if s.sum() > 6: meas[i, 0] = np.percentile(np.abs(co[s, 0]), 97)
        if f.sum() > 3: meas[i, 1] = np.percentile(-dy[f], 97)
        if k.sum() > 3: meas[i, 2] = np.percentile(dy[k], 97)
    for j in range(3):
        ok = ~np.isnan(meas[:, j]); meas[:, j] = np.interp(bins, bins[ok], meas[ok, j])
    #      бедро-низ    таз        низ живота  талия      грудь       верх груди  плечи (не сужаем)
    tz = [hip - 0.10, hip, pz + 0.12, pz + 0.20, sp3 + 0.05, up - 0.04, up + 0.06]
    tgt = np.array([[0.215, 0.10, 0.14], [0.195, 0.11, 0.135], [0.16, 0.108, 0.11], [0.152, 0.108, 0.105],
                    [0.20, 0.145, 0.12], [0.24, 0.135, 0.12], [0.40, 0.125, 0.12]])
    fac = np.stack([np.clip(np.interp(bins, tz, tgt[:, j]) / meas[:, j], 0.3, 1.0) for j in range(3)], 1)
    g = np.exp(-0.5 * (np.arange(-3, 4) / 1.5) ** 2); g /= g.sum()          # без ступенек по высоте
    fac = np.stack([np.convolve(np.pad(fac[:, j], 3, mode='edge'), g, 'valid') for j in range(3)], 1)
    for nm, zz in (("hip", hip), ("waist", pz + 0.20), ("chest", sp3 + 0.05)):
        i = int(np.argmin(np.abs(bins - zz)))
        print(f"REPORT athletic {nm} z {zz:.2f}: scan w/f/b {np.round(meas[i], 3)} -> x{np.round(fac[i], 2)}")
    fx, ff, fb = (np.interp(z, bins, fac[:, j]) for j in range(3))
    fy = ff + (fb - ff) * ssv(-0.03, 0.03, dy)
    torso_co = np.c_[co[:, 0] * fx, cy + dy * fy, z]
    disp = (torso_co - co) * wt[:, None]

    # ---- руки, ноги, шея: к оси кости по сечениям
    tp = np.linspace(0, 1, 5); tb = np.linspace(0, 1, 11)
    segs = [(f"{b}_{s}", f"{nx}_{s}", r) for s in ("l", "r") for b, (nx, r) in LIMB.items()]
    segs.append(("neck_01", "Head", (0.072, 0.070, 0.068, 0.066, 0.066)))
    for name, nxt, rad in segs:
        w = wb(name) * (arm_k if name.startswith(ARM_PARTS) else 1); sel = w > 1e-3
        if not sel.any(): continue
        a = bh(name); d = bh(nxt) - a; L = np.linalg.norm(d); u = d / L
        tr = (co - a) @ u / L
        dom = sel & (w > 0.5)
        cen = np.full((len(tb), 3), np.nan); R = np.full(len(tb), np.nan)
        for i, t0 in enumerate(tb):
            s = dom & (np.abs(tr - t0) < 0.06)
            if s.sum() < 5: continue
            p = co[s]; c = p.mean(0); q = (p - c) - np.outer((p - c) @ u, u)
            cen[i] = c; R[i] = np.percentile(np.linalg.norm(q, axis=1), 90)
        ok = ~np.isnan(R)
        if ok.sum() < 2: continue
        R = np.interp(tb, tb[ok], R[ok])
        cen = np.stack([np.interp(tb, tb[ok], cen[ok, j]) for j in range(3)], 1)
        f = np.clip(np.interp(tb, tp, rad) / R, 0.35, 1.0)
        t = np.clip(tr, 0, 1)
        cv = np.stack([np.interp(t, tb, cen[:, j]) for j in range(3)], 1)
        rel = co - cv; perp = rel - np.outer(rel @ u, u)
        limb_co = co - perp * (1 - np.interp(t, tb, f))[:, None]
        if name.startswith("thigh"):  # верх бедра перенимает форму таза — иначе на поясе «карниз»
            k = (0.75 * ssv(hip - 0.24, hip + 0.02, z))[:, None]
            limb_co = limb_co * (1 - k) + torso_co * k
        disp += (limb_co - co) * w[:, None]
        print(f"REPORT athletic {name}: scan r {np.round(R[[0, 5, 10]], 3)} -> x{np.round(f[[0, 5, 10]], 2)}")

    # ---- лицо: челюсть уже, под подбородком суше (второй подбородок уходит)
    hj = bh("Head"); rel = co - hj
    face_co = co.copy()
    face_co[:, 0] = hj[0] + rel[:, 0] * (1 - 0.13 * ssv(0.135, 0.055, rel[:, 2]))
    face_co[:, 1] += 0.02 * np.exp(-0.5 * ((rel[:, 2] + 0.02) / 0.02) ** 2) * ssv(-0.06, -0.12, rel[:, 1])
    disp += (face_co - co) * (wb("Head") + wb("neck_01"))[:, None]

    base = co + disp
    scan.shape_key_add(name="Basis", from_mix=False)
    hk = scan.shape_key_add(name="heavy", from_mix=False)     # = скан
    hk.slider_min, hk.slider_max = 0.0, 1.0
    me.shape_keys.key_blocks["Basis"].data.foreach_set("co", base.ravel())
    me.vertices.foreach_set("co", base.ravel())
    me.update()
    print(f"REPORT athletic: max shift {np.linalg.norm(disp, axis=1).max():.3f} m, mean {np.linalg.norm(disp, axis=1).mean():.3f} m")


# ---------------------------------------------------------------- сборка
def main():
    cache = opt.get("s3cache")
    if cache and os.path.exists(cache):  # S3-тело и скелет уже собраны (ускоряет итерации)
        bpy.ops.wm.open_mainfile(filepath=cache)
        bpy.context.scene.render.fps = K.FPS
        arm, body = bpy.data.objects["Kirill_Rig"], bpy.data.objects["Kirill"]
        s = bpy.context.scene["s3_scale"]
    else:
        K.reset()
        arm, body = K.build_base()
        s = K.cartoonify(arm, body)
        L3 = K.dress(arm, body)
        K.add_heavy(arm, body, L3)
        bpy.context.scene["s3_scale"] = s
        if cache: bpy.ops.wm.save_as_mainfile(filepath=cache)
    heavy = body.data.shape_keys.key_blocks["heavy"]
    A = Body([heavy.data[i].co[:] for i in range(len(body.data.vertices))])
    print("REPORT S3 marks z", [round(v, 3) for v in A.zmarks], "x", [round(v, 3) for v in A.xmarks])
    rest_rot = {b.name: b.matrix_local.to_quaternion() for b in arm.data.bones}
    pelvis0 = arm.data.bones["pelvis"].head_local.z

    if opt["scan"] == "self":
        scan = body.copy(); scan.data = body.data.copy(); bpy.context.collection.objects.link(scan)
        scan.shape_key_clear(); scan.vertex_groups.clear(); scan.modifiers.clear(); scan.parent = None
        scan.data.vertices.foreach_set("co", [c for i in range(len(body.data.vertices)) for c in heavy.data[i].co])
        scan.name = "Scan"
    else:
        scan = import_scan(opt["scan"])
        normalize(scan, float(opt.get("rotz", 0)))
        decimate(scan, int(opt.get("tris", 18000)))
        for p in scan.data.polygons: p.use_smooth = True
    B = Body([v.co[:] for v in scan.data.vertices])
    if opt["scan"] != "self":
        round_head(scan, B, int(opt.get("facesmooth", 12)))
        B = Body([v.co[:] for v in scan.data.vertices])
        if opt.get("ref"): project_face(scan, B, opt["ref"], int(opt.get("tex", 2048)))
    print("REPORT scan marks z", [round(v, 3) for v in B.zmarks], "x", [round(v, 3) for v in B.xmarks])

    fit_skeleton(arm, A, B)
    bpy.data.objects.remove(body)
    zc = arm.data.bones["thigh_l"].head_local.z - 0.11   # пах: ниже — перемычка шорт между бёдрами
    if opt["scan"] != "self": split_crotch(scan, zc)
    skin(arm, scan)
    crotch_weights(scan, zc)
    pose_to_rest(arm, scan, rest_rot)
    hs = float(opt.get("headscale", 1.0)); hw = float(opt.get("headwide", 1.0))
    if hs != 1.0 or hw != 1.0:  # мультяшная пропорция: голова крупнее (читается на телефоне), лицо круглее, как у Кирилла
        c = arm.data.bones["Head"].head_local
        gi = scan.vertex_groups["Head"].index
        k = Vector((hs * hw, hs, hs))
        for v in scan.data.vertices:
            w = next((e.weight for e in v.groups if e.group == gi), 0.0)
            if w: v.co = c + (v.co - c) * (Vector((1, 1, 1)) + (k - Vector((1, 1, 1))) * w)
    fit_height(arm, scan)
    chunky_shoes(arm, scan)
    athletic_base(arm, scan)
    scan.name = "Kirill"; scan.data.name = "Kirill"
    s_new = s * arm.data.bones["pelvis"].head_local.z / pelvis0
    print(f"REPORT loc scale {s:.4f} -> {s_new:.4f}")
    if opt.get("noclips") != "1": K.build_clips(arm, s_new)
    K.report(arm, scan)
    if opt.get("blend"): bpy.ops.wm.save_as_mainfile(filepath=opt["blend"])
    K.export(arm, scan)
    print("OK", K.OUT)


main()
