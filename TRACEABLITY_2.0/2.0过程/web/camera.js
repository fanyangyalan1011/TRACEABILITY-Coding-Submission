import {extract} from './contours.js';

const sdk = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const model = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const objectModel = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float32/1/efficientdet_lite0.tflite';
const limit = (n, min = -1, max = 1) => Math.min(max, Math.max(min, n));
const visiblePoint = (points, i, threshold = .48) => (points?.[i]?.visibility ?? 0) >= threshold;
let visionFiles;

function loadVision() {
  if (!visionFiles) {
    visionFiles = import(`${sdk}/vision_bundle.mjs`).then(async api => ({
      api, files:await api.FilesetResolver.forVisionTasks(`${sdk}/wasm`),
    })).catch(error => { visionFiles = null; throw error; });
  }
  return visionFiles;
}

export async function makePoseLandmarker() {
  const {api, files} = await loadVision();
  return api.PoseLandmarker.createFromOptions(files, {
    baseOptions:{modelAssetPath:model, delegate:'CPU'}, runningMode:'VIDEO', numPoses:1,
  });
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const angle = (a, b, c) => {
  const dot = (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) + (a.z - b.z) * (c.z - b.z);
  return dot / Math.max(1e-5, distance(a, b) * distance(b, c));
};

export class StrokeReader {
  constructor() {
    this.reset();
  }

  reset() {
    this.neutral = 0;
    this.lastStroke = -Infinity;
    this.lastReach = [false, false];
    this.previousSide = null;
    this.previousReach = -Infinity;
  }

  read(points, now) {
    const indices = [11, 12, 13, 14, 15, 16];
    if (!points || !indices.every(i => (points[i]?.visibility ?? 0) > .57)) {
      this.neutral = 0;
      this.lastReach = [false, false];
      this.previousSide = null;
      return null;
    }
    const [ls, rs, le, re, lw, rw] = indices.map(i => points[i]);
    const shoulder = distance(ls, rs);
    if (shoulder < .12) return null;
    const extended = angle(ls, le, lw) < -.53 && angle(rs, re, rw) < -.53;
    const separation = Math.abs(lw.x - rw.x) / shoulder;
    const forward = (ls.z - lw.z) / shoulder > .58 && (rs.z - rw.z) / shoulder > .58;
    const lift = lw.y < ls.y + shoulder * 1.12 && rw.y < rs.y + shoulder * 1.12;
    const shoulderSide = ls.x - rs.x;
    const open = separation > 2.3 &&
      (lw.x - ls.x) * shoulderSide > 0 && (rw.x - rs.x) * shoulderSide < 0;
    const bothArms = extended && lift && (forward || open);
    const reaches = [[ls, le, lw], [rs, re, rw]].map(([s, elbow, wrist]) =>
      wrist.y < s.y + shoulder * .80 && s.z - wrist.z > shoulder * .66 && angle(s, elbow, wrist) < -.47);
    const side = reaches.findIndex((value, i) => value && !this.lastReach[i]);
    this.lastReach = reaches;
    if (!bothArms) {
      this.neutral = Math.min(3, this.neutral + 1);
      if (side < 0) return null;
      const gap = now - this.previousReach;
      const alternating = !reaches[1 - side] && this.previousSide !== null &&
        side !== this.previousSide && gap > 170 && gap < 1450;
      this.previousSide = side;
      this.previousReach = now;
      if (!alternating || now - this.lastStroke < 470) return null;
      this.lastStroke = now;
      return 'Swim';
    }
    if (this.neutral < 2 || now - this.lastStroke < 470) return null;
    this.lastStroke = now;
    this.previousSide = null;
    this.neutral = 0;
    return open ? 'Sweep' : 'Reach';
  }
}

export class RoomCamera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.pending = null;
    this.pose = null;
    this.frame = -1;
    this.reader = new StrokeReader();
    this.head = new HeadLook();
    this.scanner = new RoomScanner();
    this.sampler = document.createElement('canvas');
    this.sampler.width = 24;
    this.sampler.height = 16;
    this.context = this.sampler.getContext('2d', {willReadFrequently: true});
  }

  async start() {
    if (this.stream) return;
    if (!this.pending) this.pending = this.open().finally(() => { this.pending = null; });
    await this.pending;
  }

  async open() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera requires localhost or HTTPS.');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {width: {ideal: 640}, height: {ideal: 480}, facingMode: 'user'}, audio: false,
    });
    this.stream = stream;
    this.video.srcObject = stream;
    try {
      await this.video.play();
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  async enableGestures() {
    await this.start();
    if (!this.pose) this.pose = await makePoseLandmarker();
    this.reader.reset();
    this.head.reset();
  }

  track(now) {
    if (!this.pose || this.video.readyState < 2 || this.video.currentTime === this.frame) return null;
    this.frame = this.video.currentTime;
    const result = this.pose.detectForVideo(this.video, now);
    return {
      stroke:this.reader.read(result.worldLandmarks[0], now),
      look:this.head.read(result.landmarks[0], result.worldLandmarks[0]),
    };
  }

  sample() {
    if (this.video.readyState < 2) return null;
    const {width, height} = this.sampler;
    this.context.drawImage(this.video, 0, 0, width, height);
    const {data} = this.context.getImageData(0, 0, width, height);
    const channels = [[], [], []];
    for (let y = 1; y < height - 1; y++) {
      for (const x of [1, 2, 3, 4, width - 5, width - 4, width - 3, width - 2]) {
        for (let i = 0; i < 3; i++) channels[i].push(data[(y * width + x) * 4 + i]);
      }
    }
    return channels.map(values => {
      values.sort((a, b) => a - b);
      return values[Math.floor(values.length / 2)];
    });
  }

  stop() {
    if (this.stream) this.stream.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.frame = -1;
    this.reader.reset();
    this.head.reset();
  }
}

