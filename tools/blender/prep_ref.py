# Подготовка фронтальной картинки для проекции лица: ×2 (Lanczos — меньше «лесенки» на текстуре) и брови.
# У Кирилла светлые брови почти не видны на фото — на модели они должны читаться: рисуем мягкие дуги
# по его собственной линии бровей (точки размечены по kirill-tripo-tpose.jpg, px исходника).
#   python tools/blender/prep_ref.py <in.jpg> <out.png>
import sys
from PIL import Image, ImageDraw, ImageFilter

UP = 2
# дуги бровей: (x, y) от внешнего края к внутреннему, px исходника
BROWS = [
    [(521, 110), (530, 106.5), (541, 105), (552, 105.5), (561, 107.5)],
    [(578, 107.5), (587, 105), (598, 104.5), (609, 105.5), (619, 109)],
]
COLOR = (122, 92, 60)   # тёмно-русый: темнее волос, но не чёрный
ALPHA = 0.62
WIDTH = 3.2             # px исходника, в середине; к краям тоньше

src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")
im = im.resize((im.width * UP, im.height * UP), Image.LANCZOS)
mask = Image.new("L", im.size, 0)
d = ImageDraw.Draw(mask)
for arc in BROWS:
    n = len(arc)
    for i in range(n - 1):
        (x0, y0), (x1, y1) = arc[i], arc[i + 1]
        t = (i + 0.5) / (n - 1)
        w = WIDTH * (0.55 + 0.45 * (1 - abs(2 * t - 1)))   # толще к середине
        d.line([(x0 * UP, y0 * UP), (x1 * UP, y1 * UP)], fill=255, width=max(1, round(w * UP)))
        r = w * UP / 2
        d.ellipse([x1 * UP - r, y1 * UP - r, x1 * UP + r, y1 * UP + r], fill=255)
mask = mask.filter(ImageFilter.GaussianBlur(UP * 1.1)).point(lambda v: int(v * ALPHA))
im.paste(Image.new("RGB", im.size, COLOR), (0, 0), mask)
im.save(dst)
print("OK", dst, im.size)
