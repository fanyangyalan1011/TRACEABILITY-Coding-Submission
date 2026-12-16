const directions = [[0, -1], [1, -1], [1, 0], [1, 1],
                    [0, 1], [-1, 1], [-1, 0], [-1, -1]];
export const paper = [244, 236, 218];
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const rgb = (data, offset) => {
  const alpha = data[offset + 3] / 255;
  return paper.map((value, i) => Math.round(value + (data[offset + i] - value) * alpha));
};
const luminance = ([r, g, b]) => .2126 * r + .7152 * g + .0722 * b;
const css = color => `rgb(${color.join(' ')})`;

export async function raster(blob, limit) {
  const image = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, limit / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    image.close();
  }
}

function photoEdges(gray, width, height) {
  const magnitude = new Float32Array(gray.length);
  const angles = new Uint8Array(gray.length);
  const mask = new Uint8Array(gray.length);
  const axes = [1, width + 1, width, width - 1];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const a = i - width, b = i + width;
      const dx = gray[a + 1] + 2 * gray[i + 1] + gray[b + 1]
               - gray[a - 1] - 2 * gray[i - 1] - gray[b - 1];
      const dy = gray[b - 1] + 2 * gray[b] + gray[b + 1]
               - gray[a - 1] - 2 * gray[a] - gray[a + 1];
      magnitude[i] = Math.hypot(dx, dy);
      angles[i] = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 4) % 4;
    }
  }
  const histogram = new Uint32Array(256);
  for (const value of magnitude) histogram[Math.min(255, Math.floor(value / 4))]++;
  let threshold = 255;
  let total = 0;
  while (threshold > 12 && total < magnitude.length * .12) total += histogram[threshold--];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const axis = axes[angles[i]];
      const m = magnitude[i];
      if (m > threshold * 4 && m >= magnitude[i - axis] && m > magnitude[i + axis]) mask[i] = 1;
    }
  }
  return mask;
}

function printInk(data, width, height) {
  const border = [];
  for (let i = 0; i < 31; i++) {
    const x = Math.round(i * (width - 1) / 30);
    const y = Math.round(i * (height - 1) / 30);
    for (const index of [x, (height - 1) * width + x, y * width, y * width + width - 1]) {
      border.push(rgb(data, index * 4));
    }
  }
  const ground = paper.map((_, channel) => border.map(c => c[channel]).sort((a, b) => a - b)[62]);
  const mask = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const color = rgb(data, i * 4);
      mask[i] = Math.max(...color.map((value, c) => Math.abs(value - ground[c]))) > 33 ? 1 : 0;
    }
  }
  return mask;
}

// Zhang–Suen thinning preserves a one-pixel centreline through broad ink strokes.
function thin(mask, width) {
  const offsets = directions.map(([x, y]) => y * width + x);
  for (let iteration = 0; iteration < 32; iteration++) {
    let removed = 0;
    for (let pass = 0; pass < 2; pass++) {
      const cut = [];
      for (let i = width + 1; i < mask.length - width - 1; i++) {
        if (!mask[i]) continue;
        const n = offsets.map(offset => mask[i + offset]);
        const count = n.reduce((a, b) => a + b, 0);
        if (count < 2 || count > 6 || n.filter((v, j) => !v && n[(j + 1) % 8]).length !== 1) continue;
        const corners = pass === 0 ? [[0, 2, 4], [2, 4, 6]] : [[0, 2, 6], [0, 4, 6]];
        if (corners.every(indices => indices.some(index => !n[index]))) cut.push(i);
      }
      for (const i of cut) mask[i] = 0;
      removed += cut.length;
    }
    if (!removed) break;
  }
}

function openStrokes(mask, width) {
  const offsets = directions.map(([x, y]) => y * width + x);
  const adjacent = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    offsets.forEach((offset, d) => {
      if (!mask[i + offset]) return;
      // A diagonal through an occupied cardinal route creates an artificial junction.
      if (d % 2 && (mask[i + offsets[d - 1]] || mask[i + offsets[(d + 1) % 8]])) return;
      adjacent[i] |= 1 << d;
    });
  }
  const twoWay = bits => {
    const second = bits & (bits - 1);
    return second && !(second & (second - 1));
  };
  const visited = new Uint8Array(mask.length);
  const paths = [];
  function walk(start, d) {
    const path = [start];
    let current = start;
    while (!(visited[current] & (1 << d))) {
      const next = current + offsets[d];
      visited[current] |= 1 << d;
      visited[next] |= 1 << ((d + 4) % 8);
      if (next === start) break;
      path.push(next);
      if (!twoWay(adjacent[next])) break;
      const remaining = adjacent[next] & ~visited[next];
      if (!remaining) break;
      current = next;
      d = 31 - Math.clz32(remaining);
    }
    if (path.length >= 7) paths.push(path);
  }
  for (const junctionsFirst of [true, false]) {
    adjacent.forEach((bits, i) => {
      if (!bits || (junctionsFirst && twoWay(bits))) return;
      for (let d = 0; d < 8; d++) {
        if ((bits & ~visited[i]) & (1 << d)) walk(i, d);
      }
    });
  }
  return paths;
}

