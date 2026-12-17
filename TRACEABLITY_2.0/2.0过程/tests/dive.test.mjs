import assert from 'node:assert/strict';
import test from 'node:test';
import {extract, paper, printCandidates, structureGuide} from '../web/contours.js';
import {HeadLook, roomCategory, roomEntity, roomShape, StrokeReader} from '../web/camera.js';
import {depthInk, Tunnel} from '../web/tunnel.js';

function linePrint() {
  const width = 144, height = 144;
  const data = new Uint8ClampedArray(width * height * 4);
  function pixel(x, y, color) {
    const index = (y * width + x) * 4;
    data.set([...color, 255], index);
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) pixel(x, y, paper);
  }
  for (let i = 18; i < 126; i++) {
    for (let t = 0; t < 3; t++) {
      pixel(18 + t, i, [147, 54, 22]);
      pixel(125 - t, i, [147, 54, 22]);
      pixel(i, 18 + t, [147, 54, 22]);
      pixel(i, 125 - t, [147, 54, 22]);
      pixel(i, 70 + t, [147, 54, 22]);
      pixel(70 + t, i, [147, 54, 22]);
    }
  }
  return {width, height, data};
}

test('breaks a coloured closed shape and crossing into local open strokes', () => {
  const strokes = extract(linePrint(), 'print', 60);
  assert.ok(strokes.length >= 12);
  for (const {points, color} of strokes) {
    assert.deepEqual(color, [147, 54, 22]);
    assert.notDeepEqual(points[0], points.at(-1));
    assert.ok(points.length <= 21);
    for (let i = 1; i < points.length; i++) {
      assert.ok(Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]) <= .021);
    }
  }
});

test('ignores blank paper and respects the stroke budget', () => {
  const blank = linePrint();
  for (let i = 0; i < blank.data.length; i += 4) blank.data.set([...paper, 255], i);
  assert.deepEqual(extract(blank, 'print', 60), []);
  assert.equal(extract(linePrint(), 'print', 4).length, 4);
});

function pose(mode, mirror = 1) {
  const p = (x, y, z) => ({x: x * mirror, y, z, visibility: .99});
  const result = Array(33);
  result[11] = p(-.18, 0, 0);
  result[12] = p(.18, 0, 0);
  const variants = {
    rest: [p(-.22, .22, 0), p(.22, .22, 0), p(-.27, .48, 0), p(.27, .48, 0)],
    reach: [p(-.18, .03, -.25), p(.18, .03, -.25), p(-.18, .05, -.53), p(.18, .05, -.53)],
    sweep: [p(-.42, .03, -.02), p(.42, .03, -.02), p(-.65, .06, -.04), p(.65, .06, -.04)],
  };
  for (let i = 0; i < 4; i++) result[13 + i] = variants[mode][i];
  return result;
}

test('counts each reach or sweep once and resets when arms return', () => {
  const reader = new StrokeReader();
  assert.equal(reader.read(pose('rest'), 0), null);
  assert.equal(reader.read(pose('rest'), 120), null);
  assert.equal(reader.read(pose('reach'), 240), 'Reach');
  assert.equal(reader.read(pose('reach'), 800), null);
  reader.read(pose('rest', -1), 1000);
  reader.read(pose('rest', -1), 1110);
  assert.equal(reader.read(pose('sweep', -1), 1220), 'Sweep');
  assert.equal(reader.read(null, 1390), null);
});

test('continues projecting the PNG contours after recycling tunnel depth', () => {
  globalThis.devicePixelRatio = 1;
  let drawn = 0;
  const ctx = {
    setTransform() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    createRadialGradient() { return {addColorStop() {}}; },
    stroke() { drawn++; },
  };
  const tunnel = new Tunnel({clientWidth: 900, clientHeight: 680, getContext: () => ctx});
  tunnel.load(extract(linePrint(), 'print', 60));
  tunnel.draw();
  assert.ok(drawn > 0);
  tunnel.inside = true;
  tunnel.transition = 1;
  tunnel.depth = 42;
  drawn = 0;
  tunnel.draw();
  const first = drawn;
  assert.ok(first > 0);
  drawn = 0;
  tunnel.depth += 116 * 100;
  tunnel.draw();
  assert.equal(drawn, first);
});

test('automatically prioritizes different museums and object types and keeps fallbacks', () => {
  const make = (id, source, object_type, local_image = true) =>
    ({id, source, object_type, local_image, kind: 'image'});
  const works = [
    make('first', 'V&A', 'chair'),
    make('next-chair', 'V&A', 'chair'),
    make('print', 'Tate', 'engraving'),
    make('bowl', 'Met', 'ceramic'),
    make('statue', 'Tate', 'sculpture'),
    make('painting', 'Met', 'painting'),
    make('remote', 'Tate', 'chair', false),
  ];
  const ranked = printCandidates([...works, works[0]]);
  assert.deepEqual(ranked.map(work => work.id),
    ['first', 'print', 'bowl', 'statue', 'painting', 'next-chair', 'remote']);
});

