"""Preserve the print's projection while opening a curved passage in depth."""
from collections import defaultdict
from functools import lru_cache
from itertools import product
import math
import random

SCALE = 150
PAPER_WIDTH = 1500
PAPER_HEIGHT = 1740
CLEAR_PASSAGE_RADIUS = .98
PASSAGE_RADIUS = 1.78


def spiral_route(rng):
    """Generate a front approach, a corkscrew and a smooth side exit."""
    direction = rng.choice(('left','right','top','bottom'))
    exits = {'left':(-8,0,0),'right':(8,0,0),'top':(0,8,0),'bottom':(0,-8,0)}
    ex,ey,_ = exits[direction]
    phase = rng.uniform(0,math.tau)
    handed = rng.choice((-1,1))
    center = (-.12,-.92)
    controls = [(center[0],center[1],11.8),(center[0],center[1],7.2)]
    for i in range(25):
        t = i/24
        angle = phase+handed*math.tau*1.22*t
        radius = .3+1.03*math.sin(math.pi*t*.76)
        controls.append((center[0]+radius*math.cos(angle),
                         center[1]+radius*math.sin(angle),5.25-7.3*t))
    controls.extend([(ex*.32,ey*.32,-2.65),(ex*.62,ey*.62,-2.7),(ex,ey,-2.55)])
    padded = [controls[0],*controls,controls[-1]]
    dense = []
    for a,b,c,d in zip(padded,padded[1:],padded[2:],padded[3:]):
        for i in range(16):
            t = i/16
            dense.append(tuple(.5*(2*y+(-x+z)*t+(2*x-5*y+4*z-w)*t*t
                                     +(-x+3*y-3*z+w)*t*t*t)
                               for x,y,z,w in zip(a,b,c,d)))
    dense.append(controls[-1])
    length = 0
    distances = [0]
    for a,b in zip(dense,dense[1:]):
        length += math.dist(a,b)
        distances.append(length)
    intervals = math.ceil(length/.12)
    route = []
    upper = 1
    for index in range(intervals+1):
        distance = length*index/intervals
        while upper < len(distances)-1 and distances[upper]<distance:
            upper += 1
        low,high = distances[upper-1],distances[upper]
        t = (distance-low)/(high-low)
        route.append(tuple(round(a+(b-a)*t,5) for a,b in zip(dense[upper-1],dense[upper])))
    return route,direction


def route_frames(route):
    def unit(vec):
        length = math.hypot(*vec)
        return tuple(value/length for value in vec)

    frames = []
    right = (1,0,0)
    for i,eye in enumerate(route):
        before = route[max(0,i-3)]
        after = route[min(len(route)-1,i+3)]
        forward = unit(tuple(b-a for a,b in zip(before,after)))
        dot = sum(a*b for a,b in zip(right,forward))
        right = unit(tuple(r-dot*f for r,f in zip(right,forward)))
        frames.append({'eye':eye,'forward':forward,'right':right})
    return frames


