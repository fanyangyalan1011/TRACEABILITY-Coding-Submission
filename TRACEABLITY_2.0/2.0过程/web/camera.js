const sdk = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const model = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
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
  }

  read(points, now) {
    const indices = [11, 12, 13, 14, 15, 16];
    if (!points || !indices.every(i => (points[i]?.visibility ?? 0) > .57)) {
      this.neutral = 0;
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
    if (!(extended && lift && (forward || open))) {
      this.neutral = Math.min(3, this.neutral + 1);
      return null;
    }
    if (this.neutral < 2 || now - this.lastStroke < 470) return null;
    this.lastStroke = now;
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
    if (!this.pose) {
      const {FilesetResolver, PoseLandmarker} = await import(`${sdk}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(`${sdk}/wasm`);
      this.pose = await PoseLandmarker.createFromOptions(files, {
        baseOptions: {modelAssetPath: model, delegate: 'CPU'}, runningMode: 'VIDEO', numPoses: 1,
      });
    }
    await this.start();
    this.reader.reset();
  }

  track(now) {
    if (!this.pose || this.video.readyState < 2 || this.video.currentTime === this.frame) return null;
    this.frame = this.video.currentTime;
    const result = this.pose.detectForVideo(this.video, now);
    return this.reader.read(result.worldLandmarks[0], now);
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
  }
}
