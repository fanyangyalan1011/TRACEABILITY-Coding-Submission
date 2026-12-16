import {compose, extract, raster} from './contours.js';
import {RoomCamera} from './camera.js';
import {Tunnel} from './tunnel.js';

const $ = id => document.getElementById(id);
const surface = $('experience');
const canvas = $('tunnel');
const tunnel = new Tunnel(canvas);
const camera = new RoomCamera($('room'));
const controls = $('projection-controls');
const normalMotionMessage = 'Scroll, hold ↑ or select Dive. Drag to look.';
const initialRoom = tunnel.room.slice();
const searchForm = $('search-form');
const searchResults = $('results');
const catalogue = location.pathname.startsWith('/dive/');
const wall = {left: -1, right: 1}[new URLSearchParams(location.search).get('wall')] || 0;
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('traceability-dive-v1') : null;
const keys = new Set();
let strokes = [];
let printUrl;
let searchTicket = 0;
let buildTicket = 0;
let moving = false;
let projection = Boolean(wall);
let gestures = false;
let roomColour = false;
let cameraBusy = false;
let speed = 0;
let impulse = 0;
let drag = null;
let lastFrame = 0;
let lastPose = 0;
let lastSample = 0;
let lastSync = 0;
let roomTarget = initialRoom;
let projectedState = null;

function announce(message) {
  $('source-status').textContent = message;
}

function setMotionStatus(message) {
  if ($('motion-status').textContent !== message) $('motion-status').textContent = message;
}

function showProjection() {
  surface.classList.toggle('presentation', projection || Boolean(wall));
  $('fullscreen').setAttribute('aria-pressed', String(projection));
  controls.hidden = !projection;
  for (const id of ['left-wall', 'right-wall']) $(id).hidden = Boolean(wall) || !channel;
  $('front-wall').hidden = !wall;
  $('leave-projection').textContent = wall ? 'Close view' : 'Exit projection';
  if (wall) {
    for (const area of surface.querySelectorAll('.masthead, .studio, .controls')) area.inert = true;
  }
}

async function toggleProjection() {
  projection = !projection;
  showProjection();
  if (projection) {
    try {
      if (surface.requestFullscreen) await surface.requestFullscreen();
    } catch {
      // The canvas already fills the browser window when fullscreen is unavailable.
    }
    $('leave-projection').focus({preventScroll: true});
  } else {
    if (document.fullscreenElement) await document.exitFullscreen();
    $('projection-status').hidden = true;
    $('fullscreen').focus({preventScroll: true});
  }
}

function openWall(direction) {
  const url = new URL(location.href);
  url.searchParams.set('wall', direction);
  const view = window.open(url, `traceability-${direction}`, 'popup,width=1024,height=768');
  if (!view) {
    $('projection-status').textContent = 'Allow pop-ups to open a wall view, then try again.';
    $('projection-status').hidden = false;
  } else {
    $('projection-status').hidden = true;
  }
}

if (channel) {
  channel.onmessage = ({data}) => {
    if (!wall && data.type === 'request') {
      channel.postMessage({type: 'print', strokes});
      broadcastMotion();
    }
    if (wall && data.type === 'print') {
      strokes = data.strokes;
      tunnel.load(strokes);
      $('projection-status').hidden = Boolean(strokes.length);
    }
    if (wall && data.type === 'motion') {
      projectedState = {...data, received: performance.now()};
    }
  };
}

function broadcastMotion() {
  channel?.postMessage({type: 'motion', depth: tunnel.depth, speed, yaw: tunnel.yaw,
    pitch: tunnel.pitch, room: tunnel.room});
}

