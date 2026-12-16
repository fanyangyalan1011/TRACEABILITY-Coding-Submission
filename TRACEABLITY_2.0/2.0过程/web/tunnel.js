import {displayInk} from './contours.js';

const cycle = 180;
const segments = 12;
const defaultRoom = [40, 61, 68];
const tau = Math.PI * 2;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const mod = (n, d) => ((n % d) + d) % d;

function makeLayers(strokes) {
  return Array.from({length: segments}, (_, index) => {
    const phase = index * 2.39996;
    const radius = 10.2 + Math.sin(index * 2.17) * 1.4;
    const paths = [];
    for (let i = 0; i < strokes.length; i++) {
      const stroke = strokes[i];
      const ink = displayInk(stroke.color);
      // Leave some panels almost empty and carry the stronger ink across the intervals.
      if ((i + index * 13) % 5 >= (ink.accent ? 4 : 2)) continue;
      const points = stroke.points.map(([x, y]) => {
        const angle = phase + x * 3;
        const r = radius + .8 * Math.cos(y * 5 + x);
        return [r * Math.cos(angle), r * Math.sin(angle), y * 17 + x * 2];
      });
      paths.push({points, ...ink});
    }
    return paths;
  });
}

export class Tunnel {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', {alpha: false});
    this.depth = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.room = defaultRoom.slice();
    this.layers = [];
  }

  load(strokes) {
    this.layers = makeLayers(strokes);
  }

  steer(dx, dy) {
    this.yaw = clamp(this.yaw + dx, -1.1, 1.1);
    this.pitch = clamp(this.pitch + dy, -.62, .62);
  }

  size() {
    const {clientWidth, clientHeight} = this.canvas;
    const ratio = Math.min(devicePixelRatio, 1.75);
    if (!clientWidth || !clientHeight) return [0, 0];
    const w = Math.round(clientWidth * ratio), h = Math.round(clientHeight * ratio);
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.context.setTransform(w / clientWidth, 0, 0, h / clientHeight, 0, 0);
    return [clientWidth, clientHeight];
  }

  draw(wall = 0, projection = false) {
    const [w, h] = this.size();
    if (!w) return;
    const {context: ctx, room} = this;
    const yaw = this.yaw + wall * Math.PI * .39;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const focal = projection ? w * .5 : Math.min(w, h * 1.6) * .62;
    const centerX = w / 2, centerY = h / 2;
    const roomRgb = room.map(x => Math.round(x));
    const halo = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, Math.hypot(w, h) * .57);
    halo.addColorStop(0, '#030405');
    halo.addColorStop(.29, '#06080d');
    halo.addColorStop(.67, `rgb(${roomRgb.map(x => 7 + Math.round(x * .15)).join(' ')})`);
    halo.addColorStop(1, `rgb(${roomRgb.map(x => 5 + Math.round(x * .055)).join(' ')})`);
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);
    this.drawAtmosphere(w, h);
    if (!this.layers.length) return;

    const offset = mod(this.depth, cycle);
    const spacing = cycle / segments;
    // Draw far to near, with a near-plane break that never joins opposite stroke ends.
    const anchor = Math.floor(offset / spacing);
    for (let i = anchor + segments; i >= anchor - 1; i--) {
      const distance = i * spacing - offset;
      const fadeFar = clamp((165 - distance) / 75, 0, 1);
      const fadeNear = clamp((distance + 12) / 16, 0, 1);
      if (fadeFar * fadeNear === 0) continue;
      for (const {points, hue, saturation, accent} of this.layers[mod(i, segments)]) {
        const ambientHue = (Math.atan2(Math.sqrt(3) * (room[1] - room[2]),
          2 * room[0] - room[1] - room[2]) * 180 / Math.PI + 360) % 360;
        const light = accent ? 73 : 64;
        ctx.strokeStyle = `hsl(${accent ? hue : ambientHue} ${accent ? saturation : 27}% ${light}%)`;
        ctx.globalAlpha = fadeFar * fadeNear * (accent ? .94 : .49);
        ctx.lineWidth = (accent ? 1.56 : .84) * clamp(1.2 - distance / 180, .55, 1.22);
        ctx.beginPath();
        let pen = false;
        for (const [x, y, shift] of points) {
          const z = distance + shift;
          const tx = x * cy - z * sy, tz = x * sy + z * cy;
          const ty = y * cp - tz * sp, depth = y * sp + tz * cp;
          if (depth < 1.45) {
            pen = false;
            continue;
          }
          const k = focal / depth;
          if (pen) ctx.lineTo(centerX + tx * k, centerY + ty * k);
          else ctx.moveTo(centerX + tx * k, centerY + ty * k);
          pen = true;
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  drawAtmosphere(w, h) {
    const {context: ctx, depth: position} = this;
    const scale = Math.max(w, h);
    ctx.fillStyle = '#d2c4a4';
    for (let i = 1; i <= 85; i++) {
      const angle = i * 2.39996;
      const depth = mod(i * 17.103 - position * .85, 160) + 5;
      const spread = scale * (11 + i % 11) / depth;
      const x = w * .5 + Math.cos(angle) * spread;
      const y = h * .5 + Math.sin(angle) * spread;
      ctx.globalAlpha = .12 * clamp(1 - depth / 170, 0, 1);
      ctx.fillRect(x, y, depth < 40 ? 1.4 : .8, depth < 40 ? 1.4 : .8);
    }
    ctx.globalAlpha = 1;
  }
}
