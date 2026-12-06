const traceSpace = (() => {
  const movieDuration = 15;
  const spiralStart = 5.8;
  const movieEntry = .16;
  const get = id => document.getElementById(id);
  const canvas = get('traceSpace');
  const ctx = canvas.getContext('2d');
  const slider = get('traceWalk');
  const sources = get('traceSources');
  const controls = {
    path: get('tracePath'), overview: get('traceOverview'), across: get('traceAcross')
  };
  let space = null, selected = null, mode = 'path', yaw = 0, pitch = -.14;
  let drag = null, frame = null, batches = [], recording = null;
  const movieButton = get('traceMovie');
  const movieStatus = get('traceMovieStatus');
  const moviePlayer = get('traceMoviePlayer');
  const movieDownload = get('traceMovieDownload');
  let movieUrl = null;
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit = a => { const length = Math.hypot(...a); return a.map(x => x/length); };

  function setMode(next) {
    mode = next;
    yaw = next === 'path' ? 0 : next === 'overview' ? .10 : -1.06;
    pitch = next === 'across' ? -.46 : next === 'path' ? 0 : -Math.PI/2+.001;
    for (const [key, button] of Object.entries(controls)) {
      button.setAttribute('aria-pressed',String(key === next));
    }
    schedule();
  }

  function schedule() {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => { frame = null; draw(); });
  }

  function draw() {
    if (!space || !ctx || !canvas.clientWidth) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const scale = Math.min(devicePixelRatio,2);
    canvas.width = Math.round(width*scale);
    canvas.height = Math.round(height*scale);
    ctx.setTransform(scale,0,0,scale,0,0);
    const forward = mode === 'across'
      ? [Math.cos(pitch)*Math.cos(yaw),Math.cos(pitch)*Math.sin(yaw),Math.sin(pitch)]
      : [Math.sin(yaw)*Math.cos(pitch), Math.cos(yaw)*Math.cos(pitch), Math.sin(pitch)];
    const travel = Number(slider.value)/100;
    if (mode === 'path') {
      const pose = routePose(travel);
      const up = cross(pose.right,pose.forward);
      const look = unit(pose.forward.map((value,i) =>
        value*Math.cos(yaw)*Math.cos(pitch)+pose.right[i]*Math.sin(yaw)*Math.cos(pitch)+up[i]*Math.sin(pitch)));
      const right = unit(cross(look,up));
      render(ctx,width,height,pose.eye,look,0,selected,.85,right);
    } else {
      render(ctx,width,height,forward.map(component => -23*component),forward,
             mode === 'overview' ? 1 : 0,selected,1.65);
    }
  }

  function render(context,width,height,eye,forward,flat,highlight,focalScale,routeRight,
                  modelBatches=batches,marks=[]) {
    context.fillStyle = '#f1efe9';
    context.fillRect(0,0,width,height);
    const right = routeRight || unit(cross(forward,[0,1,0]));
    const up = cross(right,forward);
    const focal = Math.min(width,height)*focalScale;
    const ortho = Math.min(width/11,height/12.4);
    function append(path) {
      let connected = false;
      for (const vertex of path) {
        const offset = vertex.map((value,i) => value-eye[i]);
        const depth = dot(offset,forward);
        if (depth < .24) { connected = false; continue; }
        const magnification = flat*ortho+(1-flat)*focal/depth;
        const x = width/2+dot(offset,right)*magnification;
        const y = height/2-dot(offset,up)*magnification;
        if (connected) context.lineTo(x,y);
        else context.moveTo(x,y);
        connected = true;
      }
    }
    for (const batch of modelBatches) {
      const faded = highlight && highlight !== batch.source;
      context.strokeStyle = batch.color;
      context.lineWidth = highlight === batch.source ? 1.2 : .46 + batch.band*.115;
      context.globalAlpha = faded ? .06 : batch.opacity;
      context.beginPath();
      for (const path of batch.paths) append(path);
      context.stroke();
    }
    context.globalAlpha = 1;
    if (marks.length) {
      context.beginPath();
      for (const mark of marks) append(mark);
      context.strokeStyle = '#fff3d9';
      context.lineWidth = 4.2;
      context.stroke();
      context.strokeStyle = '#d55315';
      context.lineWidth = 2.5;
      context.stroke();
    }
  }

  function prepareBatches(data) {
    const grouped = new Map();
    for (const item of data.sources) {
      data.paths[item.id].forEach((path,index) => {
        const [,opacity,band,color] = data.styles[item.id][index];
        const weight = Math.max(1,Math.round(opacity*8));
        const key = [item.id,color,weight,band].join('/');
        if (!grouped.has(key)) {
          grouped.set(key,{source:item.id,color,opacity:weight/8,band,paths:[]});
        }
        grouped.get(key).paths.push(path);
      });
    }
    return [...grouped.values()].sort((a,b) => a.band-b.band);
  }

  const ease = x => x*x*(3-2*x);
  const blend = (a,b,t) => a.map((value,index) => value+(b[index]-value)*t);
  function routePose(progress,model=space) {
    const index = Math.max(0,Math.min(1,progress))*(model.route.length-1);
    const a = model.route[Math.floor(index)], b = model.route[Math.ceil(index)];
    const t = index-Math.floor(index);
    const eye = blend(a.eye,b.eye,t);
    const forward = unit(blend(a.forward,b.forward,t));
    const lateral = blend(a.right,b.right,t);
    const adjustment = dot(lateral,forward);
    const right = unit(lateral.map((value,i) => value-adjustment*forward[i]));
    return {eye,forward,right};
  }

  function movieRoutePose(progress) {
    const stop = .68;
    const end = routePose(stop);
    const side = Math.sign(-end.eye[0]*end.right[0]-(end.eye[1]+.2)*end.right[1]) || 1;
    const pose = routePose(movieEntry+(stop-movieEntry)*progress);
    const turn = ease(Math.max(0,Math.min(1,(progress-.24)/.68)));
    const angle = side*(.12*Math.sin(Math.PI*2*progress)+.82*turn);
    const up = cross(pose.right,pose.forward);
    const forward = unit(pose.forward.map((value,i) =>
      value*Math.cos(angle)+pose.right[i]*Math.sin(angle)));
    return {...pose,forward,right:unit(cross(forward,up))};
  }

  function movieFrame(context, seconds, print) {
    const width = context.canvas.width, height = context.canvas.height;
    const front = [0,0,27], oblique = [12,-5,15], entry = movieRoutePose(0);
    let eye, forward, right;
    if (seconds < 4.6) {
      eye = blend(front,oblique,ease(Math.max(0,(seconds-.45)/4.15)));
      forward = unit(eye.map(value => -value));
    } else if (seconds < spiralStart) {
      const t = ease((seconds-4.6)/(spiralStart-4.6));
      eye = blend(oblique,entry.eye,t);
      forward = unit(blend(unit(oblique.map(value => -value)),entry.forward,t));
      const lateral = blend(unit(cross(forward,[0,1,0])),entry.right,t);
      right = unit(lateral.map((value,i) => value-dot(lateral,forward)*forward[i]));
    } else {
      ({eye,forward,right} = movieRoutePose(Math.min(1,(seconds-spiralStart)/(movieDuration-spiralStart))));
    }
    const flat = 1-ease(Math.min(1,Math.max(0,(seconds-.45)/1.7)));
    const focal = 1.32-.47*ease(Math.max(0,Math.min(1,(seconds-4.6)/(spiralStart-4.6))));
    render(context,width,height,eye,forward,flat,null,focal,right);
    if (seconds < 2 && print.complete && print.naturalWidth) {
      const scale = Math.min(width/print.naturalWidth,height/print.naturalHeight)*.94;
      const w = print.naturalWidth*scale, h = print.naturalHeight*scale;
      context.globalAlpha = 1-ease(Math.max(0,(seconds-.55)/1.45));
      context.fillStyle = '#f1efe9';
      context.fillRect(0,0,width,height);
      context.drawImage(print,(width-w)/2,(height-h)/2,w,h);
      context.globalAlpha = 1;
    }
  }

  function clearMovie() {
    if (recording && recording.state !== 'inactive') recording.stop();
    recording = null;
    if (movieUrl) URL.revokeObjectURL(movieUrl);
    movieUrl = null;
    moviePlayer.pause();
    moviePlayer.removeAttribute('src');
    moviePlayer.load();
    movieDownload.removeAttribute('href');
    moviePlayer.hidden = movieDownload.hidden = true;
    movieStatus.textContent = '';
    movieButton.disabled = false;
  }

  movieButton.onclick = () => {
    if (!space || recording) return;
    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      movieStatus.textContent = 'Video export needs a browser with canvas recording support.';
      return;
    }
    clearMovie();
    const output = document.createElement('canvas');
    output.width = 960;
    output.height = 540;
    const context = output.getContext('2d');
    const print = get('spatialPreview');
    movieFrame(context,0,print);
    const stream = output.captureStream(24);
    try {
      const mimeType = ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/mp4']
        .find(type => MediaRecorder.isTypeSupported(type));
      recording = new MediaRecorder(stream,mimeType ? {mimeType,videoBitsPerSecond:6500000} : {});
    } catch {
      stream.getTracks().forEach(track => track.stop());
      movieStatus.textContent = 'This browser could not start video recording.';
      return;
    }
    const recorder = recording;
    const parts = [];
    movieButton.disabled = true;
    recorder.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
    recorder.onstop = () => {
      stream.getTracks().forEach(track => track.stop());
      if (recording !== recorder) return;
      recording = null;
      movieButton.disabled = false;
      if (!parts.length) {
        movieStatus.textContent = 'No video was recorded. Try again with this tab visible.';
        return;
      }
      const mp4 = recorder.mimeType.startsWith('video/mp4');
      movieUrl = URL.createObjectURL(new Blob(parts,{type:mp4 ? 'video/mp4' : 'video/webm'}));
      moviePlayer.src = movieDownload.href = movieUrl;
      movieDownload.download = `Tracing-Memories.${mp4 ? 'mp4' : 'webm'}`;
      moviePlayer.hidden = movieDownload.hidden = false;
      movieStatus.textContent = 'Tracing Memories is ready.';
    };
    recorder.onerror = () => {
      clearMovie();
      movieStatus.textContent = 'The recording failed. Try again with this tab visible.';
    };
    recorder.start();
    const start = performance.now();
    movieStatus.textContent = `Recording Tracing Memories… 0 / ${movieDuration} s`;
    let last = -1;
    function tick(now) {
      if (recording !== recorder || recorder.state !== 'recording') return;
      const seconds = (now-start)/1000;
      const step = Math.floor(seconds*24);
      if (step !== last) {
        movieFrame(context,Math.min(seconds,movieDuration),print);
        if (Math.floor(last/24) !== Math.floor(seconds)) {
          movieStatus.textContent = `Recording Tracing Memories… ${Math.min(movieDuration,Math.floor(seconds))} / ${movieDuration} s`;
        }
        last = step;
      }
      if (seconds < movieDuration) requestAnimationFrame(tick);
      else recorder.stop();
    }
    requestAnimationFrame(tick);
  };

  function show(next) {
    clearMovie();
    space = next;
    batches = space ? prepareBatches(space) : [];
    selected = null;
    sources.replaceChildren();
    if (!space) return;
    slider.value = '0';
    for (const item of space.sources) {
      const row = document.createElement('div');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'quiet';
      button.setAttribute('aria-pressed','false');
      const chip = document.createElement('span');
      chip.className = 'trace-swatch';
      chip.style.backgroundColor = item.color;
      chip.setAttribute('aria-hidden','true');
      button.append(chip,`${item.title} · ${item.museum}${item.type ? ' · '+item.type : ''}`);
      button.onclick = () => {
        selected = selected === item.id ? null : item.id;
        for (const other of sources.querySelectorAll('button')) {
          other.setAttribute('aria-pressed',String(other === button && selected !== null));
        }
        schedule();
      };
      row.append(button);
      if (/^https?:\/\//i.test(item.url)) {
        const link = document.createElement('a');
        link.href = item.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Collection record ↗';
        link.setAttribute('aria-label',`Collection record for ${item.title}`);
        row.append(link);
      }
      sources.append(row);
    }
    setMode('overview');
  }

  for (const [key, button] of Object.entries(controls)) button.onclick = () => setMode(key);
  slider.oninput = () => { if (mode !== 'path') setMode('path'); else schedule(); };
  canvas.onpointerdown = event => {
    drag = [event.clientX,event.clientY];
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = event => {
    if (!drag) return;
    yaw += (event.clientX-drag[0])*.009;
    pitch = Math.max(-1.569,Math.min(1.42,pitch+(event.clientY-drag[1])*.009));
    drag = [event.clientX,event.clientY];
    schedule();
  };
  canvas.onlostpointercapture = () => { drag = null; };
  new ResizeObserver(schedule).observe(canvas);
  const dialog = get('memoriesDialog');
  const viewCanvas = get('memoriesCanvas');
  const viewContext = viewCanvas.getContext('2d');
  const viewSlider = get('memoriesWalk');
  let model = null, modelBatches = [], viewFrame = null, viewDrag = null;
  let viewMode = 'path', viewYaw = 0, viewPitch = 0, orbitDistance = 22;

  function scheduleModel() {
    if (viewFrame !== null || !dialog.open || !model) return;
    viewFrame = requestAnimationFrame(() => {
      viewFrame = null;
      if (!dialog.open || !model) return;
      const width = viewCanvas.clientWidth, height = viewCanvas.clientHeight;
      const scale = Math.min(devicePixelRatio,2);
      viewCanvas.width = Math.round(width*scale);
      viewCanvas.height = Math.round(height*scale);
      viewContext.setTransform(scale,0,0,scale,0,0);
      if (viewMode === 'path') {
        const pose = routePose(Number(viewSlider.value)/100,model);
        const up = cross(pose.right,pose.forward);
        const forward = unit(pose.forward.map((value,i) =>
          value*Math.cos(viewYaw)*Math.cos(viewPitch)+pose.right[i]*Math.sin(viewYaw)*Math.cos(viewPitch)+up[i]*Math.sin(viewPitch)));
        render(viewContext,width,height,pose.eye,forward,0,null,1,unit(cross(forward,up)),modelBatches,model.marks);
      } else {
        const forward = [Math.cos(viewPitch)*Math.cos(viewYaw),Math.cos(viewPitch)*Math.sin(viewYaw),Math.sin(viewPitch)];
        render(viewContext,width,height,forward.map(value => -orbitDistance*value),forward,
               0,null,1.42,null,modelBatches,model.marks);
      }
    });
  }

  function modelMode(next) {
    if (next !== viewMode) {
      viewMode = next;
      viewYaw = next === 'path' ? 0 : -1.06;
      viewPitch = next === 'path' ? 0 : -.46;
    }
    get('memoriesPath').setAttribute('aria-pressed',String(next === 'path'));
    get('memoriesOrbit').setAttribute('aria-pressed',String(next === 'orbit'));
    scheduleModel();
  }

  function openModel(data) {
    model = data;
    modelBatches = prepareBatches(data);
    viewSlider.value = '13';
    viewYaw = viewPitch = 0;
    orbitDistance = 22;
    get('memoriesStatus').textContent = `Blender model · ${data.query}`;
    dialog.showModal();
    modelMode('path');
  }

  get('closeMemories').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { model = null; modelBatches = []; });
  get('memoriesPath').onclick = () => modelMode('path');
  get('memoriesOrbit').onclick = () => modelMode('orbit');
  viewSlider.oninput = () => modelMode('path');
  viewCanvas.onkeydown = event => {
    if (!['ArrowUp','ArrowRight','ArrowDown','ArrowLeft'].includes(event.key)) return;
    event.preventDefault();
    viewSlider.value = Math.min(100,Math.max(0,Number(viewSlider.value)+
      (event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 2 : -2)));
    modelMode('path');
  };
  viewCanvas.onpointerdown = event => {
    viewDrag = [event.clientX,event.clientY];
    viewCanvas.setPointerCapture(event.pointerId);
  };
  viewCanvas.onpointermove = event => {
    if (!viewDrag) return;
    viewYaw += (event.clientX-viewDrag[0])*.008;
    viewPitch = Math.max(-1.48,Math.min(1.48,viewPitch+(event.clientY-viewDrag[1])*.008));
    viewDrag = [event.clientX,event.clientY];
    scheduleModel();
  };
  viewCanvas.onlostpointercapture = () => { viewDrag = null; };
  viewCanvas.addEventListener('wheel',event => {
    if (viewMode !== 'orbit') return;
    event.preventDefault();
    orbitDistance = Math.min(40,Math.max(6,orbitDistance*Math.exp(event.deltaY*.001)));
    scheduleModel();
  },{passive:false});
  new ResizeObserver(scheduleModel).observe(viewCanvas);
  return {show,openModel};
})();
