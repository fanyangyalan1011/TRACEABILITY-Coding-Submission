import {displayInk} from './contours.js';

const length = 116;
const entrance = 22;
const tau = Math.PI * 2;
const defaultRoom = [40, 61, 68];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const mod = (number, size) => ((number % size) + size) % size;
const fract = number => number - Math.floor(number);
const noise = seed => fract(Math.sin(seed * 78.233) * 43758.5453);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const subtract = (a, b) => a.map((value, i) => value - b[i]);
const unit = vector => {
  const norm = Math.hypot(...vector) || 1;
  return vector.map(value => value / norm);
};

const depthTiers = 8;
const inkBands = 14;

function route(z, guide) {
  const waypoints = guide?.waypoints;
  if (!waypoints?.length) return [0, 0, z];
  const phase = mod(z, length) / length;
  const count = waypoints.length;
  const i = phase < .78 ? phase / .78 * (count - 1) : count - 1 + (phase - .78) / .22;
  const index = Math.min(count - 1, Math.floor(i));
  const start = waypoints[index], end = waypoints[(index + 1) % count];
  const t = i - index;
  const smooth = t * t * (3 - 2 * t);
  return [(start.x + (end.x - start.x) * smooth) * 42,
    (start.y + (end.y - start.y) * smooth) * 35, z];
}

export function depthInk(distance) {
  const z = Math.max(1.5, distance);
  return {
    opacity:.94 * Math.exp(-z / 35) + .014,
    width:.55 + 1.07 * Math.exp(-z / 24),
  };
}

function structuralLines(guide) {
  if (!guide?.paths.length) return [];
  const forms = [];
  for (const [i, anchor] of guide.waypoints.entries()) {
    const z = 5 + i / Math.max(1, guide.waypoints.length - 1) * (length * .78 - 5);
    const [cx, cy] = route(z, guide);
    const side = i % 3 === 1 ? -1 : 1;
    const nearby = guide.paths.filter(path => {
      const [x,y] = path[Math.floor(path.length / 2)];
      return Math.hypot(x - anchor.x, y - anchor.y) < .24;
    }).sort((a, b) => b.length - a.length).slice(0, 17);
    for (const path of nearby) {
      const points = path.map(([x,y]) => {
        const shiftX = x - anchor.x, shiftY = y - anchor.y;
        return [cx + side * 8.9 + shiftX * 25, cy + shiftY * 23, z + shiftX * 25 + shiftY * 10];
      });
      forms.push({points, center:points[Math.floor(points.length / 2)], band:13});
    }
  }
  return forms;
}

function makeVolume(strokes, guide) {
  const volume = [];
  for (const [i, stroke] of strokes.entries()) {
    const {hue, accent} = displayInk(stroke.color);
    const band = Math.round(hue / 30) % 12;
    // Re-impress the same PNG lines at staggered depths. From outside, all the ink
    // reads as a single volume. Only the space around the camera path is cleared.
    for (let copy = 0; copy < 3; copy++) {
      const seed = i + copy * 7123 + 1;
      const z = 5 + noise(seed) * (length - 10);
      const aperture = cropDepth(z);
      const dx = (noise(seed + 1) - .5) * 7;
      const dy = (noise(seed + 2) - .5) * 8;
      const points = stroke.points.map(([px, py]) => {
        let x = px * 83 * aperture + dx;
        let y = py * 76 * aperture + dy;
        const pz = z + px * 13 + py * 7;
        const [cx, cy] = route(pz, guide);
        const radius = Math.hypot(x - cx, y - cy);
        const clearance = 6.5 + 1.35 * Math.sin(pz * .22);
        if (radius < clearance) {
          const angle = radius > .001 ? Math.atan2(y - cy, x - cx) : seed * 2.4;
          x = cx + Math.cos(angle) * clearance;
          y = cy + Math.sin(angle) * clearance;
        }
        return [x, y, pz];
      });
      volume.push({points, center:points[Math.floor(points.length / 2)], band:accent ? band : 12});
    }
  }
  return [...volume, ...structuralLines(guide)];
}

function cropDepth(z) {
  return .90 + .10 * Math.sin(Math.PI * z / length);
}

