"""The film's room: a dark stage, three empty screens and one lamp. Frames 1 to 49 turn the lamp from Ben (1) over Sam (25) to Chloe (49).
Frame 60 is the room with the lamp out. The film plays these frames at whatever speed the story needs, so nothing is rendered twice.
The camera looks straight at the screens, so each one is a plain rectangle in the picture and the film can lay real pictures on it:
x at 1920 = 960 + 133.33 * x, y at 1080 = 540 + 133.33 * (2.4 - z), for everything at y = 0."""
import bpy, math
from mathutils import Vector

sc = bpy.context.scene
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
OUT = 60

def mat(name, color, rough=.5, metal=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if emit: b.inputs["Emission Color"].default_value = (*emit, 1); b.inputs["Emission Strength"].default_value = strength
    return m
def box(name, size, at, m, bevel=.02):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel: b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = 3
    o.data.materials.append(m); return o
def pipe(a, b, r, m):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d.length, vertices=24, location=(a + b) / 2); o = bpy.context.object
    o.rotation_mode = "QUATERNION"; o.rotation_quaternion = d.to_track_quat("Z", "Y"); o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = len(p.vertices) == 4
    return o

black = mat("black metal", (.012, .013, .016), .38, .85)
steel = mat("steel", (.16, .17, .19), .34, 1)
glass = mat("screen", (.006, .008, .012), .12)

# floor: dark painted boards, worn enough to give a soft reflection
floor = mat("boards", (.010, .013, .019), .3); nt = floor.node_tree; n, l = nt.nodes, nt.links; bs = n["Principled BSDF"]
tc = n.new("ShaderNodeTexCoord"); br = n.new("ShaderNodeTexBrick"); br.inputs["Scale"].default_value = 1.0
br.inputs["Brick Width"].default_value = 5.5; br.inputs["Row Height"].default_value = .42; br.inputs["Mortar Size"].default_value = .008
br.inputs["Color1"].default_value = (.010, .013, .019, 1); br.inputs["Color2"].default_value = (.016, .019, .026, 1); br.inputs["Mortar"].default_value = (.001, .001, .001, 1)
no = n.new("ShaderNodeTexNoise"); no.inputs["Scale"].default_value = 1.7; no.inputs["Detail"].default_value = 6
mr = n.new("ShaderNodeMapRange"); mr.inputs["To Min"].default_value = .2; mr.inputs["To Max"].default_value = .46
bu = n.new("ShaderNodeBump"); bu.inputs["Strength"].default_value = .25; bu.inputs["Distance"].default_value = .01
l.new(tc.outputs["Object"], br.inputs["Vector"]); l.new(br.outputs["Color"], bs.inputs["Base Color"]); l.new(tc.outputs["Object"], no.inputs["Vector"])
l.new(no.outputs["Fac"] if "Fac" in no.outputs else no.outputs[0], mr.inputs["Value"]); l.new(mr.outputs["Result"], bs.inputs["Roughness"])
l.new(br.outputs["Fac"], bu.inputs["Height"]); bu.invert = True; l.new(bu.outputs["Normal"], bs.inputs["Normal"])
bpy.ops.mesh.primitive_plane_add(size=60); bpy.context.object.data.materials.append(floor)

# curtain: uneven folds, ink-blue velvet
velvet = mat("curtain", (.018, .034, .058), .85); velvet.node_tree.nodes["Principled BSDF"].inputs["Sheen Weight"].default_value = .5
W, HGT, NX = 26.0, 10.0, 1300; verts, faces = [], []
for i in range(NX + 1):
    x = -W / 2 + W * i / NX
    y = 3.2 + .17 * math.sin(x * 7.1 + 1.3 * math.sin(x * .9)) + .07 * math.sin(x * 15.7 + 2 * math.sin(x * 1.7)) + .05 * math.sin(x * 2.3)
    verts += [(x, y, .02), (x * 1.0, 3.2 + (y - 3.2) * .8, HGT)]
    if i: a = 2 * i; faces.append((a - 2, a, a + 1, a - 1))
