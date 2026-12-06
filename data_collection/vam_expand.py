import subprocess, collections, concurrent.futures, csv, json, pathlib, random, re, time, urllib.parse, urllib.request

root=pathlib.Path('work/vam-cache')
root.mkdir(parents=True, exist_ok=True)
pathlib.Path('outputs').mkdir(exist_ok=True)
regions={
 'Europe': 'England|Scotland|France|Italy|Germany|Netherlands|Spain|Portugal|Greece|Poland|Sweden|Ukraine|Ireland|Austria|Switzerland|Denmark',
 'East Asia': 'China|Japan|Korea|Taiwan|Mongolia',
 'South Asia': 'India|Pakistan|Bangladesh|Sri Lanka|Nepal|Bhutan',
 'Southeast Asia': 'Indonesia|Thailand|Vietnam|Myanmar|Malaysia|Philippines|Cambodia|Singapore|Laos',
 'West and Central Asia': 'Iran|Turkey|Syria|Iraq|Afghanistan|Uzbekistan|Israel|Palestine|Jordan|Lebanon|Saudi Arabia|Armenia',
 'North Africa': 'Egypt|Morocco|Tunisia|Algeria|Libya',
 'Sub-Saharan Africa': 'Nigeria|Ghana|Ethiopia|Kenya|South Africa|Zimbabwe|Sudan|Uganda|Mali|Senegal|Congo',
 'North America': 'United States|Canada|Mexico',
 'Latin America and the Caribbean': 'Brazil|Peru|Argentina|Chile|Colombia|Guatemala|Jamaica|Cuba|Ecuador|Bolivia|Haiti',
 'Oceania': 'Australia|New Zealand|Fiji|Papua New Guinea|Samoa|Tonga|Solomon Islands',
}
periods=[(-10000,-1000),(-999,-1),(0,499),(500,999),(1000,1499),(1500,1699),(1700,1799),(1800,1899),(1900,1949),(1950,1999),(2000,2014),(2015,2026)]

def fetch(args):
    key, params=args
    file=root/(key+'.json')
    if file.exists(): return key,json.loads(file.read_text())
    url='https://api.vam.ac.uk/v2/objects/search?'+urllib.parse.urlencode(dict(images_exist=1,**params))
    for n in range(3):
        try:
            data=json.loads(subprocess.check_output(["curl","-fsSL","--max-time","12",url]))["records"]
            file.write_text(json.dumps(data,ensure_ascii=False))
            return key,data
        except Exception as error:
            time.sleep(n+1)
    print('failed:',key,flush=True)
    return key,[]

def run(jobs):
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        return dict(pool.map(fetch,jobs))

def split(rows):
    for row in rows:
        place=row.get('_primaryPlace') or ''
        for region, names in regions.items():
            if any(re.search(r'(?<!\w)'+re.escape(name)+r'(?!\w)',place,re.I) for name in names.split('|')):
                yield region,row
                break
        else:
            aliases={'Great Britain':'Europe','United Kingdom':'Europe','London':'Europe','Paris':'Europe','Rome (city)':'Europe','Burma':'Southeast Asia','Persia':'West and Central Asia','Hawaii':'Oceania','New York':'North America','New York City':'North America','Kyoto':'East Asia','Tokyo':'East Asia','Beijing':'East Asia','Delhi':'South Asia'}
            if place in aliases: yield aliases[place],row

