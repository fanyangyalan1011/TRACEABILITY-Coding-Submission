"""Fixed scene translation called through the official Blender MCP tool."""
import bpy,math
from pathlib import Path
from mathutils import Vector
from mathutils.geometry import tessellate_polygon
NAME='TRACEABILITY | Live Interface'
def get_scene():
 s=bpy.data.scenes.get(NAME)
 if s and not s.get('memory_interface'):raise RuntimeError('A different scene already uses this name.')
 if not s:s=bpy.data.scenes.new(NAME);s['memory_interface']=True
 bpy.context.window.scene=s
 return s
def material(name,colour,metal=0):
 m=bpy.data.materials.get(name) or bpy.data.materials.new(name);m.diffuse_color=(*colour,1);m.use_nodes=True;p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*colour,1);p.inputs['Metallic'].default_value=metal;p.inputs['Roughness'].default_value=.45;return m
def line(col,name,pts,mat,radius):
 d=bpy.data.curves.new(name,'CURVE');d.dimensions='3D';d.bevel_depth=radius;d.bevel_resolution=2;sp=d.splines.new('POLY');sp.points.add(len(pts)-1)
 for p,co in zip(sp.points,pts):p.co=(*co,1)
 o=bpy.data.objects.new(name,d);col.objects.link(o);d.materials.append(mat);return o
