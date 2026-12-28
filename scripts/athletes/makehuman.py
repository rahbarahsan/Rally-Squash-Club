"""Reads the CC0 MakeHuman base mesh, shape targets, skeleton and weights.

Source data: https://github.com/makehumancommunity/makehuman (assets are CC0 1.0).
Pass the path of a clone as MAKEHUMAN, or keep one beside this repository.
"""
import json
import os
from functools import lru_cache
from pathlib import Path

import numpy as np

DATA = Path(os.environ.get('MAKEHUMAN', '../makehuman')) / 'makehuman/data'
AGES = ('young', 'old')
FLIP = np.array([-0.1, 0.1, -0.1])  # decimetres facing +z -> metres facing -z


def load_base():
    verts, uvs, faces, groups = [], [], [], {}
    current = None
    for line in open(DATA / '3dobjs/base.obj'):
        head, _, rest = line.partition(' ')
        if head == 'v':
            verts.append([float(v) for v in rest.split()])
        elif head == 'vt':
            uvs.append([float(v) for v in rest.split()[:2]])
        elif head == 'g':
            current = rest.strip()
        elif head == 'f':
            corners = [c.split('/') for c in rest.split()]
            groups.setdefault(current, []).append(len(faces))
            faces.append(([int(c[0]) - 1 for c in corners], [int(c[1]) - 1 for c in corners]))
    return np.array(verts), np.array(uvs), faces, groups


@lru_cache(maxsize=None)
def load_target(name):
    path = DATA / 'targets' / f'{name}.target'
    index, offset = [], []
    for line in open(path):
        if line.startswith('#') or not line.strip():
            continue
        parts = line.split()
        index.append(int(parts[0]))
        offset.append([float(v) for v in parts[1:4]])
    return np.array(index, dtype=int), np.array(offset, dtype=float).reshape(-1, 3)


def three_way(value, low, mid, high):
    """Split a 0..1 slider across a low, middle and high shape."""
    if value < 0.5:
        return {low: 1 - 2 * value, mid: 2 * value}
    return {mid: 2 - 2 * value, high: 2 * value - 1}


def compose(base, spec):
    """Blend a body from macro sliders plus named detail targets."""
    v = base.copy()

    def add(name, weight):
        if abs(weight) < 1e-4:
            return
        i, d = load_target(name)
        v[i] += d * weight

    male = spec.get('male', 1.0)
    genders = {'male': male, 'female': 1 - male}
    old = max(0.0, (spec.get('age', 0.5) - 0.5) * 2)
    ages = {'young': 1 - old, 'old': old}
    races = spec.get('race', {'caucasian': 1})
    total = sum(races.values())
    muscle = three_way(spec.get('muscle', 0.7), 'minmuscle', 'averagemuscle', 'maxmuscle')
    weight = three_way(spec.get('weight', 0.5), 'minweight', 'averageweight', 'maxweight')
    height = spec.get('height', 0.5)
    ideal = spec.get('ideal', 0.7)
    for g, gw in genders.items():
        for a, aw in ages.items():
            for r, rw in races.items():
                add(f'macrodetails/{r}-{g}-{a}', gw * aw * rw / total)
            for m, mw in muscle.items():
                for w, ww in weight.items():
                    k = gw * aw * mw * ww
                    add(f'macrodetails/universal-{g}-{a}-{m}-{w}', k)
                    if height != 0.5:
                        end = 'maxheight' if height > 0.5 else 'minheight'
                        add(f'macrodetails/height/{g}-{a}-{m}-{w}-{end}', k * abs(height - 0.5) * 2)
                    add(f'macrodetails/proportions/{g}-{a}-{m}-{w}-idealproportions', k * ideal)
    for name, value in spec.get('detail', {}).items():
        if '|' in name:  # 'folder/part-|incr|decr': one slider, two targets
            stem, up, down = name.split('|')
            add(f'{stem}{up if value > 0 else down}', abs(value))
        else:
            add(name, value)
    return v


def load_skeleton():
    skeleton = json.load(open(DATA / 'rigs/default.mhskel'))
    weights = json.load(open(DATA / 'rigs/default_weights.mhw'))['weights']
    return skeleton, weights


def joint_position(skeleton, verts, name):
    return verts[skeleton['joints'][name]].mean(axis=0)
