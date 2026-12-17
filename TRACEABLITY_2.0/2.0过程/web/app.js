import {artworkFragment, compose, extract, printCandidates, raster, structureGuide} from './contours.js';
import {mountDive} from './dive.js';
import {drawBodyGuide, fullBodyInFrame, makePoseLandmarker} from './camera.js';

const $=id=>document.getElementById(id);let csrf='',selected=null,analysis=null,results=[],limit=24,sent=false,styleTimer,bridgeBusy=false,study,searchSeq=0,inputMode=null,movementToken=null,lastReading=null,stream=null,capturing=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const file=p=>p.startsWith('https://framemark.vam.ac.uk/collections/')?esc(p):'/file/'+p.split('/').map(encodeURIComponent).join('/');
function status(id,text,error=false){$(id).textContent=text;$(id).className='status '+(error?'error':'ok')}
function toast(text){$('toast').textContent=text;$('toast').hidden=false;setTimeout(()=>$('toast').hidden=true,7000)}
async function api(path,body){const r=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json','X-Memory-Token':csrf},body:JSON.stringify(body)}:{});const d=await r.json();if(!r.ok||d?.error)throw Error(d.error||'Request failed');return d}
const settings=()=>({gap:+$('gap').value,stroke:+$('stroke').value,scatter:+$('scatter').value});
const motionSettings=()=>({query:$('query').value,use_words:$('usewords').checked,source:$('source').value,label:$('label').value,threshold:+$('threshold').value,limit});
function showResults(d){$('expressionWorkspace').hidden=false;$('expressionFilters').hidden=false;results=d.items;renderPrintReading(d);$('resultcount').textContent=`${d.total} matches · ${results.length} shown`;$('querynote').textContent=d.input_mode==='movement'?`A ${d.movement.gesture.toLowerCase()} gesture suggests ${d.movement.mood.toLowerCase()}. These are artistic echoes, not detected feelings.`:(d.visual_query?`A visual reading of “${d.query}”. ${d.search_cues?.length ? `Search cues · ${d.search_cues.join(" / ")}` : "Results include catalogue matches and visual affinities."}`:'Browse selected museum images.');$('results').innerHTML=results.map((x,i)=>`<button class="card ${selected?.id===x.id?'selected':''}" data-result="${i}" aria-label="Inspect ${esc(x.title)}"><div class="imagewrap"><img src="${file(x.thumbnail||x.path)}" alt="${esc(x.title)}" loading="lazy"></div><div class="cardbody"><div class="tags"><span>${esc(x.source)}</span><span>${x.score!=null?x.score.toFixed(3):''}</span></div><h3>${esc(x.title)}</h3><p>${esc(x.creator)} ${esc(x.date)}</p></div></button>`).join('')||'<div class="empty">No echoes with these filters. Try a wider collection or lower the minimum closeness.</div>';$('more').hidden=d.total<=results.length;document.querySelectorAll('[data-result]').forEach(b=>b.onclick=()=>select(results[+b.dataset.result],true))}
async function search(reset=true){if(inputMode==='movement'&&movementToken)return searchMovement(reset);if(reset){limit=24;clearPrintInput()}const ticket=++searchSeq;$('search').disabled=true;$('resultcount').textContent='Listening to the words…';try{const q=new URLSearchParams({query:$('query').value,source:$('source').value,kind:'image',diverse:'1',label:$('label').value,threshold:$('threshold').value,limit,interpret:$('localInterpretation').checked?'local':''});const d=await api('/api/search?'+q);if(ticket!==searchSeq)return;showResults(d)}catch(e){toast(e.message);$('resultcount').textContent='Try another expression.'}finally{if(ticket===searchSeq)$('search').disabled=false}}
async function select(item,focus=false){if(focus) printLeadId=item.id;selected=item;analysis=null;sent=false;$('save').disabled=true;$('analysis').hidden=false;$('send').disabled=true;$('analysisviews').innerHTML='';$('fragments').innerHTML='';$('analysisstatus').textContent='';$('analyze').disabled=false;$('selection').innerHTML=`<img class="selectedimg" src="${file(item.remote_image||item.path)}" alt="${esc(item.title)}"><h3>${esc(item.title)}</h3><p class="tiny">${esc(item.creator)} ${esc(item.date)}<br>${esc(item.source)} · ${esc(item.id)}</p>`;document.querySelectorAll('[data-result]').forEach(b=>b.classList.toggle('selected',results[+b.dataset.result].id===item.id));try{let a=await api('/api/analysis?id='+encodeURIComponent(item.id));if(a)renderAnalysis(a);else status('analysisstatus','Find its fragments, then choose which traces to keep.')}catch(e){status('analysisstatus',e.message,true)}if(focus&&window.innerWidth<760)$('fragmentTools').scrollIntoView({behavior:'smooth',block:'start'})}
function renderAnalysis(a){analysis=a;status('analysisstatus',`${a.mask_count} regions · ${a.width} × ${a.height}px. The full frame is preserved.`);$('analysisviews').innerHTML=`<div class="twoviews"><figure style="margin:0"><img src="${file(a.edges)}" alt="Full-frame edges"><figcaption class="tiny">Contour</figcaption></figure><figure style="margin:0"><img src="${file(a.overlay)}" alt="SAM regions"><figcaption class="tiny">Regions</figcaption></figure></div>`;$('fragments').innerHTML=a.fragments.map(f=>`<label class="frag"><input type="checkbox" value="${f.id}" ${f.default_selected?'checked':''} aria-label="Include fragment ${f.id}"><img src="${file(f.path)}" alt="Fragment ${f.id}"><small>TRACE ${String(f.id+1).padStart(2,'0')}</small></label>`).join('');$('send').disabled=false}
function mode(m, revealPanel = true) {
  const words = m === 'words';
  if (words) stopCamera();
  const panel = $(words ? 'wordpanel' : 'movepanel');
  if (inputMode !== m) {
    ++searchSeq;
    clearPrintInput();
    inputMode = m;
    $('wordpanel').hidden = !words;
    $('movepanel').hidden = words;
    $('wordmode').setAttribute('aria-expanded', words);
    $('movemode').setAttribute('aria-expanded', !words);
    $('counts').hidden = false;
    $('workflowHeader').hidden = false;
    $('workflow').hidden = false;
    if (words && csrf) search();
    if (!words && movementToken) searchMovement();
  }
  const hasInput = words || Boolean(movementToken);
  $('expressionFilters').hidden = !hasInput;
  $('expressionWorkspace').hidden = !hasInput;
  if (revealPanel) {
    panel.focus({preventScroll:true});
    panel.scrollIntoView({block:'start'});
  }
}
$('wordmode').onclick=()=>mode('words');
$('movemode').onclick=()=>mode('movement');
function revealLinkedWorkspace() {
  const target = location.hash.slice(1);
  if (isMemoryRoute() || !['archive', 'print'].includes(target)) return;
  if ($('expressionWorkspace').hidden) mode('words', false);
  $(target).scrollIntoView({block:'start', behavior:'instant'});
}
window.addEventListener('hashchange', revealLinkedWorkspace);
$('searchform').onsubmit=e=>{e.preventDefault();search()};document.querySelectorAll('[data-query]').forEach(b=>b.onclick=()=>{$('query').value=b.dataset.query;inputMode='words';search()});['source','label'].forEach(id=>$(id).onchange=()=>search());$('threshold').oninput=()=>{$('thresholdValue').textContent=(+$('threshold').value).toFixed(2)};$('threshold').onchange=()=>search();$('more').onclick=()=>{limit+=24;search(false)};$('study').onclick=()=>select(study,true);
$('analyze').onclick=async()=>{if(!selected)return;let id=selected.id;$('analyze').disabled=true;status('analysisstatus','Finding the image’s regions…');try{let d=await api('/api/analyze',{id});const poll=async()=>{let j=await api('/api/job?id='+d.job);if(j.state==='running')return setTimeout(()=>poll().catch(fail),700);if(j.state==='error')throw Error(j.error);if(selected?.id===id)renderAnalysis(j.analysis);$('analyze').disabled=false};const fail=e=>{status('analysisstatus',e.message,true);$('analyze').disabled=false};await poll()}catch(e){status('analysisstatus',e.message,true);$('analyze').disabled=false}};
$('connect').onclick=async()=>{$('connect').disabled=true;try{await api('/api/blender/status');status('bridgestatus','Blender is listening. Choose a fragment and give it space.');$('connect').textContent='Blender connected ✓'}catch(e){status('bridgestatus','Open Blender → Preferences → MCP → Start MCP Server. '+e.message,true);$('connect').textContent='Connect Blender ↗'}finally{$('connect').disabled=false}};
$('send').onclick=async()=>{if(!selected)return;$('send').disabled=true;status('bridgestatus','Carrying these traces into Blender…');try{await api('/api/blender',{id:selected.id,query:inputMode==='movement'&&lastReading?lastReading.mood+' / '+lastReading.gesture:$('query').value,score:selected.score,...settings(),fragments:analysis?[...$('fragments').querySelectorAll('input:checked')].map(e=>+e.value):null});sent=true;$('save').disabled=false;status('bridgestatus','The spatial memory is open. Let distance, weight and drift change it.');$('connect').textContent='Blender connected ✓'}catch(e){status('bridgestatus',e.message,true)}finally{$('send').disabled=false}};
for(let id of ['gap','stroke','scatter'])$(id).oninput=()=>{$(id+'Value').textContent=(+$(id).value).toFixed(id==='stroke'?3:2);clearTimeout(styleTimer);if(sent&&$('live').checked)styleTimer=setTimeout(syncStyle,700)};
async function syncStyle(){if(bridgeBusy){styleTimer=setTimeout(syncStyle,500);return}bridgeBusy=true;try{await api('/api/blender/style',settings());status('bridgestatus',`Spatial memory changed · distance ${$('gap').value}, trace weight ${$('stroke').value}.`)}catch(e){status('bridgestatus',e.message,true)}finally{bridgeBusy=false}}
$('save').onclick=async()=>{$('save').disabled=true;try{await api('/api/blender/save',{});status('bridgestatus','Kept: TRACEABILITY_Memory.blend, with its textures inside.')}catch(e){status('bridgestatus',e.message,true)}finally{$('save').disabled=false}};
// Movement captures are transient. Only derived affinities and skeleton traces remain in memory.
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let captureCanvas=document.createElement('canvas');
let bodyCameraRequest = 0;
let bodyModel = null;
let bodyModelLoading = null;
let bodyPoints = null;
let bodyPreviewFrame = -1;
let bodyPreviewTime = 0;
let bodyReference = 'open';
const bodyCanvas = $('body-guide');
const bodyContext = bodyCanvas.getContext('2d');

for (const button of document.querySelectorAll('[data-body-reference]')) {
  button.onclick = () => {
    bodyReference = button.dataset.bodyReference;
    for (const choice of document.querySelectorAll('[data-body-reference]')) {
      choice.setAttribute('aria-pressed', String(choice === button));
    }
  };
}

async function startBodyPreview() {
  if (bodyModel || bodyModelLoading) return;
  bodyModelLoading = makePoseLandmarker();
  try { bodyModel = await bodyModelLoading; }
  catch {
    if (stream) {
      $('body-coverage').hidden = false;
      $('body-coverage').textContent = 'Live guide unavailable. Keep your whole body in view before capturing.';
    }
  } finally { bodyModelLoading = null; }
}

function drawBodyPreview(now) {
  requestAnimationFrame(drawBodyPreview);
  if ($('movepanel').hidden || document.hidden || now - bodyPreviewTime < 100) return;
  bodyPreviewTime = now;
  const video = $('camera');
  const coverage = $('body-coverage');
  if (stream && bodyModel && video.readyState >= 2 && bodyPreviewFrame !== video.currentTime) {
    bodyPreviewFrame = video.currentTime;
    try { bodyPoints = bodyModel.detectForVideo(video, now).landmarks[0] || null; }
    catch { bodyPoints = null; }
    const hint = fullBodyInFrame(bodyPoints) ? 'Full body in view. Follow the reference, then move.'
      : bodyPoints ? 'Step back until your head, hands and feet are visible.'
      : 'Stand in view so the guide can follow your body.';
    coverage.hidden = false;
    if (coverage.textContent !== hint) coverage.textContent = hint;
  }
  const {clientWidth:width, clientHeight:height} = bodyCanvas;
  if (!width || !height) return;
  const ratio = Math.min(devicePixelRatio, 2);
  const w = Math.round(width * ratio), h = Math.round(height * ratio);
  if (bodyCanvas.width !== w || bodyCanvas.height !== h) {
    bodyCanvas.width = w;
    bodyCanvas.height = h;
  }
  bodyContext.setTransform(ratio, 0, 0, ratio, 0, 0);
  bodyContext.clearRect(0, 0, width, height);
  const aspect = stream && video.videoWidth ? video.videoWidth / video.videoHeight : width / height;
  const viewWidth = Math.min(width, height * aspect), viewHeight = Math.min(height, width / aspect);
  drawBodyGuide(bodyContext, width, height, stream ? bodyPoints : null, {
    x:(width - viewWidth) / 2, y:(height - viewHeight) / 2, width:viewWidth, height:viewHeight,
  }, bodyReference);
}

function stopCamera(){++bodyCameraRequest;if(stream)stream.getTracks().forEach(t=>t.stop());bodyPreviewFrame=-1;bodyPoints=null;$('body-coverage').hidden=true;stream=null;$('camera').srcObject=null;$('camera').hidden=true;$('cameraStop').hidden=true;$('capture').disabled=true;$('cameraStart').disabled=false;}
$('cameraStop').onclick=stopCamera;
$('cameraStart').onclick=async()=>{try{stopCamera();const request=bodyCameraRequest;$('cameraStart').disabled=true;status('motionstatus','Waiting for camera permission. Allow the browser prompt; Chrome is recommended.');const capture=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480},facingMode:'user'},audio:false});if(request!==bodyCameraRequest||inputMode!=='movement'){capture.getTracks().forEach(t=>t.stop());return}stream=capture;$('camera').srcObject=stream;$('camera').hidden=false;await $('camera').play();$('capture').disabled=false;$('cameraStop').hidden=false;$('cameraStart').disabled=true;status('motionstatus','Imitate the reference pose, then move for six seconds.');startBodyPreview()}catch(e){stopCamera();status('motionstatus','Camera access was not available. You can import a movement instead. '+e.message,true)}};
function frameFrom(element){const w=element.videoWidth,h=element.videoHeight;if(!w||!h)throw Error('The camera or movement is not ready.');const ratio=Math.min(640/w,480/h,1);captureCanvas.width=Math.round(w*ratio);captureCanvas.height=Math.round(h*ratio);captureCanvas.getContext('2d').drawImage(element,0,0,captureCanvas.width,captureCanvas.height);return captureCanvas.toDataURL('image/jpeg',.7)}
async function processMovement(frames,times){clearPrintInput();const ticket=++searchSeq;$('resultcount').textContent='Reading the gesture…';status('motionstatus','Reading posture, rhythm and visual affinities…');try{const d=await api('/api/movement',{frames,times,...motionSettings()});frames.length=0;captureCanvas.width=1;captureCanvas.height=1;if(ticket!==searchSeq)return;movementToken=d.movement_token;lastReading=d.movement;showReading(d.movement);showResults(d);status('motionstatus',`${d.movement.observations} clear poses. “${d.movement.mood}” is an artistic association with the gesture.`)}catch(e){frames.length=0;captureCanvas.width=1;captureCanvas.height=1;status('motionstatus',e.message,true);$('resultcount').textContent='Try another gesture.'}finally{capturing=false;$('capture').disabled=!stream;$('motionfile').disabled=false;$('recording').hidden=true}}
$('capture').onclick=async()=>{if(!stream||capturing)return;capturing=true;$('capture').disabled=true;$('motionfile').disabled=true;$('recording').hidden=false;let frames=[],times=[],start=performance.now();try{while(stream&&performance.now()-start<6000&&frames.length<24){frames.push(frameFrom($('camera')));times.push((performance.now()-start)/1000);$('recording').textContent=`${Math.max(0,6-(performance.now()-start)/1000).toFixed(1)}s`;$('recording').classList.add('recordpulse');await sleep(300)}stopCamera();if(frames.length<3)throw Error('The capture ended too soon. Try a full six-second gesture.');await processMovement(frames,times)}catch(e){stopCamera();frames.length=0;capturing=false;status('motionstatus',e.message,true)}finally{$('recording').hidden=true;$('motionfile').disabled=false}};
$('motionfile').onchange=async e=>{const f=e.target.files[0];if(!f)return;stopCamera();if(capturing)return;capturing=true;$('motionfile').disabled=true;let url=URL.createObjectURL(f),element=document.createElement('video'),frames=[],times=[];element.muted=true;element.playsInline=true;element.preload='auto';try{element.src=url;await new Promise((res,rej)=>{element.onloadedmetadata=res;element.onerror=()=>rej(Error('This movement format could not be read. Try an MP4 clip.'))});if(!Number.isFinite(element.duration)||element.duration<.5)throw Error('Choose a short, finite-duration movement clip.');let duration=Math.min(element.duration,10);for(let i=0;i<20;i++){const t=Math.min(duration-.05,i*duration/20);await new Promise((res,rej)=>{element.onseeked=res;element.onerror=()=>rej(Error('Unable to read movement frames.'));element.currentTime=t+.001});frames.push(frameFrom(element));times.push(t);status('motionstatus',`Reading movement ${i+1}/20…`)}await processMovement(frames,times)}catch(e){frames.length=0;status('motionstatus',e.message,true)}finally{URL.revokeObjectURL(url);element.removeAttribute('src');element.load();$('motionfile').value='';$('motionfile').disabled=false;capturing=false}};
function showReading(m){$('movementreading').hidden=false;$('mood').textContent=m.mood;$('gesture').textContent=m.gesture;$('energy').textContent=m.energy==='held'?'A held moment':m.energy==='flowing'?'A flowing rhythm':'A quick rhythm';$('fieldlabel').textContent=m.archive_title ? 'Archive · '+m.archive_title : 'The gesture remains as a trace.';}
async function searchMovement(reset=true){if(!movementToken)return;if(reset){limit=24;clearPrintInput()}const ticket=++searchSeq;try{$('resultcount').textContent='Following the trace…';const d=await api('/api/movement',{token:movementToken,...motionSettings()});if(ticket!==searchSeq)return;lastReading=d.movement;showReading(d.movement);showResults(d)}catch(e){toast(e.message)}}
$('searchmovement').onclick=()=>searchMovement();$('usewords').onchange=()=>{if(movementToken)searchMovement()};window.addEventListener('beforeunload',stopCamera);
// A restrained constellation, driven by the measured pose after a capture.
const field=$('field'),ctx=field.getContext('2d');let pointer={x:.5,y:.5},lastDraw=0;field.onpointermove=e=>{let r=field.getBoundingClientRect();pointer={x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height}};
const bones=[[5,6],[5,7],[7,9],[6,8],[8,10],[5,11],[6,12],[11,12],[11,13],[13,15],[12,14],[14,16]];
function draw(t){requestAnimationFrame(draw);if(t-lastDraw<40||document.hidden||$('movepanel').hidden)return;lastDraw=t;let r=field.getBoundingClientRect();if(!r.width)return;let d=Math.min(devicePixelRatio,2);if(field.width!==Math.round(r.width*d)||field.height!==Math.round(r.height*d)){field.width=r.width*d;field.height=r.height*d}ctx.setTransform(d,0,0,d,0,0);const w=r.width,h=r.height;ctx.clearRect(0,0,w,h);ctx.strokeStyle='rgba(170,195,186,.10)';ctx.lineWidth=.5;for(let i=0;i<55;i++){let x=(Math.sin(i*18.2)*.5+.5)*w,y=(Math.cos(i*8.7)*.5+.5)*h;ctx.fillStyle='rgba(190,208,196,.35)';ctx.fillRect(x,y,1,1);if(Math.hypot(x-pointer.x*w,y-pointer.y*h)<100){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(pointer.x*w,pointer.y*h);ctx.stroke()}}let poses=lastReading?.poses;if(poses?.length){let current=poses[Math.floor(t/160)%poses.length].points;for(let trail=0;trail<6;trail++){let p=poses[(Math.floor(t/160)-trail+poses.length*10)%poses.length].points;ctx.strokeStyle=`rgba(215,160,125,${.65-trail*.09})`;ctx.lineWidth=trail?1:2;for(let [a,b] of bones){if(p[a][2]<.35||p[b][2]<.35)continue;ctx.beginPath();ctx.moveTo((1-p[a][0])*w,p[a][1]*h);ctx.lineTo((1-p[b][0])*w,p[b][1]*h);ctx.stroke()}}}else{ctx.strokeStyle='rgba(215,160,125,.45)';ctx.lineWidth=1;for(let n=0;n<3;n++){ctx.beginPath();for(let i=0;i<120;i++){let a=i/119*Math.PI*2,x=w*.5+Math.cos(a)*(70+n*20)+Math.sin(a*3+t/2000)*12,y=h*.46+Math.sin(a)*(105-n*15);i?ctx.lineTo(x,y):ctx.moveTo(x,y)}ctx.closePath();ctx.stroke()}}}
requestAnimationFrame(draw);
requestAnimationFrame(drawBodyPreview);
(async()=>{try{const d=await api('/api/inventory');csrf=d.csrf;study={...d.study,thumbnail:d.study.path};$('counts').textContent=`${d.inventory.counts.image} museum images`;$('source').innerHTML='<option value="all">All collections</option>'+d.sources.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');$('label').innerHTML='<option value="all">Any affinity</option>'+d.labels.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');await select(study);if(inputMode==='words')await search()}catch(e){toast(e.message)}})();

