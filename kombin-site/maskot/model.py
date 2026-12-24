# Maskotun Blender kaynağı. Çalıştırma (kombin-site içinde):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P maskot/model.py -- site/public/maskot/lila.glb
# Koordinatlar Three.js gibi yazılır: x sağ, y yukarı, z ön. Blender'a P() çevirir.
import sys
from math import cos, exp, pi, radians, sin, sqrt

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

args = sys.argv[sys.argv.index("--") + 1:]
OUT = args[0]
DRAFT = "--taslak" in args  # hızlı deneme: düşük örnek ve küçük doku
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


RAISE = 0.16  # gövde ve baş bu kadar yukarıda durur; bacak bölümü gerçek yükseklikle yazılır


def P(p):
    return Vector((p[0], -p[2], p[1] + RAISE))


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def smooth(a, b, x):
    t = clamp((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def table(points):
    """Noktalardan geçen yumuşak (monoton) eğri."""
    xs, ys = zip(*points)
    n = len(xs)
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [d[0]] + [0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) for i in range(1, n - 1)] + [d[-1]]

    def f(x):
        if x <= xs[0]:
            return ys[0]
        if x >= xs[-1]:
            return ys[-1]
        i = next(k for k in range(n - 1) if x <= xs[k + 1])
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        return ((2 * t**3 - 3 * t**2 + 1) * ys[i] + (t**3 - 2 * t**2 + t) * h * m[i]
                + (-2 * t**3 + 3 * t**2) * ys[i + 1] + (t**3 - t**2) * h * m[i + 1])
    return f


def wobble(x, y, z, scale, amount):
    return noise.noise(Vector((x, y, z)) * scale) * amount


# ---------------------------------------------------------------- dokular
def image(name, rgb, data=False):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    if data:
        img.colorspace_settings.name = "Non-Color"
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = rgb
    img.pixels.foreach_set(px.ravel())
    img.pack()
    return img


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def weave(size=256, threads=32):
    y, x = np.mgrid[0:size, 0:size] / size * threads
    over = ((np.floor(x) + np.floor(y)) % 2) == 0
    warp, weft = np.sin((x % 1) * pi) ** 0.6, np.sin((y % 1) * pi) ** 0.6
    return np.where(over, warp, weft * 0.85)


def srgb(c):
    c = c.lstrip("#")
    return np.array([int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)


def linear(c):
    v = srgb(c)
    return [*np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4).tolist(), 1.0]


# ---------------------------------------------------------------- malzemeler
def iris(size=256):
    """Üstü siyah, altı koyu kahve; referanstaki gibi parlak cam göz."""
    y, x = np.mgrid[0:size, 0:size] / (size - 1) * 2 - 1
    r = np.sqrt(x**2 + (y + 0.12) ** 2)
    glow = (np.clip((0.15 - y) / 1.1, 0, 1) ** 1.2 * np.clip((1.02 - r) * 4, 0, 1))[..., None]
    pupil = np.clip((np.sqrt(x**2 + y**2) - 0.42) * 2.6, 0, 1)[..., None]
    return srgb("#0d0808") + (srgb("#54302a") - srgb("#0d0808")) * glow * pupil


def glow(size=64):
    """Kulak ışığı: ortası krem, kenara doğru altın."""
    t = np.clip((np.linspace(0, 1, size) - 0.42) / 0.58, 0, 1)[:, None] ** 2.6
    return np.repeat((srgb("#fff3cf") * (1 - t) + srgb("#e8c882") * t)[:, None, :], 8, 1)


def twill(size=512, threads=48):
    """Takım kumaşı: çapraz dimi örgü, hafif düzensiz iplikler."""
    rng = np.random.default_rng(4)
    y, x = np.mgrid[0:size, 0:size] / size * threads
    ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
    over = ((ix + iy) % 4) < 2
    warp, weft = np.sin((x % 1) * pi) ** 0.7, np.sin((y % 1) * pi) ** 0.7
    h = np.where(over, 0.35 + 0.65 * warp, 0.6 * weft)
    h *= 1 + 0.14 * rng.standard_normal(threads + 1)[ix] + 0.14 * rng.standard_normal(threads + 1)[iy]
    fuzz = rng.random((size, size))
    for _ in range(2):
        fuzz = (fuzz + np.roll(fuzz, 1, 0) + np.roll(fuzz, -1, 0) + np.roll(fuzz, 1, 1) + np.roll(fuzz, -1, 1)) / 5
    h = h + (fuzz - fuzz.mean()) / fuzz.std() * 0.1
    return normal_from_height(h, 0.8)


MATS = {}


def material(name, color="#ffffff", rough=0.5, metal=0.0, tex=None, normal=None, bump=0.5, emit=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = linear(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if coat:  # ince saten vernik: oyuncak plastiği
        b.inputs["Coat Weight"].default_value = coat
        b.inputs["Coat Roughness"].default_value = 0.24
    if emit:
        b.inputs["Emission Color"].default_value = linear(color)
        b.inputs["Emission Strength"].default_value = emit
    if tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = tex
        nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    if normal:
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "UV"
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = normal
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.uv_map = "UV"
        nm.inputs["Strength"].default_value = bump
        nt.links.new(uv.outputs["UV"], t.inputs["Vector"])
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    MATS[name] = m
    return m


wool_n = image("kumas_n", twill(), True)
material("vinil", "#c3b0e0", 0.46, coat=0.55)
material("vinil_koyu", "#bdaeda", 0.46, coat=0.55)  # ceketin gölgesinde kalan kalça
material("cizgi", "#8d7bab", 0.7)
material("siyah", "#2b282c", 0.45, coat=0.4)
material("altin", "#d0b588", 0.33, metal=1.0)
material("isik", rough=0.38, tex=image("isik", glow()))
material("goz", "#ffffff", 0.35, emit=0.12)
material("iris", rough=0.3, tex=image("iris", iris()))
material("parilti", "#ffffff", 0.4, emit=1.0)
material("kirpik", "#1b1214", 0.6)
material("agiz", "#241013", 0.6)
material("dil", "#e8604f", 0.55)
material("ceket", "#ffffff", 0.78, normal=wool_n, bump=0.42)
material("dikis", "#ffffff", 0.78)
material("tisort", "#ffffff", 0.8, normal=wool_n, bump=0.3)
material("dugme", "#4a3a26", 0.4, coat=0.5)

# ---------------------------------------------------------------- iskelet (kemik eksenleri Three.js ile aynı)
ARM_ANGLE = radians(38)
ARM_DIR = {s: Vector((s * sin(ARM_ANGLE), -cos(ARM_ANGLE), 0)) for s in (-1, 1)}
SHOULDER = {s: Vector((s * 0.43, 1.07, 0.0)) for s in (-1, 1)}
ELBOW_T, CUFF_T, WRIST_T = 0.27, 0.5, 0.505
LEG_X, HIP_H, KNEE_H = 0.2, 0.69, 0.31

# Baş: üstü kubbe, altı basık süper elipsoit
HEAD_C = Vector((0, 1.755, 0.05))
HA, HB_UP, HB_DOWN, HC = 0.735, 0.605, 0.54, 0.645
NX, NY_UP, NY_DOWN = 2.2, 2.12, 2.65


def head_section(y):
    b, n = (HB_UP, NY_UP) if y > 0 else (HB_DOWN, NY_DOWN)
    return max(0.0, 1 - (abs(y) / b) ** n) ** (1 / n)


def head_z(x, y):
    return HC * max(0.0, head_section(y) ** NX - (abs(x) / HA) ** NX) ** (1 / NX)


def on_head(x, y, lift=0.0):
    """Önden bakınca (x, y) noktasındaki baş yüzeyi, normal yönünde lift kadar dışarıda."""
    e = 0.004
    z = head_z(x, y)
    n = Vector((-(head_z(x + e, y) - head_z(x - e, y)) / (2 * e), -(head_z(x, y + e) - head_z(x, y - e)) / (2 * e), 1)).normalized()
    return HEAD_C + Vector((x, y, z)) + n * lift


EYE_X, EYE_Y, EYE_RX, EYE_RY = 0.372, -0.065, 0.178, 0.184
MOUTH_Y = -0.235
JOINTS = {"kok": (None, (0, -RAISE, 0)), "govde": ("kok", (0, 0.56, 0)), "boyun": ("govde", (0, 1.24, 0))}
for side, s in (("L", -1), ("R", 1)):
    JOINTS[f"bacak_{side}"] = ("kok", (s * LEG_X, HIP_H - RAISE, 0))
    JOINTS[f"diz_{side}"] = (f"bacak_{side}", (s * LEG_X, KNEE_H - RAISE, 0))
    JOINTS[f"omuz_{side}"] = ("govde", tuple(SHOULDER[s]))
    JOINTS[f"dirsek_{side}"] = (f"omuz_{side}", tuple(SHOULDER[s] + ARM_DIR[s] * ELBOW_T))
    JOINTS[f"el_{side}"] = (f"dirsek_{side}", tuple(SHOULDER[s] + ARM_DIR[s] * WRIST_T))
    JOINTS[f"kivrim_{side}"] = (f"el_{side}", tuple(SHOULDER[s] + ARM_DIR[s] * (WRIST_T + 0.137 * 1.18)))
    JOINTS[f"goz_{side}"] = ("boyun", tuple(on_head(s * EYE_X, EYE_Y)))
    JOINTS[f"iris_{side}"] = (f"goz_{side}", tuple(on_head(s * EYE_X, EYE_Y, 0.01)))
    JOINTS[f"kas_{side}"] = ("boyun", tuple(on_head(s * 0.33, 0.27)))
JOINTS["agiz"] = ("boyun", tuple(on_head(0, MOUTH_Y)))

arm_data = bpy.data.armatures.new("iskelet")
rig = bpy.data.objects.new("iskelet", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, (parent, pos) in JOINTS.items():
    b = arm_data.edit_bones.new(name)
    b.head = P(pos)
    b.tail = P((pos[0], pos[1] + 0.1, pos[2]))
    b.roll = 0
    if parent:
        b.parent = arm_data.edit_bones[parent]
bpy.ops.object.mode_set(mode="OBJECT")

# ---------------------------------------------------------------- geometri yardımcıları
OBJECTS = []


def finish(name, mesh, mat, bone, group="", weights=None):
    ob = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(ob)
    mesh.materials.clear()
    mesh.materials.append(MATS[mat])
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UV")
    mesh.uv_layers[0].name = "UV"
    groups = {}
    for v in mesh.vertices:
        ws = weights(Vector((v.co.x, v.co.z - RAISE, -v.co.y))) if weights else {bone: 1.0}
        for b, w in ws.items():
            if w > 0.001:
                groups.setdefault(b, ob.vertex_groups.new(name=b) if b not in groups else groups[b]).add([v.index], w, "REPLACE")
    ob["grup"], ob["mat"] = group, mat
    OBJECTS.append(ob)
    return ob


def grid(name, f, nu, nv, mat, bone="govde", loop=False, thick=0.0, sub=0, uv=None, group="", weights=None, flip=False, caps=False):
    """f(u, v) yüzeyi; thick verilirse kumaş gibi kalınlık ve yuvarlak kenar kazanır."""
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UV")
    cols = nu if loop else nu + 1
    pts = [[bm.verts.new(P(f(i / nu, j / nv))) for j in range(nv + 1)] for i in range(cols)]
    for i in range(nu):
        for j in range(nv):
            ids = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if flip:
                ids.reverse()
            face = bm.faces.new([pts[a % cols][b] for a, b in ids])
            for l, (a, b) in zip(face.loops, ids):
                l[lay].uv = uv(a / nu, b / nv) if uv else (a / nu, b / nv)
    if caps:
        for j in (0, nv):
            bm.faces.new([pts[i][j] for i in range(cols)])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    if caps or loop:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if thick or sub:
        tmp = bpy.data.objects.new("tmp", mesh)
        scene.collection.objects.link(tmp)
        if thick:
            m = tmp.modifiers.new("k", "SOLIDIFY")
            m.thickness, m.offset, m.use_even_offset = thick, 0, False
        if sub:
            m = tmp.modifiers.new("s", "SUBSURF")
            m.levels = m.render_levels = sub
        bpy.context.view_layer.update()
        mesh = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(tmp)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
    return finish(name, mesh, mat, bone, group, weights)


def blob(name, c, r, mat, bone, n=2.0, seg=(32, 18), rot=None, **kw):
    """Süper elipsoit: n=2 küre, büyüdükçe köşeleri yumuşak kutuya yaklaşır."""
    c, rot = Vector(c), rot or Matrix.Identity(3)

    def pw(x):
        return abs(x) ** (2 / n) * (1 if x >= 0 else -1)

    def f(u, v):
        a, b = u * 2 * pi, (v - 0.5) * pi
        return c + rot @ Vector((r[0] * pw(cos(b)) * pw(sin(a)), r[1] * pw(sin(b)), r[2] * pw(cos(b)) * pw(cos(a))))
    return grid(name, f, seg[0], seg[1], mat, bone, loop=True, **kw)


def tube(name, pts, r, mat, bone, closed=False, res=2, smooth_path=True, taper=None, **kw):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = "3D", r, res, True
    cu.resolution_u = 4 if len(pts) < 20 else 2
    sp = cu.splines.new("NURBS" if smooth_path else "POLY")
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (*P(p), 1)
        sp.points[i].radius = taper(i / (len(pts) - 1)) if taper else 1
    sp.use_cyclic_u = closed
    if smooth_path:
        sp.use_endpoint_u, sp.order_u = not closed, 4
    tmp = bpy.data.objects.new("tmp", cu)
    scene.collection.objects.link(tmp)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    return finish(name, mesh, mat, bone, **kw)


def fuse(name, balls, place, mat, bone, voxel=0.0068, weights=None):
    """Üst üste binen topları tek ve pürüzsüz bir hacme kaynatır."""
    bm = bmesh.new()
    for c, r in balls:
        for v in bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1)["verts"]:
            v.co = P(place([c[k] + v.co[k] * r[k] for k in range(3)]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    tmp = bpy.data.objects.new("tmp", mesh)
    scene.collection.objects.link(tmp)
    m = tmp.modifiers.new("kaynat", "REMESH")
    m.mode, m.voxel_size = "VOXEL", voxel
    m = tmp.modifiers.new("yumusat", "SMOOTH")
    m.factor, m.iterations = 0.5, 12
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    return finish(name, mesh, mat, bone, weights=weights)


def ring(c, rx, rz, n=40, axis="y"):
    c = Vector(c)
    out = []
    for i in range(n):
        a = i / n * 2 * pi
        out.append(c + (Vector((sin(a) * rx, 0, cos(a) * rz)) if axis == "y" else Vector((0, sin(a) * rx, cos(a) * rz)) if axis == "x" else Vector((sin(a) * rx, cos(a) * rz, 0))))
    return out


SIDES = (("L", -1), ("R", 1))


def stitches(name, path, bone="govde", step=0.027, dash=0.017, r=0.0026, weights=None):
    """Yol boyunca kesik kesik dikiş."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = "3D", r, 0, True
    lens = [0.0]
    for a, b in zip(path, path[1:]):
        lens.append(lens[-1] + (b - a).length)

    def at(d):
        for i in range(len(path) - 1):
            if d <= lens[i + 1]:
                k = (d - lens[i]) / max(1e-9, lens[i + 1] - lens[i])
                return path[i].lerp(path[i + 1], k)
        return path[-1]
    d = step / 2
    while d + dash < lens[-1]:
        sp = cu.splines.new("POLY")
        sp.points.add(1)
        sp.points[0].co, sp.points[1].co = (*P(at(d)), 1), (*P(at(d + dash)), 1)
        d += step
    tmp = bpy.data.objects.new("tmp", cu)
    scene.collection.objects.link(tmp)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    return finish(name, mesh, "dikis", bone, weights=weights)


# ---------------------------------------------------------------- baş
def head_point(u, v):
    a, y = u * 2 * pi, -HB_DOWN * cos(v * pi) if v < 0.5 else -HB_UP * cos(v * pi)
    k = head_section(y)

    def pw(x):
        return abs(x) ** (2 / NX) * (1 if x >= 0 else -1)
    return HEAD_C + Vector((HA * k * pw(sin(a)), y, HC * k * pw(cos(a))))


grid("bas", head_point, 80, 52, "vinil", "boyun", loop=True)
grid("boyun_ic", lambda u, v: Vector(((0.225 + 0.09 * (1 - v) ** 2) * sin(u * 2 * pi), 1.06 + 0.32 * v, 0.02 + (0.205 + 0.05 * (1 - v) ** 2) * cos(u * 2 * pi))), 32, 4, "vinil", "govde", loop=True)

# Öndeki kabartma yüz plakası: kenarı yuvarlanıp kabuğa iner, arada gerçek bir oluk kalır
PLATE = (0.605, 0.47, 0.0)
PLATE_LIFT = 0.013


def oval(a, k=1.0):
    n = 2.25
    c, sn = cos(a), sin(a)
    return PLATE[0] * k * abs(sn) ** (2 / n) * (1 if sn >= 0 else -1), PLATE[2] + PLATE[1] * k * abs(c) ** (2 / n) * (1 if c >= 0 else -1)


def plate(u, v):
    k = 1 - (1 - v) ** 1.9 if v < 1 else 1.0
    x, y = oval(u * 2 * pi, k)
    edge = clamp((1 - k) / 0.03)
    return on_head(x, y, -0.012 + (PLATE_LIFT + 0.012) * sqrt(1 - (1 - edge) ** 2))


grid("yuz", plate, 96, 26, "vinil", "boyun", loop=True)
tube("yuz_oluk", [on_head(*oval(i / 90 * 2 * pi, 1.004), 0.0005) for i in range(90)], 0.0034, "cizgi", "boyun", closed=True, res=1)

FACE = PLATE_LIFT

# ---------------------------------------------------------------- kulaklar: yana bakan sığ kapak
# İçten dışa: koyu boşluk, en geniş yerde altın halka, dışa daralan gövde, altın kenarlı krem kubbe
for side, s in SIDES:
    ear = HEAD_C + Vector((s * 0.708, -0.075, 0.05))
    tilt = Matrix.Rotation(-s * 0.2, 3, "Y")

    def ear_at(x, r, a):
        return ear + tilt @ Vector((s * x * 0.82, r * cos(a), r * sin(a)))
    pr = table([(0, 0.0), (0.1, 0.2), (0.16, 0.231), (0.24, 0.24), (0.36, 0.241), (0.55, 0.232), (0.75, 0.214), (0.9, 0.194), (1, 0.176)])
    px = table([(0, 0.03), (0.1, 0.03), (0.16, 0.032), (0.24, 0.04), (0.36, 0.06), (0.55, 0.095), (0.75, 0.127), (0.9, 0.146), (1, 0.146)])
    grid(f"kulak_{side}", lambda u, v: ear_at(px(v), pr(v), u * 2 * pi), 56, 24, "vinil", "boyun", loop=True)
    grid(f"kulak_mil_{side}", lambda u, v: ear_at(-0.12 + 0.145 * v, 0.2, u * 2 * pi), 40, 2, "siyah", "boyun", loop=True)
    tube(f"kulak_halka_{side}", [ear_at(0.03, 0.2335, i / 52 * 2 * pi) for i in range(52)], 0.0125, "altin", "boyun", closed=True)
    tube(f"kulak_halka2_{side}", [ear_at(0.147, 0.181, i / 40 * 2 * pi) for i in range(40)], 0.0065, "altin", "boyun", closed=True)
    grid(f"kulak_isik_{side}", lambda u, v: ear_at(0.145 + 0.062 * sqrt(max(0, 1 - v * v)), 0.179 * v, u * 2 * pi), 44, 14, "isik", "boyun", loop=True)

# ---------------------------------------------------------------- yüz ayrıntıları (hepsi yüzeyi izler)
for side, s in SIDES:
    gz, ir = f"goz_{side}", f"iris_{side}"

    def eye(x, y, lift):
        return on_head(s * EYE_X + s * x, EYE_Y + y, FACE + lift)  # x: dışa doğru +

    grid(f"goz_{side}", lambda u, v: eye(EYE_RX * v * sin(u * 2 * pi), EYE_RY * v * cos(u * 2 * pi), -0.004 + 0.012 * sqrt(max(0, 1 - v * v))), 44, 10, "goz", gz, loop=True, group="goz_acik")
    IX, IRX, IRY = -0.036, 0.136, 0.148
    grid(f"iris_{side}", lambda u, v: eye(IX + IRX * v * sin(u * 2 * pi), -0.008 + IRY * v * cos(u * 2 * pi), 0.009 + 0.016 * sqrt(max(0, 1 - v * v))), 44, 12, "iris", ir, loop=True, group="goz_acik",
         uv=lambda u, v: (0.5 + 0.5 * v * sin(u * 2 * pi), 0.5 + 0.5 * v * cos(u * 2 * pi)))
    gx = IX + s * 0.05
    grid(f"parilti1_{side}", lambda u, v: eye(gx + 0.026 * v * sin(u * 2 * pi), 0.066 + 0.028 * v * cos(u * 2 * pi), 0.026 + 0.002 * (1 - v)), 20, 3, "parilti", ir, loop=True, group="goz_acik")
    # Kapak çizgisi: burundan dışa doğru kalınlaşan hilal
    d0, d1 = -56, 126
    lid = [eye(EYE_RX * 1.02 * sin(a), EYE_RY * 1.02 * cos(a), 0.004) for a in (radians(d) for d in np.linspace(d0, d1, 24))]
    fat = table([(0, 0.2), (0.25, 0.75), (0.55, 1.0), (0.75, 0.7), (1, 0.12)])
    tube(f"kapak_{side}", lid, 0.0215, "kirpik", gz, taper=fat, group="goz_acik")
    for i, (d, L) in enumerate(((13, 0.05), (35, 0.062), (57, 0.066))):
        a = radians(d)
        bx, by = EYE_RX * 1.02 * sin(a), EYE_RY * 1.02 * cos(a)
        path = [eye(bx + sin(a) * L * (1.55 * t - 0.45 * t * t), by + cos(a) * L * t * 0.45 + 0.04 * t**2.2, 0.006 + 0.012 * t) for t in np.linspace(0, 1, 7)]
        tube(f"kirpik_{side}{i}", path, 0.0205, "kirpik", gz, taper=lambda t: max(0.08, 1 - 0.95 * t**1.1), group="goz_acik")
    tube(f"mutlu_{side}", [eye(0.135 * t, 0.055 - 0.13 * t * t, 0.004) for t in np.linspace(-1, 1, 13)], 0.0205, "kirpik", "boyun", taper=lambda t: 0.3 + 0.7 * sin(t * pi) ** 0.7, group="goz_mutlu")
    tube(f"kas_{side}", [on_head(s * 0.33 + 0.085 * t, 0.27 + 0.02 * (1 - t * t), FACE + 0.003) for t in np.linspace(-1, 1, 9)], 0.0135, "kirpik", f"kas_{side}", taper=lambda t: 0.25 + 0.75 * sin(t * pi) ** 0.7, group="kas")

    # Gözlük: ince tel halka yüzü sarar, dışta küçük menteşe
    gx, gr = 0.392, 0.3

    def rim(a):
        x, y = gx + gr * sin(a), -0.045 + gr * cos(a)
        flat = 0.66 - 0.62 * max(0, x - 0.06) ** 1.45
        return HEAD_C + Vector((s * x, y, max(flat, head_z(min(x, 0.735), y) + 0.03)))
    tube(f"cam_{side}", [rim(i / 64 * 2 * pi) for i in range(64)], 0.0095, "altin", "boyun", closed=True)
    hinge = rim(pi / 2 - 0.02)
    blob(f"mentese_{side}", hinge + Vector((s * 0.014, 0, -0.005)), (0.021, 0.021, 0.021), "altin", "boyun", seg=(16, 10))
    tube(f"sap_{side}", [hinge, hinge + Vector((s * 0.03, 0.002, -0.05)), HEAD_C + Vector((s * 0.745, -0.05, 0.16)), HEAD_C + Vector((s * 0.73, -0.05, 0.05))], 0.0085, "altin", "boyun")
bz = 0.7
tube("kopru", [HEAD_C + Vector(p) for p in ((-0.103, 0.0, bz - 0.022), (-0.07, 0.03, bz), (0, 0.045, bz + 0.012), (0.07, 0.03, bz), (0.103, 0.0, bz - 0.022))], 0.0095, "altin", "boyun")


def line_mouth(k):
    return [on_head(0.082 * t, MOUTH_Y + k * (0.045 * t * t - 0.02), FACE + 0.002) for t in np.linspace(-1, 1, 11)]


tube("agiz_gulen", line_mouth(1), 0.0115, "kirpik", "boyun", taper=lambda t: 0.45 + 0.55 * sin(t * pi), group="agiz_gulen")
tube("agiz_uzgun", line_mouth(-1), 0.0115, "kirpik", "boyun", taper=lambda t: 0.45 + 0.55 * sin(t * pi), group="agiz_uzgun")

# Açık ağız: üst kenarı içbükey, köşeleri yukarı kıvrık gülüş
MW = 0.088


def grin(u, v, w=MW, low=0.104, lift=0.006):
    t = u * 2 - 1
    topy, boty = 0.022 + 0.02 * t * t, 0.042 - low * (1 - abs(t) ** 2.7) ** 0.6
    return on_head(w * t, MOUTH_Y + topy + (boty - topy) * v, FACE + lift)


grid("agiz_acik", grin, 30, 10, "agiz", "agiz", group="agiz_acik", flip=True)
tube("agiz_kose", [grin(i / 24, 0) for i in range(25)], 0.009, "agiz", "agiz", group="agiz_acik", taper=lambda t: 1 - 0.5 * sin(t * pi))


def tongue(u, v):
    t = u * 2 - 1
    boty = 0.042 - 0.104 * (1 - abs(t * 0.72) ** 2.7) ** 0.6 + 0.011
    topy = -0.012 - 0.02 * t * t
    return on_head(MW * 0.72 * t, MOUTH_Y + max(topy, boty) + (boty - max(topy, boty)) * v, FACE + 0.009 + 0.004 * sin(v * pi))


grid("dil", tongue, 20, 8, "dil", "agiz", group="agiz_acik", flip=True)

# ---------------------------------------------------------------- askı anten: uçları kafaya girer
def scalp(x):
    return HB_UP * max(0, 1 - (abs(x) / HA) ** NX) ** (1 / NX)


wire = [(-0.27, 0.535), (-0.31, 0.525), (-0.355, 0.522), (-0.392, 0.54), (-0.392, 0.572), (-0.36, 0.596),
        (-0.27, 0.65), (-0.18, 0.704), (-0.09, 0.758), (-0.03, 0.792), (0, 0.8), (0.03, 0.792), (0.09, 0.758), (0.18, 0.704), (0.27, 0.65),
        (0.36, 0.596), (0.392, 0.572), (0.392, 0.54), (0.355, 0.522), (0.31, 0.525), (0.27, 0.535)]
def on_hanger(x, y):
    k, y = 0.03, y + 0.028
    return HEAD_C + Vector((x * cos(k) - (y - 0.55) * sin(k), 0.55 + x * sin(k) + (y - 0.55) * cos(k), 0))


tube("aski", [on_hanger(x, y) for x, y in wire], 0.0225, "altin", "boyun", res=4)
hook = [(0, 0.785), (0, 0.815), (0.012, 0.842), (0.06, 0.868), (0.096, 0.92), (0.092, 0.985), (0.045, 1.028), (-0.018, 1.03), (-0.072, 0.998), (-0.09, 0.95), (-0.088, 0.925)]
tube("kanca", [on_hanger(x, y) for x, y in hook], 0.0225, "altin", "boyun", res=4)
blob("kanca_uc", on_hanger(*hook[-1]), (0.0225, 0.0225, 0.0225), "altin", "boyun", seg=(16, 10))
for s in (-1, 1):
    blob(f"yuva{s}", HEAD_C + Vector((s * 0.29, scalp(0.29) - 0.002, 0)), (0.034, 0.007, 0.03), "siyah", "boyun", seg=(20, 8), rot=Matrix.Rotation(-s * 0.36, 3, "Z"))

# ---------------------------------------------------------------- gövde
DEPTH = 0.8
radius = table([(0.42, 0.635), (0.52, 0.618), (0.66, 0.575), (0.82, 0.535), (0.96, 0.505), (1.07, 0.5), (1.14, 0.476), (1.2, 0.415), (1.25, 0.325), (1.29, 0.262), (1.33, 0.228)])


def torso(a, h, off=0.0, fold=1.0):
    low = 1 - smooth(0.45, 0.95, h)
    drape = low * (0.03 * noise.noise(Vector((a * 1.55, h * 0.5, 3.1))) + 0.013 * noise.noise(Vector((a * 3.4, h * 0.8, 8.2))))
    pull = 0.016 * noise.noise(Vector((sin(a) * 2.2, h * 4.2 + abs(sin(a)) * 2.5, cos(a) * 2.2)))
    r = radius(h) + off + fold * (drape + pull)
    return Vector((r * sin(a), h, r * DEPTH * cos(a)))


# Tişört: kalın lacivert çizgiler, altta ve yakada fitilli bant
TEE0, TEE1 = 0.655, 1.215


def scoop(a):
    return 0.075 * max(0, cos(a)) ** 2


def tee(u, v):
    a, h = u * 2 * pi, TEE0 + (TEE1 - TEE0) * v
    rib = 0.0035 * sin(a * 44) if v < 0.13 else 0
    h -= scoop(a) * smooth(0.86, 1, v)
    band = 0.012 * smooth(0.135, 0.11, v) - 0.03 * smooth(0.02, 0, v)
    return torso(a, h, -0.075 + rib + band, 0.35)


grid("tisort", tee, 176, 24, "tisort", loop=True)
tube("tisort_yaka", [torso(a, 1.212 - scoop(a), -0.07, 0) for a in np.linspace(0, 2 * pi, 44, endpoint=False)], 0.02, "ceket_ic" if "ceket_ic" in MATS else "dikis", "govde", closed=True)

# Kalça: şort gibi dikişli
HW = 0.4
HY, HH, HD = 0.6, 0.175, 0.3
blob("kalca", (0, HY, 0), (HW, HH, HD), "vinil_koyu", "govde", n=2.25, seg=(56, 28))


def hip(x, y):
    q = max(0, 1 - (abs(x) / HW) ** 2.25 - (abs(y - HY) / HH) ** 2.25)
    return Vector((x, y, HD * q ** (1 / 2.25) + 0.0005))


tube("kalca_dikis", [hip(0, y) for y in np.linspace(0.7, HY - HH + 0.01, 12)], 0.003, "cizgi", "govde", res=1)
for s in (-1, 1):
    tube(f"kalca_dikis{s}", [hip(s * (0.02 + 0.3 * t), 0.475 + 0.13 * t**1.5) for t in np.linspace(0, 1, 14)], 0.003, "cizgi", "govde", res=1)

# ---------------------------------------------------------------- ceket: önü açık, kalın kumaş
HEM = 0.435
gap = table([(0.42, 0.2), (0.55, 0.172), (0.75, 0.158), (0.95, 0.158), (1.1, 0.168), (1.2, 0.178), (1.3, 0.17)])
KUV = 4.0  # kumaş dokusu / birim


def front(h):
    return np.arcsin(clamp(gap(h) / radius(h), 0, 0.95))


def panel(s, w, h, off, fold=1.0):
    """Ön kenardan w kadar dışarıda, h yüksekliğinde ceket üstü nokta."""
    return torso(s * (front(h) + w / radius(h)), h, off, fold)


def jacket(u, v):
    side = min(u, 1 - u) * 2 * (pi - 0.3) * 0.62
    c = clamp(1 - side / 0.15)
    h0 = HEM + 0.15 * (1 - sqrt(max(0, 1 - c * c)))
    h = h0 + (1.3 - h0) * v
    a0 = front(h)
    return torso(a0 + (2 * pi - 2 * a0) * u, h, 0.012 * exp(-(min(u, 1 - u) / 0.012) ** 2) * 0 + 0.0)


def edge_u(i, n):
    """Ön kenarlarda sık, arkada seyrek örnek."""
    t = i / n
    return t - 0.115 * sin(4 * pi * t) / (2 * pi) * 1.0


grid("ceket", lambda u, v: jacket(edge_u(u * 76, 76), v), 76, 30, "ceket", thick=0.044, sub=1, uv=lambda u, v: (u * 3.4 * KUV, v * 0.87 * KUV))

for side, s in SIDES:
    # Klapa: alt ucu düğmede, üst dış köşesi sivri; üst kenarı yakayla çentik yapar
    def lapel(u, v, extra=0.0):
        lh, rh = 0.7 + 0.5 * u, 0.7 + 0.365 * u
        rw = 0.012 + 0.222 * u**0.85
        w, h = rw * v - 0.012 * (1 - v), lh + (rh - lh) * v**1.5
        roll = 0.006 + (0.024 + 0.03 * sin(clamp(v / 0.35) * pi / 2) - 0.012 * v) * smooth(-0.04, 0.3, u)
        return panel(s, w, h, roll + extra, 0.75)
    grid(f"klapa_{side}", lapel, 18, 9, "ceket", thick=0.026, sub=1, uv=lambda u, v: (v * 0.23 * KUV, u * 0.5 * KUV))
    stitches(f"klapa_dikis_{side}", [lapel(u, 0.9, 0.0145) for u in np.linspace(0.12, 0.95, 24)] + [lapel(0.955, v, 0.0145) for v in np.linspace(0.86, 0.3, 8)])

    # Ön kenar ve etek dikişi
    path = [panel(s, 0.026, h, 0.0235) for h in np.linspace(0.7, 0.6, 6)]
    path += [panel(s, 0.026 + 0.13 * (1 - cos(t)), 0.6 - 0.137 * sin(t), 0.0235) for t in np.linspace(0.05, pi / 2, 12)]
    path += [torso(s * a, HEM + 0.028, 0.0235) for a in np.linspace(front(0.46) + 0.156 / 0.63 + 0.04, pi, 40)]
    stitches(f"etek_dikis_{side}", path)

    # Cep kapağı: üstte ceketten çıkar, altta kumaştan ayrılır
    def flap(u, v, extra=0.0):
        x, y = u * 2 - 1, v
        a = s * 0.98
        w = 0.128 * (1 + 0.03 * y)
        round_ = 0.03 * max(0, (abs(x) - 0.72) / 0.28) ** 2 * smooth(0.5, 1, y)
        h = 0.79 - 0.118 * y + round_ + s * x * 0.016
        return torso(a + x * w / radius(h), h, 0.026 + 0.026 * smooth(0, 0.5, y) + extra, 1)
    grid(f"cep_{side}", flap, 14, 7, "ceket", thick=0.026, sub=1, uv=lambda u, v: (u * 0.26 * KUV, v * 0.12 * KUV))
    tube(f"cep_biye_{side}", [torso(s * 0.98 + x * 0.126 / radius(0.797), 0.797 + s * x * 0.016, 0.024) for x in np.linspace(-1, 1, 14)], 0.0085, "ceket", "govde")
    stitches(f"cep_dikis_{side}", [flap(0.09, v, 0.0145) for v in np.linspace(0.12, 0.8, 7)] + [flap(u, 0.84, 0.0145) for u in np.linspace(0.12, 0.88, 14)] + [flap(0.91, v, 0.0145) for v in np.linspace(0.8, 0.12, 7)])


# Yaka: iki klapanın üstünden ense çevresini dolaşır
def collar(u, v, extra=0.0):
    s = 1 if u < 0.5 else -1
    t = min(u, 1 - u) * 2
    inner_h = table([(0, 1.185), (0.2, 1.262), (0.45, 1.312), (1, 1.325)])(t)
    outer_h = table([(0, 1.158), (0.16, 1.168), (0.4, 1.185), (1, 1.165)])(t)
    a_in = front(1.19) - 0.01 + (pi - front(1.19)) * t
    a_out = front(1.16) + 0.262 / radius(1.16) + (pi - front(1.16) - 0.262 / radius(1.16)) * t
    h = inner_h + (outer_h - inner_h) * v
    a = a_in + (a_out - a_in) * v
    return torso(s * a, h, 0.03 + 0.036 * sin(clamp(v * 1.25) * pi * 0.62) + extra, 0.5)


grid("yaka", collar, 60, 9, "ceket", thick=0.026, sub=1, uv=lambda u, v: (u * 2.0 * KUV, v * 0.2 * KUV))
stitches("yaka_dikis", [collar(0.012, v, 0.0145) for v in np.linspace(0.35, 0.86, 7)] + [collar(u, 0.88, 0.0145) for u in np.linspace(0.02, 0.98, 80)] + [collar(0.988, v, 0.0145) for v in np.linspace(0.86, 0.35, 7)])


def surface_frame(f, e=0.004):
    p = f(0, 0)
    x, y = (f(e, 0) - p).normalized(), (f(0, e) - p).normalized()
    n = x.cross(y).normalized()
    return p, Matrix((x, n.cross(x), n)).transposed()


# Büyük düğme (izleyenin sağında) ve karşısında ilik
p, q = surface_frame(lambda x, y: panel(1, 0.122 + x, 0.725 + y, 0.024))
prof = table([(0, 0.008), (0.5, 0.009), (0.64, 0.013), (0.8, 0.021), (0.93, 0.018), (1, 0.0)])
BR = 0.043
grid("dugme", lambda u, v: p + q @ Vector((BR * v * sin(u * 2 * pi), BR * v * cos(u * 2 * pi), prof(v))), 36, 12, "dugme", "govde", loop=True)
for i in range(4):
    k = i * pi / 2 + pi / 4
    blob(f"dugme_d{i}", p + q @ Vector((0.0125 * cos(k), 0.0125 * sin(k), 0.0085)), (0.0052, 0.0052, 0.0025), "siyah", "govde", seg=(10, 6), rot=q)
for i, (s, w, h, L, off) in enumerate(((-1, 0.062, 0.735, 0.03, 0.0255), (1, 0.12, 1.108, 0.026, 0.061))):
    path = [panel(s, w + L * t, h + 0.004 * t, off, 0.9 if i == 0 else 0.75) for t in np.linspace(-1, 1, 7)]
    tube(f"ilik{i}", path, 0.0058, "siyah", "govde", res=1, taper=lambda t: 0.5 + 0.5 * sin(t * pi))

# ---------------------------------------------------------------- kollar: dolgun, düzensiz birkaç kıvrım
sleeve_r = table([(-0.12, 0.02), (-0.085, 0.09), (-0.03, 0.155), (0.05, 0.18), (0.16, 0.176), (0.27, 0.166), (0.38, 0.158), (0.5, 0.139)])
FOLDS = ((0.185, 0.5, 0.05, 0.021, 0.017), (0.235, 2.6, 0.06, 0.024, 0.019), (0.285, 4.4, 0.055, 0.02, 0.018), (0.325, 1.2, 0.06, 0.024, 0.014), (0.09, 3.6, 0.05, 0.03, 0.012), (0.39, 5.4, 0.045, 0.026, 0.009))
for side, s in SIDES:
    d, o = ARM_DIR[s], SHOULDER[s]
    e1, e2 = Vector((s * cos(ARM_ANGLE), sin(ARM_ANGLE), 0)), Vector((0, 0, 1))
    om, di = f"omuz_{side}", f"dirsek_{side}"

    def arm_w(p, d=d, o=o, om=om, di=di):
        t = (p - o).dot(d)
        low, body = smooth(ELBOW_T - 0.09, ELBOW_T + 0.09, t), 0.6 * smooth(0.0, -0.11, t)
        return {om: (1 - low) * (1 - body), di: low, "govde": body}

    def at(t, a, r):
        return o + d * t + e1 * (r * cos(a)) + e2 * (r * sin(a))

    def sleeve(u, v):
        a = u * 2 * pi
        if v < 0.84:
            t = -0.12 + (CUFF_T + 0.12) * v / 0.84
            r = sleeve_r(t)
            for t0, phase, slant, width, amp in FOLDS:
                mask = max(0, cos(a - phase - (0.8 if s < 0 else 0))) ** 0.8
                x = (t - t0 - slant * sin(a - phase)) / width
                r += 0.38 * amp * mask * (exp(-x * x) - 0.75 * exp(-((x - 1.5) ** 2)))
            r += 0.014 * noise.noise(Vector((t * 4 + s * 3, cos(a) * 1.3, sin(a) * 1.3)))
        else:
            k = (v - 0.84) / 0.16
            t = CUFF_T + 0.014 * sin(clamp(k * 2) * pi) - 0.075 * smooth(0.3, 0.8, k)
            r = 0.139 + 0.014 * noise.noise(Vector((CUFF_T * 4 + s * 3, cos(a) * 1.3, sin(a) * 1.3))) - 0.03 * smooth(0, 0.4, k) - 0.045 * smooth(0.45, 1, k)  # içeride astar gibi kola kapanır
        return at(t, a, r)
    grid(f"kol_{side}", sleeve, 60, 84, "ceket", loop=True, weights=arm_w, uv=lambda u, v: (u * 1.06 * KUV, v * 0.74 * KUV))
    # El: ince bilek, dar avuç, uca doğru incelen dört parmak. Yerel eksen: x dışa, y kola doğru, z öne; avuç gövdeye bakar.
    hand, wrist = f"el_{side}", at(WRIST_T, 0, 0)
    grid(f"onkol_{side}", lambda u, v: at(0.3 + 0.21 * v, u * 2 * pi, 0.085 - 0.022 * v), 28, 6, "vinil", di, loop=True)
    half = table([(-0.02, 0.05), (0.02, 0.05), (0.055, 0.061), (0.09, 0.069), (0.125, 0.066), (0.145, 0.058)])  # genişlik
    flat = table([(-0.02, 0.05), (0.02, 0.047), (0.055, 0.044), (0.09, 0.042), (0.125, 0.036), (0.145, 0.031)])  # kalınlık
    balls = [((0, -t, 0), (flat(t), 0.024, half(t))) for t in np.linspace(-0.02, 0.145, 24)]
    for z, L, fan in ((-0.043, 0.094, -0.07), (0.0, 0.108, 0.0), (0.043, 0.098, 0.07)):
        for t in np.linspace(0, 1, 18):
            r_ = 0.0262 - 0.0042 * t
            balls.append(((-0.012 * t * t, -0.135 - L * t, z + fan * L * t), (r_, r_, r_)))
    for t in np.linspace(0, 1, 18):
        r_ = 0.0272 - 0.0042 * t
        balls.append(((-0.004 - 0.012 * t, -0.055 - 0.082 * t, 0.04 + 0.062 * t - 0.012 * t * t), (r_, r_, r_)))
    fold = f"kivrim_{side}"

    def finger_w(p, d=d, o=o, hand=hand, fold=fold):
        """Parmaklar kendi ekleminden kıvrılır; başparmak elde kalır."""
        q = (p - o) - d * WRIST_T
        k = smooth(0.118, 0.158, q.dot(d) / 1.18) * smooth(0.082, 0.068, q.z / 1.18)
        return {hand: 1 - k, fold: k}
    fuse(f"parmak_{side}", balls, lambda q: wrist + (e1 * q[0] - d * q[1] + e2 * q[2]) * 1.18, "vinil", hand, voxel=0.0052, weights=finger_w)

# ---------------------------------------------------------------- bacaklar: uyluk, siyah eklem halkası, çan bot
# Botun üstü diz merkezli bir küredir ve uyluğun ağzında döner; eklem her açıda ince kalır.
RAISE = 0.0
KR, RIM = 0.15, KNEE_H + 0.05
for side, s in SIDES:
    b, dz = f"bacak_{side}", f"diz_{side}"
    x = s * LEG_X
    tr = table([(0, 0.1), (0.04, 0.142), (0.08, 0.155), (0.2, 0.17), (0.42, 0.19), (0.62, 0.196), (0.8, 0.176), (0.93, 0.11), (1, 0.0)])
    ty = table([(0, RIM + 0.012), (0.04, RIM), (0.08, RIM + 0.012), (0.2, RIM + 0.07), (0.42, RIM + 0.17), (0.62, RIM + 0.28), (0.8, RIM + 0.4), (0.93, RIM + 0.47), (1, RIM + 0.485)])
    grid(f"bacak_{side}", lambda u, v: Vector((x + tr(v) * sin(u * 2 * pi), ty(v), 0.97 * tr(v) * cos(u * 2 * pi))), 48, 34, "vinil", b, loop=True)
    er = 0.1425
    tube(f"eklem_{side}", ring((x, RIM - 0.008, 0), er, er * 0.97, 48), 0.0112, "siyah", b, closed=True, res=3)

    # yükseklik: yarı genişlik, ön, arka; dizin üstü küre
    bw = table([(0.03, 0.178), (0.05, 0.201), (0.085, 0.217), (0.13, 0.215), (0.19, 0.196), (0.25, 0.17), (KNEE_H, KR)])
    bf = table([(0.03, 0.238), (0.05, 0.264), (0.085, 0.28), (0.13, 0.268), (0.19, 0.214), (0.25, 0.175), (KNEE_H, KR)])
    bb = table([(0.03, 0.15), (0.045, 0.165), (0.075, 0.174), (0.13, 0.174), (0.19, 0.167), (0.25, 0.156), (KNEE_H, KR)])

    def boot(a, h, off=0.0):
        cx, cz = sin(a), cos(a)
        if h > KNEE_H:
            k = sqrt(max(0, 1 - ((h - KNEE_H) / KR) ** 2)) * KR
            return Vector((x + k * cx, h, k * cz))
        return Vector((x + (bw(h) + off) * cx, h, ((bf(h) if cz > 0 else bb(h)) + off) * cz))

    def boot_h(v):
        return 0.03 + (KNEE_H - 0.03) * (v / 0.66) if v < 0.66 else KNEE_H + KR * sin((v - 0.66) / 0.34 * pi / 2)
    grid(f"bot_{side}", lambda u, v: boot(u * 2 * pi, boot_h(v)), 56, 36, "vinil", dz, loop=True)
    for h in (0.196, 0.214):
        tube(f"bot_cizgi_{side}{h}", [boot(i / 48 * 2 * pi, h, -0.0007) for i in range(48)], 0.0017, "cizgi", dz, closed=True, res=1)
    sole = table([(0, 0.0), (0.5, 0.86), (0.75, 0.97), (1, 1.0)])

    def under(u, v):
        a, k = u * 2 * pi, sole(v)
        return Vector((x + 0.184 * k * sin(a), 0.001 + 0.037 * smooth(0.5, 1, v), (0.245 if cos(a) > 0 else 0.156) * k * cos(a)))
    grid(f"taban_{side}", under, 52, 8, "siyah", dz, loop=True)

# ---------------------------------------------------------------- aynı malzemeleri birleştir
sets = {}
for ob in OBJECTS:
    sets.setdefault((ob["grup"], ob["mat"]), []).append(ob)
JOINED = {}
for (grp, mat), obs in sets.items():
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    ob = obs[0]
    ob.name = ob.data.name = f"{grp or 'sabit'}__{mat}"
    del ob["grup"], ob["mat"]
    ob.hide_render = bool(grp)  # açılıp kapanan yüz parçalarının gölgesi başa pişmesin
    ob.parent = rig
    ob.modifiers.new("iskelet", "ARMATURE").object = rig
    JOINED[(grp, mat)] = ob
for side, s in SIDES:  # gölge pişerken kollar cekete değmesin
    pb = rig.pose.bones[f"omuz_{side}"]
    pb.rotation_mode, pb.rotation_euler = "XYZ", (0, 0, s * 0.25)
    rig.pose.bones[f"el_{side}"].scale = (0.3, 0.3, 0.3)

# ---------------------------------------------------------------- temas gölgesini dokuya pişir
scene.render.engine = "CYCLES"
scene.cycles.samples = 12 if DRAFT else 96
try:
    pref = bpy.context.preferences.addons["cycles"].preferences
    pref.compute_device_type = "METAL"
    pref.get_devices()
    for dev in pref.devices:
        dev.use = True
    scene.cycles.device = "GPU"
except Exception as err:
    print("GPU yok:", err)
scene.world = bpy.data.worlds.new("dunya")
scene.world.light_settings.distance = 0.3
scene.render.bake.target = "IMAGE_TEXTURES"
scene.render.bake.margin = 10


def tee_color(size):
    v = np.linspace(0, 1, size)
    h = TEE0 + (TEE1 - TEE0) * v
    navy = np.zeros(size)
    for c in (0.8, 0.905, 1.01, 1.115):
        navy = np.maximum(navy, np.clip((0.0265 - np.abs(h - c)) * 400, 0, 1))
    col = srgb("#f6ead6") * (1 - navy[:, None]) + srgb("#2a2c42") * navy[:, None]
    return np.repeat(col[:, None, :], size, 1)


def bake(mat, size, base, shade, gain):
    size = size // 2 if DRAFT and mat != "tisort" else size
    ob = JOINED[("", mat)]
    mesh, nt = ob.data, MATS[mat].node_tree
    atlas = "ATLAS"
    if mat == "tisort":  # çizgiler düz UV ister; iplik dokusu aynı UV'nin sık döşenmişi
        mesh.uv_layers.new(name=atlas)
        uv = np.empty(len(mesh.loops) * 2, np.float32)
        mesh.uv_layers["UV"].data.foreach_get("uv", uv)
        mesh.uv_layers[atlas].data.foreach_set("uv", uv)
        mesh.uv_layers["UV"].data.foreach_set("uv", (uv.reshape(-1, 2) * (12, 2.3)).astype(np.float32).ravel())
    else:
        mesh.uv_layers.active = mesh.uv_layers.new(name=atlas)
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=radians(45), island_margin=0.003)
        bpy.ops.object.mode_set(mode="OBJECT")
    mesh.uv_layers.active = mesh.uv_layers[atlas]
    mesh.uv_layers[atlas].active_render = True
    img = bpy.data.images.new(f"{mat}_golge", size, size, alpha=False)
    uv = nt.nodes.new("ShaderNodeUVMap")
    uv.uv_map = atlas
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = img
    nt.links.new(uv.outputs["UV"], t.inputs["Vector"])
    nt.nodes.active = t
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="AO")
    px = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(px)
    ao = px.reshape(size, size, 4)[..., 0]
    ao = np.maximum(ao, 0.42)  # başka parçanın içinde kalan yüzler eklem oynayınca görünür; siyah ve benekli kalmasın
    ao = (ao * 4 + np.roll(ao, 1, 0) + np.roll(ao, -1, 0) + np.roll(ao, 1, 1) + np.roll(ao, -1, 1)) / 8
    ao = np.clip(0.2 + 0.8 * ao * gain, 0, 1)[..., None]
    shade = np.array(shade, np.float32)
    px = np.ones((size, size, 4), np.float32)
    px[..., :3] = base * (shade + (1 - shade) * ao)
    img.pixels.foreach_set(px.ravel())
    img.pack()
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])


bake("ceket", 2048, np.ones(3, np.float32), (0.52, 0.4, 0.31), 1.12)  # rengi site verir (ürün rengine bürünür)
for side, _ in SIDES:
    rig.pose.bones[f"el_{side}"].scale = (1, 1, 1)
bake("vinil", 2048, srgb("#cec3e7"), (0.5, 0.4, 0.62), 1.12)
bake("tisort", 512, tee_color(512), (0.25, 0.18, 0.15), 1.12)

for ob in JOINED.values():
    ob.hide_render = False
for pb in rig.pose.bones:
    pb.rotation_mode, pb.rotation_euler = "XYZ", (0, 0, 0)
print("POLIGON", sum(len(o.data.polygons) for o in JOINED.values()), "PARCA", len(JOINED))
bpy.ops.export_scene.gltf(
    filepath=bpy.path.abspath(OUT), export_format="GLB", export_yup=True, export_apply=False, export_animations=False,
    export_skins=True, export_def_bones=False, export_vertex_color="NONE", export_tangents=False, export_extras=False,
    export_image_format="JPEG", export_image_quality=88,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=13)