def date_span(label):
    label=label.lower().replace('b.c.','bc')
    if "bc" in label and re.search(r'\b(?:ad|ce)\b|ad\d|\d ad',label):
        return None
    if re.search(r'\d{1,2}[/-](?:\d{1,2}|[a-z]{3})[/-]\d{2,4}',label):
        found=re.search(r'(?:[/-])(\d{4})$',label)
        return (int(found[1]),int(found[1])) if found else None
    years=[int(v) for v in re.findall(r'(?<!\d)\d{1,5}(?!\d)',label)]
    if not years:return None
    if 'century' in label:
        if len(years)>2: return None
        start=min(years); end=max(years)
        return (-100*end,-100*(start-1)-1) if 'bc' in label else ((start-1)*100+1,end*100)
    if len(years)>2:return None
    if 'bc' in label:return -max(years),-min(years)
    if max(years)<100:return None
    if len(years)==2 and years[1]<100: years[1]=(years[0]//100)*100+years[1]
    return min(years),max(years)

jobs=[]
for i,(a,b) in enumerate(periods):
    for page in range(1,11):
        jobs.append((f'time-{i}-{page}',dict(year_made_from=a,year_made_to=b,page_size=100,page=page)))
for i,names in enumerate(regions.values()):
    for j,name in enumerate(names.split('|')):
        for page in range(1,5):
            key=f'place-{i}-{j}' if page==1 else f'place-{i}-{j}-p{page}'
            jobs.append((key,dict(q=name,page_size=100,page=page)))
jobs += [('endpoint-old',dict(page_size=45,order_by='date',order_sort='asc')),('endpoint-new',dict(page_size=45,order_by='date',order_sort='desc'))]
data=run(jobs)
rows={}
for records in data.values():
    for region,r in split(records):
        span=date_span(r.get('_primaryDate') or '')
        if not r['accessionNumber'].startswith('REPRO.') and r.get('_primaryImageId') and span and -10000<=span[0]<=span[1]<=2026:
            rows[r['systemNumber']]=(region,span,r)
print('candidates',len(rows),collections.Counter(v[0] for v in rows.values()),flush=True)
bins=collections.defaultdict(list)
for region,(a,b),r in rows.values():
    mid=(a+b)//2
    slot=next((i for i, (l,h) in enumerate(periods) if l<=mid<=h),None)
    if slot is not None: bins[region,slot].append((a,b,r))
weights=dict(zip(regions,[950,850,690,390,700,420,370,300,200,130]))
rng=random.Random(7613)
for pool in bins.values():
    rng.shuffle(pool)
    pool.sort(key=lambda row: not bool(row[2].get('_primaryTitle')))
with open('outputs/vam-world-collection.csv',encoding='utf-8-sig') as f:
    original=list(csv.DictReader(f))
legacy_regions = {'\u6b27\u6d32': 'Europe', '\u4e1c\u4e9a': 'East Asia', '\u5357\u4e9a': 'South Asia', '\u4e1c\u5357\u4e9a': 'Southeast Asia', '\u897f\u4e9a\u4e0e\u4e2d\u4e9a': 'West and Central Asia', '\u5317\u975e': 'North Africa', '\u6492\u54c8\u62c9\u4ee5\u5357\u975e\u6d32': 'Sub-Saharan Africa', '\u5317\u7f8e': 'North America', '\u4e2d\u5357\u7f8e\u4e0e\u52a0\u52d2\u6bd4': 'Latin America and the Caribbean', '\u5927\u6d0b\u6d32': 'Oceania'}
for row in original:
    row['region'] = legacy_regions.get(row['region'], row['region'])
    row['year_start']=int(row['year_start'])
    row['year_end']=int(row['year_end'])
selected={r['id']:r for r in original}
image_ids={r['image_id'] for r in original}
types=collections.Counter(r['object_type'].casefold() for r in original)
counts=collections.Counter(r['region'] for r in original)
def take(region,slot):
    pool=bins[region,slot]
    while pool:
        a,b,r=pool.pop(0)
        ident=r['systemNumber']; image=r['_primaryImageId']
        kind=r['objectType'].casefold()
        if ident in selected or image in image_ids or types[kind]>=750:continue
        types[kind]+=1
        selected[ident]=dict(id=ident,accession=r['accessionNumber'],title=r['_primaryTitle'] or r['objectType'],object_type=r['objectType'],maker=(r.get('_primaryMaker') or {}).get('name',''),region=region,place=r['_primaryPlace'],date_label=r['_primaryDate'],year_start=a,year_end=b,image_id=image,thumbnail=(r.get('_images') or {}).get('_primary_thumbnail', ''),record_api='https://api.vam.ac.uk/v2/object/'+ident)
        image_ids.add(image)
        counts[region]+=1
        return True
    return False

for region,target in weights.items():
    target *= 2
    while counts[region]<target:
        prev=counts[region]
        for slot in range(len(periods)):
            if counts[region]<target:take(region,slot)
        if prev==counts[region]:break
while len(selected)<10000:
    prev=len(selected)
    for region in sorted(regions,key=lambda r:counts[r]/weights[r]):
        for slot in range(len(periods)):
            if len(selected)<10000: take(region,slot)
    if prev==len(selected):break
result=sorted(selected.values(),key=lambda r:(r['year_start'],r['year_end'],r['id']))
if len(result)!=10000: raise RuntimeError(f"Only {len(result)} records available")
if result:
    path=pathlib.Path('outputs/vam-world-collection-10000.csv')
    with path.open('w',encoding='utf-8-sig',newline='') as file:
        w=csv.DictWriter(file,fieldnames=list(result[0]))
        w.writeheader()
        w.writerows(result)
print('selected',len(result),dict(counts),flush=True)
if result: print('endpoints',result[0],max(result,key=lambda r:r['year_end']),flush=True)