class Passage:
    """Index the overlapping spherical clearance volumes of the route."""
    def __init__(self, route):
        self.cells = defaultdict(list)
        for point in route:
            low = [x-PASSAGE_RADIUS for x in point]
            high = [x+PASSAGE_RADIUS for x in point]
            for cell in self.cell_keys(low,high):
                self.cells[cell].append(point)

    @staticmethod
    def cell_keys(low,high):
        return product(*(range(math.floor(a),math.floor(b)+1) for a,b in zip(low,high)))

    def clip(self,points,radius):
        bounds = tuple(zip(*points))
        if not any(key in self.cells for key in self.cell_keys(map(min,bounds),map(max,bounds))):
            return [points]
        fragments,current = [],[]
        for start,end in zip(points,points[1:]):
            delta = tuple(b-a for a,b in zip(start,end))
            length_squared = sum(x*x for x in delta)
            if not length_squared:
                continue
            centers = {p for key in self.cell_keys(map(min,zip(start,end)),map(max,zip(start,end)))
                       for p in self.cells.get(key,())}
            removed = []
            for center in centers:
                offset = tuple(a-b for a,b in zip(start,center))
                b = sum(a*b for a,b in zip(offset,delta))
                c = sum(x*x for x in offset)-radius*radius
                discriminant = b*b-length_squared*c
                if discriminant <= 0:
                    continue
                root = math.sqrt(discriminant)
                low,high = max(0,(-b-root)/length_squared),min(1,(-b+root)/length_squared)
                if low < high:
                    removed.append((low,high))
            allowed = []
            cursor = 0
            for low,high in sorted(removed):
                if low-cursor>1e-8:
                    allowed.append((cursor,low))
                cursor = max(cursor,high)
            if 1-cursor>1e-8:
                allowed.append((cursor,1))
            for u,v in allowed:
                p = tuple(a+u*d for a,d in zip(start,delta)) if u else start
                q = tuple(a+v*d for a,d in zip(start,delta)) if v != 1 else end
                if not current or current[-1] != p:
                    if len(current)>1:
                        fragments.append(current)
                    current = [p]
                current.append(q)
            if (not allowed or allowed[-1][1] != 1) and current:
                if len(current)>1:
                    fragments.append(current)
                current = []
        if len(current)>1:
            fragments.append(current)
        return fragments


@lru_cache(maxsize=4096)
def colour_grade(swatch,band):
    original = [int(swatch[i:i+2],16) for i in (1,3,5)]
    gray = sum(channel*weight for channel,weight in zip(original,(.213,.715,.072)))
    # Preserve the sampled hue while bringing chroma forward well into the middle layers.
    saturation = 1.65*(band/7)**.68
    return '#'+''.join(f'{round(max(0,min(255,gray+(value-gray)*saturation))):02x}'
                      for value in original)


def build_space(layers,sources,query):
    rng = random.Random(1740)
    route,exit_direction = spiral_route(random.Random())
    passage = Passage(route)
    paths = {item['id']: [] for item in sources}
    styles = {item['id']: [] for item in sources}
    for layer in layers:
        source = layer['source']
        depth = rng.uniform(-5.15,5.15)
        plane = rng.uniform(-.44,.44)
        for pixels in layer['paths']:
            if len(pixels)<2:
                continue
            xy = [((x/16-(PAPER_WIDTH-1)/2)/SCALE,
                   ((PAPER_HEIGHT-1)/2-y/16)/SCALE) for x,y in pixels]
            phase = rng.uniform(0,math.tau)
            z = depth*.76+rng.uniform(-1.55,1.55)
            points = [(x,y,z+plane*x+.34*math.sin(x*.85+y*.60+phase)) for x,y in xy]
            # The core stays clear along the entire route. Within the wider
            # shoulder, more contours survive as distance from the route increases.
            radius = rng.uniform(CLEAR_PASSAGE_RADIUS,PASSAGE_RADIUS)
            for fragment in passage.clip(points,radius):
                middle = fragment[len(fragment)//2]
                radial = math.sqrt(sum((coordinate/size)**2 for coordinate,size in zip(middle,(4.7,5.35,4.7))))
                density = max(0,min(1,(1.45-radial)/1.15))
                band = round(7*density)
                opacity = round((.16+.78*density)*(.77+.23*layer['opacity']),2)
                swatch = layer['color']
                paths[source].append([(round(x,5),round(y,5),round(z,5)) for x,y,z in fragment])
                styles[source].append((swatch,opacity,band,colour_grade(swatch,band)))
    return {'query':query,'sources':sources,'paths':paths,'styles':styles,
            'route':route_frames(route),'exit_direction':exit_direction,'version':3}


def preview_geometry(space):
    """Sample the exported polylines for interactive viewing."""
    preview,colors = {},{}
    for source,paths in space['paths'].items():
        stride = max(1,math.ceil(len(paths)/850))
        preview[source] = [
            path if len(path)<=36 else [path[round(i*(len(path)-1)/35)] for i in range(36)]
            for path in paths[::stride]
        ]
        colors[source] = space['styles'][source][::stride]
    return {**space,'paths':preview,'styles':colors}
