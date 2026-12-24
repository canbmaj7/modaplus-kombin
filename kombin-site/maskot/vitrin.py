# Ana sayfa giriş sahnesi: iki kemerli butik duvarı ve pencere ışığı.
#   Blender -b --factory-startup -P maskot/vitrin.py -- <cikti.png> [genislik] [mobil]
import bpy, math, random, sys
out, *rest = sys.argv[sys.argv.index("--") + 1:]
W = int(rest[0]) if rest else 2400
MOBIL = "mobil" in rest
K = 1.62 if MOBIL else 3.0  # kemerlerin ortadan uzaklığı
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

def mat(name, hexc, rough=0.9, bump=0.0, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    c = [((int(hexc[i:i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (1, 3, 5)]
    b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if bump:
        t = n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = 5; t.inputs["Detail"].default_value = 9
        g = n.new("ShaderNodeTexCoord"); k = n.new("ShaderNodeBump"); k.inputs["Strength"].default_value = bump; k.inputs["Distance"].default_value = 0.05
        l.new(g.outputs["Object"], t.inputs["Vector"]); l.new(t.outputs["Fac"], k.inputs["Height"]); l.new(k.outputs["Normal"], b.inputs["Normal"])
    return m

def add(name, verts, faces, m):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); me.materials.append(m); S.collection.objects.link(o); return o

def arch(cx, w, h, y0, y1, m, name):
    """Yarım daire tepeli blok; duvardan nişi oymak için."""
    p = [(cx - w, -0.5), (cx + w, -0.5)] + [(cx + w * math.cos(a), h - w + w * math.sin(a)) for a in [math.pi * i / 64 for i in range(65)]]
    n = len(p); v = [(x, y0, z) for x, z in p] + [(x, y1, z) for x, z in p]
    return add(name, v, [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)], m)

duvar, nis, zemin = mat("duvar", "#e6dcf1", bump=0.25), mat("nis", "#c9b8e4", bump=0.25), mat("zemin", "#ddd0ec", 0.55, 0.05)
altin, krem = mat("altin", "#c79a52", 0.28, metal=1.0), mat("krem", "#f2e8dc", 0.8, 0.15)

bpy.ops.mesh.primitive_cube_add(size=1); w = bpy.context.object
w.scale = (20, 1.6, 9); w.location = (0, 0.8, 4.0); w.data.materials.append(duvar)
bpy.ops.object.transform_apply(location=True, scale=True)
for cx in (-K, K):
    k = arch(cx, 1.42, 4.75, -0.5, 1.15, nis, "kes"); k.data.materials[0] = nis
    b = w.modifiers.new("nis", "BOOLEAN"); b.object = k; b.operation = "DIFFERENCE"; b.solver = "EXACT"; b.material_mode = "TRANSFER"
    k.hide_render = True; k.hide_viewport = True
    # Kemerin altın çerçevesi
    c = bpy.data.curves.new("cerceve", "CURVE"); c.dimensions = "3D"; c.bevel_depth = 0.032; c.bevel_resolution = 6
    pts = [(cx - 1.5, 0)] + [(cx - 1.5 * math.cos(a), 3.33 + 1.5 * math.sin(a)) for a in [math.pi * i / 48 for i in range(49)]] + [(cx + 1.5, 0)]
    s = c.splines.new("POLY"); s.points.add(len(pts) - 1)
    for q, (x, z) in zip(s.points, pts): q.co = (x, -0.015, z, 1)
    o = bpy.data.objects.new("cerceve", c); c.materials.append(altin); S.collection.objects.link(o)
add("zemin", [(-12, -9, 0), (12, -9, 0), (12, 2, 0), (-12, 2, 0)], [(0, 1, 2, 3)], zemin)
for x, y, r, h, m in ((-K, 0.1, 1.55 if MOBIL else 1.9, 0.16, krem), (K, 0.1, 1.55 if MOBIL else 1.9, 0.16, krem), (-5.35, -0.9, 0.42, 0.85, krem), (5.3, -0.75, 0.36, 1.25, krem), (-4.75, -1.35, 0.27, 0.4, duvar)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=r, depth=h, location=(x, y, h / 2)); o = bpy.context.object
    o.data.materials.append(m); v = o.modifiers.new("pah", "BEVEL"); v.width = 0.025; v.segments = 4; bpy.ops.object.shade_smooth_by_angle(angle=0.6)
for x, y, z, r in ((-5.35, -0.9, 1.11, 0.26), (5.3, -0.75, 1.47, 0.22)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=r, location=(x, y, z)); bpy.ops.object.shade_smooth(); bpy.context.object.data.materials.append(altin)

# Güneş, pencere çıtaları ve yaprak gölgesinden geçer.
yon = bpy.data.lights.new("gunes", "SUN"); yon.energy = 4.6; yon.angle = 0.012; yon.color = (1, 0.9, 0.78)
g = bpy.data.objects.new("gunes", yon); S.collection.objects.link(g)
from mathutils import Matrix, Vector
d = Vector((0.62, 0.62, -0.48)).normalized(); g.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
siyah = mat("golge", "#101010"); random.seed(7)
q = d.to_track_quat("-Z", "Y").to_matrix(); merkez = Vector((0.2, 0, 2.6)) - d * 9
def yama(u0, u1, v0, v1): return add("cita", [merkez + q @ Vector((u, v, 0)) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))], [(0, 1, 2, 3)], siyah)
X0, X1, Y0, Y1 = -2.5, 2.3, -1.9, 1.9
for a in ((-14, X0, -12, 12), (X1, 14, -12, 12), (X0, X1, Y1, 12), (X0, X1, -12, Y0)): yama(*a)
for i in (1, 2, 3): x = X0 + (X1 - X0) * i / 4; yama(x - 0.05, x + 0.05, Y0, Y1)
for i in (1, 2): y = Y0 + (Y1 - Y0) * i / 3; yama(X0, X1, y - 0.05, y + 0.05)
for dal in ((X1 + 0.2, Y0 + 0.2, 2.35, 11), (X0 - 0.1, Y1 + 0.2, -0.75, 9)):
    u, v, a, n = dal
    for i in range(n):
        u += 0.21 * math.cos(a); v += 0.21 * math.sin(a); a += 0.05
        for s in (-1, 1):
            t = a + s * 0.95; L = 0.5 * (1 - i / (n * 1.5)); pts = [(L * k / 12, 0.085 * math.sin(math.pi * k / 12)) for k in range(13)] + [(L * k / 12, -0.085 * math.sin(math.pi * k / 12)) for k in range(11, 0, -1)]
            add("yaprak", [merkez - d * 0.3 + q @ Vector((u + x * math.cos(t) - y * math.sin(t), v + x * math.sin(t) + y * math.cos(t), 0)) for x, y in pts], [tuple(range(len(pts)))], siyah)
for o in S.objects:
    if o.name.startswith(("cita", "yaprak")): o.visible_camera = False; o.visible_diffuse = False; o.visible_glossy = False
S.world = bpy.data.worlds.new("w"); S.world.use_nodes = True
S.world.node_tree.nodes["Background"].inputs[0].default_value = (0.95, 0.88, 0.97, 1); S.world.node_tree.nodes["Background"].inputs[1].default_value = 0.72

cam = bpy.data.cameras.new("k"); cam.lens = 50; cam.shift_y = 0.045; k = bpy.data.objects.new("k", cam); S.collection.objects.link(k)
k.location = (0, -15.2, 2.35)
if MOBIL: cam.sensor_fit = "HORIZONTAL"; cam.lens = 82; cam.shift_y = 0.21
k.rotation_euler = (math.pi / 2, 0, 0); S.camera = k
S.render.engine = "CYCLES"; S.cycles.samples = 96; S.cycles.use_denoising = True
p = bpy.context.preferences.addons["cycles"].preferences; p.compute_device_type = "METAL"; p.get_devices()
for dv in p.devices: dv.use = True
S.cycles.device = "GPU"; S.render.resolution_x = W; S.render.resolution_y = round(W * (1.3 if MOBIL else 0.56)); S.view_settings.view_transform = "AgX"; S.view_settings.look = "AgX - Medium High Contrast"; S.view_settings.exposure = 0.8
S.render.filepath = out; bpy.ops.render.render(write_still=True)
