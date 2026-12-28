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

black = mat("black metal", (.05, .055, .065), .38, .85)
steel = mat("steel", (.16, .17, .19), .34, 1)
glass = mat("screen", (.006, .008, .012), .12)

# floor: dark painted boards, worn enough to give a soft reflection
floor = mat("boards", (.05, .055, .065), .3); nt = floor.node_tree; n, l = nt.nodes, nt.links; bs = n["Principled BSDF"]
tc = n.new("ShaderNodeTexCoord"); br = n.new("ShaderNodeTexBrick"); br.inputs["Scale"].default_value = 1.0
br.inputs["Brick Width"].default_value = 5.5; br.inputs["Row Height"].default_value = .42; br.inputs["Mortar Size"].default_value = .008
br.inputs["Color1"].default_value = (.046, .050, .060, 1); br.inputs["Color2"].default_value = (.078, .080, .088, 1); br.inputs["Mortar"].default_value = (.006, .006, .007, 1)
no = n.new("ShaderNodeTexNoise"); no.inputs["Scale"].default_value = 1.7; no.inputs["Detail"].default_value = 6
mr = n.new("ShaderNodeMapRange"); mr.inputs["To Min"].default_value = .2; mr.inputs["To Max"].default_value = .46
bu = n.new("ShaderNodeBump"); bu.inputs["Strength"].default_value = .25; bu.inputs["Distance"].default_value = .01
l.new(tc.outputs["Object"], br.inputs["Vector"]); l.new(br.outputs["Color"], bs.inputs["Base Color"]); l.new(tc.outputs["Object"], no.inputs["Vector"])
l.new(no.outputs["Fac"] if "Fac" in no.outputs else no.outputs[0], mr.inputs["Value"]); l.new(mr.outputs["Result"], bs.inputs["Roughness"])
l.new(br.outputs["Fac"], bu.inputs["Height"]); bu.invert = True; l.new(bu.outputs["Normal"], bs.inputs["Normal"])
bpy.ops.mesh.primitive_plane_add(size=60); bpy.context.object.data.materials.append(floor)

# curtain: uneven folds, ink-blue velvet
velvet = mat("curtain", (.045, .085, .150), .85); velvet.node_tree.nodes["Principled BSDF"].inputs["Sheen Weight"].default_value = .5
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
LAMP = Vector((0, -1.3, 5.3))
for dy, dz in ((0, .5), (.34, .5), (.17, .78)): pipe((-9, LAMP.y + dy, LAMP.z + dz), (9, LAMP.y + dy, LAMP.z + dz), .028, steel)
for i in range(-22, 22):
    x = i * .41; pipe((x, LAMP.y, LAMP.z + .5), (x + .205, LAMP.y + .17, LAMP.z + .78), .011, steel); pipe((x + .205, LAMP.y + .17, LAMP.z + .78), (x + .41, LAMP.y, LAMP.z + .5), .011, steel)
pipe(LAMP + Vector((0, 0, .3)), LAMP + Vector((0, 0, .52)), .035, black)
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
light.data.color = (1, .68, .31); light.data.spot_blend = .28; light.data.shadow_soft_size = .05

# the glow on the curtain behind whoever has the floor
halo = bpy.data.objects.new("halo", bpy.data.lights.new("halo", "AREA")); sc.collection.objects.link(halo); halo.rotation_euler = (math.pi / 2, 0, 0)      # faces the curtain
halo.data.color = (1, .58, .20); halo.data.shape = "RECTANGLE"; halo.data.size = 2.6; halo.data.size_y = 1.8
for part in list(head.children) + list(yoke.children): part.visible_shadow = False                    # the light starts inside the lamp, so the lamp must not block it
# the beam itself is drawn by film/hf/prep.py, on a layer of its own, so that it can fall across the pictures on the screens

# a little cold light, so the dark screens can still be made out
def area(at, to, size, power, color):
    a = bpy.data.objects.new("fill", bpy.data.lights.new("fill", "AREA")); sc.collection.objects.link(a); a.location = at; a.data.size = size; a.data.energy = power; a.data.color = color
    a.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
area((-7, -9, 6), (0, 0, 1.5), 5, 300, (.45, .62, 1)); area((8, -6, 5), (2, 0, 1.5), 4, 130, (.5, .66, 1)); area((0, 2.6, 9), (0, 3.1, 2), 9, 260, (.35, .5, 1))
w = bpy.data.worlds.new("night"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.006, .010, .018, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .6

for f in list(range(1, 50)) + [OUT]:
    u = 0 if f == OUT else (f - 25) / 24; on = f != OUT
    d = Vector((4.7 * u, -.9, 0)) - LAMP; q = d.to_track_quat("-Z", "Y"); half = math.radians(27.5 - 10 * abs(u) ** 1.2)      # on the floor in front of the screen
    for x in (light, head): x.rotation_quaternion = q; x.keyframe_insert("rotation_quaternion", frame=f)
    halo.location = (4.9 * u, .35, 2.0 - .35 * abs(u)); halo.keyframe_insert("location", frame=f)
    light.data.spot_size = 2 * half; light.data.energy = (6600 + 5200 * abs(u)) * on; halo.data.energy = 260 * on
    light.data.keyframe_insert("spot_size", frame=f); light.data.keyframe_insert("energy", frame=f); halo.data.keyframe_insert("energy", frame=f)
    lens.hide_render = not on; lens.keyframe_insert("hide_render", frame=f)

cam = bpy.data.objects.new("camera", bpy.data.cameras.new("camera")); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (0, -14, 2.4); cam.rotation_euler = (math.pi / 2, 0, 0); cam.data.lens = 35; cam.data.sensor_width = 36
sc.view_settings.view_transform = "AgX"
try: sc.view_settings.look = "AgX - Medium High Contrast"
except TypeError: pass
sc.cycles.max_bounces = 6; sc.cycles.sample_clamp_indirect = 4
