"""Export the TRACEABILITY space as editable artwork groups and cameras."""
import gzip
import math
import json
import sys
from collections import defaultdict
from pathlib import Path

import bpy
from mathutils import Matrix, Vector


def linear(value):
    value /= 255
    return value/12.92 if value <= .04045 else ((value+.055)/1.055)**2.4


def ink_material(name, color, opacity):
    material = bpy.data.materials.new(name)
    rgb = tuple(linear(int(color[i:i+2],16)) for i in (1,3,5))
    # Solid viewport approximates transparency against the pale world.
    paper = linear(241)
    material.diffuse_color = tuple(paper+(value-paper)*opacity for value in rgb)+(1,)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    nodes.clear()
    emission = nodes.new('ShaderNodeEmission')
    emission.inputs['Color'].default_value = (*rgb,1)
    transparent = nodes.new('ShaderNodeBsdfTransparent')
    mix = nodes.new('ShaderNodeMixShader')
    mix.inputs[0].default_value = opacity
    output = nodes.new('ShaderNodeOutputMaterial')
    links = material.node_tree.links
    links.new(transparent.outputs[0],mix.inputs[1])
    links.new(emission.outputs[0],mix.inputs[2])
    links.new(mix.outputs[0],output.inputs['Surface'])
    return material


def add_curves(collection, name, paths, material, thickness):
    data = bpy.data.curves.new(name,'CURVE')
    data.dimensions = '3D'
    data.bevel_depth = thickness
    data.bevel_resolution = 0
    data.materials.append(material)
    obj = bpy.data.objects.new(name,data)
    collection.objects.link(obj)
    for path in paths:
        spline = data.splines.new('POLY')
        spline.points.add(len(path)-1)
        spline.points.foreach_set('co',[value for x,y,z in path for value in (x,y,z,1)])
    return obj


