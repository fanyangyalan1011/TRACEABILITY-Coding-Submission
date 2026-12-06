"""Curated clips from the existing Workshop 2 YOLO pose dataset."""
import csv
import re
from difflib import get_close_matches
from pathlib import Path

import numpy as np

CLIPS = (
    ('gather', 'Gather the arms', 'gather close fold folded cross crossed inward contained 收拢 抱臂 交叉',
     5.08, 5.94, 'Tenderness', 'Close / protective',
     'a human figure holding their arms close to the body, a contained gesture'),
    ('reach', 'Reach and open', 'reach reaching stretch stretching open opening extend extending outwards outstretched 伸手 张开 展开 伸展',
     22.4, 23.74, 'Release', 'Open / expanding',
     'a human figure reaching out with an arm, expanding arms and an open posture'),
)


def load_archive(path: Path):
    frames = {}
    with path.open(encoding='utf-8', newline='') as file:
        for row in csv.DictReader(file):
            if row['person'] != '0':
                continue
            time = float(row['time_seconds'])
            frames.setdefault(time, np.zeros((17,3)))[int(row['keypoint_id'])] = [
                float(row[key]) for key in ('x','y','confidence')
            ]
    archive = {}
    for ident,title,tags,start,end,mood,gesture,description in CLIPS:
        poses = [(time, points.copy()) for time,points in sorted(frames.items())
                 if start <= time <= end and min(points[[5,6,9,10],2]) >= .35]
        if len(poses)<3:
            continue
        valid = np.concatenate([p[p[:,2]>=.35,:2] for _,p in poses])
        middle = (valid.max(axis=0)+valid.min(axis=0))/2
        size = max(1,float(np.ptp(valid,axis=0).max()))*1.20
        reaches, speeds, track, samples = [], [], [], []
        for index,(time,points) in enumerate(poses):
            shoulders = points[[5,6],:2]
            span = max(12,float(np.linalg.norm(shoulders[0]-shoulders[1])))
            wrists = points[[9,10],:2]
            reaches.append(float(np.linalg.norm(wrists[0]-wrists[1])/span))
            track.append((time,(wrists-shoulders.mean(axis=0))/span))
            points[:,:2] = (points[:,:2]-middle)/size+.5
            samples.append({'frame':index,'time':time-poses[0][0],'points':points.tolist()})
        for (t0,p0),(t1,p1) in zip(track,track[1:]):
            speeds.extend(np.linalg.norm(p1-p0,axis=1)/max(.05,t1-t0))
        speed = float(np.median(speeds))
        movement = {'mood':mood,'gesture':gesture,'energy':'held' if speed<.15 else (
            'flowing' if speed<1.3 else 'quick'),'poses':samples,'wrist_speed':round(speed,2),
            'openness':round(float(np.median(reaches)),2),'observations':len(samples),
            'duration':round(samples[-1]['time'],2),'archive_title':title}
        archive[ident] = {'id':ident,'title':title,'tags':tags,'description':description,
                          'movement':movement}
    return archive

def find_clips(archive, query):
    words = re.findall(r"[^\W_]+", query.casefold())
    if not words:
        return list(archive.values())
    common = {'a','the','my','your','to','and','arms','arm','both','hands','hand'}
    words = [word for word in words if word not in common]
    ranked = []
    for clip in archive.values():
        vocabulary = set(re.findall(r"[^\W_]+", clip['tags'].casefold())) - common
        exact = sum(word in vocabulary or any(
            re.search(r'[\u3400-\u9fff]',token) and token in word
            for token in vocabulary) for word in words)
        fuzzy = sum(bool(get_close_matches(word,vocabulary,n=1,cutoff=.84))
                    for word in words if word not in vocabulary and len(word)>=5)
        if exact or fuzzy:
            ranked.append((2*exact+.5*fuzzy,clip))
    return [clip for _,clip in sorted(ranked,key=lambda pair:pair[0],reverse=True)]