def aim(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
def update_scene(payload):
 s=get_scene()
 # Remove only objects created in this interface-owned scene; preserve the previous static artwork and other scenes.
 for o in list(s.objects):bpy.data.objects.remove(o,do_unlink=True)
 for c in list(s.collection.children):s.collection.children.unlink(c)
 col=bpy.data.collections.new('IM | Generated');s.collection.children.link(col)
 bronze=material('IM | copper',(.71,.32,.12),.55);gold=material('IM | gold',(.78,.58,.23),.5);mint=material('IM | pale',(.65,.77,.71),.35);dark=material('IM | blue',(.025,.055,.065));stone=material('IM | stone',(.67,.65,.58));white=material('IM | letters',(.84,.87,.8))
 settings=payload['settings'];gap=settings['gap'];stroke=settings['stroke'];scatter=settings['scatter'];root=Path(payload['root']);item=payload['item'];a=payload['analysis'];score=payload['score'];weaker=1-max(0,min(1,(score-.1)/.35))
 if a:
  w,h=a['width'],a['height'];scale=min(8/w,6/h);zbase=.9;ox=w/2
  for i,coords in enumerate(a['contours']):
   avg=sum(p[0] for p in coords)/len(coords);band=max(-1,min(1,int(avg/w*3)-1))
   pts=[((p[0]-ox)*scale,band*gap,(h-p[1])*scale+zbase) for p in coords]
   o=line(col,'IM contour %03d'%i,pts,[bronze,gold,mint][band+1],stroke);o['im_band']=band;o['im_stroke']=True
  ids=payload.get('selected_fragments');frags=[f for f in a['fragments'] if (f['id'] in ids if ids is not None else f['default_selected'])][:16]
  for i,f in enumerate(frags):
   l,t,r,b=f['bbox'];cx=(l+r)/2;cy=(t+b)/2;verts=[];faces=[]
   for outline in f['contours']:
    poly=[Vector(((x-cx)*scale,0,(cy-y)*scale)) for x,y in outline]
    if len(poly)<3:continue
    start=len(verts);verts+=list(poly)
    for tri in tessellate_polygon([poly]):faces.append(tuple(start+(v if isinstance(v,int) else min(range(len(poly)),key=lambda j:(poly[j]-v).length_squared)) for v in tri))
   if not faces:continue
   mesh=bpy.data.meshes.new('IM mask silhouette');mesh.from_pydata(verts,[],faces);mesh.update();o=bpy.data.objects.new('IM fragment %03d'%f['id'],mesh);col.objects.link(o)
   base_x=(cx-ox)*scale;base_z=(h-cy)*scale+zbase;direction=-1 if base_x<0 else 1
   o.location=(base_x+direction*scatter*.35,-gap*(1.25+weaker*.6),base_z+scatter*.12*math.sin(i*1.7));o['im_base_x']=base_x;o['im_base_z']=base_z;o['im_direction']=direction;o['im_phase']=i*1.7;o['im_fragment']=True;o['im_weaker']=weaker
   uv=mesh.uv_layers.new(name='Original image UV')
   for loop in mesh.loops:
    v=mesh.vertices[loop.vertex_index].co;uv.data[loop.index].uv=((v.x/scale+cx-l)/(r-l),(v.z/scale+b-cy)/(b-t))
   m=bpy.data.materials.new('IM image '+str(f['id']));m.use_nodes=True;n=m.node_tree.nodes;n.clear();out=n.new('ShaderNodeOutputMaterial');bs=n.new('ShaderNodeBsdfPrincipled');tr=n.new('ShaderNodeBsdfTransparent');mix=n.new('ShaderNodeMixShader');tex=n.new('ShaderNodeTexImage');tex.image=bpy.data.images.load(str(root/f['path']),check_existing=True);bs.inputs['Roughness'].default_value=.75
   for x,y in [(tex.outputs['Color'],bs.inputs['Base Color']),(tex.outputs['Alpha'],mix.inputs[0]),(tr.outputs[0],mix.inputs[1]),(bs.outputs[0],mix.inputs[2]),(mix.outputs[0],out.inputs['Surface'])]:m.node_tree.links.new(x,y)
   mesh.materials.append(m)
 else:
  # A reviewed snowy landscape video: sampled frame contours become temporal depth layers.
  layers=payload['video_layers'];duration=max(p['time'] for p in layers) or 1
  for i,p in enumerate(layers):
   depth=(p['time']/duration-.5)*gap*3
   for j,coords in enumerate(p['contours']):
    pts=[((x/p['width']-.5)*8,depth,(1-y/p['height'])*5+.9) for x,y in coords]
    o=line(col,'IM temporal layer %02d contour %03d'%(i,j),pts,[bronze,gold,mint][i%3],stroke)
    o['im_motion']=True;o['im_original_gap']=gap;o['im_stroke']=True
 for band in [-1,0,1]:
  o=line(col,'IM depth frame '+str(band),[(-4.6,band*gap,.4),(-4.6,band*gap,7.1),(4.6,band*gap,7.1),(4.6,band*gap,.4)], [bronze,gold,mint][band+1],.008);o['im_band']=band
 # Operators run only in this newly selected scene.
 bpy.ops.mesh.primitive_cube_add(size=1,location=(0,0,.05));o=bpy.context.object;o.name='IM plinth';o.dimensions=(11,8,.35);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(stone);be=o.modifiers.new('Soft edge','BEVEL');be.width=.08;be.segments=3
 def text(name,body,loc,size):
  d=bpy.data.curves.new(name,'FONT');d.body=body;d.size=size;d.extrude=.001;o=bpy.data.objects.new(name,d);col.objects.link(o);o.location=loc;o.rotation_euler=(math.pi/2,0,0);d.materials.append(white)
 text('IM title','TRACEABILITY / LIVE MEMORY',(-4.8,0,8.1),.4)
 q=payload['query'];q=q if q.isascii() else 'Everyday language / TRACEABILITY'
 text('IM query',q[:70],(-4.75,0,7.6),.2)
 text('IM metadata',item['id']+'  |  '+('SAM fragments + Canny contours' if a else 'Video contours / time to depth'),(-4.8,-3.8,.42),.13)
 s.world=bpy.data.worlds.get('IM world') or bpy.data.worlds.new('IM world');s.world.use_nodes=True;s.world.node_tree.nodes['Background'].inputs[0].default_value=(.025,.045,.055,1);s.world.node_tree.nodes['Background'].inputs[1].default_value=.5
 for name,loc,power,color,size in [('IM key',(1,-7,12),1800,(1,.8,.6),7),('IM fill',(-7,0,8),1500,(.5,.75,1),7),('IM rim',(4,5,10),2000,(1,.6,.3),6)]:
  d=bpy.data.lights.new(name,'AREA');d.energy=power;d.color=color;d.size=size;o=bpy.data.objects.new(name,d);col.objects.link(o);o.location=loc;aim(o,(0,0,3))
 d=bpy.data.cameras.new('IM camera');o=bpy.data.objects.new('IM camera',d);col.objects.link(o);o.location=(10,-19,11);aim(o,(0,0,3.8));d.type='ORTHO';d.ortho_scale=15.8;s.camera=o
 s.render.engine='BLENDER_EEVEE';s.render.resolution_x=1600;s.render.resolution_y=1200;s.render.resolution_percentage=100;s.view_settings.view_transform='AgX'
 s['interface_asset']=item['id'];s['query']=payload['query'];s['gap']=gap;s['stroke']=stroke;s['scatter']=scatter;s['translation']='Pixel x -> world x; pixel y -> height; horizontal third -> depth; CLIP similarity -> fragment depth offset. Video: frame pixel position -> x,z; time -> depth.'
 for area in bpy.context.screen.areas:
  if area.type=='VIEW_3D':area.spaces.active.region_3d.view_perspective='CAMERA';area.spaces.active.shading.type='MATERIAL'
 return {'scene':s.name,'objects':len(s.objects),'asset':item['id'],'gap':gap,'stroke':stroke,'scatter':scatter,'protocol':'Official Blender MCP / execute_blender_code'}
def update_style(settings):
 s=bpy.data.scenes.get(NAME)
 if not s or not s.get('memory_interface'):raise RuntimeError('Send an asset to Blender first.')
 gap,stroke,scatter=settings['gap'],settings['stroke'],settings['scatter']
 changed=0
 for o in s.objects:
  if 'im_band' in o:
   band=o['im_band']
   if o.type=='CURVE':
    for sp in o.data.splines:
     for p in sp.points:p.co.y=band*gap
   changed+=1
  if o.get('im_fragment'):
   o.location=(o['im_base_x']+o['im_direction']*scatter*.35,-gap*(1.25+o['im_weaker']*.6),o['im_base_z']+scatter*.12*math.sin(o['im_phase']));changed+=1
  if o.get('im_stroke'):o.data.bevel_depth=stroke
  if o.get('im_motion'):
   factor=gap/o['im_original_gap']
   for sp in o.data.splines:
    for p in sp.points:p.co.y*=factor
   o['im_original_gap']=gap
 s['gap']=gap;s['stroke']=stroke;s['scatter']=scatter;bpy.context.view_layer.update()
 return {'scene':s.name,'gap':gap,'stroke':stroke,'scatter':scatter,'objects_updated':changed}