export function extract(image, source, budget) {
  const {data, width, height} = image;
  if (Math.min(width, height) < 8) return [];
  const length = width * height;
  const gray = new Float32Array(length);
  for (let i = 0; i < length; i++) gray[i] = luminance(rgb(data, i * 4));
  const mask = source === 'photo' ? photoEdges(gray, width, height) : printInk(data, width, height);
  thin(mask, width);
  const grids = Array.from({length: 25}, () => []);
  const longest = Math.max(width, height);
  for (const path of openStrokes(mask, width)) {
    const middle = path[Math.floor(path.length / 2)];
    const gx = Math.min(4, Math.floor((middle % width) * 5 / width));
    const gy = Math.min(4, Math.floor(Math.floor(middle / width) * 5 / height));
    const samples = path.filter((_, i) => i % 3 === 0).map(pixel => rgb(data, pixel * 4));
    const color = paper.map((_, i) => {
      const values = samples.map(sample => sample[i]).sort((a, b) => a - b);
      return values[Math.floor(values.length / 2)];
    });
    grids[gy * 5 + gx].push({path, color});
  }
  grids.forEach(group => group.sort((a, b) => b.path.length - a.path.length));
  const strokes = [];
  for (let rank = 0; strokes.length < budget && grids.some(group => rank < group.length); rank++) {
    for (const group of grids) {
      const entry = group[rank];
      if (!entry) continue;
      const {path, color} = entry;
      // Long contours keep their gesture, with small gaps along the original path.
      for (let start = 1; start < path.length - 4; start += 46) {
        const section = path.slice(start, Math.min(start + 39, path.length - 1));
        if (section.length < 5) continue;
        const points = section.filter((_, i) => i % 2 === 0 || i === section.length - 1)
          .map(i => [(i % width - width / 2) / longest, (Math.floor(i / width) - height / 2) / longest]);
        strokes.push({points, color});
        if (strokes.length >= budget) return strokes;
      }
    }
  }
  return strokes;
}

function hueOf([r, g, b]) {
  return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI + 360) % 360;
}

function representative(strokes, index) {
  const colors = strokes.map(s => s.color).filter(c => Math.max(...c) - Math.min(...c) > 24);
  if (!colors.length) return [24, 188, 146, 278, 335, 68][index];
  const groups = Array.from({length: 12}, () => []);
  for (const color of colors) groups[Math.floor(hueOf(color) / 30)].push(color);
  groups.sort((a, b) => b.length - a.length);
  return hueOf(groups[0][Math.floor(groups[0].length / 2)]);
}

function movementLayout(movement) {
  const poses = movement?.poses || [];
  const paths = [9, 10].map(wrist => poses.map(pose => pose.points[wrist]).filter(p => p?.[2] >= .35));
  const shifts = paths.filter(path => path.length > 1)
    .map(path => [path.at(-1)[0] - path[0][0], path.at(-1)[1] - path[0][1]]);
  const [dx, dy] = shifts.sort((a, b) => Math.hypot(...b) - Math.hypot(...a))[0] || [0, 0];
  return {
    tilt: clamp(Math.atan2(dy, Math.abs(dx) + .14), -.3, .3),
    spread: movement ? clamp(.75 + (Number(movement.openness) || 0) * .15, .75, 1.24) : 1,
  };
}

export async function compose(artworks, movement = null) {
  const {tilt, spread} = movementLayout(movement);
  const canvas = document.createElement('canvas');
  canvas.width = 1040;
  canvas.height = 920;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = css(paper);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const layout = [[-155, -82], [128, 52], [-83, 145], [130, -156], [-205, 142], [215, 132]];
  const sources = [];
  for (const [i, {art, strokes}] of artworks.entries()) {
    const [x, y] = layout[i];
    const hue = representative(strokes, i);
    const isFocus = i === 0 || i === 1;
    const color = `hsl(${hue} 62% ${isFocus ? 33 : 40}%)`;
    sources.push({...art, color});
    ctx.save();
    ctx.translate(canvas.width / 2 + x * spread, canvas.height / 2 + y + x * Math.tan(tilt) * .5);
    ctx.rotate(tilt + [-0.03, .055, -.068, .026, 0, -.045][i]);
    const size = isFocus ? 700 : 540;
    for (const [j, stroke] of strokes.entries()) {
      const accent = isFocus && j % 5 < 3 || !isFocus && j % 4 === 0;
      ctx.strokeStyle = accent ? color : '#514d47';
      ctx.globalAlpha = accent ? (isFocus ? .88 : .65) : .47;
      ctx.lineWidth = accent ? 4.2 : 3.15;
      ctx.beginPath();
      for (const [k, [px, py]] of stroke.points.entries()) {
        if (k === 0) ctx.moveTo(px * size, py * size);
        else ctx.lineTo(px * size, py * size);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  const png = await new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('Could not write the print PNG.')), 'image/png'));
  return {png, sources};
}

export function displayInk(color) {
  const chroma = Math.max(...color) - Math.min(...color);
  return {hue: hueOf(color), accent: chroma > 38,
          saturation: clamp(chroma * 1.4, 30, 85)};
}