def add_camera(scene, name, position, target, lens):
    data = bpy.data.cameras.new(name)
    obj = bpy.data.objects.new(name,data)
    scene.collection.objects.link(obj)
    obj.location = position
    obj.rotation_euler = (Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()
    data.lens = lens
    data.clip_start = .04
    return obj


def set_route_pose(camera,pose):
    direction = Vector(pose['forward'])
    right = Vector(pose['right'])
    up = right.cross(direction)
    camera.location = pose['eye']
    rotation = Matrix((right,up,-direction)).transposed().to_quaternion()
    if camera.rotation_mode == 'QUATERNION':
        rotation.make_compatible(camera.rotation_quaternion)
        camera.rotation_quaternion = rotation
    else:
        camera.rotation_euler = rotation.to_euler()


def route_camera(scene,name,pose):
    camera = add_camera(scene,name,pose['eye'],Vector(pose['eye'])+Vector(pose['forward']),23)
    camera.data.clip_start = .20
    set_route_pose(camera,pose)
    return camera


def movie_pose(route,progress):
    def sample(position):
        index = position*(len(route)-1)
        first,last = route[math.floor(index)],route[math.ceil(index)]
        t = index-math.floor(index)
        eye = Vector(first['eye']).lerp(Vector(last['eye']),t)
        forward = Vector(first['forward']).lerp(Vector(last['forward']),t).normalized()
        right = Vector(first['right']).lerp(Vector(last['right']),t)
        right = (right-right.dot(forward)*forward).normalized()
        return eye,forward,right

    stop = .68
    end,_,lateral = sample(stop)
    side = -1 if -end.x*lateral.x-(end.y+.2)*lateral.y<0 else 1
    eye,forward,right = sample(.16+(stop-.16)*progress)
    up = right.cross(forward)
    t = max(0,min(1,(progress-.24)/.68))
    turn = t*t*(3-2*t)
    angle = side*(.12*math.sin(math.tau*progress)+.82*turn)
    forward = (forward*math.cos(angle)+right*math.sin(angle)).normalized()
    return {'eye':eye,'forward':forward,'right':forward.cross(up).normalized()}


def add_waymarks(scene,route):
    collection = bpy.data.collections.new('Spiral waymarks')
    scene.collection.children.link(collection)
    material = ink_material('Waymarks / warm orange','#df702e',.95)
    # Put the marks slightly below eye level, alternating across the trail.
    poses = route[32:-8:6]
    for index,pose in enumerate(poses):
        forward,right = Vector(pose['forward']),Vector(pose['right'])
        up = right.cross(forward)
        center = Vector(pose['eye'])-up*.20+right*(.085 if index%2 else -.085)
        tip = center+forward*.15
        neck = tip-forward*.105
        vertices = [center-forward*.13,tip,neck+right*.069,tip,neck-right*.069]
        obj = add_curves(collection,f'Waymark {index+1:02d}',[vertices],material,.012)
        obj['sequence'] = index+1
    return collection


def export_web_model(scene,space,waymarks,target):
    paths = {item['id']: [] for item in space['sources']}
    styles = {item['id']: [] for item in space['sources']}
    marks = []
    for obj in scene.objects:
        if obj.type != 'CURVE':
            continue
        splines = obj.data.splines
        if obj.name in waymarks.objects:
            marks.extend([tuple(round(value,5) for value in point.co[:3])
                          for point in spline.points] for spline in splines)
            continue
        source = obj['id']
        limit = max(8,round(3600*len(splines)/max(1,scene['artwork_splines'])))
        stride = max(1,math.ceil(len(splines)/limit))
        for index in range(0,len(splines),stride):
            points = splines[index].points
            step = max(1,math.ceil(len(points)/48))
            indices = list(range(0,len(points),step))
            if indices[-1] != len(points)-1:
                indices.append(len(points)-1)
            paths[source].append([tuple(round(value,5) for value in points[i].co[:3]) for i in indices])
            styles[source].append((obj['sampled_rgb'],obj['web_opacity'],obj['depth_band']-1,obj['web_rgb']))
    payload = {key:space[key] for key in ('query','sources','route','exit_direction')}
    payload.update(paths=paths,styles=styles,marks=marks,geometry='Blender',scene=scene.name)
    Path(target).write_text(json.dumps(payload,separators=(',',':')),encoding='utf-8')


def build(source, target, web_target=None):
    with gzip.open(source,'rt',encoding='utf-8') as file:
        space = json.load(file)
    if not isinstance(space,dict) or space.get('version') != 3:
        raise ValueError('TRACEABILITY_PRINT_VERSION: regenerate the print using the current preview.')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = 'Spatial Impression'
    scene['input'] = space['query']
    paper = linear(241)
    route = space['route']
    scene['spiral_exit'] = space['exit_direction']
    materials = {}
    for item in space['sources']:
        name = f"{item['museum']} / {item['id']}"
        collection = bpy.data.collections.new(name)
        scene.collection.children.link(collection)
        paths = space['paths'][item['id']]
        styles = space['styles'][item['id']]
        representative = max(range(len(paths)),key=lambda i:len(paths[i])) if paths else None
        batches = defaultdict(list)
        for index,(path,(swatch,opacity,band,color)) in enumerate(zip(paths,styles)):
            kind = 'Trace to inspect' if index == representative else 'Edges'
            weight = max(1,round(opacity*8))
            batches[kind,swatch,weight,band,color].append(path)
        for (kind,swatch,weight,band,color),batch in batches.items():
            key = color,weight
            if key not in materials:
                materials[key] = ink_material(f'{color} / strength {weight}',color,weight/8)
            obj = add_curves(collection,f"{kind} · {item['id']} · {swatch}",batch,
                             materials[key],.0015+.00068*band)
            for key_name in ('id','title','museum','type','url'):
                obj[key_name] = str(item[key_name])
            obj['sampled_rgb'] = swatch
            obj['depth_band'] = band+1
            obj['contour_count'] = len(batch)
            obj['web_opacity'] = weight/8
            obj['web_rgb'] = color
    scene['artwork_splines'] = sum(len(paths) for paths in space['paths'].values())
    waymarks = add_waymarks(scene,route)

    front = add_camera(scene,'Overview',(0,0,30),(0,0,0),50)
    front.data.type = 'ORTHO'
    front.data.ortho_scale = 12.0
    scene.camera = front
    route_camera(scene,'Path entrance',route[0])
    route_camera(scene,'Inside the path',route[len(route)//2])
    exit_pose = {**route[-1],'forward':[-v for v in route[-1]['forward']],
                 'right':[-v for v in route[-1]['right']]}
    route_camera(scene,'Path exit',exit_pose)
    flight = route_camera(scene,'Memory Trace / Spiral',movie_pose(route,0))
    flight.rotation_mode = 'QUATERNION'
    scene.render.fps = 24
    scene.frame_end = 15*scene.render.fps
    spiral_start = round(5.8*scene.render.fps)+1
    scene.timeline_markers.new('Spiral begins',frame=spiral_start)
    scene.timeline_markers.new('Interior finale',frame=scene.frame_end)
    for frame in range(spiral_start,scene.frame_end+1):
        progress = (frame-spiral_start)/(scene.frame_end-spiral_start)
        set_route_pose(flight,movie_pose(route,progress))
        flight.keyframe_insert(data_path='location',frame=frame)
        flight.keyframe_insert(data_path='rotation_quaternion',frame=frame)
    set_route_pose(flight,movie_pose(route,0))
    scene.frame_set(1)
    add_camera(scene,'Across the layers',(14,-8,10),(0,0,0),34)
    scene.render.resolution_x, scene.render.resolution_y = 1500,1740
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Paper')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (paper,paper,paper,1)
    scene.world.color = (paper,paper,paper)
    scene['inspection'] = 'Choose an artwork collection in the Outliner; its Trace to inspect is a separate editable spline.'
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                view = area.spaces.active
                view.region_3d.view_perspective = 'ORTHO'
                view.region_3d.view_rotation = front.rotation_euler.to_quaternion()
                view.region_3d.view_location = (0,0,0)
                view.region_3d.view_distance = 17
                view.overlay.show_overlays = False
                view.shading.color_type = 'MATERIAL'
                view.shading.light = 'FLAT'
                view.shading.show_shadows = False
                view.shading.background_type = 'WORLD'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=target,compress=True)
    if web_target:
        export_web_model(scene,space,waymarks,web_target)


if __name__ == '__main__':
    build(*sys.argv[sys.argv.index('--')+1:])
