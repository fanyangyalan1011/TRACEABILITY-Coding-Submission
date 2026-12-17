import {artworkFragment, compose, extract, printCandidates, raster, structureGuide} from './contours.js';
import {mountDive} from './dive.js';

const $=id=>document.getElementById(id);let csrf='',selected=null,analysis=null,results=[],limit=24,sent=false,styleTimer,bridgeBusy=false,study,searchSeq=0,inputMode=null,movementToken=null,lastReading=null,stream=null,capturing=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const file=p=>p.startsWith('https://framemark.vam.ac.uk/collections/')?esc(p):'/file/'+p.split('/').map(encodeURIComponent).join('/');
function status(id,text,error=false){$(id).textContent=text;$(id).className='status '+(error?'error':'ok')}
function toast(text){$('toast').textContent=text;$('toast').hidden=false;setTimeout(()=>$('toast').hidden=true,7000)}
async function api(path,body){const r=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json','X-Memory-Token':csrf},body:JSON.stringify(body)}:{});const d=await r.json();if(!r.ok||d?.error)throw Error(d.error||'Request failed');return d}
const settings=()=>({gap:+$('gap').value,stroke:+$('stroke').value,scatter:+$('scatter').value});
const motionSettings=()=>({query:'',use_words:false,source:$('source').value,label:$('label').value,threshold:+$('threshold').value,limit});
function showResults(data) {
  const movement = data.input_mode === 'movement';
  $('expressionWorkspace').hidden = false;
  $('expressionFilters').hidden = false;
  $('expressionWorkspace').classList.toggle('body-results', movement);
  $('archive-title').textContent = movement ? 'Related artworks' : 'Visual echoes';
  $('motionPrint').hidden = !movement;
  results = data.items;
  renderPrintReading(data);
  $('resultcount').textContent = `${data.total} matches · ${results.length} shown`;
  $('querynote').hidden = movement;
  $('querynote').textContent = data.visual_query
    ? `A visual reading of “${data.query}”. ${data.search_cues?.length ? `Search cues · ${data.search_cues.join(' / ')}` : 'Results include catalogue matches and visual affinities.'}`
    : 'Browse selected museum images.';
  $('results').innerHTML = results.map((item, i) =>
    `<button class="card ${selected?.id===item.id?'selected':''}" data-result="${i}" aria-label="Inspect ${esc(item.title)}"><div class="imagewrap"><img src="${file(item.thumbnail||item.path)}" alt="${esc(item.title)}" loading="lazy"></div><div class="cardbody"><div class="tags"><span>${esc(item.source)}</span><span>${item.score!=null?item.score.toFixed(3):''}</span></div><h3>${esc(item.title)}</h3><p>${esc(item.creator)} ${esc(item.date)}</p></div></button>`
  ).join('') || '<div class="empty">No matches with these filters. Try a wider collection or lower the minimum closeness.</div>';
  $('more').hidden = data.total <= results.length;
  for (const button of document.querySelectorAll('[data-result]')) {
    button.onclick = () => select(results[Number(button.dataset.result)], true);
  }
}

function showMovementResults(data) {
  movementToken = data.movement_token;
  lastReading = data.movement;
  showResults(data);
  const top = $('archive').getBoundingClientRect().top + window.scrollY - 24;
  window.scrollTo({top:Math.max(0, top), behavior:'instant'});
  $('archive-title').focus({preventScroll:true});
}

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
let captureGlassTimer = 0;
const captureGlass = $('capture-actions');
const glassSamples = document.createElement('canvas');
glassSamples.width = 8;
glassSamples.height = 6;
const glassPixels = glassSamples.getContext('2d', {willReadFrequently:true});

function updateCaptureGlass() {
  const camera = $('camera');
  if (!glassPixels || camera.readyState < 2 || document.hidden) return;
  const {videoWidth, videoHeight} = camera;
  const preview = camera.getBoundingClientRect();
  const panel = captureGlass.getBoundingClientRect();
  const scale = Math.min(preview.width / videoWidth, preview.height / videoHeight);
  if (!scale || !panel.width || !panel.height) return;

  // Sample only the camera image behind the panel, accounting for the contained, mirrored preview.
  const imageLeft = preview.left + (preview.width - videoWidth * scale) / 2;
  const imageTop = preview.top + (preview.height - videoHeight * scale) / 2;
  const rightEdge = imageLeft + videoWidth * scale;
  const left = Math.max(panel.left, imageLeft);
  const right = Math.min(panel.right, rightEdge);
  const top = Math.max(panel.top, imageTop);
  const bottom = Math.min(panel.bottom, imageTop + videoHeight * scale);
  if ((right - left) * (bottom - top) < panel.width * panel.height * .60 || right <= left || bottom <= top) {
    delete captureGlass.dataset.glass;
    return;
  }

  const {width, height} = glassSamples;
  glassPixels.drawImage(camera, (rightEdge - right) / scale, (top - imageTop) / scale,
    (right - left) / scale, (bottom - top) / scale, 0, 0, width, height);
  const {data} = glassPixels.getImageData(0, 0, width, height);
  glassPixels.clearRect(0, 0, width, height);
  const lightness = [];
  for (let i = 0; i < data.length; i += 4) {
    lightness.push((data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722) / 255);
  }
  lightness.sort((a, b) => a - b);
  const shadow = lightness[Math.floor(lightness.length * .25)];
  const threshold = captureGlass.dataset.glass === 'light' ? .46 : .58;
  captureGlass.dataset.glass = shadow >= threshold ? 'light' : 'dark';
}

function stopCamera() {
  ++bodyCameraRequest;
  clearInterval(captureGlassTimer);
  delete captureGlass.dataset.glass;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  $('camera').srcObject = null;
  $('camera').hidden = true;
  $('capture-idle').hidden = false;
  $('cameraStop').hidden = true;
  $('capture').hidden = true;
  $('capture').disabled = true;
  $('cameraStart').hidden = false;
  $('cameraStart').disabled = false;
}

$('cameraStop').onclick = stopCamera;
$('cameraStart').onclick = async () => {
  if (capturing) return;
  stopCamera();
  const request = bodyCameraRequest;
  $('cameraStart').disabled = true;
  status('motionstatus', 'Waiting for camera permission…');
  try {
    const capture = await navigator.mediaDevices.getUserMedia({
      video:{width:{ideal:640},height:{ideal:480},facingMode:'user'}, audio:false,
    });
    if (request !== bodyCameraRequest || inputMode !== 'movement') {
      capture.getTracks().forEach(track => track.stop());
      return;
    }
    stream = capture;
    $('camera').srcObject = stream;
    $('camera').hidden = false;
    $('capture-idle').hidden = true;
    $('cameraStop').hidden = false;
    await $('camera').play();
    if (request !== bodyCameraRequest) return;
    $('capture').hidden = false;
    $('capture').disabled = false;
    $('cameraStart').hidden = true;
    status('motionstatus', '');
    updateCaptureGlass();
    captureGlassTimer = setInterval(updateCaptureGlass, 380);
  } catch (error) {
    if (request !== bodyCameraRequest) return;
    stopCamera();
    status('motionstatus', 'Camera unavailable. You can also import a recording. ' + error.message, true);
  }
};

function frameFrom(element){const w=element.videoWidth,h=element.videoHeight;if(!w||!h)throw Error('The camera or movement is not ready.');const ratio=Math.min(640/w,480/h,1);captureCanvas.width=Math.round(w*ratio);captureCanvas.height=Math.round(h*ratio);captureCanvas.getContext('2d').drawImage(element,0,0,captureCanvas.width,captureCanvas.height);return captureCanvas.toDataURL('image/jpeg',.7)}
async function processMovement(frames, times) {
  clearPrintInput();
  const ticket = ++searchSeq;
  status('motionstatus', 'Finding related artworks…');
  try {
    const data = await api('/api/movement',{frames,times,...motionSettings()});
    if (ticket !== searchSeq) return;
    status('motionstatus', '');
    showMovementResults(data);
  } catch (error) {
    if (ticket === searchSeq) status('motionstatus', error.message, true);
  } finally {
    frames.length = 0;
    captureCanvas.width = captureCanvas.height = 1;
    capturing = false;
    $('capture').disabled = !stream;
    $('motionfile').disabled = false;
    $('recording').hidden = true;
  }
}

$('capture').onclick = async () => {
  if (!stream || capturing) return;
  capturing = true;
  $('capture').disabled = true;
  $('motionfile').disabled = true;
  const countdown = $('recording');
  countdown.classList.remove('recordpulse');
  countdown.hidden = false;
  let frames = [], times = [];
  try {
    for (let remaining = 3; remaining > 0 && stream; remaining--) {
      countdown.textContent = String(remaining);
      await sleep(1000);
    }
    if (!stream) return;
    const start = performance.now();
    countdown.classList.add('recordpulse');
    while (stream && performance.now() - start < 6000 && frames.length < 24) {
      frames.push(frameFrom($('camera')));
      times.push((performance.now() - start) / 1000);
      countdown.textContent = `Recording · ${Math.ceil(Math.max(0,6-(performance.now()-start)/1000))}s`;
      await sleep(300);
    }
    if (!stream) return;
    stopCamera();
    if (frames.length < 3) throw Error('The capture ended too soon. Please try again.');
    await processMovement(frames, times);
  } catch (error) {
    stopCamera();
    status('motionstatus', error.message, true);
  } finally {
    frames.length = 0;
    capturing = false;
    countdown.hidden = true;
    $('motionfile').disabled = false;
  }
};
$('motionfile').onchange=async e=>{const f=e.target.files[0];if(!f)return;stopCamera();if(capturing)return;capturing=true;$('motionfile').disabled=true;let url=URL.createObjectURL(f),element=document.createElement('video'),frames=[],times=[];element.muted=true;element.playsInline=true;element.preload='auto';try{element.src=url;await new Promise((res,rej)=>{element.onloadedmetadata=res;element.onerror=()=>rej(Error('This movement format could not be read. Try an MP4 clip.'))});if(!Number.isFinite(element.duration)||element.duration<.5)throw Error('Choose a short, finite-duration movement clip.');let duration=Math.min(element.duration,10);for(let i=0;i<20;i++){const t=Math.min(duration-.05,i*duration/20);await new Promise((res,rej)=>{element.onseeked=res;element.onerror=()=>rej(Error('Unable to read movement frames.'));element.currentTime=t+.001});frames.push(frameFrom(element));times.push(t);status('motionstatus',`Reading movement ${i+1}/20…`)}await processMovement(frames,times)}catch(e){frames.length=0;status('motionstatus',e.message,true)}finally{URL.revokeObjectURL(url);element.removeAttribute('src');element.load();$('motionfile').value='';$('motionfile').disabled=false;capturing=false}};
async function searchMovement(reset = true) {
  if (!movementToken) return;
  if (reset) { limit = 24; clearPrintInput(); }
  const ticket = ++searchSeq;
  $('resultcount').textContent = 'Finding related artworks…';
  try {
    const data = await api('/api/movement',{token:movementToken,...motionSettings()});
    if (ticket !== searchSeq) return;
    lastReading = data.movement;
    showResults(data);
  } catch (error) {
    if (ticket === searchSeq) toast(error.message);
  }
}
window.addEventListener('beforeunload',stopCamera);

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
  $('studio').classList.toggle('memory-exploring', explore);
  $('memory-png-pane').hidden = explore;
  $('memory-space-pane').hidden = !explore;
  $('memory-png-view').setAttribute('aria-pressed', String(!explore));
  $('memory-space-view').setAttribute('aria-pressed', String(explore));
  $('memory-route-source').hidden = !explore || !$('memory-route-source').textContent;
  dive.setVisible(explore && isMemoryRoute() && !$('spatialReady').hidden);
  if (focus) {
    window.scrollTo({top:0, behavior:'instant'});
    if (explore) $('traceSpace').focus({preventScroll:true});
  }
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
  $('printInput').textContent = movement ? 'Body Movement' : `Words · ${query || 'Browse'}`;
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

$('memory-png-view').onclick = () => showMemoryPane('print', true);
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
async function findArchiveClips() {
  const ticket = ++archiveSearchTicket;
  try {
    const clips = await api('/api/movement-archive');
    if (ticket !== archiveSearchTicket) return;
    $('archiveClips').replaceChildren();
    for (const [index, clip] of clips.entries()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'quiet';
      button.textContent = `Sample ${String(index + 1).padStart(2, '0')}`;
      button.onclick = () => chooseArchiveClip(clip.id);
      $('archiveClips').append(button);
    }
    status('archiveStatus', clips.length ? '' : 'No recordings are available.');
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
  status('archiveStatus','Finding related artworks…');
  try {
    const data = await api('/api/movement',{token:'archive:'+id,...motionSettings()});
    if (ticket !== searchSeq || inputMode !== 'movement') return;
    status('archiveStatus','');
    $('movementArchive').open = false;
    showMovementResults(data);
  } catch (error) {
    if (ticket === searchSeq) status('archiveStatus',error.message,true);
  }
}

$('movementArchive').ontoggle = () => {
  if ($('movementArchive').open) findArchiveClips();
};