let printReading = null;
let printing = false;
let printUrl = null;
let printLeadId = null;
let memoryPane = 'print';
const memoryHref = '/?view=memory';

function isMemoryRoute() {
  return new URLSearchParams(location.search).get('view') === 'memory';
}

function showMemoryPane(pane, focus = false) {
  memoryPane = pane;
  const explore = pane === 'space';
  $('memory-png-pane').hidden = explore;
  $('memory-space-pane').hidden = !explore;
  $('memory-png-view').setAttribute('aria-pressed', String(!explore));
  $('memory-space-view').setAttribute('aria-pressed', String(explore));
  $('memory-route-source').hidden = !explore || !$('memory-route-source').textContent;
  dive.setVisible(explore && isMemoryRoute() && !$('spatialReady').hidden);
  if (focus && explore) $('traceSpace').focus({preventScroll:true});
}

function syncMemoryRoute(focus = false) {
  const open = isMemoryRoute();
  $('traceability-home').hidden = open;
  $('studio').hidden = !open;
  document.documentElement.classList.toggle('memory-open', open);
  showMemoryPane(memoryPane);
  if (open && focus) {
    window.scrollTo({top:0, behavior:'instant'});
    $('memory-screen-title').focus({preventScroll:true});
  }
}

function openMemory() {
  if (!isMemoryRoute()) history.pushState({memoryFromSearch:true}, '', memoryHref);
  syncMemoryRoute(true);
}

