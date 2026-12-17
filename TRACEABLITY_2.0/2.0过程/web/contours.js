const directions = [[0, -1], [1, -1], [1, 0], [1, 1],
                    [0, 1], [-1, 1], [-1, 0], [-1, -1]];
export const paper = [248, 244, 233];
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
      mask[i] = Math.max(...color.map((value, c) => Math.abs(value - ground[c]))) > 46 ? 1 : 0;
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

export function printCandidates(items) {
  const all = [...new Map(items.filter(item => item.kind === 'image').map(item => [item.id, item])).values()];
  const local = all.filter(item => item.local_image);
  const ranked = local.length >= 5 ? local : all;
  const picked = new Map();
  const museums = new Set();
  const kinds = new Set();
  const kind = item => item.object_type || item.ml_label;
  for (const item of ranked) {
    if (picked.size === 5) break;
    if (museums.has(item.source)) continue;
    picked.set(item.id, item);
    museums.add(item.source);
    if (kind(item)) kinds.add(kind(item));
  }
  for (const item of ranked) {
    if (picked.size === 5) break;
    if (!kind(item) || kinds.has(kind(item))) continue;
    picked.set(item.id, item);
    kinds.add(kind(item));
  }
  for (const item of [...ranked, ...all]) {
    if (!picked.has(item.id)) picked.set(item.id, item);
  }
  return [...picked.values()];
}

const printWidth = 1500;
const printHeight = 1740;

function impression(ctx, plate, placement, treatment) {
  const {x, y, size, angle, mirror, crop} = placement;
  const {width, opacity, accents, ink} = treatment;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(mirror, 1);
  ctx.rotate(angle);
  for (const [i, {points}] of plate.strokes.entries()) {
    if (crop) {
      const [mx, my] = points[Math.floor(points.length / 2)];
      if (Math.hypot(mx - crop.x, my - crop.y) > crop.radius) continue;
    }
    const accent = accents > 0 && (i * 7) % 13 < accents;
    ctx.strokeStyle = accent ? plate.color : ink;
    ctx.globalAlpha = accent ? Math.min(.94, opacity * 1.27) : opacity;
    ctx.lineWidth = accent ? width * 1.12 : width;
    ctx.beginPath();
    ctx.moveTo(points[0][0] * size, points[0][1] * size);
    for (const [px, py] of points.slice(1)) ctx.lineTo(px * size, py * size);
    ctx.stroke();
  }
  ctx.restore();
}

function registeredPair(ctx, plate, placement, treatment, drift) {
  impression(ctx, plate, {...placement, mirror:1}, treatment);
  impression(ctx, plate, {...placement, x:printWidth - placement.x + drift,
    y:placement.y + drift * .34, mirror:-1}, treatment);
}

export async function compose(artworks, movement = null) {
  const {tilt, spread} = movementLayout(movement);
  const canvas = document.createElement('canvas');
  canvas.width = printWidth;
  canvas.height = printHeight;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = css(paper);
  ctx.fillRect(0, 0, printWidth, printHeight);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.save();
  ctx.beginPath();
  ctx.rect(36, 44, printWidth - 72, printHeight - 88);
  ctx.clip();

  const pick = (lo, hi) => lo + Math.random() * (hi - lo);
  const plates = artworks.map(({art, strokes}, i) => {
    const featured = i < 2;
    const color = `hsl(${representative(strokes, i)} ${featured ? 56 : 39}% ${featured ? 36 : 43}%)`;
    return {art, strokes, color, featured};
  });
  const bands = [.23, .50, .76];

  // Two passes build a pale plate texture beneath darker, slightly off-register impressions.
  for (const [pass, count] of [44, 31].entries()) {
    for (let i = 0; i < count; i++) {
      const plate = plates[i % plates.length];
      const band = bands[i % bands.length];
      const offset = pick(-1, 1);
      const x = printWidth * (.292 + offset * .109 * spread);
      const y = printHeight * (band + pick(-.105, .105)) + (x - printWidth * .3) * Math.tan(tilt);
      const isSmall = i % 5 === 2;
      const size = isSmall ? pick(300, 460) : pick(485, pass ? 775 : 860);
      const angle = tilt + pick(-.72, .72) + (i % 8 === 5 ? Math.PI : 0);
      const crop = i % 2 === 0 ? {x:pick(-.17, .17), y:pick(-.23, .23), radius:pick(.26, .44)} : null;
      registeredPair(ctx, plate, {x, y, size, angle, crop}, {
        width: pass ? pick(1.65, 2.55) : pick(1.03, 1.79),
        opacity: pass ? pick(.36, .75) : pick(.15, .34),
        accents: pass && plate.featured && i % 4 === 1 ? 3 : 0,
        ink: pass ? '#282728' : '#494342',
      }, pick(-32, 32));
    }
  }

  // Larger, coherent impressions return to the surface after the finer overlapping texture.
  for (const [i, plate] of plates.entries()) {
    const y = [.31, .74, .48, .21, .85][i] * printHeight;
    const x = printWidth * [.304, .337, .267, .376, .21][i];
    registeredPair(ctx, plate, {
      x, y, size:plate.featured ? 742 : 562,
      angle:tilt + [-.15, .2, -.21, .29, -.05][i],
    }, {
      width:plate.featured ? 3.05 : 2.16,
      opacity:plate.featured ? .86 : .67,
      accents:plate.featured ? 8 : 3,
      ink:'#292729',
    }, i % 2 ? -17 : 15);
  }
  ctx.restore();

  const png = await new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('Could not write the print PNG.')), 'image/png'));
  return {png, sources:plates.map(({art, color}) => ({...art, color}))};
}