test('finds artwork fragments on the passage and resets to the whole print', () => {
  const tunnel = new Tunnel({getContext: () => ({})});
  tunnel.load(extract(linePrint(), 'print', 60), [
    {color:'#b48226', lines:[]}, {color:'#6a929a', lines:[]},
  ]);
  assert.equal(tunnel.nearbyMemory(), null);
  const first = tunnel.nextMemory();
  assert.equal(first.index, 0);
  tunnel.inside = true;
  tunnel.transition = 1;
  tunnel.depth = first.depth;
  assert.equal(tunnel.nearbyMemory(), 0);
  assert.equal(tunnel.nextMemory().index, 1);
  tunnel.faceMemory(0, 1);
  assert.ok(Math.abs(tunnel.yaw) > 0);
  tunnel.resetView();
  assert.equal(tunnel.nearbyMemory(), null);
  assert.equal(tunnel.depth, 0);
});

test('the closest contours are brighter and wider than distant ink', () => {
  const levels = [4, 13, 26, 54, 90].map(depthInk);
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i].opacity < levels[i - 1].opacity);
    assert.ok(levels[i].width < levels[i - 1].width);
  }
});

test('the lead artwork can guide an ascent along a table leg and across its surface', () => {
  const vertical = {points: Array.from({length:80}, (_, i) => [-.18, .42 - i * .01])};
  const surface = {points: Array.from({length:75}, (_, i) => [-.18 + i * .008, -.30])};
  const table = structureGuide({width:440, height:440}, [vertical, surface], {title:'Side table'});
  assert.equal(table.kind, 'furniture');
  assert.ok(table.waypoints[0].y > table.waypoints.at(-1).y);
  assert.ok(table.waypoints[0].x < 0);
  assert.ok(table.waypoints.at(-1).x > table.waypoints[0].x + .15);
  assert.equal(table.waypoints.at(-1).y, table.waypoints.at(-2).y);
  const figure = structureGuide({width:440, height:440}, [vertical, surface], {object_type:'Figure'});
  assert.equal(figure.kind, 'figure');
  const tunnel = new Tunnel({getContext:() => ({})});
  tunnel.load([], [], table);
  tunnel.transition = 1;
  tunnel.inside = true;
  tunnel.depth = 25;
  const start = tunnel.pose(0).position;
  tunnel.depth = 98;
  const end = tunnel.pose(0).position;
  assert.ok(end[1] < start[1]);
});

test('calibrated head look steers while a neutral pose remains still', () => {
  const head = new HeadLook();
  const p = (x, y) => ({x,y,visibility:.95});
  const points = Array(33);
  points[0] = p(.5,.41);
  points[7] = p(.43,.40);
  points[8] = p(.57,.40);
  for (let i = 0; i < 8; i++) assert.equal(head.read(points), null);
  const still = head.read(points);
  assert.equal(Math.abs(still.yaw) + Math.abs(still.pitch), 0);
  points[0] = p(.46,.46);
  const turned = head.read(points);
  assert.ok(turned.yaw > .4 && turned.pitch > .4);
  assert.equal(head.read([]), null);
});

test('two alternating forward reaches form a swim stroke', () => {
  const reader = new StrokeReader();
  reader.read(pose('rest'), 0);
  const left = pose('rest');
  [left[13], left[15]] = [pose('reach')[13], pose('reach')[15]];
  const right = pose('rest');
  [right[14], right[16]] = [pose('reach')[14], pose('reach')[16]];
  assert.equal(reader.read(left, 230), null);
  assert.equal(reader.read(right, 620), 'Swim');
  assert.equal(reader.read(right, 850), null);
});

test('either hand can propel the camera without its opposite arm, and a held hand fires once', () => {
  for (const side of [0, 1]) {
    const reader = new StrokeReader();
    const onlyArm = mode => {
      const points = pose(mode);
      for (const i of [11, 13, 15]) points[i + 1 - side] = undefined;
      return points;
    };
    reader.read(onlyArm('rest'), 0);
    reader.read(onlyArm('rest'), 130);
    assert.equal(reader.read(onlyArm('reach'), 260), null);
    assert.equal(reader.read(onlyArm('reach'), 380), 'One-hand stroke');
    assert.equal(reader.read(onlyArm('reach'), 1100), null);
    reader.read(onlyArm('rest'), 1200);
    reader.read(onlyArm('rest'), 1300);
    reader.read(onlyArm('reach'), 1410);
    assert.equal(reader.read(onlyArm('reach'), 1520), 'One-hand stroke');
  }
});

test('room mapping prefers a matching class and compares structure when the class is absent', () => {
  const chair = {title:'Chair'};
  const likeness = {name:'person',score:.92};
  const furniture = {name:'chair',score:.54};
  assert.equal(roomCategory({objectType:'Portrait bust'}), 'person');
  assert.equal(roomEntity(chair,[likeness,furniture]), furniture);
  assert.equal(roomEntity(chair,[likeness]), null);
  const corner = [[-.32,-.29],[-.32,.20],[.27,.20]];
  const region = {x:12,y:10,w:20,h:20};
  assert.deepEqual(roomShape([corner],[{box:region,paths:[corner]}]).box, region);
  assert.equal(roomShape([corner],[{box:region,paths:[[[0,0],[.31,-.31]]]}]), null);
});
