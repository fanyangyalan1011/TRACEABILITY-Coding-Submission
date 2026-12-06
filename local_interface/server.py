#!/usr/bin/env python3
"""Same-origin, loopback-only local interface. No cloud model calls."""
from pathlib import Path
import base64,sys,os,json,secrets,urllib.parse,mimetypes,shutil,platform
import gzip,subprocess,tempfile,threading,re
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
ROOT=Path(__file__).resolve().parent
os.environ['HF_HUB_OFFLINE']='1';os.environ['TRANSFORMERS_OFFLINE']='1';os.environ['MPLCONFIGDIR']=str(ROOT/'outputs/.mpl')
if sys.version_info[:2] == (3,12) and sys.platform == 'darwin' and platform.machine() == 'arm64':sys.path.insert(0,str(ROOT/'.runtime'))
from engine import Engine
from line_print import render
from trace_space import build_space, preview_geometry
from movement_archive import find_clips, load_archive
from feelings import visual_prompts
from engine import ALIASES
E=Engine();TOKEN=secrets.token_urlsafe(24)
ARCHIVE=load_archive(ROOT/'data/sources/workshop2_pose_keypoints.csv')
PRINT_CACHE=tempfile.TemporaryDirectory(prefix='traceability-prints-')
PRINT_LOCK=threading.Lock()
BLENDER_EXPORT_LOCK=threading.Lock()


def cache_print(space):
 path=Path(PRINT_CACHE.name)/(secrets.token_hex(16)+'.json.gz')
 with PRINT_LOCK:
  with gzip.open(path,'wt',encoding='utf-8',compresslevel=3) as handle:
   json.dump(space,handle,separators=(',',':'))
  cached=sorted(Path(PRINT_CACHE.name).glob('*.json.gz'),key=lambda p:p.stat().st_mtime,reverse=True)
  for old in cached[12:]:
   old.unlink()
   old.with_suffix('').with_suffix('.model.json').unlink(missing_ok=True)
 return path.name.removesuffix('.json.gz')


def export_blender(print_id, directory, publish_model=False):
 binary=Path('/Applications/Blender.app/Contents/MacOS/Blender')
 if not binary.is_file():
  raise ValueError('Install Blender in Applications to export the spatial print.')
 if not isinstance(print_id,str) or not re.fullmatch('[a-f0-9]{32}',print_id):
  raise ValueError('Generate a print first.')
 source=Path(directory)/'print.json.gz'
 with PRINT_LOCK:
  cached=Path(PRINT_CACHE.name)/(print_id+'.json.gz')
  if not cached.exists():
   raise ValueError('Regenerate the print before exporting it to Blender.')
  shutil.copyfile(cached,source)
 target=Path(directory)/'Spatial Impression.blend'
 model=Path(directory)/'model.json'
 args=[str(model)] if publish_model else []
 with BLENDER_EXPORT_LOCK:
  result=subprocess.run([str(binary),'-b','--factory-startup','--python-exit-code','1',
                  '--python',str(ROOT/'spatial_print.py'),'--',str(source),str(target),*args],
                 check=False,capture_output=True,text=True,timeout=150)
  if result.returncode:
   details=result.stdout+'\n'+result.stderr
   if 'TRACEABILITY_PRINT_VERSION' in details:
    raise ValueError('This print was made by an older version. Open the current preview and generate the print again.')
   print(details[-3000:],file=sys.stderr,flush=True)
   raise RuntimeError('Blender could not export this print. Check the local server log for details.')
  if not target.is_file():
   raise RuntimeError('Blender finished without creating a .blend file.')
  if publish_model:
   if not model.is_file():
    raise RuntimeError('Blender finished without creating the web model.')
   with PRINT_LOCK:
    if cached.is_file():
     model.replace(cached.with_suffix('').with_suffix('.model.json'))
    else:
     raise ValueError('This print expired. Generate the print again.')
 return target
def show_spatial_print(print_id, view, blend_path=None):
 request={'id':print_id,'view':view,'path':str(blend_path) if blend_path else None}
 code = """import bpy
request = REQUEST
scene = next((s for s in bpy.data.scenes if s.get('traceability_print_id') == request['id']), None)
if scene is None:
    if not request['path']:
        raise RuntimeError('Send this print to Blender first.')
    with bpy.data.libraries.load(request['path'], link=False) as (source, imported):
        imported.scenes = ['Spatial Impression']
    scene = imported.scenes[0]
    scene['traceability_print_id'] = request['id']
camera_name = {'front': 'Overview', 'side': 'Across the layers',
               'entrance': 'Path entrance', 'inside': 'Inside the path', 'exit': 'Path exit'}[request['view']]
scene.camera = next(o for o in scene.objects if o.type == 'CAMERA' and
                    (o.name == camera_name or o.name.startswith(camera_name+'.')))
window = bpy.context.window or next(iter(bpy.context.window_manager.windows), None)
if window:
    window.scene = scene
    for area in window.screen.areas:
        if area.type == 'VIEW_3D':
            viewport = area.spaces.active
            viewport.shading.color_type = 'MATERIAL'
            viewport.shading.light = 'FLAT'
            viewport.shading.show_shadows = False
            viewport.overlay.show_overlays = False
            viewport.region_3d.view_perspective = 'CAMERA'
            viewport.region_3d.view_camera_zoom = 0
            viewport.region_3d.view_location = (0,0,0)
            viewport.region_3d.view_distance = 16
            viewport.region_3d.view_rotation = scene.camera.rotation_euler.to_quaternion()
            area.tag_redraw()
result = {'scene':scene.name,'camera':scene.camera.name,
          'curve_objects':sum(o.type=='CURVE' for o in scene.objects)}
""".replace('request = REQUEST','request = '+repr(request),1)
 reply=E.mcp('execute_blender_code',{'code':code})
 if not isinstance(reply,dict):
  raise RuntimeError('Blender did not return a scene.')
 result=reply.get('result',reply)
 if not isinstance(result,dict) or not result.get('scene'):
  raise RuntimeError('Blender did not return a scene.')
 return result


