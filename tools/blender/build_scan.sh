#!/usr/bin/env bash
# Сборка public/models/kirill.glb: скан TRELLIS + скелет, клипы и морф из build_kirill.py (docs/CHARACTER.md).
#   bash tools/blender/build_scan.sh [папка refs]
# В refs (рядом с репо, не в git): kirill-trellis.glb (выход TRELLIS), kirill-tripo-tpose.jpg (T-поза Олега),
# kirill-thin-face.png (фото после похудения -> public/models/kirill-thin.webp), vendor/ (паки Quaternius). Нужно: Blender 5.3 (BLENDER=...), Node (npx скачает @gltf-transform/cli).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
refs="${1:-$root/../zaliznyi-khlopets-refs}"
blender="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
tmp="$(mktemp -d)"
"$blender" -b --python "$here/build_kirill_scan.py" -- --vendor "$refs/vendor" --scan "$refs/kirill-trellis.glb" \
  --ref "$refs/kirill-tripo-tpose.jpg" --thinref "$refs/kirill-thin-face.png" --thinout "$root/public/models/kirill-thin.webp" \
  --toon 1 --headscale 1.15 --headwide 1.08 --tex 2048 \
  --out "$tmp/kirill_raw.glb" | grep -E 'REPORT|^OK|Error|Traceback' || true
test -s "$tmp/kirill_raw.glb"
npx -y @gltf-transform/cli@4 optimize "$tmp/kirill_raw.glb" "$root/public/models/kirill.glb" \
  --compress meshopt --texture-compress webp --texture-size 2048 \
  --simplify false --palette false --flatten false --join false --instance false
ls -l "$root/public/models/kirill.glb" "$root/public/models/kirill-thin.webp"