export class Tunnel {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', {alpha:false});
    this.depth = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.orbitYaw = -.48;
    this.orbitPitch = .25;
    this.inside = false;
    this.freeLook = false;
    this.echo = null;
    this.transition = 0;
    this.room = defaultRoom.slice();
    this.volume = [];
    this.guide = null;
    this.memories = [];
  }

  load(strokes, fragments = [], guide = null) {
    this.guide = guide;
    this.volume = makeVolume(strokes, guide);
    this.memories = fragments.map((fragment, i) => {
      const z = 13 + (length - 24) * (i + .55) / fragments.length;
      const side = i % 2 ? 1 : -1;
      const [x, y] = route(z, this.guide);
      return {...fragment, index:i, x:x + side * (7.4 + i % 3), y:y + (i % 3 - 1) * 3.3, z};
    });
  }

  resetView() {
    this.depth = this.yaw = this.pitch = this.transition = 0;
    this.inside = false;
    this.orbitYaw = -.48;
    this.orbitPitch = .25;
  }

  steer(dx, dy) {
    if (!this.inside) {
      this.orbitYaw += dx;
      this.orbitPitch = clamp(this.orbitPitch + dy, -.75, .75);
      return;
    }
    this.yaw = this.freeLook ? mod(this.yaw + dx + Math.PI, tau) - Math.PI : clamp(this.yaw + dx, -1.15, 1.15);
    const vertical = this.freeLook ? 1.12 : .68;
    this.pitch = clamp(this.pitch + dy, -vertical, vertical);
  }

  nextMemory() {
    const position = this.depth - entrance;
    const lap = Math.floor(position / length);
    for (const turn of [lap, lap + 1]) {
      for (const memory of this.memories) {
        const target = turn * length + memory.z - 8 + entrance;
        if (target > this.depth + 2) return {index:memory.index, depth:target};
      }
    }
    return null;
  }

  faceMemory(index, amount) {
    const memory = this.memories[index];
    if (!memory) return;
    const z = mod(this.depth - entrance, length);
    const eye = route(z, this.guide);
    const base = unit(subtract(route(z + 11, this.guide), eye));
    const projectedZ = memory.z + length * Math.round((z - memory.z) / length);
    const ahead = unit(subtract([memory.x, memory.y, projectedZ], eye));
    const yaw = Math.atan2(ahead[0], ahead[2]) - Math.atan2(base[0], base[2]);
    const pitch = Math.asin(ahead[1]) - Math.asin(base[1]);
    this.yaw += (clamp(yaw, -1.1, 1.1) - this.yaw) * amount;
    this.pitch += (clamp(pitch, -.6, .6) - this.pitch) * amount;
  }

  nearbyMemory() {
    if (!this.inside || this.depth < entrance || this.transition < .92) return null;
    const z = mod(this.depth - entrance, length);
    let nearest = null;
    let closest = 13;
    for (const memory of this.memories) {
      const gap = mod(memory.z - z + length / 2, length) - length / 2;
      const score = Math.abs(gap - 6);
      if (score < closest) {
        nearest = memory.index;
        closest = score;
      }
    }
    return nearest;
  }

  pose(wall) {
    const center = [0, 0, length * .48];
    const yaw = this.orbitYaw + wall * 1.08;
    const distance = 175;
    const outer = [
      center[0] + Math.sin(yaw) * distance * Math.cos(this.orbitPitch),
      center[1] - Math.sin(this.orbitPitch) * distance,
      center[2] - Math.cos(yaw) * distance * Math.cos(this.orbitPitch),
    ];
    // Inside the cloud the camera follows the void cut through the same ink.
    const travel = this.depth - entrance;
    const localDepth = travel < 0 ? travel : mod(travel, length);
    const t = wall === 0 ? this.transition : (this.inside ? 1 : 0);
    const inner = route(localDepth, this.guide);
    const aim = route(localDepth + 11, this.guide);
    const base = unit(subtract(aim, inner));
    const innerYaw = Math.atan2(base[0], base[2]) + this.yaw + wall * 1.13;
    const innerPitch = Math.asin(base[1]) + this.pitch;
    const direction = [Math.sin(innerYaw) * Math.cos(innerPitch), Math.sin(innerPitch),
      Math.cos(innerYaw) * Math.cos(innerPitch)];
    const position = outer.map((value, i) => value * (1 - t) + inner[i] * t);
    const forward = unit(unit(subtract(center, outer)).map((value, i) => value * (1 - t) + direction[i] * t));
    const right = unit(cross(forward, [0, -1, 0]));
    return {position, forward, right, down:cross(forward, right), localDepth, t, wall};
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
    this.atmosphere(w, h);
    if (!this.volume.length) return;
    const {context:ctx, room} = this;
    const pose = this.pose(wall);
    const {position, forward, right, down, localDepth, t} = pose;
    const overviewFocal = Math.min(w * 1.24, h * 1.42);
    const detailFocal = projection ? w * .5 : Math.min(w, h * 1.6) * .80;
    const focal = overviewFocal * (1 - t) + detailFocal * t;
    const halfW = w / 2, halfH = h / 2;
    const relative = (point, offset) => [point[0] - position[0], point[1] - position[1], point[2] + offset - position[2]];
    const onScreen = (v, z) => [halfW + dot(v, right) * focal / z, halfH + dot(v, down) * focal / z];
    const groups = Array.from({length:depthTiers * inkBands}, () => []);
    const shifts = t > .92 && this.depth >= entrance ? [-length, 0, length] : [0];
    // Depth buckets batch strokes without averaging away the gaps between them.
    for (const offset of shifts) {
      for (const line of this.volume) {
        const along = line.center[2] + offset - localDepth;
        if (t > .92 && (along < -29 || along > length * .94)) continue;
        const v = relative(line.center, offset);
        const z = dot(v, forward);
        if (z < 1.8 || z > 280) continue;
        const [x, y] = onScreen(v, z);
        if (x < -95 || x > w + 95 || y < -95 || y > h + 95) continue;
        const tier = t < .45 ? clamp(Math.floor((z - 92) / 23), 0, depthTiers - 1)
          : clamp(Math.floor(z / 13), 0, depthTiers - 1);
        groups[tier * inkBands + line.band].push({points:line.points, offset});
      }
    }
    const ambientHue = mod(Math.atan2(Math.sqrt(3) * (room[1] - room[2]), 2 * room[0] - room[1] - room[2]) * 180 / Math.PI, 360);
    for (let i = groups.length - 1; i >= 0; i--) {
      if (!groups[i].length) continue;
      const tier = Math.floor(i / inkBands);
      const band = i % inkBands;
      const accent = band < 12;
      const contour = band === 13;
      const shading = depthInk(tier * 13 + 5);
      if (t < .45) {
        ctx.strokeStyle = accent ? `hsl(${band * 30} 43% 78%)` : `hsl(${ambientHue} 11% 83%)`;
        ctx.globalAlpha = (.46 - tier * .047) * (contour ? .77 : 1);
        ctx.lineWidth = accent ? 1 : .75;
      } else {
        ctx.strokeStyle = contour ? '#edddbc' : accent
          ? `hsl(${band * 30} 49% ${80 - tier * 3}%)`
          : `hsl(${ambientHue} 17% ${80 - tier * 5}%)`;
        ctx.globalAlpha = shading.opacity * (contour ? .98 : accent ? .75 : .53);
        ctx.lineWidth = shading.width * (contour ? 1.20 : accent ? .93 : .76);
      }
      ctx.beginPath();
      for (const {points, offset} of groups[i]) {
        let pen = false;
        for (const point of points) {
          const v = relative(point, offset);
          const z = dot(v, forward);
          if (z < 1.5) {
            pen = false;
            continue;
          }
          const [x, y] = onScreen(v, z);
          if (pen) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
          pen = true;
        }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (t > .7) this.drawMemories(pose, relative, onScreen, focal);
  }

  drawMemories(pose, relative, onScreen, focal) {
    const {context:ctx} = this;
    const {forward, localDepth, t} = pose;
    for (const memory of this.memories) {
      const offset = length * Math.round((localDepth - memory.z) / length);
      const v = relative([memory.x, memory.y, memory.z], offset);
      const z = dot(v, forward);
      if (z < 4 || z > 45) continue;
      const [x, y] = onScreen(v, z);
      const size = clamp(focal / z * 4.6, 4, 100);
      const shade = Math.max(0, 1 - z / 47) * t;
      ctx.globalAlpha = shade * .9;
      ctx.strokeStyle = memory.color?.replace(/\s\d+%\)$/, ' 75%)') || '#dcc591';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (const path of memory.lines) {
        ctx.moveTo(x + path[0][0] * size, y + path[0][1] * size);
        for (const [dx, dy] of path.slice(1)) ctx.lineTo(x + dx * size, y + dy * size);
      }
      ctx.stroke();
      if (this.echo?.index === memory.index) {
        ctx.globalAlpha = shade * .84;
        ctx.strokeStyle = this.echo.direct ? '#d8ead0' : '#e9cfa7';
        ctx.lineWidth = 1.35;
        const radius = Math.max(5, size * .57);
        ctx.strokeRect(x - radius, y - radius, radius * 2, radius * 2);
      }
      ctx.fillStyle = '#f0dbb6';
      ctx.globalAlpha = shade * .9;
      ctx.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
    }
    ctx.globalAlpha = 1;
  }

  atmosphere(w, h) {
    const {context:ctx, room, transition:t} = this;
    const fog = ctx.createRadialGradient(w * .52, h * .46, 0, w * .5, h * .5, Math.hypot(w, h) * .55);
    fog.addColorStop(0, `rgb(${room.map(n => Math.round(13 + n * (.20 - .1 * t))).join(' ')})`);
    fog.addColorStop(.62, '#11171e');
    fog.addColorStop(1, '#0a0d12');
    ctx.fillStyle = fog;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d9d7d2';
    for (let i = 1; i <= 92; i++) {
      const x = mod(noise(i * 3) + this.orbitYaw * .015 - t * this.yaw * .019, 1);
      const y = mod(noise(i * 3 + 1) + t * this.depth * .00021, 1);
      ctx.globalAlpha = .11 + noise(i * 3 + 2) * .18;
      ctx.fillRect(x * w, y * h, i % 8 ? .75 : 1.25, i % 8 ? .75 : 1.25);
    }
    ctx.globalAlpha = 1;
  }
}
