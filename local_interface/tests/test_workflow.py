"""Run against the local interface and Blender's active MCP bridge."""
from pathlib import Path
import json,sys,urllib.request,urllib.parse,urllib.error,base64
import numpy as np
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT))
BASE='http://127.0.0.1:8900';checks=[]
def get(path,**query):
 with urllib.request.urlopen(BASE+path+('?' + urllib.parse.urlencode(query) if query else ''),timeout=120) as f:return json.load(f)
csrf=get('/api/inventory')['csrf']
def post(path,body):
 req=urllib.request.Request(BASE+path,data=json.dumps(body).encode(),headers={'Content-Type':'application/json','X-Memory-Token':csrf})
 with urllib.request.urlopen(req,timeout=180) as f:return json.load(f)
def check(name,ok):
 assert ok,name
 checks.append({'check':name,'passed':True});print('PASS',name,flush=True)
items=json.loads((ROOT/'data/manifest.json').read_text());ids=json.loads((ROOT/'data/embedding_ids.json').read_text());emb=np.load(ROOT/'data/image_embeddings.npy')
check('936 image embeddings align with the catalogue',emb.shape==(936,768) and ids==[x['id'] for x in items])
check('Embeddings are finite and unit normalized',np.isfinite(emb).all() and np.allclose(np.linalg.norm(emb,axis=1),1,atol=1e-5))
check('Only readable museum images appear in retrieval',len(items)==936 and all(x['kind']=='image' and (ROOT/x['path']).is_file() for x in items))
check('All three selected museum collections are included',{x['source'] for x in items}=={'Tate','V&A','Met'})
a=get('/api/search',query='I miss you',kind='image',limit=20);b=get('/api/search',query='我想你',kind='image',limit=20)
check('English and original Chinese alias agree',[x['id'] for x in a['items']]==[x['id'] for x in b['items']])
check('Image affinities rank in decreasing order',all(a['items'][i]['score']>=a['items'][i+1]['score'] for i in range(len(a['items'])-1)))
for q in ['I see you','arm','手臂','a hand reaching across an empty room']:
 check('Arbitrary query supported: '+q,get('/api/search',query=q,source='所有来源',kind='image',limit=4)['total']==936)
a=get('/api/search',query='interior',source='Met',kind='image',label='interior',limit=100)
check('Source and ML filters operate together',bool(a['items']) and all(x['source']=='Met' and x['ml_label']=='interior' for x in a['items']))
a=get('/api/search',query='touch',source='泰特',kind='image',limit=10)
check('Translated source filter retains stable semantics',bool(a['items']) and all(x['source']=='Tate' for x in a['items']))
a=get('/api/search',query='I miss you',kind='image',threshold=.2,limit=100)
check('Similarity threshold removes less similar images',0<a['total']<936 and all(x['score']>=.2 for x in a['items']))
with urllib.request.urlopen(BASE+'/reference',timeout=20) as f:check('Reference PDF accessible separately',f.read(4)==b'%PDF')
check('Reference and historical footage are not gallery records',not any(x['kind'] in ['video','text','frame'] for x in items))
# Exercise real validation through HTTP without writing any capture.
for name,payload in [('insufficient frames',{'frames':[]}),('expired derived-feature token',{'token':'invalid'})]:
 try:post('/api/movement',payload);ok=False
 except urllib.error.HTTPError as e:ok='error' in json.loads(e.read())
 check('Movement rejects '+name,ok)
evidence=json.loads((ROOT.parent/'evidence/movement_camera_check.json').read_text())
check('Actual Chrome six-second camera test detected 20 poses',evidence['valid_pose_observations']==20 and evidence['capture_seconds']==6 and evidence['rerank_button_verified'])
check('Actual capture closed camera and saved no raw frames',evidence['camera_closed_after_capture'] and not evidence['raw_frames_saved'] and not evidence['audio_requested'])
a=get('/api/analysis',id='va_O250890')
from PIL import Image
check('Full-frame edges preserve source dimensions',Image.open(ROOT/a['edges']).size==(a['width'],a['height']))
check('SAM fragments retain RGBA transparency',bool(a['fragments']) and all(Image.open(ROOT/x['path']).mode=='RGBA' for x in a['fragments']))
check('SAM also analysed a second museum image',get('/api/analysis',id='tate_T15954')['mask_count']>0)
post('/api/blender',{'id':'va_O250890','query':'Stillness / Quiet, contained','gap':1.4,'stroke':.012,'scatter':1})
post('/api/blender/style',{'gap':2.3,'stroke':.02,'scatter':1.2})
from engine import Engine
e=Engine();actual=e.mcp('execute_blender_code',{'code':"import bpy\ns=bpy.data.scenes['TRACEABILITY | Live Interface']\no=next(o for o in s.objects if o.get('im_stroke') and o.get('im_band')==1)\nresult={'gap':s['gap'],'point_y':o.data.splines[0].points[0].co.y,'bevel':o.data.bevel_depth,'objects':len(s.objects)}"});actual=actual.get('result',actual)
check('MCP updates actual Blender geometry',abs(actual['point_y']-2.3)<1e-5 and abs(actual['bevel']-.02)<1e-6)
post('/api/blender/style',{'gap':1.4,'stroke':.012,'scatter':1});post('/api/blender/save',{})
check('Interactive .blend saved',(ROOT/'outputs/TRACEABILITY_Memory.blend').stat().st_size>10000)
model=json.loads((ROOT/'models/model_manifest.json').read_text())
check('All three checkpoint files are bundled',len(model['files'])==3 and all((ROOT/x['file']).stat().st_size==x['bytes'] for x in model['files']))
report={'date':'2026-11-03','checks':checks,'actual_blender_geometry':actual,'passed':len(checks),'failed':0}
(ROOT.parent/'evidence/workflow_verification.json').write_text(json.dumps(report,indent=2));print('ALL',len(checks),'CHECKS PASSED',flush=True)
