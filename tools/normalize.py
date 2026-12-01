import bpy, sys, os
import numpy as np
from mathutils import Vector, Matrix
args=sys.argv[sys.argv.index('--')+1:]
src, out, length, texsize = args[0], args[1], float(args[2]), int(args[3])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
bpy.context.view_layer.update()
meshes=[o for o in bpy.data.objects if o.type=='MESH']
trig=[o for o in meshes if 'trigger' in o.name.lower()]
pivot=None
if trig:
    vs=[trig[0].matrix_world@v.co for v in trig[0].data.vertices]; pivot=sum(vs,Vector())/len(vs)
for o in meshes:
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.data.objects):
    if o.type!='MESH': bpy.data.objects.remove(o)
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active=meshes[0]
bpy.ops.object.join()
g=bpy.context.view_layer.objects.active; g.name=os.path.splitext(os.path.basename(out))[0]
ys=[v.co.y for v in g.data.vertices]; cur=max(ys)-min(ys)
if pivot is None:
    xs=[v.co for v in g.data.vertices]; pivot=sum(xs,Vector())/len(xs)
s=length/cur
g.data.transform(Matrix.Scale(s,4)@Matrix.Translation(-pivot))
g.data.update()
for im in bpy.data.images:
    if im.size[0]==0: continue
    if max(im.size)>texsize: im.scale(texsize,texsize)
    if 'directx' in im.name.lower():
        px=np.empty(im.size[0]*im.size[1]*4,dtype=np.float32); im.pixels.foreach_get(px)
        px=px.reshape(-1,4); px[:,1]=1-px[:,1]; im.pixels.foreach_set(px.ravel())
ys=[v.co.y for v in g.data.vertices]
print('NORMALIZED',out,'len',round(max(ys)-min(ys),3),'muzzle',round(max(ys),3),'stock',round(min(ys),3),'tris',sum(len(p.vertices)-2 for p in g.data.polygons))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=False, export_image_format='JPEG', export_jpeg_quality=85, export_animations=False)