function requestPrintStore(mode, operation) {
  let key;
  try {
    key = sessionStorage.getItem('traceability-print');
    if (!key) {
      key = crypto.randomUUID();
      sessionStorage.setItem('traceability-print', key);
    }
  } catch {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('TRACEABILITY', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('prints');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction('prints', mode);
      const result = operation(tx.objectStore('prints'), key);
      tx.oncomplete = () => { db.close(); resolve(result.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

function loadingMemory(message) {
  $('spatialEmpty').hidden = false;
  $('spatialReady').hidden = true;
  $('downloadPrint').hidden = true;
  $('memory-progress').textContent = message;
  dive.setVisible(false);
}

function presentPrint({png, sources, strokes, guide, label}, pane = 'print') {
  if (printUrl) URL.revokeObjectURL(printUrl);
  printUrl = URL.createObjectURL(png);
  $('spatialInput').textContent = `${label} · ${sources.length} artworks`;
  $('memory-route-source').textContent = guide?.title ? 'Route follows ' + guide.title : '';
  $('spatialEmpty').hidden = true;
  $('spatialReady').hidden = false;
  $('continueSpatial').hidden = false;
  $('generatedPrint').src = printUrl;
  $('downloadPrint').href = printUrl;
  $('downloadPrint').hidden = false;
  dive.load(strokes, sources, guide);
  renderSpatialSources(sources);
  $('generatePrint').textContent = 'Regenerate print';
  status('printStatus',`Print and tunnel ready · ${sources.length} artworks.`);
  showMemoryPane(pane);
}

async function restorePrint() {
  if (printUrl || printing) return;
  loadingMemory('Opening your spatial memory…');
  try {
    const stored = await requestPrintStore('readonly', (store, key) => store.get(key));
    if (stored && !printUrl && !printing && isMemoryRoute()) {
      presentPrint(stored);
      return;
    }
  } catch {
    // Storage may be disabled. The current tab can still display a new print.
  }
  if (!printUrl && !printing && isMemoryRoute()) loadingMemory('Return to the workbench and generate a print to begin.');
}

const dive = mountDive({
  releaseExpressionCamera() {
    if (capturing) throw Error('Finish the current movement capture first.');
    stopCamera();
  },
});

function syncPrintButtons() {
  const ready = !printing && printReading && results.length >= 2;
  $('generatePrint').disabled = !ready;
  $('wordPrint').disabled = !ready || printReading.mode !== 'words';
  $('motionPrint').disabled = !ready || printReading.mode !== 'movement';
}
function clearPrintInput() {
  printReading = null;
  printLeadId = null;
  if (printUrl) URL.revokeObjectURL(printUrl);
  printUrl = null;
  dive.clear();
  $('traceSources').replaceChildren();
  $('traceSources').hidden = true;
  $('continueSpatial').hidden = true;
  $('spatialEmpty').hidden = false;
  $('spatialReady').hidden = true;
  $('spatialInput').textContent = '';
  $('printInput').textContent = '';
  $('downloadPrint').hidden = true;
  $('generatedPrint').removeAttribute('src');
  $('generatePrint').textContent = 'Generate print';
  status('printStatus', '');
  syncPrintButtons();
}
function renderPrintReading(data) {
  const movement = data.input_mode === 'movement';
  const token = movement ? data.movement_token : null;
  const query = data.query || '';
  const sameInput = printReading && printReading.query === query && printReading.token === token;
  if (!sameInput) {
    clearPrintInput();
    printReading = {mode:movement ? 'movement' : 'words', token, query};
  }
  $('printInput').textContent = movement ? `Movement · ${data.movement.archive_title || data.movement.gesture}` : `Words · ${query || 'Browse'}`;
  syncPrintButtons();
}

async function traceArtwork(item) {
  const image = '/api/dive-artwork?' + new URLSearchParams({id:item.id});
  const response = await fetch(image);
  if (!response.ok) throw Error('Artwork image unavailable.');
  const source = await raster(await response.blob(), 560);
  const strokes = extract(source, 'photo', 110);
  if (strokes.length < 4) throw Error('Too few visible contours.');
  return {
    art:{title:item.title, museum:item.source, url:item.source_url,
      creator:item.creator, date:item.date, objectType:item.object_type, label:item.ml_label, image, fragment:artworkFragment(source, strokes)},
    strokes,
    guide:structureGuide(source, strokes, item),
  };
}

async function generatePrint() {
  if (printing || !printReading) return;
  const reading = printReading;
  const ranked = printCandidates(results);
  const lead = ranked.find(item => item.id === printLeadId);
  const candidates = (lead ? [lead, ...ranked.filter(item => item.id !== lead.id)] : ranked).slice(0, 15);
  const label = $('printInput').textContent;
  if (candidates.length < 2) {
    status('printStatus','Find at least two matching artworks to make a print.',true);
    return;
  }
  printing = true;
  syncPrintButtons();
  openMemory();
  loadingMemory('Tracing and layering the museum works…');
  status('printStatus','Tracing and layering the museum works…');
  const movement = reading.mode === 'movement' ? lastReading : null;
  try {
    const artworks = [];
    for (let next = 0; next < candidates.length && artworks.length < 5;) {
      const batch = candidates.slice(next, next + 5 - artworks.length);
      const loaded = await Promise.allSettled(batch.map(traceArtwork));
      if (printReading !== reading) return;
      artworks.push(...loaded.flatMap(result => result.status === 'fulfilled' ? [result.value] : []));
      next += batch.length;
    }
    if (artworks.length < 2) throw Error('Fewer than two matching works have readable images. Try a broader search.');
    const {png, sources} = await compose(artworks, movement);
    const strokes = extract(await raster(png, 840), 'print', 1650);
    if (printReading !== reading) return;
    if (strokes.length < 4) throw Error('The PNG has too few readable contours. Try generating the print again.');

    const memory = {png, sources, strokes, guide:artworks[0].guide, label};
    presentPrint(memory);
    requestPrintStore('readwrite', (store, key) => store.put(memory, key)).catch(() => {});
  } catch (error) {
    if (printReading === reading) {
      loadingMemory(error.message + ' Return to the workbench to try again.');
      status('printStatus', error.message, true);
    }
  } finally {
    printing = false;
    syncPrintButtons();
  }
}

function renderSpatialSources(sources) {
  const list = $('traceSources');
  list.replaceChildren(...sources.map(source => {
    const row = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'trace-swatch';
    swatch.style.backgroundColor = source.color;
    swatch.setAttribute('aria-hidden', 'true');
    const title = document.createElement(/^https:\/\//i.test(source.url || '') ? 'a' : 'span');
    if (title.tagName === 'A') {
      title.href = source.url;
      title.target = '_blank';
      title.rel = 'noopener noreferrer';
    }
    title.textContent = [source.title, source.museum].filter(Boolean).join(' · ');
    row.append(swatch, title);
    return row;
  }));
  list.hidden = !sources.length;
}

$('generatePrint').onclick = () => generatePrint();
$('wordPrint').onclick = $('motionPrint').onclick = () => generatePrint();

$('memory-png-view').onclick = () => showMemoryPane('print');
$('memory-space-view').onclick = () => showMemoryPane('space', true);
for (const id of ['open-memory', 'continueSpatial']) {
  $(id).onclick = event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openMemory();
    restorePrint();
  };
}
$('memory-back').onclick = event => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (history.state?.memoryFromSearch) history.back();
  else {
    history.replaceState(null, '', '/#print');
    syncMemoryRoute();
    revealLinkedWorkspace();
  }
};
window.addEventListener('popstate', () => {
  syncMemoryRoute(isMemoryRoute());
  if (isMemoryRoute()) restorePrint();
  else revealLinkedWorkspace();
});
syncMemoryRoute(isMemoryRoute());
if (isMemoryRoute()) restorePrint();

function startThoughtAnimation() {
  const canvas = $('thoughtCanvas');
  const toggle = $('thoughtToggle');
  const context = canvas.getContext('2d');
  const tau = Math.PI*2;
  const random = (min,max) => min+Math.random()*(max-min);
  let nebulaTime=0;
  let archiveForms=[];
  // Local catalogue records keep this animation available offline.
  const previews = [
    'va_O24710', 'met_12057', 'tate_T16404', 'va_O24815',
    'met_337310', 'va_O62621', 'met_747501', 'va_O62774',
  ];
  const particleCount=1900;
  const dust=Array.from({length:particleCount}, () => ({
    phase:random(0,tau), size:random(.75,1.85), alpha:random(.36,.97),
  }));
  const nebulae = ['wordNebula', 'moveNebula'].map((id, index) => {
    const surface = $(id);
    const ink = surface.getContext('2d');
    const mirror=index===0 ? 1 : -1;
    let width=0, height=0;
    const nebula = {
      visible:false,
      paint(time) {
        if (!width || !height) return;
        ink.clearRect(0,0,width,height);
        if (!archiveForms.length) return;
        const cycle=time/6.5;
        const step=Math.floor(cycle);
        const progress=cycle-step;
        const transition=Math.max(0,(progress-.38)/.62);
        const mix=transition*transition*(3-2*transition);
        const spread=Math.sin(Math.PI*transition);
        const from=archiveForms[step%archiveForms.length];
        const to=archiveForms[(step+1)%archiveForms.length];
        const scale=Math.min(width,height)*(.99-.19*spread);
        const breath=1+.045*Math.sin(time*1.2);
        const rotation=.12*Math.sin(time*.85);
        const cos=Math.cos(rotation), sin=Math.sin(rotation);
        for (let i=0;i<particleCount;i++) {
          const [ax,ay]=from[i], [bx,by]=to[i];
          const {phase,size,alpha}=dust[i];
          const turbulence=.006+.19*spread;
          const x=(ax+(bx-ax)*mix)*breath+turbulence*Math.cos(phase+time*.8);
          const y=(ay+(by-ay)*mix)*breath+turbulence*Math.sin(phase+time*.8);
          ink.globalAlpha=alpha*(1-.38*spread);
          ink.fillRect(width/2+mirror*(x*cos-y*sin)*scale,height/2+(x*sin+y*cos)*scale,size,size);
        }
      },
    };
    new ResizeObserver(([entry]) => {
      ({width,height}=entry.contentRect);
      const density=Math.min(2,devicePixelRatio);
      surface.width=Math.round(width*density);
      surface.height=Math.round(height*density);
      ink.setTransform(density,0,0,density,0,0);
      ink.fillStyle='#f1eee5';
      nebula.paint(nebulaTime);
    }).observe(surface);
    new IntersectionObserver(([entry]) => {
      nebula.visible=entry.isIntersecting;
      if (nebula.visible) nebula.paint(nebulaTime);
    }).observe(surface);
    return nebula;
  });

  async function archiveContour(id) {
    const image=new Image();
    image.src=file(`data/images/${id}.jpg`);
    await image.decode();
    const sample=document.createElement('canvas');
    const scale=180/Math.max(image.naturalWidth,image.naturalHeight);
    sample.width=Math.max(1,Math.round(image.naturalWidth*scale));
    sample.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ink=sample.getContext('2d');
    const {width,height}=sample;
    ink.drawImage(image,0,0,width,height);
    const pixels=ink.getImageData(0,0,width,height).data;
    const light=Float32Array.from({length:width*height},(_,i)=>
      .2126*pixels[i*4]+.7152*pixels[i*4+1]+.0722*pixels[i*4+2]);
    const edges=[];
    for (let y=1;y<height-1;y++) {
      for (let x=1;x<width-1;x++) {
        const i=y*width+x;
        const edge=Math.hypot(light[i-1]-light[i+1],light[i-width]-light[i+width]);
        if (edge>24) edges.push([(x-width/2)/180,(y-height/2)/180,edge]);
      }
    }
    if (!edges.length) return null;
    // Match contours by angle so neighbouring particles travel together.
    edges.sort((a,b)=>Math.atan2(a[1],a[0])-Math.atan2(b[1],b[0]));
    let weight=0;
    const cumulative=edges.map(point=>weight+=Math.sqrt(point[2]));
    let edgeIndex=0;
    return Array.from({length:particleCount},(_,i)=>{
      const target=weight*i/particleCount;
      while (cumulative[edgeIndex]<target) edgeIndex++;
      return edges[edgeIndex];
    });
  }
  Promise.allSettled(previews.map(archiveContour)).then(results=>{
    archiveForms=results.flatMap(result=>result.status==='fulfilled' && result.value ? [result.value] : []);
    for (const nebula of nebulae) nebula.paint(nebulaTime);
  });
  const marks = Array.from({length:1900}, (_,i) => ({
    t:random(0,tau), offset:random(-1,1), phase:random(0,tau),
    length: i%4===0 ? 0 : random(1.5,9), alpha:random(.17,.84),
    drift: i%4===0 || i%4===1 ? random(.45,.92) : 0,
    anchorX:random(0,1), anchorY:random(0,1),
  }));
  const newForm = () => ({
    x:Math.floor(random(2,6)), y:Math.floor(random(2,7)),
    phase:random(0,tau), rotation:random(-.75,.75),
  });
  let from=newForm(), to=newForm();
  let elapsed=0, previous=0, frame=0, width=0, height=0;
  let paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
  function project(mark,form) {
    const t=mark.t;
    const x=.70*Math.sin(form.x*t+form.phase)+.23*Math.cos(2*t);
    const y=.72*Math.cos(form.y*t)+.17*Math.sin(3*t+form.phase);
    const cos=Math.cos(form.rotation), sin=Math.sin(form.rotation);
    return [x*cos-y*sin,x*sin+y*cos];
  }
  function paint() {
    if (!width || !height) return;
    const t=Math.min(1,elapsed/6900);
    const mix=t*t*(3-2*t);
    const spread=Math.sin(Math.PI*t)**2;
    context.clearRect(0,0,width,height);
    for (const mark of marks) {
      const [ax,ay]=project(mark,from), [bx,by]=project(mark,to);
      const phase=mark.phase+elapsed*.00028;
      const loosen=.08+.34*spread;
      const formX=.5+.51*(ax+(bx-ax)*mix+mark.offset*loosen*Math.cos(phase));
      const formY=.5+.51*(ay+(by-ay)*mix+mark.offset*loosen*Math.sin(phase));
      const drift=mark.drift*(.62+.38*spread);
      const x=width*(formX+(mark.anchorX-formX)*drift);
      const y=height*(formY+(mark.anchorY-formY)*drift);
      context.fillStyle=context.strokeStyle=`rgba(247,246,241,${mark.alpha*(1-.22*spread)*(1-.57*drift)})`;
      if (mark.length===0) context.fillRect(x,y,1.2,1.2);
      else {
        const angle=phase+mark.t;
        context.beginPath();
        context.moveTo(x,y);
        context.lineTo(x+Math.cos(angle)*mark.length,y+Math.sin(angle)*mark.length);
        context.stroke();
      }
    }
  }
  function tick(now) {
    frame=0;
    if (paused || document.hidden) return;
    if (previous) {
      const delta=Math.min(70,now-previous);
      elapsed+=delta;
      if (archiveForms.length && nebulae.some(nebula=>nebula.visible)) nebulaTime+=delta/1000;
    }
    previous=now;
    if (elapsed>=6900) {
      elapsed-=6900;
      from=to;
      to=newForm();
    }
    paint();
    for (const nebula of nebulae) {
      if (nebula.visible) nebula.paint(nebulaTime);
    }
    frame=requestAnimationFrame(tick);
  }
  function sync() {
    toggle.textContent=paused?'Play motion':'Pause motion';
    if (frame) cancelAnimationFrame(frame);
    frame=0;
    previous=0;
    if (!paused && !document.hidden) frame=requestAnimationFrame(tick);
  }
  new ResizeObserver(() => {
    const bounds=canvas.getBoundingClientRect();
    width=bounds.width;
    height=bounds.height;
    const scale=Math.min(2,devicePixelRatio,Math.sqrt(5000000/(width*height)));
    canvas.width=Math.round(width*scale);
    canvas.height=Math.round(height*scale);
    context.setTransform(scale,0,0,scale,0,0);
    context.lineWidth=.7;
    paint();
  }).observe(canvas);
  toggle.onclick=()=>{paused=!paused;sync()};
  document.addEventListener('visibilitychange',sync);
  sync();
}
startThoughtAnimation();
revealLinkedWorkspace();

let archiveSearchTicket = 0;
$('recordArchiveMovement').onclick = () => {
  $('cameraStart').scrollIntoView({block:'center'});
  $('cameraStart').focus({preventScroll:true});
};
async function findArchiveClips() {
  const ticket = ++archiveSearchTicket;
  try {
    const query = $('archiveQuery').value.trim();
    const matches = await api('/api/movement-archive?'+new URLSearchParams({query}));
    if (ticket !== archiveSearchTicket) return;
    const clips = matches.length || !query ? matches : await api('/api/movement-archive');
    if (ticket !== archiveSearchTicket) return;
    const unmatched = Boolean(query && !matches.length);
    $('archiveFallback').hidden = !unmatched;

    $('archiveClips').replaceChildren();
    for (const clip of clips) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'quiet';
      button.textContent = `${clip.title} · ${clip.duration}s`;
      button.onclick = () => chooseArchiveClip(clip.id);
      $('archiveClips').append(button);
    }
    if (!unmatched) {
      status('archiveStatus',clips.length ? '' : 'No recorded movements are available.');
      return;
    }
    status('archiveStatus',`Looking for museum images related to “${query}”…`);
    const resultTicket = ++searchSeq;
    const related = await api('/api/search?'+new URLSearchParams({query,kind:'image',limit:24}));
    if (ticket !== archiveSearchTicket || resultTicket !== searchSeq || inputMode !== 'movement') return;
    showResults(related);
    status('archiveStatus',`No recorded clip for “${query}”. Related museum images are shown in Visual Echoes. The buttons above are other recorded movements.`);
  } catch (error) {
    if (ticket === archiveSearchTicket) status('archiveStatus',error.message,true);
  }
}
async function chooseArchiveClip(id) {
  ++archiveSearchTicket;
  if (capturing) {
    status('archiveStatus','Finish the current capture first.',true);
    return;
  }
  stopCamera();
  clearPrintInput();
  limit = 24;
  const ticket = ++searchSeq;
  status('archiveStatus','Finding echoes for this movement…');
  try {
    const data = await api('/api/movement',{token:'archive:'+id,...motionSettings()});
    if (ticket !== searchSeq || inputMode !== 'movement') return;
    movementToken = data.movement_token;
    lastReading = data.movement;
    showReading(lastReading);
    showResults(data);
    status('archiveStatus','Previewing the recorded pose above.');
  } catch (error) {
    if (ticket === searchSeq) status('archiveStatus',error.message,true);
  }
}
$('movementArchive').ontoggle = () => {
  if ($('movementArchive').open) findArchiveClips();
};
$('archiveSearch').onsubmit = event => {
  event.preventDefault();
  findArchiveClips();
};

