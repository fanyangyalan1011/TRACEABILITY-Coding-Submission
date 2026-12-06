from pathlib import Path
import urllib.request,urllib.parse,json
ROOT=Path(__file__).resolve().parents[1]
base='http://127.0.0.1:8900';checks=[]
def search(q,source='all',kind='image'):
 url=base+'/api/search?'+urllib.parse.urlencode({'query':q,'source':source,'kind':kind,'label':'all','threshold':0,'limit':8})
 with urllib.request.urlopen(url,timeout=90) as f:return json.load(f)
for q in ['I miss you','I see you','hello','touch','arm','手臂']:
 d=search(q,'所有来源');assert d['total']>0,(q,d);checks.append({'query':q,'source':'所有来源','matches':d['total'],'first_id':d['items'][0]['id']});print('PASS',q,d['total'],flush=True)
a=search('touch','all');b=search('touch','所有来源');assert [x['id'] for x in a['items']]==[x['id'] for x in b['items']]
a=search('I miss you','泰特');assert a['total']>0 and all(x['source']=='Tate' for x in a['items']);checks.append({'check':'Translated Tate filter','passed':True,'matches':a['total']})
(ROOT.parent/'evidence/search_translation_fix.json').write_text(json.dumps({'root_cause':'Browser translation changed option text, which was implicitly used as the option value.','fix':'Explicit stable option values plus validation and compatibility aliases.','checks':checks},ensure_ascii=False,indent=2))
print('SEARCH_TRANSLATION_FIX_PASSED',flush=True)
