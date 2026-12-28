"""Sculpts a handful of low-detail spectators from the same human base mesh.

    MAKEHUMAN=/path/to/makehuman python scripts/athletes/crowd.py

Each one is stored twice, sitting and on their feet, so the game can blend between
the two on the graphics card. Writes public/models/crowd.bin. Needs Blender's module.
"""
import json
import struct
from pathlib import Path

import bpy
import numpy as np
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as Rot

import build
import garments as g
import makehuman as mh
import topology as tp
from build import BONES, B
from people import AFRO, ASIA, EURO, man, woman

OUT = Path(__file__).resolve().parents[2] / 'public/models/crowd.bin'
SCALE = 8000.0
SKIN, TOP, LEGS, HAIR, SHOES = range(5)
# Triangles kept for each part.
BUDGET = {SKIN: 190, TOP: 190, LEGS: 170, HAIR: 90, SHOES: 60}

PEOPLE = [
    # (body, long sleeves, hair thickness, hair falls to, what they do when they stand)
    (man(race=EURO, muscle=0.5, weight=0.5), True, 0.016, 0.0, 'arms'),
    (woman(race=ASIA, muscle=0.5, weight=0.45), True, 0.024, 0.17, 'clap'),
    (man(race=AFRO, age=0.68, muscle=0.5, weight=0.72), False, 0.007, 0.0, 'clap'),
    (woman(race=EURO, muscle=0.5, weight=0.5), False, 0.022, 0.09, 'arms'),
    (man(race=ASIA, muscle=0.45, weight=0.4), False, 0.02, 0.0, 'fist'),
]


def decimate(verts, faces, target):
    tris = build.triangles(faces)
    used, small = tp.compact(tris)
    me = bpy.data.meshes.new('part')
    me.from_pydata([tuple(map(float, p)) for p in verts[used]], [], small)
    me.update()
    ob = bpy.data.objects.new('part', me)
    bpy.context.collection.objects.link(ob)
    m = ob.modifiers.new('less', 'DECIMATE')
    m.ratio = min(1.0, target / len(small))
    out = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    p = np.array([v.co[:] for v in out.vertices])
    f = np.array([list(t.vertices) for t in out.polygons])
    bpy.data.objects.remove(ob)
    return p, f


def between(a, b):
    a, b = a / np.linalg.norm(a), np.array(b, float) / np.linalg.norm(b)
    c = np.cross(a, b)
    s = np.linalg.norm(c)
    if s < 1e-8:
        return Rot.identity()
    return Rot.from_rotvec(c / s * np.arctan2(s, a @ b))


def half(a, b):
    return a * Rot.from_rotvec((a.inv() * b).as_rotvec() * 0.5)


def pose(J, spec):
    """Global rotation and joint position for each bone."""
    R, P = {}, {}
    pel, chest, head = (Rot.from_euler('YXZ', spec[k], degrees=True) for k in ('pelvis', 'chest', 'head'))
    R['pelvis'], P['pelvis'] = pel, np.array(spec['at'], float)
    mid = half(pel, chest)
    P['spine'] = P['pelvis'] + pel.apply(J['spine'] - J['pelvis'])
    R['spine'] = mid
    P['chest'] = P['spine'] + mid.apply(J['chest'] - J['spine'])
    R['chest'] = chest
    P['neck'] = P['chest'] + chest.apply(J['neck'] - J['chest'])
    R['neck'] = half(chest, head)
    P['head'] = P['neck'] + R['neck'].apply(J['head'] - J['neck'])
    R['head'] = head
    for i, s in enumerate('LR'):
        k = -1 if s == 'L' else 1
        flip = np.array([k, 1, 1])
        lift = Rot.from_euler('z', k * spec.get('lift', 0), degrees=True)
        R[f'clavicle{s}'] = chest * lift
        P[f'clavicle{s}'] = P['chest'] + chest.apply(J[f'clavicle{s}'] - J['chest'])
        P[f'arm{s}'] = P[f'clavicle{s}'] + R[f'clavicle{s}'].apply(J[f'shoulder{s}'] - J[f'clavicle{s}'])
        arm, fore = (spec[n] if not isinstance(spec[n], dict) else spec[n][s] for n in ('arm', 'fore'))
        R[f'arm{s}'] = between(J[f'elbow{s}'] - J[f'shoulder{s}'], np.array(arm) * flip)
        P[f'fore{s}'] = P[f'twist{s}'] = P[f'arm{s}'] + R[f'arm{s}'].apply(J[f'elbow{s}'] - J[f'shoulder{s}'])
        R[f'fore{s}'] = R[f'twist{s}'] = between(J[f'wrist{s}'] - J[f'elbow{s}'], np.array(fore) * flip)
        P[f'hand{s}'] = P[f'fore{s}'] + R[f'fore{s}'].apply(J[f'wrist{s}'] - J[f'elbow{s}'])
        R[f'hand{s}'] = R[f'fore{s}']
        P[f'thigh{s}'] = P['pelvis'] + pel.apply(J[f'hip{s}'] - J['pelvis'])
        R[f'thigh{s}'] = between(J[f'knee{s}'] - J[f'hip{s}'], np.array(spec['thigh']) * flip)
        P[f'shin{s}'] = P[f'thigh{s}'] + R[f'thigh{s}'].apply(J[f'knee{s}'] - J[f'hip{s}'])
        R[f'shin{s}'] = between(J[f'ankle{s}'] - J[f'knee{s}'], np.array(spec['shin']) * flip)
        P[f'foot{s}'] = P[f'shin{s}'] + R[f'shin{s}'].apply(J[f'ankle{s}'] - J[f'knee{s}'])
        R[f'foot{s}'] = Rot.from_euler('y', -k * 8, degrees=True)
        P[f'toe{s}'] = P[f'foot{s}'] + R[f'foot{s}'].apply(J[f'toe{s}'] - J[f'ankle{s}'])
        R[f'toe{s}'] = R[f'foot{s}']
        for a, b, h in (('arm', 'fore', 'Elbow'), ('thigh', 'shin', 'Knee')):
            R[f'half{h}{s}'], P[f'half{h}{s}'] = half(R[a + s], R[b + s]), P[b + s]
        R[f'halfShoulder{s}'], P[f'halfShoulder{s}'] = half(R[f'clavicle{s}'], R[f'arm{s}']), P[f'arm{s}']
        R[f'halfHip{s}'], P[f'halfHip{s}'] = half(pel, R[f'thigh{s}']), P[f'thigh{s}']
    return R, P


