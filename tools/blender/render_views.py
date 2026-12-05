# Рендер GLB Кирилла с трёх сторон (спереди, 3/4, сбоку, сзади) для сравнения с референсом.
#   blender -b --python tools/blender/render_views.py -- --glb kirill.glb --out dir [--heavy 1] [--size 768] [--clip Idle --frame 0]
import bpy, sys, os, math
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
opt = {argv[i][2:]: argv[i + 1] for i in range(0, len(argv) - 1, 2)}
OUT = opt["out"]; os.makedirs(OUT, exist_ok=True)
SIZE = int(opt.get("size", 768))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=opt["glb"])
sc = bpy.context.scene
for o in sc.objects:
    if o.type == 'MESH' and o.data.shape_keys and "heavy" in o.data.shape_keys.key_blocks:
        o.data.shape_keys.key_blocks["heavy"].value = float(opt.get("heavy", 1))
arm = next((o for o in sc.objects if o.type == 'ARMATURE'), None)
if arm and opt.get("clip"):
    arm.animation_data_create()
    arm.animation_data.action = bpy.data.actions[opt["clip"]]
    sc.frame_set(int(opt.get("frame", 0)))
elif arm and arm.animation_data:
    arm.animation_data.action = None
    for pb in arm.pose.bones: pb.matrix_basis.identity()

# Workbench: EEVEE в фоне на HD 520 компилирует шейдеры минутами
sc.render.engine = 'BLENDER_WORKBENCH'
sh = sc.display.shading
sh.light = 'STUDIO'; sh.color_type = 'TEXTURE'; sh.show_cavity = True; sh.cavity_type = 'WORLD'
sh.show_shadows = True; sh.shadow_intensity = 0.35
sc.display.render_aa = '8'
sc.render.resolution_x = SIZE; sc.render.resolution_y = int(SIZE * 1.15)
sc.render.film_transparent = False
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new("w"); sc.world = w
w.color = (0.02, 0.02, 0.025)
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.05, 0.06, 1)
w.node_tree.nodes["Background"].inputs[1].default_value = 0.6


def light(name, energy, rot):
    d = bpy.data.lights.new(name, 'SUN'); d.energy = energy
    o = bpy.data.objects.new(name, d); sc.collection.objects.link(o)
    o.rotation_euler = [math.radians(a) for a in rot]


light("key", 3.2, (50, 0, -30))
light("fill", 1.2, (70, 0, 140))
light("rim", 2.0, (60, 0, 200))
cam_d = bpy.data.cameras.new("cam"); cam_d.type = 'ORTHO'; cam_d.ortho_scale = 2.3
cam = bpy.data.objects.new("cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
VIEWS = {"front": 0, "34": 35, "side": 90, "back": 180}
for name, deg in VIEWS.items():
    a = math.radians(deg)
    cam.location = Vector((math.sin(a) * 6, -math.cos(a) * 6, 1.0))
    cam.rotation_euler = (math.radians(90), 0, a)
    sc.render.filepath = os.path.join(OUT, f"{name}.png")
    bpy.ops.render.render(write_still=True)
# лицо крупно
cam_d.ortho_scale = 0.55
cam.location = Vector((math.sin(math.radians(15)) * 6, -math.cos(math.radians(15)) * 6, 1.66))
cam.rotation_euler = (math.radians(90), 0, math.radians(15))
sc.render.resolution_y = SIZE
sc.render.filepath = os.path.join(OUT, "face.png")
bpy.ops.render.render(write_still=True)
print("OK", OUT)
