#!/usr/bin/env bash
# Сборка public/models/coach.glb (тренер; прежний мультяшный Кирилл S3) из ассетов Quaternius (CC0).
# Сам Кирилл теперь по скану: tools/blender/build_scan.sh.
#   bash tools/blender/build.sh [путь к vendor]
# Нужно: Blender 5.3 (BLENDER=... если не в стандартной папке), Node (npx скачает @gltf-transform/cli).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
vendor="${1:-$root/../zaliznyi-khlopets-refs/vendor}"
blender="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
tmp="$(mktemp -d)"
"$blender" -b --python "$here/build_kirill.py" -- --vendor "$vendor" --out "$tmp/kirill_raw.glb" | grep -E 'REPORT|^OK|Error|Traceback' || true
test -s "$tmp/kirill_raw.glb"
# meshopt (геометрия, морф, анимации) + webp; палитру не делаем — материалы остаются по именам (M_Shirt и т.д.)
npx -y @gltf-transform/cli@4 optimize "$tmp/kirill_raw.glb" "$root/public/models/coach.glb" \
  --compress meshopt --texture-compress webp --texture-size 1024 \
  --simplify false --palette false --flatten false --join false --instance false
ls -l "$root/public/models/coach.glb"