def bind_points(J):
    at = {k: J[k] for k in ('pelvis', 'spine', 'chest', 'neck', 'head')}
    for s in 'LR':
        at |= {
            f'clavicle{s}': J[f'clavicle{s}'], f'arm{s}': J[f'shoulder{s}'], f'fore{s}': J[f'elbow{s}'], f'twist{s}': J[f'elbow{s}'],
            f'hand{s}': J[f'wrist{s}'], f'thigh{s}': J[f'hip{s}'], f'shin{s}': J[f'knee{s}'], f'foot{s}': J[f'ankle{s}'], f'toe{s}': J[f'toe{s}'],
            f'halfElbow{s}': J[f'elbow{s}'], f'halfKnee{s}': J[f'knee{s}'], f'halfShoulder{s}': J[f'shoulder{s}'], f'halfHip{s}': J[f'hip{s}'],
        }
    return at


def skin(points, weights, J, spec):
    R, P = pose(J, spec)
    at = bind_points(J)
    out = np.zeros_like(points)
    for b in BONES:
        w = weights[:, B[b]]
        if w.max() > 0:
            out += (R[b].apply(points - at[b]) + P[b]) * w[:, None]
    return out


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    base, _, faces, groups = mh.load_base()
    skeleton, raw = mh.load_skeleton()
    n = len(base)
    W = build.bone_weights(raw, n)
    body_faces = [faces[i][0] for i in groups['body']]
    used = np.unique(np.concatenate(body_faces))
    smooth = tp.smoother(n, body_faces)[0]
    arrays, people = {}, []
    for index, (spec, long_sleeves, thick, fall, act) in enumerate(PEOPLE):
        body = g.Body(base, skeleton, spec)
        J, v = body.j, body.v.copy()
        legs = sum(W[:, B[f'{k}{s}']] for s in 'LR' for k in ('thigh', 'shin', 'halfKnee', 'halfHip', 'foot', 'toe'))
        hands = W[:, B['handL']] + W[:, B['handR']]
        fore = sum(W[:, B[f'{k}{s}']] for s in 'LR' for k in ('fore', 'twist', 'halfElbow'))
        eye = J['eyeL']
        mid = np.array([0, eye[1] + 0.012, J['head'][2] + 0.012])
        rel = v - mid
        az = np.abs(np.arctan2(rel[:, 0], -rel[:, 2])) / np.pi
        up = (v[:, 1] - (eye[1] - 0.09)) / (J['top'][1] - (eye[1] - 0.09))
        line = np.interp(az, [0, 0.2, 0.32, 0.4, 0.5, 0.62, 0.76, 1], [0.78, 0.78, 0.7, 0.55, 0.45, 0.35, 0.16, 0.05])
        head = v[:, 1] > J['neck'][1] + 0.015
        zone = np.full(n, SKIN)
        zone[~head] = TOP
        zone[(~head) & (np.hypot(v[:, 0], v[:, 2] - J['neck'][2] + 0.02) < 0.062) & (v[:, 1] > J['chest'][1] + 0.1)] = SKIN
        zone[(~head) & ((legs > 0.5) | (v[:, 1] < J['pelvis'][1] - 0.02)) & (hands + fore < 0.3)] = LEGS
        zone[v[:, 1] < J['ankleL'][1] + 0.02] = SHOES
        zone[hands > 0.5] = SKIN
        if not long_sleeves:
            zone[(fore > 0.55) & (zone == TOP)] = SKIN
        hairy = head & (up > line - (fall * 1.5) * (az > 0.36)) & (W[:, B['head']] > 0.4)
        zone[hairy] = HAIR
        nrm = tp.vertex_normals(v, body_faces)
        push = np.choose(zone, [0, 0.013, 0.012, 0.012, thick])
        v += nrm * push[:, None]
        cloth = np.isin(zone, (TOP, LEGS)).astype(float)
        v = tp.relax(v, smooth, 0.5, 10, cloth)
        v = tp.relax(v, smooth, 0.5, 6, (zone == HAIR).astype(float))
        if fall:
            # Hair that hangs: pull the lower edge down and out behind the neck.
            low = np.clip((line + 0.18 - up) / 0.35, 0, 1) * (zone == HAIR) * (az > 0.36)
            v[:, 1] -= low * fall
            v[:, 2] += low * 0.02
        points, tris, zones = [], [], []
        start = 0
        for z, budget in BUDGET.items():
            fs = [f for f in body_faces if any(zone[a] == z for a in f)]
            if z == SKIN:
                fs = [f for f in fs if sum(zone[a] == z for a in f) > 1]
            p, f = decimate(v, fs, budget)
            points.append(p)
            tris.append(f + start)
            zones.append(np.full(len(p), z))
            start += len(p)
        p, f, z = np.concatenate(points), np.concatenate(tris), np.concatenate(zones)
        _, near = cKDTree(v[used]).query(p, k=3)
        w = W[used][near].mean(axis=1)
        w /= w.sum(axis=1, keepdims=True)
        sit = {
            'at': (0, 0.1, 0.03), 'pelvis': (0, 4, 0), 'chest': (0, -7, 0), 'head': (0, -2, 0), 'lift': 2,
            'thigh': (0.2, -0.1, -1), 'shin': (0.03, -1, 0.1), 'arm': (0.2, -0.92, -0.32), 'fore': (-0.3, -0.42, -0.85),
        }
        if index % 2:
            sit |= {'arm': (0.12, -0.9, -0.42), 'fore': (-0.55, 0.12, -0.8), 'chest': (0, -11, 0)}
        rise = {
            'at': (0, J['pelvis'][1] - 0.45, -0.24), 'pelvis': (0, -3, 0), 'chest': (0, -4, 0), 'head': (0, 6, 0),
            'thigh': (0.1, -1, -0.06), 'shin': (0.03, -1, 0.05),
        } | {
            'arms': {'lift': 26, 'arm': (0.42, 0.85, -0.3), 'fore': (0.12, 0.97, -0.16)},
            'clap': {'lift': 4, 'arm': (0.3, -0.62, -0.7), 'fore': (-0.62, 0.35, -0.7)},
            'fist': {'lift': 12, 'arm': {'L': (0.2, -0.95, -0.1), 'R': (0.5, 0.75, -0.4)}, 'fore': {'L': (-0.2, -0.7, -0.6), 'R': (0.0, 0.98, -0.1)}},
        }[act]
        seat, stand = skin(p, w, J, sit), skin(p, w, J, rise)
        q = lambda a: np.round(a * SCALE).astype(np.int16)
        arrays |= {
            f'{index}.seat': q(seat), f'{index}.stand': q(stand), f'{index}.zone': z.astype(np.uint8), f'{index}.index': f.astype(np.uint16),
        }
        people.append({'act': act, 'male': spec['male'], 'vertices': len(p)})
        print(act, len(p), 'verts', len(f), 'tris', 'seat y', seat[:, 1].min().round(2), seat[:, 1].max().round(2), 'stand', stand[:, 1].min().round(2), stand[:, 1].max().round(2))
    header = {'scale': SCALE, 'people': people, 'arrays': {}}
    blob = b''
    for k, a in arrays.items():
        while len(blob) % 4:
            blob += b'\0'
        header['arrays'][k] = [a.dtype.name, len(blob), int(a.size)]
        blob += a.tobytes()
    text = json.dumps(header, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    OUT.write_bytes(struct.pack('<4sI', b'RSC1', len(text)) + text + blob)
    print('crowd.bin', OUT.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