export class HeadLook {
  constructor() { this.reset(); }

  reset() {
    this.neutral = null;
    this.samples = [];
  }

  read(points, world) {
    if (![0, 7, 8].every(i => visiblePoint(points, i, .42))) return null;
    const [nose, left, right] = [0, 7, 8].map(i => points[i]);
    const width = Math.hypot(left.x - right.x, left.y - right.y);
    if (width < .021) return null;
    const yaw = (nose.x - (left.x + right.x) / 2) / width;
    const pitch = (nose.y - (left.y + right.y) / 2) / width;
    const shoulders = [11,12].every(i => visiblePoint(world, i, .45))
      ? limit((world[11].z - world[12].z) / Math.max(.14, distance(world[11], world[12])))
      : this.neutral?.[2] ?? 0;
    if (!this.neutral) {
      this.samples.push([yaw, pitch, shoulders]);
      if (this.samples.length >= 8) this.neutral = [0, 1, 2].map(i => {
        const values = this.samples.map(sample => sample[i]).sort((a, b) => a - b);
        return (values[3] + values[4]) / 2;
      });
      return null;
    }
    const deadZone = (value, threshold) => Math.sign(value) * Math.max(0, Math.abs(value) - threshold);
    const headYaw = -deadZone(yaw - this.neutral[0], .075) * 3.1;
    const bodyYaw = deadZone(shoulders - this.neutral[2], .12) * .63;
    return {yaw:limit(headYaw + bodyYaw), pitch:limit(deadZone(pitch - this.neutral[1], .065) * 2.5)};
  }
}

const previewBones = [[7,0],[0,8],[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],
  [12,24],[23,24],[23,25],[25,27],[27,31],[24,26],[26,28],[28,32]];
const wholeBody = [0,11,12,13,14,15,16,23,24,25,26,27,28];

export function fullBodyInFrame(points) {
  return wholeBody.every(i => visiblePoint(points, i, .46) && points[i].x > .015 &&
    points[i].x < .985 && points[i].y > .012 && points[i].y < .99);
}

const referenceBase = {0:[.5,.14],7:[.45,.13],8:[.55,.13],11:[.39,.26],12:[.61,.26],
  23:[.44,.52],24:[.56,.52],25:[.4,.71],26:[.61,.71],27:[.35,.88],28:[.65,.88],31:[.30,.91],32:[.70,.91]};
const imitation = {
  open:{13:[.24,.28],14:[.76,.28],15:[.08,.23],16:[.92,.23]},
  reach:{13:[.30,.41],14:[.69,.18],15:[.36,.47],16:[.82,.075]},
  fold:{13:[.28,.40],14:[.72,.40],15:[.54,.37],16:[.46,.37]},
};

export function drawBodyGuide(ctx, width, height, points, bounds, modelName) {
  function draw(map, colour, thickness) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = thickness;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [from, to] of previewBones) {
      const a = map(from), b = map(to);
      if (!a || !b) continue;
      ctx.moveTo(...a);
      ctx.lineTo(...b);
    }
    ctx.stroke();
  }
  const reference = {...referenceBase, ...imitation[modelName]};
  const w = Math.min(bounds.width, bounds.height * .78);
  const x = bounds.x + (bounds.width - w) / 2;
  draw(i => reference[i] && [x + reference[i][0] * w, bounds.y + reference[i][1] * bounds.height],
    points ? '#e0b58f93' : '#e0b58fcc', Math.max(1.2, width / 310));
  if (points) draw(i => visiblePoint(points, i) && [
    bounds.x + (1 - points[i].x) * bounds.width, bounds.y + points[i].y * bounds.height,
  ], fullBodyInFrame(points) ? '#e3f7dd' : '#f5e4cf', Math.max(1.8, height / 205));
}