function applyPrint(png, next, sources, label) {
  const url = URL.createObjectURL(png);
  if (printUrl) URL.revokeObjectURL(printUrl);
  printUrl = url;
  $('print-image').src = url;
  $('save').href = url;
  $('print-caption').textContent = label;
  $('print').hidden = false;
  const list = $('provenance');
  list.replaceChildren();
  for (const source of sources) {
    const item = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'source-dot';
    dot.style.setProperty('--source', source.color);
    dot.setAttribute('aria-hidden', 'true');
    const link = /^https:\/\//i.test(source.url || '') ? document.createElement('a') : document.createElement('span');
    if (link.tagName === 'A') {
      link.href = source.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    link.textContent = [source.title, source.museum].filter(Boolean).join(' · ');
    item.append(dot, ' ', link);
    list.append(item);
  }
  list.hidden = !sources.length;
  strokes = next;
  tunnel.load(strokes);
  tunnel.depth = 0;
  tunnel.yaw = 0;
  tunnel.pitch = 0;
  speed = 0;
  impulse = 0;
  channel?.postMessage({type: 'print', strokes});
  for (const id of ['fullscreen', 'dive', 'back']) $(id).disabled = false;
  setMotionStatus(normalMotionMessage);
}

async function usePrint(png, ticket, sources = [], label = png.name || 'Generated line print') {
  const image = await raster(png, 540);
  const next = extract(image, 'print', 360);
  if (ticket !== buildTicket) return;
  if (next.length < 4) throw new Error('This PNG has too few distinct ink lines. Try a higher-contrast print.');
  applyPrint(png, next, sources, label);
  return next.length;
}

async function build(artworks) {
  if (artworks.length < 2 || artworks.length > 6) {
    announce('Choose between two and six images.');
    return;
  }
  const ticket = ++buildTicket;
  announce('Tracing the images and laying out the print…');
  const prepared = await Promise.allSettled(artworks.map(async art => {
    const image = await raster(await art.getImage(), 512);
    const paths = extract(image, 'photo', 38);
    if (paths.length < 4) throw new Error(art.title);
    return {art, strokes: paths};
  }));
  if (ticket !== buildTicket) return;
  const usable = prepared.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  const omitted = artworks.filter(art => !usable.some(entry => entry.art === art)).map(art => art.title);
  try {
    if (usable.length < 2) throw new Error('At least two readable artwork images are needed.');
    const {png, sources} = await compose(usable);
    const count = await usePrint(png, ticket, sources, `${sources.length} images · engraving study`);
    if (count) announce(`Tunnel ready · ${count} open strokes.${omitted.length ? ' Unavailable: ' + omitted.join(', ') + '.' : ''}`);
  } catch (error) {
    if (ticket === buildTicket) announce(`${error.message}${omitted.length ? ' Unavailable: ' + omitted.join(', ') + '.' : ''}`);
  }
}

async function fetchImage(id) {
  const response = await fetch('/dive-api/artwork?' + new URLSearchParams({id}));
  if (!response.ok) throw new Error('Catalogue image unavailable.');
  return response.blob();
}

function renderResults(items) {
  searchResults.replaceChildren();
  const images = items.filter(item => item.kind === 'image' || !item.kind);
  for (const [index, image] of images.entries()) {
    const row = document.createElement('label');
    row.className = 'result';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = index < Math.min(4, images.length);
    box.value = image.id;
    const name = document.createElement('span');
    name.textContent = [image.title, image.source].join(' · ');
    row.append(box, name);
    searchResults.append(row);
  }
  searchResults.hidden = !images.length;
  $('generate').hidden = images.length < 2;
  $('generate').onclick = async () => {
    const button = $('generate');
    button.disabled = true;
    const ids = new Set([...searchResults.querySelectorAll('input:checked')].map(input => input.value));
    try {
      await build(images.filter(image => ids.has(image.id)).map(image => ({
        title: image.title, museum: image.source, url: image.source_url,
        getImage: () => fetchImage(image.id),
      })));
    } finally {
      button.disabled = false;
    }
  };
}

searchForm.hidden = !catalogue;
searchForm.addEventListener('submit', async event => {
  event.preventDefault();
  const ticket = ++searchTicket;
  ++buildTicket;
  searchResults.hidden = true;
  $('generate').hidden = true;
  announce('Searching the museum archive…');
  try {
    const query = $('query').value.trim();
    if (!query) throw new Error('Enter a word, action or feeling.');
    const response = await fetch('/api/search?' + new URLSearchParams({query, kind: 'image', limit: '24', diverse: '1'}));
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.items)) throw new Error(data.error || 'Catalogue search is unavailable.');
    if (ticket !== searchTicket) return;
    renderResults(data.items);
    announce(data.items.length > 1 ? 'Choose two to six artworks. The first two carry the strongest colour.' : 'Try a broader search for at least two artworks.');
  } catch (error) {
    if (ticket === searchTicket) announce(error.message);
  }
});

$('open-art').onchange = event => {
  const files = [...event.target.files];
  event.target.value = '';
  if (!files.length) return;
  build(files.map(file => ({title: file.name, getImage: async () => file})));
};
$('open-png').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const ticket = ++buildTicket;
  announce('Reading the ink and opening the tunnel…');
  try {
    const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    if (bytes.join() !== '137,80,78,71,13,10,26,10') throw new Error('Choose a PNG print.');
    const count = await usePrint(file, ticket);
    if (count) announce(`Tunnel ready · ${count} open strokes.`);
  } catch (error) {
    if (ticket === buildTicket) announce(error.message);
  }
};

function setCameraButtons() {
  $('gestures').setAttribute('aria-pressed', String(gestures));
  $('room-toggle').setAttribute('aria-pressed', String(roomColour));
  for (const id of ['gestures', 'room-toggle']) $(id).disabled = cameraBusy;
}