export function displayInk(color) {
  const chroma = Math.max(...color) - Math.min(...color);
  return {hue: hueOf(color), accent: chroma > 38,
          saturation: clamp(chroma * 1.4, 30, 85)};
}

export function artworkFragment(image, strokes) {
  const {width, height} = image;
  const longest = Math.max(width, height);
  const shortSide = Math.min(width, height);
  const size = Math.max(8, Math.round(shortSide * (shortSide < 160 ? .74 : .43)));
  const paths = strokes.map(stroke => stroke.points.map(([x, y]) =>
    [x * longest + width / 2, y * longest + height / 2]));
  const region = {x:0, y:0, score:-1};
  // Find a small area that carries source contours, favouring connected detail over the outer frame.
  for (const fx of [.27, .5, .73]) {
    for (const fy of [.27, .5, .73]) {
      const x = Math.round(clamp(width * fx - size / 2, 0, width - size));
      const y = Math.round(clamp(height * fy - size / 2, 0, height - size));
      let score = 0;
      for (const path of paths) {
        for (const [px, py] of path) {
          if (px >= x && px < x + size && py >= y && py < y + size) score++;
        }
      }
      score *= 1 - (Math.abs(fx - .5) + Math.abs(fy - .5)) * .20;
      if (score > region.score) Object.assign(region, {x, y, score});
    }
  }
  const {x, y} = region;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d').putImageData(image, -x, -y);
  const lines = [];
  for (const path of paths) {
    let section = [];
    for (const [px, py] of path) {
      if (px >= x && px <= x + size && py >= y && py <= y + size) {
        section.push([(px - x) / size - .5, (py - y) / size - .5]);
      } else {
        if (section.length >= 3) lines.push(section);
        section = [];
      }
    }
    if (section.length >= 3) lines.push(section);
  }
  lines.sort((a, b) => b.length - a.length);
  return {image:canvas.toDataURL('image/jpeg', .88), lines:lines.slice(0, 35)};
}

export function structureGuide({width, height}, strokes, item = {}) {
  const size = Math.max(width, height);
  const halfX = width / size / 2;
  const halfY = height / size / 2;
  const extent = Math.max(halfX * .83, .025);
  const count = 9;
  const bands = Array.from({length:count}, () => new Float32Array(15));
  const points = strokes.flatMap(stroke => stroke.points);
  const description = [item.title, item.object_type, item.ml_label].filter(Boolean).join(' ');
  const figure = /\b(body|figure|human|person|sculpture|statue|portrait|anatomy|dancer|nude)\b/i.test(description);
  const furniture = /\b(chair|seat|table|desk|cabinet|stool|bench|stand|furniture)\b/i.test(description);
  const kind = figure ? 'figure' : furniture ? 'furniture' : 'contour';

  for (const [x, y] of points) {
    if (Math.abs(x) > extent || Math.abs(y) > halfY * .88) continue;
    const row = clamp(Math.floor((halfY * .88 - y) / (halfY * 1.76) * count), 0, count - 1);
    const col = clamp(Math.round((x / extent + 1) * 7), 0, 14);
    bands[row][col]++;
  }

  // Follow connected ink from low to high. A well-supported adjacent stroke can
  // pull the track sideways. A distant unrelated stroke cannot cause a turn.
  const parents = bands.map(() => new Uint8Array(15));
  let scores = new Float32Array(15);
  for (const [i, row] of bands.entries()) {
    const next = new Float32Array(15);
    for (let j = 0; j < row.length; j++) {
      let best = -Infinity;
      let prev = j;
      for (let k = Math.max(0, j - 3); k <= Math.min(14, j + 3); k++) {
        const score = scores[k] - .49 * (j - k) ** 2;
        if (score > best) { best = score; prev = k; }
      }
      const support = row[j] + .35 * ((row[j - 1] || 0) + (row[j + 1] || 0));
      next[j] = best + Math.log1p(support) - Math.abs(j - 7) * .045;
      parents[i][j] = prev;
    }
    scores = next;
  }
  let col = scores.indexOf(Math.max(...scores));
  const waypoints = [];
  for (let i = count - 1; i >= 0; i--) {
    const y = halfY * .80 * (1 - 2 * (i + .5) / count);
    waypoints.unshift({x:extent * (col - 7) / 7, y});
    col = parents[i][col];
  }

  // A supported row can continue across a tabletop or a visible outstretched limb.
  // Use connected neighbouring ink as the evidence for this extra segment.
  const crossSections = [];
  for (let row = 4; row < count; row++) {
    const guide = waypoints[row];
    const middle = clamp(Math.round((guide.x / extent + 1) * 7), 0, 14);
    for (const direction of [-1, 1]) {
      let stop = middle;
      for (let i = middle + direction; i >= 0 && i < 15; i += direction) {
        if (bands[row][i] + (bands[row][i + direction] || 0) < 3) break;
        stop = i;
      }
      if (Math.abs(stop - middle) >= 3) crossSections.push({row, stop, span:Math.abs(stop - middle)});
    }
  }
  if ((figure || furniture) && crossSections.length) {
    const turn = crossSections.sort((a, b) => b.span - a.span || b.row - a.row)[0];
    waypoints.splice(turn.row + 1);
    const start = waypoints.at(-1);
    const end = extent * (turn.stop - 7) / 7;
    const mid = (start.x + end) / 2;
    waypoints.push({x:mid, y:start.y}, {x:end, y:start.y});
  }
  return {kind, title:item.title || '', waypoints, paths:strokes.map(stroke => stroke.points)};
}
