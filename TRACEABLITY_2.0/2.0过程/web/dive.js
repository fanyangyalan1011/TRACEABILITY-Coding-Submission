import {RoomCamera, roomEntity, roomShape} from './camera.js';
import {Tunnel} from './tunnel.js';

const find = id => document.getElementById(id);
const overviewHelp = 'Drag to turn the print, or dive into it to find artwork fragments.';
const manualHelp = 'Drag to look. Scroll or use the arrow keys to move through the print.';
const busName = 'traceability-spatial-memory';
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function mountDive({releaseExpressionCamera}) {
  const stage = find('dive-stage');
  const canvas = find('traceSpace');
  const tunnel = new Tunnel(canvas);
  const camera = new RoomCamera(find('dive-camera'));
  const initialRoom = tunnel.room.slice();
  const controls = find('dive-projection-controls');
  const options = find('dive-options');
  const menuButton = find('dive-menu-toggle');
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(busName) : null;
  const windows = new Map();
  const keys = new Set();
  let current = [];
  let guide = null;
  let visible = false;
  let sources = [];
  let anchors = [];
  let target = null;
  let nearby = null;
  let inspected = null;
  let roomTarget = initialRoom;
  let moving = false;
  let projection = false;
  let gestures = false;
  let room = false;
  let busy = false;
  let speed = 0;
  let impulse = 0;
  let dragging = null;
  let animation = 0;
  let previousFrame = 0;
  let lastPose = 0;
  let lastSample = 0;
  let lastSync = 0;
  let recording = null;
  let clipUrl = null;
  let headLook = null;
  let lastLook = 0;
  let scanFrame = null;
  let scanVersion = 0;
  let scanning = false;

  function setMenu(open, refocus = false) {
    options.hidden = !open;
    menuButton.setAttribute('aria-expanded', String(open));
    if (refocus) menuButton.focus({preventScroll:true});
  }

  function setStatus(value) {
    const element = find('dive-status');
    if (element.textContent !== value) element.textContent = value;
  }

  function setMoving(value) {
    moving = value;
    const button = find('dive-forward');
    button.textContent = moving ? 'Pause' : 'Dive ↓';
    button.setAttribute('aria-pressed', String(moving));
  }

  function setCameraButtons() {
    find('dive-gestures').setAttribute('aria-pressed', String(gestures));
    find('dive-room').setAttribute('aria-pressed', String(room));
    find('dive-gestures').disabled = busy;
    find('dive-room').disabled = busy;
    find('dive-scan').disabled = busy;
    find('dive-centre').hidden = !gestures;
    tunnel.freeLook = gestures;
  }

  function broadcast() {
    channel?.postMessage({type:'position', depth:tunnel.depth, speed, yaw:tunnel.yaw,
      pitch:tunnel.pitch, room:tunnel.room, inside:tunnel.inside,
      orbitYaw:tunnel.orbitYaw, orbitPitch:tunnel.orbitPitch});
  }

  function sendPrint() {
    channel?.postMessage({type:'print', strokes:current, anchors, guide});
  }

  if (channel) {
    channel.onmessage = ({data}) => {
      if (data?.type !== 'request') return;
      sendPrint();
      broadcast();
    };
  }

  function showApproach() {
    if (!tunnel.inside) {
      tunnel.inside = true;
      tunnel.yaw = tunnel.pitch = 0;
      find('dive-overview').setAttribute('aria-pressed', 'false');
      setStatus(manualHelp);
    }
  }

  function closeMemory(focus = false) {
    const detail = find('memory-detail');
    if (detail.hidden) return;
    detail.hidden = true;
    inspected = null;
    find('memory-image').removeAttribute('src');
    if (focus) canvas.focus({preventScroll:true});
  }

  function inspectMemory() {
    const source = sources[nearby];
    if (!source) return;
    inspected = nearby;
    target = null;
    speed = impulse = 0;
    keys.clear();
    setMoving(false);
    const image = find('memory-image');
    image.src = source.fragment.image;
    image.alt = `Detail from ${source.title}`;
    const contextButton = find('memory-context');
    contextButton.textContent = 'See full image';
    contextButton.setAttribute('aria-pressed','false');
    const title = find('memory-title');
    title.textContent = source.title;
    find('memory-credit').textContent = [source.creator, source.date, source.museum].filter(Boolean).join(' · ');
    const link = find('memory-source');
    link.hidden = !/^https:\/\//i.test(source.url || '');
    if (link.hidden) link.removeAttribute('href');
    else link.href = source.url;
    const detail = find('memory-detail');
    detail.hidden = false;
    setMenu(false);
    title.focus({preventScroll:true});
    updateRoomEcho();
  }

  function refreshDiscovery() {
    const candidate = tunnel.nearbyMemory();
    if (candidate === nearby) return;
    nearby = candidate;
    const button = find('memory-discover');
    button.hidden = candidate === null;
    if (candidate !== null) button.setAttribute('aria-label', `Examine fragment from ${sources[candidate].title}`);
    if (inspected !== null && inspected !== candidate) closeMemory();
    updateRoomEcho();
  }

  function setProjection(value) {
    projection = value;
    stage.classList.toggle('dive-projecting', value);
    controls.hidden = !value;
    find('dive-project').setAttribute('aria-pressed', String(value));
    find('dive-left').hidden = !channel;
    find('dive-right').hidden = !channel;
    find('dive-projection-note').textContent = '';
  }

  async function openProjection() {
    setProjection(true);
    try {
      await stage.requestFullscreen?.();
    } catch {
      // The fixed canvas fills the browser viewport when native fullscreen is unavailable.
    }
    setMenu(true);
    find('dive-exit').focus({preventScroll:true});
  }

  async function exitProjection() {
    setProjection(false);
    if (document.fullscreenElement === stage) await document.exitFullscreen();
    if (current.length) {
      setMenu(true);
      find('dive-project').focus({preventScroll:true});
    }
  }

  function openWall(side) {
    const url = new URL('/projection/' + side, location.href);
    const view = window.open(url, 'traceability-' + side, 'popup,width=1050,height=780');
    if (view) windows.set(side, view);
    find('dive-projection-note').textContent = view ? '' : 'Allow pop-ups to open a wall view.';
  }

  function clearRoomScan() {
    ++scanVersion;
    scanFrame = null;
    tunnel.echo = null;
    find('room-echo').hidden = true;
    camera.video.hidden = true;
    find('room-echo-image').removeAttribute('src');
    if (scanning && !gestures && !room) camera.stop();
  }

  function updateRoomEcho() {
    if (!scanFrame) return;
    const index = inspected ?? nearby ?? 0;
    const source = sources[index];
    if (!source) return;
    const entity = roomEntity(source, scanFrame.detected);
    const shape = entity ? null : roomShape(source.fragment.lines, scanFrame.windows);
    const result = entity || shape;
    const note = entity ? `Possible object match: ${entity.name} ↔ ${source.title}.`
      : shape ? `Similar outline ↔ ${source.title}. The image region is marked below.`
      : `No clear object or outline echo for ${source.title}. Try scanning another part of the room.`;
    find('room-echo-status').textContent = scanFrame.modelAvailable ? note : 'Object detection unavailable. ' + note;
    find('room-echo').hidden = false;
    find('room-echo-view').hidden = !result;
    find('room-echo-image').hidden = !result;
    find('room-echo-box').hidden = !result;
    tunnel.echo = result ? {index, direct:Boolean(entity)} : null;
    if (!result) return;
    const box = find('room-echo-box');
    const {x,y,w,h} = result.box;
    const left = clamp(x / scanFrame.width, 0, 1), top = clamp(y / scanFrame.height, 0, 1);
    const right = clamp((x + w) / scanFrame.width, left, 1);
    const bottom = clamp((y + h) / scanFrame.height, top, 1);
    Object.assign(box.style, {
      left:`${left * 100}%`, top:`${top * 100}%`,
      width:`${(right - left) * 100}%`, height:`${(bottom - top) * 100}%`,
    });
    find('room-echo-image').src = scanFrame.image;
  }

  async function scanRoom() {
    if (busy || !current.length) return;
    busy = scanning = true;
    const version = ++scanVersion;
    setCameraButtons();
    closeMemory();
    setMenu(false);
    find('room-echo').hidden = false;
    find('room-echo-title').focus({preventScroll:true});
    find('room-echo-view').hidden = true;
    find('room-echo-status').textContent = 'Checking the camera view for objects and related contours…';
    try {
      releaseExpressionCamera();
      await camera.start();
      if (version !== scanVersion || !visible) return;
      camera.video.hidden = false;
      find('room-echo-image').hidden = true;
      find('room-echo-box').hidden = true;
      find('room-echo-view').hidden = false;
      find('room-echo-status').textContent = 'Point the camera at the room. The scan starts in two seconds.';
      await new Promise(resolve => setTimeout(resolve, 2000));
      if (version !== scanVersion || !visible) return;
      const frame = await camera.scanner.capture(camera.video);
      camera.video.hidden = true;
      find('room-echo-view').hidden = true;
      if (!gestures && !room) camera.stop();
      find('room-echo-status').textContent = 'Looking for objects and related contours…';
      const result = await camera.scanner.analyse(frame);
      if (version !== scanVersion || !visible) return;
      scanFrame = result;
      updateRoomEcho();
    } catch (error) {
      if (version === scanVersion) find('room-echo-status').textContent = `Room scan unavailable. ${error.message}`;
    } finally {
      busy = scanning = false;
      camera.video.hidden = true;
      if (!gestures && !room) camera.stop();
      setCameraButtons();
    }
  }

  async function toggleCamera(mode) {
    if (busy) return;
    if (mode === 'pose' && gestures) {
      gestures = false;
      headLook = null;
    }
    else if (mode === 'room' && room) {
      room = false;
      roomTarget = initialRoom;
    } else {
      busy = true;
      setCameraButtons();
      setStatus(mode === 'pose' ? 'Loading gesture tracking…' : 'Opening the camera…');
      try {
        releaseExpressionCamera();
        if (mode === 'pose') {
          await camera.enableGestures();
          if (!current.length || !visible) return;
          showApproach();
          gestures = true;
          headLook = null;
          setStatus('Face the camera briefly to centre your view.');
        } else {
          await camera.start();
          if (!current.length || !visible) return;
          room = true;
        }
      } catch (error) {
        setStatus(`Camera unavailable. ${error.message} ${manualHelp}`);
        return;
      } finally {
        if (!gestures && !room) camera.stop();
        busy = false;
        setCameraButtons();
      }
    }
    if (!gestures && !room) camera.stop();
    setCameraButtons();
    setStatus(gestures ? 'Face the camera briefly to centre. Move one hand or both to swim.'
      : room ? 'Sampling colour near the edges of the camera frame. ' + manualHelp : manualHelp);
  }

  function clearClip() {
    if (recording?.state === 'recording') recording.stop();
    recording = null;
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = null;
    find('traceMovieDownload').hidden = true;
    find('traceMovieStatus').textContent = '';
  }

  function recordClip() {
    if (!current.length || recording) return;
    clearClip();
    showApproach();
    target = null;
    const stream = canvas.captureStream(25);
    let recorder;
    try {
      const format = ['video/webm;codecs=vp8', 'video/mp4', 'video/webm']
        .find(mime => MediaRecorder.isTypeSupported(mime));
      recorder = new MediaRecorder(stream, format ? {mimeType:format} : {});
      const chunks = [];
      const button = find('traceMovie');
      const wasMoving = moving;
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        button.disabled = false;
        if (recording !== recorder) return;
        recording = null;
        setMoving(wasMoving);
        const link = find('traceMovieDownload');
        const mime = recorder.mimeType || chunks[0]?.type || 'video/webm';
        if (!chunks.length) {
          find('traceMovieStatus').textContent = 'The browser returned an empty recording.';
          return;
        }
        clipUrl = URL.createObjectURL(new Blob(chunks, {type:mime}));
        link.href = clipUrl;
        link.download = 'Tracing Memories.' + (mime.includes('mp4') ? 'mp4' : 'webm');
        link.hidden = false;
        find('traceMovieStatus').textContent = 'Tracing Memories is ready to download.';
      };
      recorder.start();
      recording = recorder;
      button.disabled = true;
      setMoving(true);
      find('traceMovieStatus').textContent = 'Recording eight seconds of the tunnel…';
      setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 8000);
    } catch {
      stream.getTracks().forEach(track => track.stop());
      find('traceMovieStatus').textContent = 'This browser could not record the tunnel.';
    }
  }

  find('dive-video-controls').hidden = !('MediaRecorder' in window && canvas.captureStream);
  find('traceMovie').onclick = recordClip;
  menuButton.onclick = () => setMenu(options.hidden);
  canvas.addEventListener('pointerdown', () => setMenu(false));
  find('dive-forward').onclick = () => {
    setMenu(false);
    closeMemory();
    showApproach();
    target = null;
    setMoving(!moving);
    canvas.focus({preventScroll:true});
  };
  find('dive-overview').onclick = () => {
    setMenu(false);
    target = null;
    speed = impulse = 0;
    setMoving(false);
    closeMemory();
    tunnel.inside = false;
    find('dive-overview').setAttribute('aria-pressed','true');
    setStatus(overviewHelp);
    canvas.focus({preventScroll:true});
  };
  find('dive-next').onclick = () => {
    setMenu(false);
    closeMemory();
    showApproach();
    target = tunnel.nextMemory();
    speed = impulse = 0;
    setMoving(false);
    if (target) setStatus('Following a trace to an artwork fragment…');
    canvas.focus({preventScroll:true});
  };
  find('dive-surface').onclick = () => {
    setMenu(false);
    closeMemory();
    showApproach();
    target = null;
    setMoving(false);
    impulse = -20;
    canvas.focus({preventScroll:true});
  };
  find('memory-discover').onclick = inspectMemory;
  find('memory-context').onclick = () => {
    const source = sources[inspected];
    if (!source) return;
    const button = find('memory-context');
    const full = button.getAttribute('aria-pressed') === 'false';
    button.setAttribute('aria-pressed', String(full));
    button.textContent = full ? 'See fragment' : 'See full image';
    const image = find('memory-image');
    image.src = full ? source.image : source.fragment.image;
    image.alt = full ? source.title : `Detail from ${source.title}`;
  };
  find('memory-close').onclick = () => closeMemory(true);
  find('dive-gestures').onclick = () => { setMenu(false); toggleCamera('pose'); };
  find('dive-room').onclick = () => { setMenu(false, true); toggleCamera('room'); };
  find('dive-scan').onclick = scanRoom;
  find('room-echo-clear').onclick = clearRoomScan;
  find('dive-centre').onclick = () => {
    setMenu(false);
    camera.head.reset();
    headLook = null;
    tunnel.yaw = tunnel.pitch = 0;
    setStatus('Face the camera briefly to centre the view.');
  };
  find('dive-project').onclick = openProjection;
  find('dive-exit').onclick = exitProjection;
  find('dive-left').onclick = () => openWall('left');
  find('dive-right').onclick = () => openWall('right');
  document.addEventListener('fullscreenchange', () => {
    if (projection && document.fullscreenElement !== stage) setProjection(false);
  });

  stage.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !options.hidden) {
      event.preventDefault();
      setMenu(false, true);
      return;
    }
    if (event.key === 'Escape' && projection && !document.fullscreenElement) exitProjection();
    if (event.target !== canvas) return;
    if (event.key.toLowerCase() === 'e' && nearby !== null) {
      event.preventDefault();
      inspectMemory();
      return;
    }
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    closeMemory();
    showApproach();
    target = null;
    keys.add(event.key);
  });
  window.addEventListener('keyup', event => keys.delete(event.key));
  window.addEventListener('blur', () => keys.clear());
  canvas.addEventListener('blur', () => keys.clear());
  window.addEventListener('pagehide', () => { camera.stop(); });
  canvas.addEventListener('wheel', event => {
    if (!current.length || !projection && document.activeElement !== canvas) return;
    event.preventDefault();
    closeMemory();
    showApproach();
    target = null;
    impulse = clamp(impulse + event.deltaY * .044, -19, 27);
  }, {passive:false});
  canvas.addEventListener('pointerdown', event => {
    if (!current.length) return;
    dragging = {x:event.clientX, y:event.clientY};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!dragging) return;
    tunnel.steer((dragging.x - event.clientX) * .004, (dragging.y - event.clientY) * .004);
    dragging = {x:event.clientX, y:event.clientY};
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, () => { dragging = null; });
  }

  function animate(now) {
    if (!current.length || !visible) return;
    const dt = Math.min((now - (previousFrame || now)) / 1000, .055);
    previousFrame = now;
    if (gestures && now - lastPose > 85) {
      lastPose = now;
      try {
        const sample = camera.track(now);
        if (sample) {
          headLook = sample.look;
          lastLook = now;
          if (sample.stroke) {
            closeMemory();
            showApproach();
            target = null;
            impulse = clamp(impulse + (sample.stroke === 'Sweep' ? 27 : 20), 0, 37);
            setStatus(`${sample.stroke} · swimming forward. Turn your head to look around.`);
          }
        }
      } catch {
        gestures = false;
        headLook = null;
        if (!room && !scanning) camera.stop();
        setCameraButtons();
        setStatus('Gesture tracking paused. ' + manualHelp);
      }
    }
    if (room && now - lastSample > 440) {
      lastSample = now;
      roomTarget = camera.sample() || roomTarget;
    }
    tunnel.room = tunnel.room.map((value, i) => value + (roomTarget[i] - value) * Math.min(dt * 2, 1));
    if (gestures && headLook && now - lastLook < 410 && !target) {
      tunnel.steer(headLook.yaw * dt * 1.8, 0);
      const pitch = headLook.pitch * .92;
      tunnel.pitch += (pitch - tunnel.pitch) * clamp(dt * 4.6, 0, 1);
    }
    const desired = tunnel.inside ? 1 : 0;
    const change = dt * .82;
    tunnel.transition += clamp(desired - tunnel.transition, -change, change);
    if (tunnel.inside && tunnel.transition > .77) {
      const manual = keys.has('ArrowUp') ? 14 : keys.has('ArrowDown') ? -12 : moving ? 10 : 0;
      const guided = target ? clamp((target.depth - tunnel.depth) * 1.8 + 3, 8, 32) : 0;
      speed += (manual + impulse + guided - speed) * Math.min(dt * 4.8, 1);
      impulse *= Math.exp(-dt * 1.75);
      tunnel.depth = Math.max(0, tunnel.depth + speed * dt);
      if (target && target.depth - tunnel.depth < 14) tunnel.faceMemory(target.index, clamp(dt * 4, 0, 1));
      if (target && tunnel.depth >= target.depth) {
        tunnel.depth = target.depth;
        target = null;
        speed = 0;
        setStatus('A fragment is close. Select Examine fragment or press E.');
      }
    }
    refreshDiscovery();
    if (now - lastSync > 48) {
      lastSync = now;
      const value = String(Math.round(tunnel.depth)).padStart(3, '0');
      if (find('dive-depth').value !== value) find('dive-depth').value = value;
      if (windows.size) broadcast();
    }
    tunnel.draw(0, projection);
    animation = requestAnimationFrame(animate);
  }

  return {
    setVisible(value) {
      if (visible === value) return;
      visible = value;
      cancelAnimationFrame(animation);
      previousFrame = 0;
      if (visible && current.length) animation = requestAnimationFrame(animate);
      else {
        setMenu(false);
        target = null;
        keys.clear();
        setMoving(false);
        gestures = room = false;
        headLook = null;
        clearRoomScan();
        camera.stop();
        setCameraButtons();
        roomTarget = initialRoom;
      }
    },
    clear() {
      cancelAnimationFrame(animation);
      current = [];
      sources = [];
      anchors = [];
      guide = null;
      target = null;
      nearby = null;
      find('memory-discover').hidden = true;
      closeMemory();
      if (projection) exitProjection();
      gestures = false;
      room = false;
      headLook = null;
      clearRoomScan();
      roomTarget = initialRoom;
      camera.stop();
      setCameraButtons();
      setMoving(false);
      clearClip();
      sendPrint();
    },
    load(strokes, artworks, structure) {
      cancelAnimationFrame(animation);
      clearClip();
      setMoving(false);
      keys.clear();
      clearRoomScan();
      current = strokes;
      sources = artworks;
      anchors = sources.map(({color, fragment}) => ({color, lines:fragment.lines}));
      target = null;
      closeMemory();
      guide = structure;
      tunnel.load(strokes, anchors, guide);
      tunnel.resetView();
      refreshDiscovery();
      find('dive-overview').setAttribute('aria-pressed','true');
      previousFrame = speed = impulse = 0;
      setStatus(overviewHelp);
      sendPrint();
      if (visible) animation = requestAnimationFrame(animate);
    },
  };
}