async function toggleCamera(mode) {
  if (cameraBusy) return;
  if (mode === 'pose' && gestures) gestures = false;
  else if (mode === 'room' && roomColour) {
    roomColour = false;
    roomTarget = initialRoom;
  } else {
    cameraBusy = true;
    setCameraButtons();
    setMotionStatus(mode === 'pose' ? 'Loading gesture tracking…' : 'Opening the camera…');
    try {
      if (mode === 'pose') {
        await camera.enableGestures();
        gestures = true;
      } else {
        await camera.start();
        roomColour = true;
      }
    } catch (error) {
      setMotionStatus(`Camera unavailable. ${error.message} ${normalMotionMessage}`);
      return;
    } finally {
      cameraBusy = false;
      setCameraButtons();
    }
  }
  if (!gestures && !roomColour) camera.stop();
  setCameraButtons();
  setMotionStatus(gestures ? 'Bring both hands and shoulders into view. Reach or sweep your arms, then relax between strokes.'
    : roomColour ? 'Sampling the room’s edge colours. ' + normalMotionMessage : normalMotionMessage);
}

$('gestures').onclick = () => toggleCamera('pose');
$('room-toggle').onclick = () => toggleCamera('room');
$('fullscreen').onclick = toggleProjection;
$('left-wall').onclick = () => openWall('left');
$('right-wall').onclick = () => openWall('right');
$('front-wall').onclick = () => surface.requestFullscreen?.().catch(() => {});
$('leave-projection').onclick = () => wall ? window.close() : toggleProjection();
$('back').onclick = () => { impulse = -12; canvas.focus({preventScroll: true}); };
$('dive').onclick = () => {
  moving = !moving;
  $('dive').setAttribute('aria-pressed', String(moving));
  $('dive').textContent = moving ? 'Pause' : 'Dive ↓';
  canvas.focus({preventScroll: true});
};

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && !wall && projection) {
    projection = false;
    showProjection();
  }
});
addEventListener('keydown', event => {
  if (event.target.closest?.('input, button, a, summary') && event.key !== 'Escape') return;
  if (event.key.toLowerCase() === 'p' && !wall && strokes.length && !event.repeat) toggleProjection();
  if (!strokes.length || wall) return;
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    keys.add(event.key);
  }
});
addEventListener('keyup', event => keys.delete(event.key));
addEventListener('blur', () => keys.clear());
addEventListener('pagehide', () => { camera.stop(); });
canvas.addEventListener('wheel', event => {
  if (!strokes.length || wall) return;
  event.preventDefault();
  impulse = Math.max(-17, Math.min(29, impulse + event.deltaY * .032));
}, {passive: false});
canvas.addEventListener('pointerdown', event => {
  if (!strokes.length || wall) return;
  drag = {x: event.clientX, y: event.clientY};
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', event => {
  if (!drag) return;
  tunnel.steer((drag.x - event.clientX) * .004, (drag.y - event.clientY) * .004);
  drag = {x: event.clientX, y: event.clientY};
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(name, () => { drag = null; });
}

function frame(now) {
  const dt = Math.min((now - lastFrame) / 1000, .06);
  lastFrame = now;
  if (wall) {
    if (projectedState) {
      const {depth, yaw, pitch, room, received} = projectedState;
      tunnel.depth = Math.max(0, depth + projectedState.speed * Math.min((now - received) / 1000, .12));
      tunnel.yaw = yaw;
      tunnel.pitch = pitch;
      tunnel.room = room;
    }
  } else {
    if (gestures && now - lastPose > 82) {
      lastPose = now;
      try {
        const stroke = camera.track(now);
        if (stroke && strokes.length) {
          impulse = stroke === 'Sweep' ? 28 : 21;
          setMotionStatus(`${stroke} detected · moving deeper. Relax your arms to reset.`);
        }
      } catch {
        gestures = false;
        if (!roomColour) camera.stop();
        setCameraButtons();
        setMotionStatus('Gesture tracking paused. ' + normalMotionMessage);
      }
    }
    if (roomColour && now - lastSample > 500) {
      lastSample = now;
      roomTarget = camera.sample() || roomTarget;
    }
    tunnel.room = tunnel.room.map((value, i) => value + (roomTarget[i] - value) * Math.min(dt * 2, 1));
    const manual = keys.has('ArrowUp') ? 13 : keys.has('ArrowDown') ? -11 : moving ? 10 : 0;
    speed += (manual + impulse - speed) * Math.min(dt * 4.8, 1);
    impulse *= Math.exp(-dt * 1.95);
    tunnel.depth = Math.max(0, tunnel.depth + speed * dt);
    if (now - lastSync > 48) {
      lastSync = now;
      const depth = String(Math.round(tunnel.depth)).padStart(3, '0');
      if ($('depth').value !== depth) $('depth').value = depth;
      broadcastMotion();
    }
  }
  tunnel.draw(wall, projection);
  requestAnimationFrame(frame);
}

if (wall) {
  document.title = `TRACEABILITY 2.0 — ${wall < 0 ? 'Left' : 'Right'} wall`;
  $('projection-status').textContent = 'Waiting for a print from the main window.';
  $('projection-status').hidden = false;
  channel?.postMessage({type: 'request'});
}
for (const id of ['fullscreen', 'dive', 'back']) $(id).disabled = true;
showProjection();
requestAnimationFrame(frame);
