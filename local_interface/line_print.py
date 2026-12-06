"""Turn localized contours from several museum images into a layered print."""
from io import BytesIO
import math
import random
import re

import cv2
import numpy as np
from PIL import Image, ImageOps


def impressions(path, rng):
    with Image.open(path) as image:
        rgb = image.convert("RGB")
        rgb.thumbnail((750, 750))
        gray = ImageOps.grayscale(rgb)
    pixels = np.asarray(gray)
    pixels_rgb = np.asarray(rgb)
    edges = cv2.Canny(cv2.GaussianBlur(pixels, (3, 3), 0), 26, 78)
    height, width = edges.shape
    fragments = []
    for _ in range(5):
        candidates = []
        for _ in range(9):
            w = max(1, int(width*rng.uniform(.48,.83)))
            h = max(1, int(height*rng.uniform(.48,.83)))
            x, y = rng.randrange(width-w+1), rng.randrange(height-h+1)
            candidates.append((np.count_nonzero(edges[y:y+h,x:x+w]), x,y,w,h))
        _, x,y,w,h = max(candidates)
        local = edges[y:y+h,x:x+w].copy()
        # Keep an oval impression without blurring the contour strokes.
        mask = np.zeros_like(local)
        cv2.ellipse(mask,(w//2,h//2),(max(1,w//2),max(1,h//2)),0,0,360,255,-1)
        local &= mask
        curves, _ = cv2.findContours(local,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
        paths = [curve.reshape(-1,2).astype(np.float32)-(w/2,h/2)
                 for curve in curves if cv2.arcLength(curve,False)>=12]
        if paths:
            fragments.append((max(w,h), paths, artwork_color(pixels_rgb[y:y+h,x:x+w][local != 0])))
    return fragments, artwork_color(pixels_rgb[edges != 0])


def artwork_color(colors):
    if not len(colors):
        return None
    chroma = np.ptp(colors, axis=1)
    sample = colors[chroma >= np.percentile(chroma, 65)]
    median = np.median(sample, axis=0)
    color = sample[np.argmin(np.sum((sample-median)**2, axis=1))]
    return '#' + ''.join(f'{int(value):02x}' for value in color)



def gesture_layout(movement):
    """Use the strongest confident wrist displacement as the print's direction."""
    if movement is None:
        return 0, 1, 0
    paths = [[], []]
    for pose in movement['poses']:
        for path, index in zip(paths, (9, 10)):
            x, y, confidence = pose['points'][index]
            if confidence >= .35:
                path.append((x, y))
    deltas = [(path[-1][0]-path[0][0], path[-1][1]-path[0][1])
              for path in paths if len(path) > 1]
    dx, dy = max(deltas, key=lambda d: math.hypot(*d), default=(0, 0))
    tilt = max(-36, min(36, math.degrees(math.atan2(-dy, abs(dx)+.12))))
    spread = max(.48, min(1.22, .32 + .26*movement['openness']))
    extra = round(10*min(2, max(0, movement['wrist_speed'])))
    return tilt, spread, extra


def render(engine, ids, query, movement=None, *, spatial_layers=None, provenance=None):
    if not isinstance(ids,list) or not all(isinstance(i,str) for i in ids):
        raise ValueError('Choose artwork from the search results.')
    ids = list(dict.fromkeys(ids))
    if not 2 <= len(ids) <= 6:
        raise ValueError('Choose between two and six artworks.')
    rng = random.Random()
    fragments = []
    used = []
    for ident in ids:
        item = engine.by_id.get(ident)
        if not item or item['kind'] != 'image':
            raise ValueError('Select a valid catalogue image.')
        try:
            parts, color = impressions(engine.image_path(item),rng)
        except (OSError, RuntimeError):
            continue
        if parts:
            fragments.extend((extent, paths, ident, swatch or color) for extent, paths, swatch in parts)
            if provenance is not None:
                provenance.append({
                    'id': ident, 'title': item['title'], 'museum': item['source'],
                    'type': item.get('object_type') or item.get('ml_label') or '',
                    'url': item.get('source_url') or '', 'color': color,
                })
            used.append(ident)
    if len(used) < 2:
        raise ValueError('At least two selected artworks need accessible images with visible contours.')
    words = re.findall(r'[^\s,，、;；]+', str(query)[:400])
    tilt, spread, extra = gesture_layout(movement)
    terms = max(1,len(words))
    underprint = draw_layer(fragments, rng, tilt, spread, min(100,35+9*terms+extra), dense=False, spatial_layers=spatial_layers)
    top_print = draw_layer(fragments, rng, tilt, spread, min(130,50+11*terms+extra), dense=True, spatial_layers=spatial_layers)
    under_ink = np.rint((249-underprint)*.66)
    top_ink = 249-top_print
    page = np.rint(249*(1-under_ink/255)*(1-top_ink/255)).astype(np.uint8)
    result=BytesIO()
    Image.fromarray(page).save(result,format='PNG')
    return result.getvalue(),used


def draw_layer(fragments, rng, tilt, spread, count, *, dense, spatial_layers=None):
    width,height = 1500,1740
    page = np.full((height,width),249,dtype=np.uint8)
    for i in range(count):
        extent, paths, source, color = fragments[i%len(fragments)]
        strong = i > count*.72
        size = rng.randint(420,780) if strong else rng.randint(300,650)
        if dense and i%5==2:
            size = rng.randint(170,295)
        angle = math.radians(rng.uniform(-59,59)+tilt+(180 if i%7==0 else 0))
        rotation = np.array([[math.cos(angle),math.sin(angle)],
                             [-math.sin(angle),math.cos(angle)]])
        if i%3==0:
            rotation[:,0] *= -1
        x = round(width/2+(rng.randint(170,width-170)-width/2)*spread)
        y = rng.randint(250,height-250)
        y += round((x-width/2)*math.tan(math.radians(tilt))*.4)
        transformed = [path @ rotation * (size/extent) + (x,y) for path in paths]
        left = [np.rint(path*16).astype(np.int32) for path in transformed]
        right = [(path * (-1,1) + (16*(width-1),0)).astype(np.int32) for path in left]
        # Rasterize at output size with subpixel antialiasing, then layer ink.
        mask = np.zeros_like(page)
        cv2.polylines(mask,left+right,False,255,1,cv2.LINE_AA,shift=4)
        dark, light = ((.52,.84),(.17,.41)) if dense else ((.58,.91),(.19,.47))
        depth = rng.uniform(*(dark if strong else light))
        if spatial_layers is not None:
            spatial_layers.append({
                'source':source,
                'color':color,
                'opacity':round(depth * (1 if dense else .66), 3),
                'paths':[path.tolist() for path in left+right],
            })
        page = (18+(page.astype(np.float32)-18)*(1-mask*(depth/255))).round().astype(np.uint8)
    return page