me = bpy.data.meshes.new("curtain"); me.from_pydata(verts, [], faces); me.update()
for p in me.polygons: p.use_smooth = True
o = bpy.data.objects.new("curtain", me); sc.collection.objects.link(o); me.materials.append(velvet)

# the three screens. Sizes and places are repeated in film/hf/build.mjs.
for name, x, z, w, h in (("Ben", -4.7, 1.55, 3.2, 2.4), ("Sam", 0, 2.0, 4.4, 3.3), ("Chloe", 4.7, 1.55, 3.2, 2.4)):
    box(name + " frame", (w + .16, .12, h + .16), (x, .07, z), black, .05); box(name + " screen", (w, .02, h), (x, .005, z), glass, 0)
    for s in (-1, 1): box(name + " foot", (.09, .9, .05), (x + s * w * .32, .1, .03), black, .015); box(name + " leg", (.05, .05, .32), (x + s * w * .32, .12, .17), black, .01)

# the bar and the lamp
LAMP = Vector((0, .9, 5.62))
for dy, dz in ((0, .72), (.34, .72), (.17, 1.02)): pipe((-9, LAMP.y + dy, LAMP.z + dz), (9, LAMP.y + dy, LAMP.z + dz), .028, steel)
for i in range(-22, 22):
    x = i * .41; pipe((x, LAMP.y, LAMP.z + .72), (x + .205, LAMP.y + .17, LAMP.z + 1.02), .011, steel); pipe((x + .205, LAMP.y + .17, LAMP.z + 1.02), (x + .41, LAMP.y, LAMP.z + .72), .011, steel)
pipe(LAMP + Vector((0, 0, .3)), LAMP + Vector((0, 0, .74)), .035, black)
yoke = bpy.data.objects.new("yoke", None); sc.collection.objects.link(yoke); yoke.location = LAMP
head = bpy.data.objects.new("head", None); sc.collection.objects.link(head); head.location = LAMP; head.rotation_mode = "QUATERNION"
for part in (box("arm l", (.035, .1, .42), (-.27, 0, .12), black, .01), box("arm r", (.035, .1, .42), (.27, 0, .12), black, .01), box("arm top", (.575, .1, .035), (0, 0, .33), black, .01)): part.parent = yoke
def drum(r1, r2, a, b, m):
    bpy.ops.mesh.primitive_cone_add(radius1=r1, radius2=r2, depth=b - a, vertices=64, location=(0, 0, (a + b) / 2)); q = bpy.context.object
    for p in q.data.polygons: p.use_smooth = len(p.vertices) == 4
    q.data.materials.append(m); q.parent = head; return q
drum(.215, .19, -.3, .08, black); drum(.19, .1, .08, .3, black)
for k in range(4): drum(.2, .2, .1 + k * .045, .118 + k * .045, black)
hot = mat("lens", (1, .8, .5), .2, 0, (1, .74, .38), 60); lens = drum(.185, .185, -.306, -.3, hot)

light = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "SPOT")); sc.collection.objects.link(light); light.location = LAMP; light.rotation_mode = "QUATERNION"
light.data.color = (1, .77, .45); light.data.spot_blend = .16; light.data.shadow_soft_size = .05

# the visible beam: a cone that glows by how much haze the eye looks through, so no slow volume is needed
beam = bpy.data.materials.new("beam"); beam.use_nodes = True; nt = beam.node_tree; n, l = nt.nodes, nt.links; n.clear()
out = n.new("ShaderNodeOutputMaterial"); em = n.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (1, .74, .40, 1); tr = n.new("ShaderNodeBsdfTransparent"); ad = n.new("ShaderNodeAddShader")
lw = n.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = .5; tc = n.new("ShaderNodeTexCoord"); sp = n.new("ShaderNodeSeparateXYZ")
no = n.new("ShaderNodeTexNoise"); no.inputs["Scale"].default_value = .55; no.inputs["Detail"].default_value = 3; geo = n.new("ShaderNodeNewGeometry")
def calc(op, a, b):
    m = n.new("ShaderNodeMath"); m.operation = op
    for i, v in enumerate((a, b)):
        if isinstance(v, (int, float)): m.inputs[i].default_value = v
        else: l.new(v, m.inputs[i])
    return m.outputs[0]