const categories = [
  ['chair', /\b(chair|stool|throne|armchair)\b/i], ['couch', /\b(couch|sofa|settee|chaise)\b/i],
  ['dining table', /\b(table|desk)\b/i], ['bench', /\bbench\b/i],
  ['person', /\b(sculpture|figure|figurine|statue|portrait|person|man|woman|body|human|dancer|torso|bust)\b/i],
  ['vase', /\b(vase|jar|urn)\b/i], ['bowl', /\bbowl\b/i], ['cup', /\b(cup|mug|goblet)\b/i],
  ['clock', /\b(clock|timepiece)\b/i], ['book', /\b(book|manuscript)\b/i],
  ['potted plant', /\b(plant|flowerpot)\b/i], ['bird', /\bbird\b/i],
  ['dog', /\bdog\b/i], ['cat', /\bcat\b/i], ['horse', /\bhorse\b/i],
];

export function roomCategory(artwork) {
  const subject = [artwork.title, artwork.objectType, artwork.label].filter(Boolean).join(' ');
  return categories.find(([, pattern]) => pattern.test(subject))?.[0] || null;
}

export function roomEntity(artwork, detections) {
  const name = roomCategory(artwork);
  if (!name) return null;
  return detections.filter(item => item.name === name && item.score >= (name === 'person' ? .55 : .49))
    .sort((a, b) => b.score - a.score)[0] || null;
}

// Compare open edge directions locally and across the crop. Orientation is unsigned,
// so the same physical shape can be traced in either direction.
function shapeSignature(paths) {
  const bins = new Float64Array(30);
  let length = 0;
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i], [px, py] = path[i - 1];
      const span = Math.hypot(x - px, y - py);
      const direction = (Math.atan2(y - py, x - px) + Math.PI) % Math.PI;
      const bucket = Math.min(5, Math.floor(direction * 6 / Math.PI));
      const cell = Number(x + px > 0) + 2 * Number(y + py > 0);
      bins[bucket] += span;
      bins[6 + cell * 6 + bucket] += span * .62;
      length += span;
    }
  }
  const norm = Math.hypot(...bins);
  return length >= .22 && norm ? bins.map(value => value / norm) : null;
}

export function roomShape(reference, windows) {
  const origin = shapeSignature(reference);
  if (!origin) return null;
  let best = null;
  for (const {paths, box} of windows) {
    const shape = shapeSignature(paths);
    if (!shape) continue;
    const score = shape.reduce((sum, value, i) => sum + value * origin[i], 0);
    if (score >= .71 && (!best || score > best.score)) best = {box, score};
  }
  return best;
}

class RoomScanner {
  constructor() {
    this.detector = null;
  }

  async openDetector() {
    if (this.detector) return this.detector;
    const {api, files} = await loadVision();
    this.detector = await api.ObjectDetector.createFromOptions(files, {
      baseOptions:{modelAssetPath:objectModel, delegate:'CPU'}, runningMode:'IMAGE',
      scoreThreshold:.32, maxResults:20,
    });
    return this.detector;
  }

  async capture(video) {
    if (video.readyState < 2) await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('The camera has not produced a frame.')), 2000);
      video.addEventListener('loadeddata', () => { clearTimeout(timeout); resolve(); }, {once:true});
    });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async analyse(canvas) {
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    const windows = [];
    for (const fraction of [.48, .68]) {
      const w = Math.round(canvas.width * fraction), h = Math.round(canvas.height * fraction);
      for (const px of [0, .5, 1]) {
        for (const py of [0, .5, 1]) {
          const x = Math.round((canvas.width - w) * px), y = Math.round((canvas.height - h) * py);
          const patch = ctx.getImageData(x, y, w, h);
          windows.push({box:{x,y,w,h}, paths:extract(patch, 'photo', 46).map(stroke => stroke.points)});
        }
      }
    }
    let detected = [];
    let modelAvailable = true;
    try {
      const detector = await this.openDetector();
      detected = detector.detect(canvas).detections.flatMap(detection => {
        const [category] = detection.categories;
        if (!category) return [];
        const {originX,originY,width,height} = detection.boundingBox;
        return [{name:category.categoryName, score:category.score, box:{x:originX,y:originY,w:width,h:height}}];
      });
    } catch {
      modelAvailable = false;
    }
    return {image:canvas.toDataURL('image/jpeg', .76), width:canvas.width, height:canvas.height,
      windows, detected, modelAvailable};
  }
}
