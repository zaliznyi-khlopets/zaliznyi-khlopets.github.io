#!/usr/bin/env bash
# Сборка public/models/kirill.glb (S3c): тело Quaternius + голова со скана TRELLIS (docs/CHARACTER.md).
#   bash tools/blender/build_scan.sh [папка refs]
# В refs (рядом с репо, не в git): kirill-trellis.glb (выход TRELLIS), kirill-tripo-tpose.jpg (T-поза Олега),
# vendor/ (паки Quaternius).
# Нужно: Blender 5.3 (BLENDER=...), Python с Pillow (prep_ref.py), Node (npx скачает @gltf-transform/cli).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
refs="${1:-$root/../zaliznyi-khlopets-refs}"
blender="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
tmp="$(mktemp -d)"
# 1. картинка для лица: ×2 и брови
python "$here/prep_ref.py" "$refs/kirill-tripo-tpose.jpg" "$tmp/ref2.png"
# 2. скан: голова, морф heavy, веса (без клипов — тело будет от Quaternius)
"$blender" -b --python "$here/build_kirill_scan.py" -- --vendor "$refs/vendor" --scan "$refs/kirill-trellis.glb" \
  --ref "$tmp/ref2.png" --toon 1 --headscale 1.15 --headwide 1.08 --tex 2048 --noclips 1 \
  --out "$tmp/scan_raw.glb" | grep -E 'REPORT|^OK|Error|Traceback' || true
test -s "$tmp/scan_raw.glb"
# 3. тело Quaternius + голова скана (шея, челюсть, своя текстура головы с картинки) + клипы
"$blender" -b --python "$here/build_kirill_q.py" -- --vendor "$refs/vendor" --head "$tmp/scan_raw.glb" \
  --ref "$tmp/ref2.png" --out "$tmp/kirill_raw.glb" | grep -E 'REPORT|^OK|Error|Traceback' || true
test -s "$tmp/kirill_raw.glb"
npx -y @gltf-transform/cli@4 optimize "$tmp/kirill_raw.glb" "$root/public/models/kirill.glb" \
  --compress meshopt --texture-compress webp --texture-size 1024 \
  --simplify false --palette false --flatten false --join false --instance false
ls -l "$root/public/models/kirill.glb"