export function mountWall(side) {
  const canvas = find('wall-canvas');
  const notice = find('wall-notice');
  const tunnel = new Tunnel(canvas);
  const wall = side === 'left' ? -1 : 1;
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(busName) : null;
  let position = null;
  if (channel) {
    channel.onmessage = ({data}) => {
      if (data?.type === 'print') {
        tunnel.load(data.strokes, data.anchors || [], data.guide);
        notice.hidden = Boolean(data.strokes.length);
      } else if (data?.type === 'position') {
        position = {...data, received:performance.now()};
      }
    };
    channel.postMessage({type:'request'});
  }
  find('wall-fullscreen').onclick = () => document.documentElement.requestFullscreen?.().catch(() => {});
  find('wall-close').onclick = () => window.close();
  function render(now) {
    if (position) {
      tunnel.depth = Math.max(0, position.depth + position.speed * Math.min((now - position.received) / 1000, .12));
      tunnel.yaw = position.yaw;
      tunnel.pitch = position.pitch;
      tunnel.room = position.room;
      tunnel.inside = position.inside;
      tunnel.transition = position.inside ? 1 : 0;
      tunnel.orbitYaw = position.orbitYaw;
      tunnel.orbitPitch = position.orbitPitch;
    }
    tunnel.draw(wall, true);
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
}