soft = calc("POWER", calc("SUBTRACT", 1.0, lw.outputs["Facing"]), 2.4)                  # bright in the middle, gone at the edge
l.new(tc.outputs["Object"], sp.inputs["Vector"]); along = calc("MULTIPLY", sp.outputs["Z"], -1.0)   # 0 at the lamp, 1 at the far end
fade = calc("POWER", calc("SUBTRACT", 1.0, along), 1.35)
l.new(geo.outputs["Position"], no.inputs["Vector"]); haze = calc("ADD", calc("MULTIPLY", no.outputs[0], .9), .5)
gain = n.new("ShaderNodeValue"); gain.name = "gain"; gain.outputs[0].default_value = .62
l.new(calc("MULTIPLY", calc("MULTIPLY", calc("MULTIPLY", soft, fade), haze), gain.outputs[0]), em.inputs["Strength"])
l.new(em.outputs[0], ad.inputs[0]); l.new(tr.outputs[0], ad.inputs[1]); l.new(ad.outputs[0], out.inputs["Surface"])
V, R = 128, .055; ring = [(math.cos(2 * math.pi * i / V), math.sin(2 * math.pi * i / V)) for i in range(V)]
me = bpy.data.meshes.new("beam"); me.from_pydata([(R * a, R * b, 0) for a, b in ring] + [(a, b, -1) for a, b in ring], [], [(i, (i + 1) % V, V + (i + 1) % V, V + i) for i in range(V)]); me.update()
for p in me.polygons: p.use_smooth = True
cone = bpy.data.objects.new("beam", me); sc.collection.objects.link(cone); me.materials.append(beam); cone.location = LAMP; cone.rotation_mode = "QUATERNION"
cone.visible_shadow = False; cone.visible_diffuse = False

# a little cold light, so the dark screens can still be made out
def area(at, to, size, power, color):
    a = bpy.data.objects.new("fill", bpy.data.lights.new("fill", "AREA")); sc.collection.objects.link(a); a.location = at; a.data.size = size; a.data.energy = power; a.data.color = color
    a.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
area((-7, -9, 6), (0, 0, 1.5), 5, 60, (.45, .62, 1)); area((8, -6, 5), (2, 0, 1.5), 4, 26, (.5, .66, 1)); area((0, 2.6, 9), (0, 3.1, 2), 9, 40, (.35, .5, 1))
w = bpy.data.worlds.new("night"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.006, .010, .018, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .6

for f in list(range(1, 50)) + [OUT]:
    u = 0 if f == OUT else (f - 25) / 24; on = f != OUT
    to = Vector((5.78 * u, 3.2, 1.36 + .55 * (1 - u * u))); d = to - LAMP; half = math.radians(35 - 16 * abs(u) ** 1.2); q = d.to_track_quat("-Z", "Y")
    for x in (light, head, cone): x.rotation_quaternion = q; x.keyframe_insert("rotation_quaternion", frame=f)
    reach = d.length * 1.08; cone.scale = (reach * math.tan(half), reach * math.tan(half), reach); cone.keyframe_insert("scale", frame=f)
    light.data.spot_size = 2 * half; light.data.energy = (2100 + 2600 * abs(u)) * on
    light.data.keyframe_insert("spot_size", frame=f); light.data.keyframe_insert("energy", frame=f)
    cone.hide_render = not on; cone.keyframe_insert("hide_render", frame=f); lens.hide_render = not on; lens.keyframe_insert("hide_render", frame=f)

cam = bpy.data.objects.new("camera", bpy.data.cameras.new("camera")); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (0, -14, 2.4); cam.rotation_euler = (math.pi / 2, 0, 0); cam.data.lens = 35; cam.data.sensor_width = 36
sc.view_settings.view_transform = "AgX"
try: sc.view_settings.look = "AgX - Medium High Contrast"
except TypeError: pass
sc.cycles.transparent_max_bounces = 16; sc.cycles.max_bounces = 6; sc.cycles.sample_clamp_indirect = 4