def archived_movement(token):
 if isinstance(token,str) and token.startswith('archive:'):
  return ARCHIVE.get(token.removeprefix('archive:'))
 return None


def search_archive(entry, body):
 words=str(body.get('query','')).strip() if body.get('use_words') else ''
 prompts=visual_prompts(words,ALIASES)
 visual='. '.join([entry['description'],*prompts])
 results=E.search(visual,source=body.get('source','all'),kind='image',
                  label=body.get('label','all'),threshold=body.get('threshold',0),
                  limit=body.get('limit',24),visual_only=True)
 results.update(query=words,visual_query=visual,input_mode='movement',
                movement=entry['movement'],movement_token='archive:'+entry['id'])
 return results


class Handler(BaseHTTPRequestHandler):
 def answer(self,data,status=200):
  b=json.dumps(data,ensure_ascii=False).encode();self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(b)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(b)
 def file(self,p):
  if not p.is_file():return self.send_error(404)
  size=p.stat().st_size;start=0;end=size-1;r=self.headers.get('Range','')
  if r.startswith('bytes='):
   a,b=r[6:].split('-',1);start=int(a or 0);end=min(int(b) if b else end,end)
   if start>end:return self.send_error(416)
  self.send_response(206 if r else 200);self.send_header('Content-Type',mimetypes.guess_type(str(p))[0] or 'application/octet-stream');self.send_header('Content-Length',str(end-start+1));self.send_header('Accept-Ranges','bytes')
  if r:self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
  self.end_headers()
  with p.open('rb') as f:
   f.seek(start);left=end-start+1
   while left:
    chunk=f.read(min(left,1024*1024))
    if not chunk:break
    self.wfile.write(chunk);left-=len(chunk)
 def do_GET(self):
  try:
   u=urllib.parse.urlparse(self.path);q={k:v[0] for k,v in urllib.parse.parse_qs(u.query).items()}
   if u.path=='/api/inventory':return self.answer({'project':'TRACEABILITY','inventory':{'counts':{'image':sum(x['kind']=='image' for x in E.items)}},'sources':sorted({x['source'] for x in E.items}),'labels':sorted({x['ml_label'] for x in E.items if 'ml_label'in x}),'models':json.loads((ROOT/'models/model_manifest.json').read_text()),'csrf':TOKEN,'study':E.by_id['va_O250890']})
   if u.path=='/api/search':return self.answer(E.search(diversify=q.get('diverse')=='1',local_interpretation=q.get('interpret')=='local',**{k:v for k,v in q.items() if k in ['query','source','kind','label','threshold','limit']}))
   if u.path=='/api/analysis':return self.answer(E.analysis(q['id']))
   if u.path=='/api/job':return self.answer(E.jobs.get(q.get('id'),{'state':'error','error':'Unknown job'}))
   if u.path=='/api/blender/status':return self.answer(E.blender_status())
   if u.path=='/api/movement-archive':
    return self.answer([{'id':entry['id'],'title':entry['title'],'duration':entry['movement']['duration']}
                        for entry in find_clips(ARCHIVE,q.get('query',''))])
   if u.path=='/api/poses':return self.answer(E.poses)
   if u.path.startswith('/file/'):
    p=(ROOT/urllib.parse.unquote(u.path[6:])).resolve()
    if not p.is_relative_to(ROOT/'data') and not p.is_relative_to(ROOT/'outputs'):return self.send_error(403)
    return self.file(p)
   if u.path=='/reference':return self.file(ROOT.parent/'references/Kinesthesia_Tactility_Affectivity.pdf')
   if u.path=='/art/line-impression.jpg':return self.file(ROOT/'web/art/line-impression.jpg')
   if u.path=='/':return self.file(ROOT/'web/index.html')
   if u.path in ['/app.js','/trace-space.js','/style.css']:return self.file(ROOT/'web'/u.path[1:])
   self.send_error(404)
  except (BrokenPipeError,ConnectionResetError):pass
  except Exception as e:self.answer({'error':str(e)},500)
 def do_POST(self):
  try:
   if self.headers.get('X-Memory-Token')!=TOKEN:return self.answer({'error':'Reload the local interface before changing Blender.'},403)
   origin=self.headers.get('Origin')
   if origin and urllib.parse.urlparse(origin).netloc!=self.headers.get('Host'):return self.answer({'error':'Same-origin requests only.'},403)
   size=int(self.headers.get('Content-Length','0'))
   if size>12_000_000:return self.send_error(413)
   body=json.loads(self.rfile.read(size) or '{}')
   if self.path=='/api/print':
    movement=None
    if body.get('movement_token'):
     cached=archived_movement(body['movement_token'])
     if cached is None:
      cached=E.motion_cache
      if not cached or cached['token']!=body['movement_token']:
       return self.answer({'error':'Choose an archived movement or capture one again.'},400)
     movement=cached['movement']
    layers=[]; sources=[]
    query=str(body.get('query') or '').strip()[:400]
    if not query and movement is None:
     return self.answer({'error':'Search with a word or gesture before generating a trace.'},400)
    try: png,used=render(E,body.get('ids'),query,movement,spatial_layers=layers,provenance=sources)
    except ValueError as error:return self.answer({'error':str(error)},400)
    space=build_space(layers,sources,query or 'Movement')
    return self.answer({'image':'data:image/png;base64,'+base64.b64encode(png).decode('ascii'),'sources':used,
                        'print_id':cache_print(space),'space':preview_geometry(space),
                        'omitted':[E.by_id[ident]['title'] for ident in dict.fromkeys(body['ids']) if ident not in used]})
   if self.path=='/api/print/blender/model':
    print_id=body.get('print_id')
    if not isinstance(print_id,str) or not re.fullmatch('[a-f0-9]{32}',print_id):
     return self.answer({'error':'Generate a print first.'},400)
    model=Path(PRINT_CACHE.name)/(print_id+'.model.json')
    try:
     with PRINT_LOCK:
      raw=model.read_bytes()
    except FileNotFoundError:
     return self.answer({'error':'Build this model with Send to Blender first.'},404)
    self.send_response(200)
    self.send_header('Content-Type','application/json')
    self.send_header('Content-Length',str(len(raw)))
    self.end_headers()
    self.wfile.write(raw)
    return
   if self.path in ('/api/print/blender/send','/api/print/blender/view'):
    print_id=body.get('print_id')
    try:
     if self.path.endswith('/send'):
      with tempfile.TemporaryDirectory() as directory:
       output=export_blender(print_id,directory,publish_model=True)
       try:
        result=show_spatial_print(print_id,'front',output)
       except (RuntimeError,OSError,ValueError):
        result={}
       result.update(model_ready=True,blender_connected=bool(result.get('scene')))
     else:
      view=body.get('view')
      if view not in ('front','side','entrance','inside','exit'):raise ValueError('Choose a spatial view.')
      result=show_spatial_print(print_id,view)
    except ValueError as error:return self.answer({'error':str(error)},400)
    except (subprocess.SubprocessError,OSError) as error:
     print(f'Blender export failed: {error}',file=sys.stderr,flush=True)
     return self.answer({'error':'Blender timed out or could not start. Try Download .blend and check the local server log.'},502)
    except RuntimeError as error:
     if self.path.endswith('/send'):
      return self.answer({'error':str(error)},502)
     print(f'Blender MCP: {error}',file=sys.stderr,flush=True)
     return self.answer({'error':'Open Blender and start the MCP bridge, then try again.'},502)
    return self.answer(result)
   if self.path=='/api/print/blender':
    with tempfile.TemporaryDirectory() as directory:
     try: output=export_blender(body.get('print_id'),directory)
     except ValueError as error:return self.answer({'error':str(error)},400)
     except RuntimeError as error:return self.answer({'error':str(error)},502)
     except (subprocess.SubprocessError,OSError) as error:
      print(f'Blender export failed: {error}',file=sys.stderr,flush=True)
      return self.answer({'error':'Blender could not export this print. Try again.'},500)
     return self.file(output)
   if self.path=='/api/movement':
    entry=archived_movement(body.get('token'))
    return self.answer(search_archive(entry,body) if entry else E.motion(body))
   if self.path=='/api/analyze':return self.answer(E.start_analysis(body['id']))
   if self.path=='/api/blender':return self.answer(E.send_blender(body))
   if self.path=='/api/blender/style':return self.answer(E.update_style(body))
   if self.path=='/api/blender/save':return self.answer(E.save_blender())
   self.send_error(404)
  except (BrokenPipeError,ConnectionResetError):pass
  except Exception as e:self.answer({'error':str(e)},500)
if __name__=='__main__':
 port=int(os.environ.get('MEMORY_PORT','8900'));http=ThreadingHTTPServer(('127.0.0.1',port),Handler);print(f'LOCAL_INTERFACE http://127.0.0.1:{port}',flush=True);http.serve_forever()
