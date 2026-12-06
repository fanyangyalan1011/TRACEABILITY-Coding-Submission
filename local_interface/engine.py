"""Local retrieval, full-frame analysis and the official Blender MCP client."""
from pathlib import Path
import sys,os,json,time,threading,asyncio,hashlib,platform
ROOT=Path(__file__).resolve().parent
BUNDLED_RUNTIME = sys.version_info[:2] == (3,12) and sys.platform == 'darwin' and platform.machine() == 'arm64'
if BUNDLED_RUNTIME:sys.path.insert(0,str(ROOT/'.runtime'))
import csv,re
from io import BytesIO
from subprocess import run, CalledProcessError
import numpy as np
from PIL import Image
import cv2
from feelings import indirect_prompts, visual_prompts
from ollama_search import interpret
ALIASES={'I miss you':'waiting, distance, empty chair, looking into distance, absence','Hello':'flower, smile, waving hand, welcome, encounter','Hug you':'embrace, touch, arms, two people close together, body contact','我想你':'waiting, distance, empty chair, looking into distance, absence','你好':'flower, smile, waving hand, welcome, encounter','抱抱你':'embrace, touch, arms, two people close together, body contact'}
ALIASES.update({
 '想你':'missing someone, longing, waiting and absence',
 '爱情':'romantic love, an embrace, intimacy between two people',
 '恋人':'two lovers, an affectionate couple, holding hands',
 '孤独':'a solitary figure, isolation and empty space',
 '寂寞':'a lone figure, a quiet empty room, solitude',
 '张开':'a figure with open outstretched arms',
 '手臂':'a human arm or an outstretched arm', '手':'a human hand', '身体':'a human body',
 '拥抱':'two people embracing', '距离':'distance between people', '思念':'longing, waiting, distance and absence',
 '想念':'longing, waiting, distance and absence', '记忆':'memory, absence and traces of a person',
 '缺席':'absence, an empty space', '空椅子':'an empty chair', '椅子':'a chair',
 '人像':'a portrait of a person', '风景':'a landscape', '雪地':'a snowy landscape',
 '狗':'a dog', '室内':'a room interior', '花':'flowers', '动作':'a body in movement', '触摸':'hands touching'
})
SOURCE_ALIASES={'all':'All sources','所有来源':'All sources','全部来源':'All sources','泰特':'Tate','泰特美术馆':'Tate','大都会':'Met','书籍':'Book','视频研究':'Video study'}
class Engine:
 def __init__(self):
  self.items=json.loads((ROOT/'data/manifest.json').read_text());self.by_id={x['id']:x for x in self.items};self.ids=json.loads((ROOT/'data/embedding_ids.json').read_text());self.emb=np.load(ROOT/'data/image_embeddings.npy');self.positions={id:i for i,id in enumerate(self.ids)};self.lock=threading.Lock();self.bridge_lock=threading.Lock();self.model=None;self.sam=None;self.jobs={};self.audit=ROOT/'outputs/interaction_log.jsonl';self.audit.parent.mkdir(exist_ok=True)
  catalog=ROOT/'data/vam-world-collection.csv'
  if catalog.exists():
   with catalog.open(encoding='utf-8-sig',newline='') as f:
    for row in csv.DictReader(f):
     ident='va_'+row['id'];image_id=row['image_id']
     if not re.fullmatch(r'va_O[0-9]+',ident) or not re.fullmatch(r'[A-Za-z0-9_-]+',image_id):continue
     entry={'catalog_region':row['region'],'catalog_place':row['place'],'catalog_accession':row['accession']}
     if ident in self.by_id:
      self.by_id[ident].update(entry)
      continue
     base=f'https://framemark.vam.ac.uk/collections/{image_id}/full/'
     item=dict(entry,id=ident,kind='image',source='V&A',title=row['title'],creator=row['maker'],date=row['date_label'],object_type=row['object_type'],path=f'data/images/{ident}.jpg',source_url=row['record_api'],remote_thumbnail=base+'!300,300/0/default.jpg',remote_image=base+'!900,900/0/default.jpg')
     self.items.append(item);self.by_id[ident]=item
  self.vam_shards=set()
  self.refresh_vam_index()
  self.pages=[];self.video_layers=[];self.poses=[];self.pose_model=None;self.motion_cache=None
 def refresh_vam_index(self):
  with self.lock:
   chunks=[]
   for path in sorted((ROOT/'data/vam_clip').glob('*.npz')):
    if path in self.vam_shards:continue
    with np.load(path,allow_pickle=False) as shard:
     vectors=shard['vectors']
     ids=shard['ids'].tolist()
    if vectors.shape!=(len(ids),self.emb.shape[1]) or not np.isfinite(vectors).all():
     raise ValueError(f'Invalid CLIP index batch: {path.name}')
    keep=[]
    for i,ident in enumerate(ids):
     if ident in self.by_id and ident not in self.positions:
      self.positions[ident]=len(self.ids)
      self.ids.append(ident)
      keep.append(i)
    if keep:chunks.append(vectors[keep])
    self.vam_shards.add(path)
   if chunks:self.emb=np.concatenate([self.emb,*chunks])

 def log(self,event,data):
  with self.audit.open('a') as f:f.write(json.dumps({'time':time.strftime('%Y-%m-%dT%H:%M:%S'),'event':event,**data},ensure_ascii=False)+'\n')
 def load_clip(self):
  if self.model is None:
   import torch
   from transformers import CLIPModel,CLIPProcessor
   torch.set_num_threads(4);self.device='mps' if torch.backends.mps.is_available() else 'cpu';p=ROOT/'models/clip-vit-large-patch14';self.model=CLIPModel.from_pretrained(p,local_files_only=True).to(self.device).eval();self.processor=CLIPProcessor.from_pretrained(p,local_files_only=True)
 def search(self,query='',source='All sources',kind='all',label='all',threshold=0,limit=60,visual_only=False,local_interpretation=False, diversify=False):
  query=query.strip();source=SOURCE_ALIASES.get(source,source)
  available={x['source'] for x in self.items}|{'All sources'}
  if source not in available:raise ValueError('Unknown collection filter. Refresh the page and choose a collection from the menu.')
  valid_labels={x['ml_label'] for x in self.items if 'ml_label' in x}|{'all'}
  if label not in valid_labels:raise ValueError('Unknown visual tag. Refresh the page and choose a tag from the menu.')
  prompts=visual_prompts(query,ALIASES)
  local_cues=()
  if local_interpretation and query and kind!='text' and source!='Book':
   try:
    local_cues=interpret(query[:400])
   except (OSError,ValueError,KeyError,TypeError):
    pass
  if local_interpretation and query:
   contextual=indirect_prompts(query)
   original=[cue for cue in prompts if cue != query or re.search(r'[a-zA-Z]{2,}',cue)]
   if local_cues or contextual or original:
    prompts=list(dict.fromkeys([*contextual,*local_cues,*original]))[:12]
   elif re.search(r'[\u3400-\u9fff]',query) or not re.search(r'\w',query):
    prompts=['a quiet scene with a figure pausing or looking into the distance']
  visual='; '.join(prompts)
  scores=None
  self.refresh_vam_index()
  if query and not prompts and kind!='text' and source!='Book':
   raise ValueError('Try a more specific feeling or scene, such as 伤心、友情、母亲, or write it in English.')
  if visual and kind != 'text' and source != 'Book':
   import torch
   with self.lock:
    self.load_clip();tokens=self.processor(text=prompts,return_tensors='pt',padding=True,truncation=True).to(self.device)
    with torch.inference_mode():
     out=self.model.get_text_features(**tokens);v=out if torch.is_tensor(out) else out.pooler_output;v=v/v.norm(dim=-1,keepdim=True);affinities=self.emb@v.cpu().numpy().T
     scores=.65*affinities.max(axis=1)+.35*affinities.mean(axis=1)
  results=[]
  for x in self.items:
   if x['kind']!='image':continue
   if kind!='all' and x['kind']!=kind and not(kind=='image' and x['kind']=='unavailable'):continue
   if source!='All sources' and x['source']!=source:continue
   if x['id'] not in self.positions and visual_only:continue
   item=dict(x)
   if x['kind']=='unavailable':
    if label!='all' or float(threshold)>0:continue
    if query and not any(t in (x['title']+' '+x['creator']).lower() for t in query.lower().split() if len(t)>2):continue
    item.update(score=None,thumbnail='')
   elif x['kind']=='image':
    if label!='all' and x.get('ml_label')!=label:continue
    position=self.positions.get(x['id'])
    score=float(scores[position]) if scores is not None and position is not None and position<len(scores) else None
    if score is not None and score<float(threshold):continue
    if score is None and query:
     if visual_only:continue
     if float(threshold)>0:continue
     terms=set(re.findall(r"[^\W_]+",visual.casefold()))-{'and','or','the','of','a','an','to','in','with','into','you','i','is','at','for'}
     fields=' '.join(str(x.get(k,'')) for k in ('title','creator','object_type','date','catalog_place','catalog_region','catalog_accession','id'))
     tokens=set(re.findall(r"[^\W_]+",fields.casefold()))
     hits=sum(t in tokens or (len(t)>3 and any(t==w+'s' or w==t+'s' for w in tokens)) for t in terms)
     if not hits and query.casefold() not in fields.casefold():continue
     item['catalog_match']=hits
    item['score']=score;item['thumbnail']=x.get('remote_thumbnail',x['path']);item['local_image']=(ROOT/x['path']).is_file()
   elif x['kind']=='video':
    frames=[self.by_id[id] for id in x['frame_ids']]
    best=max(frames,key=lambda f:float(scores[self.positions[f['id']]])) if scores is not None else frames[0]
    score=float(scores[self.positions[best['id']]]) if scores is not None else None
    if label!='all' and best.get('ml_label')!=label:continue
    if score is not None and score<float(threshold):continue
    item.update(score=score,thumbnail=best['path'],best_time=best['time'],ml_label=best.get('ml_label'))
   else:
    if label!='all':continue
    terms=[w for w in re.findall(r'[a-z]+|[\u4e00-\u9fff]+',query.lower()) if (len(w)>2 or re.search('[\u4e00-\u9fff]',w)) and w not in {'the','and','you','with','for'}]
    hits=[]
    for p in self.pages:
     text=p['text'];low=text.lower();count=sum(low.count(t) for t in terms)
     if not query or count:
      pos=min((low.find(t) for t in terms if t in low),default=0);excerpt=text[max(0,pos-110):pos+470].replace('\n',' ')
      hits.append({'page':p['page'],'count':count,'excerpt':excerpt})
    hits.sort(key=lambda a:a['count'],reverse=True)
    if query and not hits:continue
    item.update(score=None,hits=hits[:8],matching_pages=len(hits),thumbnail='')
   results.append(item)
  results.sort(key=lambda x:(
   query.casefold() in (x['id'].casefold(),x['id'].casefold().removeprefix('va_'),x['title'].casefold()) if query else False,
   x['score'] if x.get('score') is not None else -.5,
   x.get('catalog_match',0)),reverse=True)
  results=[x for x in results if x['kind'] in ['text','video']]+[x for x in results if x['kind'] not in ['text','video']]
  if diversify and query and kind=='image':
   # Keep top match first and bring forward the strongest other collections
   # only when their visual scores still fall near the leading match.
   leaders=[]
   museums=set()
   top=results[0].get('score') if results else None
   for item in results:
    score=item.get('score')
    if item['source'] not in museums and (not leaders or (top is not None and score is not None and top-score<=.12)):
     leaders.append(item)
     museums.add(item['source'])
   promoted={item['id'] for item in leaders}
   results=leaders+[item for item in results if item['id'] not in promoted]
  self.log('search',{'query':query,'visual_query':visual,'source':source,'kind':kind,'label':label,'threshold':float(threshold),'matches':len(results)})
  return {'query':query,'visual_query':visual,'local_cues':local_cues,'search_cues':prompts,'total':len(results),'items':results[:int(limit)],'model':'CLIP ViT-L/14','note':'Visual affinity ranks museum images; it does not establish an emotion.'}
 def analysis(self,id):
  p=ROOT/'data/analysis'/id/'analysis.json'
  return json.loads(p.read_text()) if p.exists() else None
 def image_path(self,item):
  path=ROOT/item['path']
  if not path.exists() and item.get('remote_image'):
   try:
    data=run(['/usr/bin/curl','--fail','--silent','--show-error','--location','--proto','=https','--max-time','20','--max-filesize','12000000',item['remote_image']],check=True,capture_output=True).stdout
    if len(data)>12_000_000:raise ValueError('Image exceeds the download limit.')
    import tempfile
    with tempfile.NamedTemporaryFile(dir=path.parent,suffix='.part',delete=False) as f:temporary=Path(f.name)
    try:
     with Image.open(BytesIO(data)) as image:
      image.convert('RGB').save(temporary,format='JPEG',quality=95)
     temporary.replace(path)
    finally:
     temporary.unlink(missing_ok=True)
   except (OSError,ValueError,CalledProcessError) as error:
    raise RuntimeError(f'Could not fetch the V&A image. Check your connection and try again: {error}') from error
  return path
 def analyse(self,id):
  if id not in self.by_id or self.by_id[id]['kind'] not in ['image','frame']:raise ValueError('Select an image or sampled frame.')
  cached=self.analysis(id)
  if cached:return cached
  item=self.by_id[id];folder=ROOT/'data/analysis'/id;folder.mkdir(parents=True,exist_ok=True)
  path=self.image_path(item)
  rgb=np.asarray(Image.open(path).convert('RGB'));h,w=rgb.shape[:2]
  gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY);edges=cv2.Canny(cv2.GaussianBlur(gray,(5,5),0),55,135);Image.fromarray(edges).save(folder/'edges.png')
  cs,_=cv2.findContours(edges,cv2.RETR_LIST,cv2.CHAIN_APPROX_NONE);cs=sorted((c for c in cs if cv2.arcLength(c,False)>=35),key=lambda c:cv2.arcLength(c,False),reverse=True)[:240]
  lines=[cv2.approxPolyDP(c,1.8,False).reshape(-1,2).tolist() for c in cs];lines=[p for p in lines if len(p)>=3]
  local_masks=sorted((folder/'masks').glob('*.png')) if (folder/'masks').exists() else []
  if local_masks:raw=[np.asarray(Image.open(p).convert('L'))>0 for p in local_masks];proposed=len(raw);origin='Existing SAM base masks, revalidated and indexed'
  else:
   from ultralytics import SAM
   with self.lock:
    if self.sam is None:self.sam=SAM(str(ROOT/'models/sam_b.pt'))
    result=self.sam(str(ROOT/item['path']),imgsz=1024,device='cpu',verbose=False)[0]
   raw=[] if result.masks is None else [cv2.resize(m.astype('uint8'),(w,h),interpolation=cv2.INTER_NEAREST)>0 for m in (result.masks.data.cpu().numpy()>.5)];proposed=len(raw);origin='SAM base automatic whole-image segmentation'
  masks=[]
  for mask in sorted(raw,key=lambda x:int(x.sum()),reverse=True):
   area=float(mask.mean())
   if not .001<=area<=.95:continue
   if any(np.logical_and(mask,m).sum()/max(np.logical_or(mask,m).sum(),1)>=.92 for m in masks):continue
   masks.append(mask)
   if len(masks)>=60:break
  (folder/'fragments').mkdir(exist_ok=True);overlay=rgb.astype(float).copy();fragments=[]
  for i,mask in enumerate(masks):
   ys,xs=np.where(mask);left,right=int(xs.min()),int(xs.max())+1;top,bottom=int(ys.min()),int(ys.max())+1
   rgba=np.dstack([rgb,mask.astype('uint8')*255]);fp=folder/'fragments'/f'fragment_{i:03d}.png';Image.fromarray(rgba[top:bottom,left:right]).save(fp)
   cv2.imwrite(str(folder/f'mask_{i:03d}.png'),mask.astype('uint8')*255)
   contours,_=cv2.findContours(mask.astype('uint8'),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
   polys=[cv2.approxPolyDP(c,1.4,True).reshape(-1,2).tolist() for c in contours if cv2.contourArea(c)>15]
   boundary=left<=1 or top<=1 or right>=w-1 or bottom>=h-1
   fragments.append({'id':i,'area_fraction':float(mask.mean()),'bbox':[left,top,right,bottom],'path':str(fp.relative_to(ROOT)),'contours':polys,'boundary':boundary,'default_selected':not boundary})
   colour=np.array([(59+i*47)%200+40,(94+i*71)%180+50,(140+i*31)%150+70]);overlay[mask]=overlay[mask]*.52+colour*.48
  Image.fromarray(overlay.clip(0,255).astype('uint8')).save(folder/'overlay.png')
  a={'id':id,'width':w,'height':h,'contours':lines,'fragments':fragments,'mask_count':len(fragments),'proposed_masks':proposed,'edges':str((folder/'edges.png').relative_to(ROOT)),'overlay':str((folder/'overlay.png').relative_to(ROOT)),'method':origin,'checkpoint':'sam_b.pt','full_frame_preserved':True}
  (folder/'analysis.json').write_text(json.dumps(a));self.log('analysis',{'id':id,'masks':len(fragments),'contours':len(lines),'checkpoint':'sam_b.pt'});return a
 def start_analysis(self,id):
  key=hashlib.md5((id+str(time.time())).encode()).hexdigest()[:12];self.jobs[key]={'state':'running','id':id}
  def run():
   try:self.jobs[key]={'state':'done','analysis':self.analyse(id)}
   except Exception as e:self.jobs[key]={'state':'error','error':str(e)}
  threading.Thread(target=run,daemon=True).start();return {'job':key}
 async def _mcp(self,tool,args):
  from mcp import ClientSession,StdioServerParameters
  from mcp.client.stdio import stdio_client
  env=os.environ.copy();env['PYTHONPATH']=os.pathsep.join([str(ROOT/'integrations/blender_mcp')]+([str(ROOT/'.runtime')] if BUNDLED_RUNTIME else []));env['PYTHONUNBUFFERED']='1'
  params=StdioServerParameters(command=sys.executable,args=['-m','blmcp'],env=env,cwd=str(ROOT))
  async with stdio_client(params) as (reader,writer):
   async with ClientSession(reader,writer) as session:
    await session.initialize();reply=await session.call_tool(tool,args)
    if reply.isError:raise RuntimeError(next((c.text for c in reply.content if getattr(c,'type',None)=='text'),'Blender MCP call failed.'))
    obj=reply.structuredContent
    if obj is None:
     txt=next((c.text for c in reply.content if getattr(c,'type',None)=='text'),'{}')
     try:obj=json.loads(txt)
     except ValueError:obj={'message':txt}
    if isinstance(obj,dict) and obj.get('status')=='error':raise RuntimeError(obj.get('message',str(obj)))
    return obj
 def mcp(self,tool,args):
  with self.bridge_lock:
   try:value=asyncio.run(self._mcp(tool,args))
   except BaseException as error:
    while isinstance(error,BaseExceptionGroup) and error.exceptions:error=error.exceptions[0]
    raise RuntimeError(str(error)) from None
   self.log('mcp',{'tool':tool,'status':'ok'});return value
 def blender_status(self):return self.mcp('get_objects_summary',{})
 def send_blender(self,payload):
  id=payload.get('id');item=self.by_id.get(id)
  if item is None:raise ValueError('Unknown asset.')
  settings={'gap':max(.2,min(4,float(payload.get('gap',1.4)))),'stroke':max(.004,min(.06,float(payload.get('stroke',.012)))),'scatter':max(0,min(3,float(payload.get('scatter',1))))}
  if item['kind']=='video':a=None
  elif item['kind']=='text':raise ValueError('Select an image or video. Book text can be used as a search input.')
  else:
   a=self.analysis(id)
   if a is None:raise ValueError('Run SAM analysis before sending this image to Blender.')
  selected_score=payload.get('score')
  if selected_score is None and item['kind'] in ['image','frame']:
   found=next((r for r in self.search(query=str(payload.get('query','')),limit=2000)['items'] if r['id']==id),None)
   selected_score=found.get('score') if found else .2
  request={'item':item,'analysis':a,'settings':settings,'score':float(selected_score if selected_score is not None else .2),'query':str(payload.get('query',''))[:180],'root':str(ROOT),'selected_fragments':payload.get('fragments'),'video_layers':self.video_layers if item['kind']=='video' else None}
  code="import json\nexec(compile(open("+repr(str(ROOT/'blender_scene.py'))+",encoding='utf-8').read(),'blender_scene.py','exec'))\nresult = update_scene(json.loads("+repr(json.dumps(request))+"))"
  result=self.mcp('execute_blender_code',{'code':code});self.log('blender_update',{'id':id,'settings':settings,'query':request['query'],'result':result});return result
 def update_style(self,payload):
  settings={k:float(payload.get(k,d)) for k,d in [('gap',1.4),('stroke',.012),('scatter',1)]}
  if not(.2<=settings['gap']<=4 and .004<=settings['stroke']<=.06 and 0<=settings['scatter']<=3):raise ValueError('Style settings out of range.')
  code="import json\nexec(compile(open("+repr(str(ROOT/'blender_scene.py'))+",encoding='utf-8').read(),'blender_scene.py','exec'))\nresult = update_style(json.loads("+repr(json.dumps(settings))+"))"
  v=self.mcp('execute_blender_code',{'code':code});self.log('live_style',{'settings':settings,'result':v});return v
 def save_blender(self):
  folder=ROOT/'outputs';path=folder/'TRACEABILITY_Memory.blend'
  code="import bpy\nscene=bpy.data.scenes.get('TRACEABILITY | Live Interface')\nif scene is None: raise RuntimeError('Send an asset first.')\nbpy.context.window.scene=scene\nscene.render.filepath='//TRACEABILITY_Memory_Render.png'\nbpy.ops.file.pack_all()\nbpy.ops.wm.save_as_mainfile(filepath="+repr(str(path))+ ")\nresult={'saved':bpy.data.filepath,'objects':len(scene.objects),'packed_images':sum(bool(i.packed_file) for i in bpy.data.images)}"
  return self.mcp('execute_blender_code',{'code':code})

 def motion(self,payload):
  """Estimate observable movement, then use an explicit artistic mood mapping for retrieval.
  Frames are decoded in RAM only; neither images nor identifiable body measurements are logged.
  """
  import base64,math,torch
  if payload.get('token'):return self.motion_again(payload)
  encoded=payload.get('frames',[])
  if not 3<=len(encoded)<=24:raise ValueError('Capture a short movement sequence first (3–24 frames).')
  frames=[]
  for value in encoded:
   raw=base64.b64decode(value.split(',')[-1],validate=True)
   if len(raw)>500_000:raise ValueError('A movement frame is too large.')
   frame=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR)
   if frame is None or max(frame.shape[:2])>1280:raise ValueError('Please use a clear, reduced-size movement capture.')
   frames.append(frame)
  times=np.asarray(payload.get('times',np.linspace(0,6,len(frames)).tolist()),float)
  if len(times)!=len(frames) or not np.isfinite(times).all() or np.any(np.diff(times)<=0):raise ValueError('Movement timestamps must increase.')
  from ultralytics import YOLO
  with self.lock:
   if self.pose_model is None:self.pose_model=YOLO(str(ROOT/'models/yolo26n-pose.pt'))
   detections=self.pose_model(frames,imgsz=640,device='cpu',conf=.35,verbose=False)
  observed=[];spreads=[];raises=[];closeness=[];asymmetry=[];crops=[];track=[]
  for index,(frame,result) in enumerate(zip(frames,detections)):
   if result.keypoints is None or len(result.keypoints.xy)==0:continue
   coords=result.keypoints.xy.cpu().numpy();conf=result.keypoints.conf.cpu().numpy();boxes=result.boxes.xyxy.cpu().numpy()
   best=max(range(len(coords)),key=lambda i:float(np.mean(conf[i]))*max(float((boxes[i][2]-boxes[i][0])*(boxes[i][3]-boxes[i][1])),1))
   xy=coords[best];cf=conf[best];h,w=frame.shape[:2]
   if min(cf[5],cf[6])<.35 or max(cf[9],cf[10])<.35:continue
   shoulder=(xy[5]+xy[6])/2;sw=max(float(np.linalg.norm(xy[5]-xy[6])),w*.08)
   wrists=[j for j in [9,10] if cf[j]>=.35]
   raises.append(float(np.mean([(shoulder[1]-xy[j][1])/sw for j in wrists])))
   closeness.append(float(np.mean([np.linalg.norm(xy[j]-shoulder)/sw for j in wrists])))
   if len(wrists)==2:
    spreads.append(float(np.linalg.norm(xy[9]-xy[10])/sw));asymmetry.append(float(abs(xy[9][1]-xy[10][1])/sw))
   p={'frame':index,'time':float(times[index]),'points':[[float(x/w),float(y/h),float(c)] for (x,y),c in zip(xy,cf)]}
   observed.append(p);track.append((float(times[index]),{j:(xy[j]-shoulder)/sw for j in wrists}))
   l,t,r,b=boxes[best];pad=.12*max(r-l,b-t);l=max(0,int(l-pad));r=min(w,int(r+pad));t=max(0,int(t-pad));b=min(h,int(b+pad))
   crops.append(Image.fromarray(cv2.cvtColor(frame[t:b,l:r],cv2.COLOR_BGR2RGB)))
  if len(observed)<3:raise ValueError('I could not see enough clear human movement. Show your shoulders and hands, step back a little, and move for six seconds. Use one person at a time.')
  speeds=[]
  for (t0,p0),(t1,p1) in zip(track,track[1:]):
   dt=t1-t0
   for j in p0.keys()&p1.keys():speeds.append(float(np.linalg.norm(p1[j]-p0[j])/max(dt,.05)))
  openness=float(np.median(spreads)) if spreads else 1.5;rise=float(np.median(raises));near=float(np.median(closeness));uneven=float(np.median(asymmetry)) if asymmetry else 1;energy=float(np.median(speeds)) if speeds else 0
  if openness>2.3 and rise>-.5:
   mood='Release';description='an expressive human figure with open outstretched arms, openness, joy and release';gesture='Open / expanding'
  elif near<1.25 and openness<1.5:
   mood='Tenderness';description='a person holding their arms close to the chest, tenderness, longing, protection and intimacy';gesture='Close / protective'
  elif uneven>1.0:
   mood='Longing';description='a person reaching out with one arm, yearning, distance, longing and connection';gesture='Reaching / asymmetrical'
  elif energy>1.3:
   mood='Tension';description='an energetic human figure in a twisting tense gesture, tension, urgency and restless movement';gesture='Quick / restless'
  else:
   mood='Stillness';description='a quiet introspective human body, stillness, solitude, contemplation and gentle movement';gesture='Quiet / contained'
  words=str(payload.get('query','')).strip() if payload.get('use_words') else ''
  mapped=next((v for k,v in ALIASES.items() if k.casefold()==words.casefold()),words)
  query=description+('. '+mapped if mapped else '')
  matches=self.search(query,source=payload.get('source','all'),kind='image',label=payload.get('label','all'),threshold=0,limit=2000,visual_only=True)
  # Appearance and body shape contribute alongside the described gesture; surrounding scene is cropped away.
  selected=[crops[i] for i in np.linspace(0,len(crops)-1,min(3,len(crops))).astype(int)]
  with self.lock:
   self.load_clip();inputs=self.processor(images=selected,return_tensors='pt').to(self.device)
   with torch.inference_mode():
    out=self.model.get_image_features(**inputs);v=out if torch.is_tensor(out) else out.pooler_output;v=v/v.norm(dim=-1,keepdim=True);v=v.mean(dim=0);v=v/v.norm();visual_scores=self.emb@v.cpu().numpy()
  for item in matches['items']:item['score']=.8*float(item['score'])+.2*float(visual_scores[self.positions[item['id']]])
  threshold=float(payload.get('threshold',0));matches['items']=[x for x in matches['items'] if x['score']>=threshold];matches['items'].sort(key=lambda x:x['score'],reverse=True);matches['total']=len(matches['items']);matches['items']=matches['items'][:int(payload.get('limit',45))]
  matches.update(query=words,visual_query=query,input_mode='movement',movement={'mood':mood,'gesture':gesture,'energy':'held' if energy<.15 else ('flowing' if energy<1.3 else 'quick'),'observations':len(observed),'openness':round(openness,2),'wrist_speed':round(energy,2),'poses':observed,'duration':float(times[-1]-times[0]),'interpretation':'An artistic association from observed gesture, not a claim about your emotional state.'})
  import secrets
  token=secrets.token_urlsafe(16);matches['movement_token']=token
  self.motion_cache={'token':token,'description':description,'movement':matches['movement'],'visual_scores':visual_scores}
  self.log('movement_search',{'gesture':gesture,'mood':mood,'observations':len(observed),'matches':matches['total']})
  return matches

 def motion_again(self,payload):
  cached=self.motion_cache
  if not cached or cached['token']!=payload.get('token'):raise ValueError('Please make a new movement capture.')
  words=str(payload.get('query','')).strip() if payload.get('use_words') else ''
  mapped=next((v for k,v in ALIASES.items() if k.casefold()==words.casefold()),words)
  query=cached['description']+('. '+mapped if mapped else '')
  matches=self.search(query,source=payload.get('source','all'),kind='image',label=payload.get('label','all'),threshold=0,limit=2000,visual_only=True)
  for item in matches['items']:
   pos=self.positions[item['id']]
   if pos<len(cached['visual_scores']):item['score']=.8*float(item['score'])+.2*float(cached['visual_scores'][pos])
  threshold=float(payload.get('threshold',0));matches['items']=[x for x in matches['items'] if x['score']>=threshold];matches['items'].sort(key=lambda x:x['score'],reverse=True);matches['total']=len(matches['items']);matches['items']=matches['items'][:int(payload.get('limit',45))]
  matches.update(query=words,visual_query=query,input_mode='movement',movement=cached['movement'],movement_token=cached['token'])
  return matches
