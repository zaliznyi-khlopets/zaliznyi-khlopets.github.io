#!/usr/bin/env bash
# Парк поїздів + реквізит і бонуси гри → public/models/trains/park.glb, public/models/items.glb
#   bash tools/blender/build_trains.sh
# Нужно: Blender 5.3 (BLENDER=... если не в стандартной папке), Node (npx скачает @gltf-transform/cli).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
blender="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
tmp="$(mktemp -d)"
out="$tmp"; command -v cygpath >/dev/null && out="$(cygpath -w "$tmp")"
"$blender" -b --factory-startup --python "$here/build_trains.py" -- --out "$out" | grep -E 'REPORT|^OK|Error|Traceback' || true
test -s "$tmp/park_raw.glb" && test -s "$tmp/items_raw.glb"
mkdir -p "$root/public/models/trains"
# meshopt + квантование; вершинные цвета и имена узлов/материалов сохраняем (игра ищет модели по имени)
for pair in "park_raw.glb:public/models/trains/park.glb" "items_raw.glb:public/models/items.glb"; do
  npx -y @gltf-transform/cli@4 optimize "$tmp/${pair%%:*}" "$root/${pair##*:}" \
    --compress meshopt --simplify false --palette false --flatten false --join false --instance false --texture-compress false
done
ls -l "$root/public/models/trains/park.glb" "$root/public/models/items.glb"
