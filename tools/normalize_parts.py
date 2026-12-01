# Like normalize.py but keeps named parts (Bolt, Magazine...) as separate
# meshes so the game can animate them. Trigger at origin, muzzle down -Y in
# Blender (= -Z in glTF), metres, textures downscaled.
import bpy, sys, os
import numpy as np
from mathutils import Vector, Matrix
args=sys.argv[sys.argv.index('--')+1:]
src, out, length, texsize = args[0], args[1], float(args[2]), int(args[3])
keep = set(args[4].split(',')) if len(args) > 4 else set()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
bpy.context.view_layer.update()
meshes=[o for o in bpy.data.objects if o.type=='MESH']
trig=[o for o in meshes if 'trigger' in o.name.lower()]
vs=[trig[0].matrix_world@v.co for v in trig[0].data.vertices]; pivot=sum(vs,Vector())/len(vs)
for o in meshes:
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.data.objects):
    if o.type!='MESH': bpy.data.objects.remove(o)
body=[o for o in meshes if o.name not in keep]
bpy.ops.object.select_all(action='DESELECT')
for o in body: o.select_set(True)
bpy.context.view_layer.objects.active=body[0]
bpy.ops.object.join()
g=bpy.context.view_layer.objects.active; g.name='Body'
allv=[v.co.y for o in bpy.data.objects for v in o.data.vertices]
s=length/(max(allv)-min(allv))
M=Matrix.Scale(s,4)@Matrix.Translation(-pivot)
for o in bpy.data.objects:
    o.data.transform(M); o.data.update()
    # part pivot at its own centre so it can slide / rotate locally
    if o.name in keep:
        c=sum((v.co for v in o.data.vertices),Vector())/len(o.data.vertices)
        o.data.transform(Matrix.Translation(-c)); o.location=c
for im in bpy.data.images:
    if im.size[0]==0: continue
    if max(im.size)>texsize: im.scale(texsize,texsize)
    if 'directx' in im.name.lower():
        px=np.empty(im.size[0]*im.size[1]*4,dtype=np.float32); im.pixels.foreach_get(px)
        px=px.reshape(-1,4); px[:,1]=1-px[:,1]; im.pixels.foreach_set(px.ravel())
ys=[(o.matrix_world@v.co).y for o in bpy.data.objects for v in o.data.vertices]
print('NORMALIZED',out,'parts',[o.name for o in bpy.data.objects],'len',round(max(ys)-min(ys),3),'muzzle',round(max(ys),3),'stock',round(min(ys),3))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=False, export_image_format='JPEG', export_jpeg_quality=85, export_animations=False)
