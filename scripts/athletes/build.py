"""Builds public/models/athletes.bin: skin, sportswear, shoes and rig for everyone.

    MAKEHUMAN=/path/to/makehuman python scripts/athletes/build.py [--folds folds.npz]

Needs numpy and scipy. Wrinkle data comes from folds.py (Blender as a module).
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np

import garments as g
import makehuman as mh
import topology as tp
from people import PEOPLE

OUT = Path(__file__).resolve().parents[2] / 'public/models/athletes.bin'
SCALE = 14000.0

BONES = [
    'pelvis', 'spine', 'chest', 'neck', 'head',
    'clavicleL', 'clavicleR', 'armL', 'armR', 'foreL', 'foreR', 'twistL', 'twistR',
    'handL', 'handR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR',
    # Joints that turn half way, so elbows, knees, shoulders and hips keep their volume.
    'halfElbowL', 'halfElbowR', 'halfKneeL', 'halfKneeR',
    'halfShoulderL', 'halfShoulderR', 'halfHipL', 'halfHipR',
]
B = {n: i for i, n in enumerate(BONES)}
HALF = [
    ('armL', 'foreL', 'halfElbowL'), ('armR', 'foreR', 'halfElbowR'),
    ('thighL', 'shinL', 'halfKneeL'), ('thighR', 'shinR', 'halfKneeR'),
    ('clavicleL', 'armL', 'halfShoulderL'), ('clavicleR', 'armR', 'halfShoulderR'),
    ('chest', 'armL', 'halfShoulderL'), ('chest', 'armR', 'halfShoulderR'),
    ('pelvis', 'thighL', 'halfHipL'), ('pelvis', 'thighR', 'halfHipR'),
]


def target_bone(name):
    side = name[-1] if name.endswith(('.L', '.R')) else ''
    stem = name[:-2] if side else name
    table = [
        (('root', 'spine05', 'pelvis'), 'pelvis'),
        (('spine04', 'spine03'), 'spine'),
        (('spine02', 'spine01', 'breast'), 'chest'),
        (('neck01', 'neck02'), 'neck'),
        (('clavicle', 'shoulder01'), 'clavicle'),
        (('upperarm',), 'arm'),
        (('lowerarm01',), 'fore'),
        (('lowerarm02',), 'twist'),
        (('wrist', 'metacarpal', 'finger'), 'hand'),
        (('upperleg',), 'thigh'),
        (('lowerleg',), 'shin'),
        (('foot',), 'foot'),
        (('toe',), 'toe'),
    ]
    for prefixes, bone in table:
        if stem.startswith(prefixes):
            return bone + side if bone + side in B else bone
    return 'head'


def bone_weights(skeleton_weights, n):
    w = np.zeros((n, len(BONES)))
    for name, rows in skeleton_weights.items():
        b = B[target_bone(name)]
        i = np.array([r[0] for r in rows], int)
        x = np.array([r[1] for r in rows])
        np.add.at(w[:, b], i, x)
    w /= np.maximum(w.sum(axis=1, keepdims=True), 1e-9)
    for a, b, h in HALF:
        x = 2 * np.minimum(w[:, B[a]], w[:, B[b]]) * np.maximum(w[:, B[a]], w[:, B[b]])
        share = np.minimum(np.minimum(w[:, B[a]], w[:, B[b]]), x)
        w[:, B[a]] -= share
        w[:, B[b]] -= share
        w[:, B[h]] += 2 * share
    return w


def top_four(w):
    order = np.argsort(-w, axis=1)[:, :4]
    top = np.take_along_axis(w, order, axis=1)
    top /= np.maximum(top.sum(axis=1, keepdims=True), 1e-9)
    q = np.floor(top * 255 + 0.5).astype(int)
    q[:, 0] += 255 - q.sum(axis=1)
    return order.astype(np.uint8), q.astype(np.uint8)


def clean_cut(faces, field, verts):
    """Keep field < 0 and slide the cut edge exactly on to field = 0.

    Returns (used, faces, matrix): matrix rebuilds the cut vertices for any body.
    """
    import scipy.sparse as sp

    keep = field < 0
    kept = g.cut(faces, keep)
    used, small = tp.compact(kept)
    inverse = {int(v): i for i, v in enumerate(used)}
    neighbours = {}
    for a, b in tp.edges_of(faces):
        neighbours.setdefault(a, []).append(b)
        neighbours.setdefault(b, []).append(a)
    border = {v for loop in tp.boundary_loops(small) for v in loop}
    rows, cols, vals = [], [], []
    for i, v in enumerate(used):
        v = int(v)
        best = None
        if i in border:
            for u in neighbours[v]:
                if u in inverse:
                    continue
                t = field[v] / (field[v] - field[u]) if field[u] > field[v] else 0
                t = float(np.clip(t, 0, 0.95))
                if best is None or t < best[1]:
                    best = (u, t)
        if best:
            rows += [i, i]
            cols += [v, best[0]]
            vals += [1 - best[1], best[1]]
        else:
            rows.append(i)
            cols.append(v)
            vals.append(1.0)
    m = sp.csr_matrix((vals, (rows, cols)), shape=(len(used), len(verts)))
    return used, small, m


def split_seams(faces, island):
    """Duplicate vertices where faces of different texture islands meet."""
    remap = {}
    source = []
    out = []
    for f, k in zip(faces, island):
        row = []
        for v in f:
            key = (v, k)
            if key not in remap:
                remap[key] = len(source)
                source.append(v)
            row.append(remap[key])
        out.append(row)
    keys = sorted(remap, key=remap.get)
    return out, np.array(source), np.array([k for _, k in keys])


def triangles(faces):
    out = []
    for f in faces:
        out.append((f[0], f[1], f[2]))
        if len(f) == 4:
            out.append((f[0], f[2], f[3]))
    return np.array(out, dtype=np.uint32)


# ---------------------------------------------------------------- hands
CURL = {
    # knuckle, middle, tip (degrees) for each finger; thumb handled apart
    'grip': {2: (48, 62, 34), 3: (56, 64, 36), 4: (62, 64, 36), 5: (66, 62, 34)},
    'rest': {2: (10, 20, 10), 3: (16, 24, 12), 4: (20, 26, 14), 5: (24, 26, 14)},
}


def rotate(points, centre, axis, degrees):
    a = np.radians(degrees)
    axis = axis / np.linalg.norm(axis)
    p = points - centre
    return (
        centre
        + p * np.cos(a)
        + np.cross(axis, p) * np.sin(a)
        + np.outer(p @ axis, axis) * (1 - np.cos(a))
    )


def curl_hands(body, skeleton, weights):
    """Bake a racket grip into the right hand and a loose left hand."""
    v = body.v
    bones = skeleton['bones']

    def at(b, e='head'):
        return mh.joint_position(skeleton, v, bones[b][e])

    result = v.copy()
    frames = {}
    for side, kind in (('L', 'rest'), ('R', 'grip')):
        wrist = at(f'wrist.{side}')
        index = at(f'finger2-1.{side}')
        little = at(f'finger5-1.{side}')
        forward = (index + little) / 2 - wrist
        forward /= np.linalg.norm(forward)
        across = index - little  # towards the thumb
        across -= forward * (across @ forward)
        across /= np.linalg.norm(across)
        palm = np.cross(forward, across) if side == 'R' else np.cross(across, forward)
        # The palm faces the thumb-side curl: check against the thumb tip.
        thumb = at(f'finger1-3.{side}', 'tail') - wrist
        if palm @ thumb < 0:
            palm = -palm
        axis = np.cross(forward, palm)
        for finger in (5, 4, 3, 2):
            angles = CURL[kind][finger]
            joints = [at(f'finger{finger}-{k}.{side}') for k in (1, 2, 3)]
            for k in (2, 1, 0):  # tip first, so each hinge carries the rest
                w = sum(weights[f'finger{finger}-{m}.{side}'] for m in range(k + 1, 4))
                hit = w > 1e-3
                turned = rotate(result[hit], joints[k], axis, angles[k])
                result[hit] += (turned - result[hit]) * w[hit][:, None]
        joints = [at(f'finger1-{k}.{side}') for k in (1, 2, 3)]
        swing = 26 if kind == 'grip' else 8
        for k, angle in ((2, 40 if kind == 'grip' else 12), (1, 26 if kind == 'grip' else 8)):
            w = sum(weights[f'finger1-{m}.{side}'] for m in range(k + 1, 4))
            hit = w > 1e-3
            hinge = np.cross(at(f'finger1-3.{side}', 'tail') - joints[1], palm + across * -0.9)
            turned = rotate(result[hit], joints[k], hinge, angle)
            result[hit] += (turned - result[hit]) * w[hit][:, None]
        w = sum(weights[f'finger1-{m}.{side}'] for m in (1, 2, 3))
        hit = w > 1e-3
        turned = rotate(result[hit], joints[0], forward, swing * (1 if side == 'R' else -1))
        result[hit] += (turned - result[hit]) * w[hit][:, None]
        frames[side] = {'wrist': wrist, 'forward': forward, 'across': across, 'palm': palm}
    body.v = result
    body.hands = frames
    return body


# ---------------------------------------------------------------- shoes
SHOE_N = 44


def shoe_sole(upper, side):
    """A moulded sole wrapped round the outline of the upper."""
    low = upper[upper[:, 1] < 0.055]
    centre = np.array([(low[:, 0].min() + low[:, 0].max()) / 2, 0, (low[:, 2].min() + low[:, 2].max()) / 2])
    d = low - centre
    r = np.hypot(d[:, 0], d[:, 2])
    th = np.arctan2(d[:, 0], -d[:, 2])
    out = np.zeros(SHOE_N)
    for i in range(SHOE_N):
        a = i / SHOE_N * 2 * np.pi - np.pi
        k = np.abs(np.angle(np.exp(1j * (th - a)))) < 0.16
        out[i] = r[k].max() if k.any() else np.nan
    bad = np.isnan(out)
    out[bad] = np.interp(np.flatnonzero(bad), np.flatnonzero(~bad), out[~bad])
    for _ in range(3):
        out = (np.roll(out, 1) + 2 * out + np.roll(out, -1)) / 4
    a = np.arange(SHOE_N) / SHOE_N * 2 * np.pi - np.pi
    sx, cz = np.sin(a), -np.cos(a)
    toe = centre[2] - out.max()
    length = 2 * out.max()

    def ring(y, grow):
        p = np.stack([centre[0] + sx * (out + grow), np.full(SHOE_N, y), centre[2] + cz * (out + grow)], axis=1)
        spring = np.clip(1 - (p[:, 2] - toe) / (0.3 * length), 0, 1) ** 2
        p[:, 1] += spring * 0.011
        return p

    rings = [ring(0.0, -0.012), ring(0.0005, -0.003), ring(0.006, 0.0025), ring(0.019, 0.0035), ring(0.027, 0.001), ring(0.0285, -0.006)]
    cap = np.array([[centre[0], 0.0005, centre[2]]])
    return np.concatenate(rings + [cap])


def sole_faces():
    f = []
    for k in range(5):
        for i in range(SHOE_N):
            j = (i + 1) % SHOE_N
            f.append([k * SHOE_N + i, k * SHOE_N + j, (k + 1) * SHOE_N + j, (k + 1) * SHOE_N + i])
    c = 6 * SHOE_N
    for i in range(SHOE_N):
        f.append([c, (i + 1) % SHOE_N, i])
    return f


LACES = 5


def laces(upper):
    """Flat laces laid across the instep."""
    ridge_z = np.linspace(upper[:, 2].min() + 0.105, upper[:, 2].min() + 0.178, LACES)
    out = []
    for z in ridge_z:
        near = upper[np.abs(upper[:, 2] - z) < 0.016]
        top = near[np.argsort(-near[:, 1])[:4]].mean(axis=0)
        for dx, drop in ((-0.021, 0.0135), (-0.0105, 0.0035), (0, 0), (0.0105, 0.0035), (0.021, 0.0135)):
            for dz, up in ((-0.0036, 0.0008), (0.0036, 0.0008), (0.0, 0.0042)):
                out.append([top[0] + dx, top[1] - drop + up + 0.0012, z + dz])
    return np.array(out)


def lace_faces():
    f = []
    for k in range(LACES):
        base = k * 15
        for i in range(4):
            a, b = base + i * 3, base + (i + 1) * 3
            f += [[a, b, b + 2, a + 2], [a + 2, b + 2, b + 1, a + 1]]
    return f


# ---------------------------------------------------------------- main
def prepare(folds=None, export=False):
    base, _, faces, groups = mh.load_base()
    skeleton, raw = mh.load_skeleton()
    n = len(base)
    weights = {
        b: np.bincount([i for i, _ in r], [x for _, x in r], minlength=n)
        for b, r in raw.items()
    }
    for b in skeleton['bones']:
        weights.setdefault(b, np.zeros(n))
    W = bone_weights(raw, n)

    ref = g.Body(base, skeleton, PEOPLE['you-1'])
    info = g.regions(ref, ref.v, weights)
    J = ref.j
    v = ref.v
    neck_c = J['neck'] + np.array([0, 0, -0.022])
    rho = np.hypot(v[:, 0], v[:, 2] - neck_c[2])
    hole = np.where(v[:, 1] > J['chest'][1] + 0.03, 0.0745 - rho, -1.0)
    hem = J['pelvis'][1] - 0.062

    # ---- skin
    body_faces = [faces[i][0] for i in groups['body']]
    y = v[:, 1]
    skin_neck = (hole > -0.06) | (y > J['neck'][1] + 0.02)
    skin_arm = (info['arm'] > 0.3) & (info['armT'] > 0.36)
    skin_shoulder = (y > J['chest'][1] - 0.07) & (info['armT'] < 0.6) & ~skin_neck
    skin_leg = (info['leg'] > 0.5) & (info['legT'] > 0.36) & (y > J['ankleL'][1] + 0.035)
    kinds = {'body': [], 'shoulders': []}
    for f in body_faces:
        if all(skin_neck[a] or skin_arm[a] or skin_leg[a] for a in f):
            kinds['body'].append(f)
        elif all(skin_neck[a] or skin_arm[a] or skin_shoulder[a] for a in f):
            kinds['shoulders'].append(f)
    # Upper lashes only: the lower set reads as eyeliner at any distance.
    lash_faces = [faces[i][0] for k in groups if 'eyelash' in k for i in groups[k]]
    lash_faces = [f for f in lash_faces if v[f][:, 1].mean() > J['eyeL'][1] + 0.0005]
    kinds['body'] += lash_faces
    is_lash = np.zeros(n, bool)
    is_lash[np.unique(np.concatenate(lash_faces))] = True
    used, renumbered = tp.compact(kinds['body'] + kinds['shoulders'])
    split = len(kinds['body'])
    skin = {
        'used': used,
        'faces': renumbered,
        'body': triangles(renumbered[:split]),
        'shoulders': triangles(renumbered[split:]),
    }

    # ---- cloth, cut from the smooth body stocking
    tights = [faces[i][0] for i in groups['helper-tights']]
    is_t = np.zeros(n, bool)
    is_t[np.unique(np.concatenate(tights))] = True
    arm_region = (info['arm'] > 0.25) & (info['armT'] > -0.5)
    f_shirt = np.maximum.reduce([
        hole,
        hem - y,
        np.where(arm_region, (info['armT'] - 0.62) * 0.27, -1),
    ])
    waist = J['pelvis'][1] + 0.02
    f_shorts = np.maximum.reduce([
        y - waist,
        np.where(info['legT'] > -5, (info['legT'] - 0.63) * 0.45, -1),
        np.where(info['arm'] > 0.3, 0.05, -1),
    ])
    sock_top = J['ankleL'][1] + 0.105
    f_sock = np.where(info['leg'] > 0.3, y - sock_top, 0.05)
    shoe_top = J['ankleL'][1] + 0.022
    f_shoe = np.where(info['leg'] > 0.3, y - shoe_top + np.clip((v[:, 2] - J['ankleL'][2]) * -0.12, -0.01, 0.012), 0.05)

    pieces = {}
    for name, field, levels in (('shirt', f_shirt, 1), ('shorts', f_shorts, 1), ('sock', f_sock, 0), ('shoe', f_shoe, 1)):
        u, small, m = clean_cut(tights, field, v)
        chain = [m]
        fs = small
        count = len(u)
        for _ in range(levels):
            s, fs = tp.subdivide(count, fs)
            chain.append(s)
            count = s.shape[0]
        pieces[name] = {'cut': m, 'base': small, 'chain': chain, 'faces': fs, 'count': count}
        print(name, 'quads', len(fs), 'verts', count, 'loops', [len(x) for x in tp.boundary_loops(fs)])

    skirt_faces = [faces[i][0] for i in groups['helper-skirt']]
    f_skirt = (J['hipL'][1] - 0.235) - y
    f_skirt = np.maximum(f_skirt, y - waist)
    u, small, m = clean_cut(skirt_faces, f_skirt, v)
    s, fs = tp.subdivide(len(u), small)
    pieces['skirt'] = {'cut': m, 'base': small, 'chain': [m, s], 'faces': fs, 'count': s.shape[0]}
    print('skirt quads', len(fs), 'verts', s.shape[0])

    def through(piece, array):
        for m in piece['chain']:
            array = m @ array
        return array

    smooth = {
        k: tp.smoother(p['cut'].shape[0], p['base'])[0] for k, p in pieces.items()
    }

    def dress(body):
        """All cloth vertices for one person, in piece order."""
        normals = tp.vertex_normals(body.v, tights)
        local = g.regions(body, body.v, weights)
        out = {}
        for k in ('shirt', 'shorts'):
            p = pieces[k]
            cutv = p['cut'] @ body.v
            cutn = p['cut'] @ normals
            cutn /= np.maximum(np.linalg.norm(cutn, axis=1, keepdims=True), 1e-9)
            sub = {a: p['cut'] @ np.where(b < -5, 0, b) for a, b in local.items()}
            h = g.hang_shirt(body, cutv, cutn, sub) if k == 'shirt' else g.hang_shorts(body, cutv, cutn, sub)
            h = tp.relax(h, smooth[k], 0.5, 3)
            for m in p['chain'][1:]:
                h = m @ h
            if folds is not None and f'{k}_offset' in folds:
                key = f'{k}_offset' if body.spec['male'] > 0.5 else f'{k}_offset_f'
                nn = tp.vertex_normals(h, p['faces'])
                k_ = g.under_shirt(body, h[:, 1]) if k == 'shorts' else 1
                h = h + nn * (folds[key] * k_)[:, None]
            out[k] = h
        p = pieces['sock']
        cutn = p['cut'] @ normals
        sock = p['cut'] @ body.v + cutn * 0.0035
        out['sock'] = sock
        p = pieces['shoe']
        cutn = p['cut'] @ normals
        shoe = p['cut'] @ body.v
        for s, mask in (('L', shoe[:, 0] < 0), ('R', shoe[:, 0] >= 0)):
            ankle = body.j[f'ankle{s}']
            q = shoe[mask]
            toe_ = q[:, 2].min()
            t = np.clip((ankle[2] - q[:, 2]) / (ankle[2] - toe_), 0, 1)
            q = q + cutn[mask] * 0.0075
            q[:, 2] -= 0.012 * t ** 2
            # A rounded toe box and a flat bed for the sole.
            q[:, 1] += np.clip(q[:, 1] / 0.04, 0, 1) * 0.011 * t
            q[:, 1] = np.maximum(q[:, 1], 0.021)
            shoe[mask] = q
        shoe = tp.relax(shoe, smooth['shoe'], 0.5, 4)
        shoe[:, 1] = np.maximum(shoe[:, 1], 0.021)
        for m in p['chain'][1:]:
            shoe = m @ shoe
        out['shoe'] = shoe
        out['sole'] = np.concatenate([shoe_sole(shoe[shoe[:, 0] < 0], 'L'), shoe_sole(shoe[shoe[:, 0] >= 0], 'R')])
        out['lace'] = np.concatenate([laces(shoe[shoe[:, 0] < 0]), laces(shoe[shoe[:, 0] >= 0])])
        p = pieces['skirt']
        sk = p['cut'] @ body.v
        hipy = body.j['hipL'][1]
        fall = np.clip((hipy + 0.03 - sk[:, 1]) / 0.26, 0, 1)
        axis = body.j['pelvis'][2] - 0.005
        grow = 1.03 + fall * 0.2
        sk[:, 0] *= grow
        sk[:, 2] = axis + (sk[:, 2] - axis) * grow
        ang = np.arctan2(sk[:, 0], sk[:, 2] - axis)
        ripple = np.sin(ang * 11) * 0.011 * fall
        r = np.hypot(sk[:, 0], sk[:, 2] - axis)
        sk[:, 0] *= 1 + ripple / r
        sk[:, 2] = axis + (sk[:, 2] - axis) * (1 + ripple / r)
        for m in p['chain'][1:]:
            sk = m @ sk
        out['skirt'] = sk
        return out

    order = ['shirt', 'shorts', 'skirt', 'sock', 'shoe', 'sole', 'lace']

    def person(name):
        who = curl_hands(g.Body(base, skeleton, PEOPLE[name]), skeleton, weights)
        return who, dress(who)

    _, ref_cloth = person('you-1')
    hem_y, top_y = ref_cloth['shirt'][:, 1].min(), ref_cloth['shirt'][:, 1].max()

    def sheet(name, k, p):
        """Texture coordinates. u runs right, v runs down the kit sheet:
        shirt front | shirt back, then sleeves, then shorts or skirt."""
        back = k in (2, 4)
        u0, x = (0.75, p[:, 0]) if back else (0.25, -p[:, 0])
        if name == 'shirt' and k < 3:
            return np.stack([u0 + x / 0.66 * 0.5, 0.005 + (top_y - p[:, 1]) / (top_y - hem_y) * 0.63], axis=1)
        if name == 'shirt':
            return np.stack([u0 + x / 0.84 * 0.5, 0.66 + (top_y - p[:, 1]) / 0.3 * 0.15], axis=1)
        z = ref_cloth[name]
        a, b = z[:, 1].min(), z[:, 1].max()
        return np.stack([u0 + x / 0.72 * 0.5, 0.83 + (b - p[:, 1]) / (b - a) * 0.155], axis=1)

    def islands(name, p, normals):
        out = {}
        arm = np.zeros(len(p), bool)
        if name == 'shirt':
            s = np.where(p[:, 0] < 0, -1, 1)
            sx = np.abs(ref.j['shoulderL'][0])
            arm = (np.abs(p[:, 0]) > sx + 0.004) & (p[:, 1] > ref.j['chest'][1] - 0.03)
        for k in ((1, 2, 3, 4) if name == 'shirt' else (1, 2)):
            front = normals[:, 2] < 0.12 if k in (1, 3) else normals[:, 2] > -0.12
            sel = front & (arm == (k > 2))
            out[k] = (sheet(name, k, p), sel, np.array([1.0 if k in (2, 4) else -1.0, 0, 0]))
        return out

    faces_by = {k: pieces[k]['faces'] for k in pieces}
    half_n = len(ref_cloth['sole']) // 2
    faces_by['sole'] = sole_faces() + [[a + half_n for a in f] for f in sole_faces()]
    half_l = len(ref_cloth['lace']) // 2
    faces_by['lace'] = lace_faces() + [[a + half_l for a in f] for f in lace_faces()]
    if not export:
        return {
            'person': person, 'pieces': pieces, 'islands': islands, 'order': order,
            'body_faces': body_faces, 'skin_faces': kinds['body'], 'faces': faces_by,
        }
    all_faces, all_part, island, start = [], [], [], 0
    piece_weights, trim, loose, uv = [], [], [], []
    for pi, name in enumerate(order):
        q = ref_cloth[name]
        count = len(q)
        fs = faces_by[name]
        sleeve = np.zeros(count, bool)
        if name in ('sole', 'lace', 'shoe'):
            w = np.zeros((count, len(BONES)))
            for s, mask in (('L', q[:, 0] < 0), ('R', q[:, 0] >= 0)):
                toe = ref.j[f'toe{s}'][2] + 0.012
                bend = np.clip((toe + 0.018 - q[:, 2]) / 0.036, 0, 1)
                w[mask, B[f'foot{s}']] = (1 - bend)[mask]
                w[mask, B[f'toe{s}']] = bend[mask]
        else:
            w = through(pieces[name], W)
            if name == 'shirt':
                for s in 'LR':
                    for b in (f'thigh{s}', f'halfHip{s}'):
                        w[:, B['pelvis']] += w[:, B[b]]
                        w[:, B[b]] = 0
            if name in ('shorts', 'skirt'):
                hipy = ref.j['hipL'][1]
                hold = np.clip((q[:, 1] - (hipy - 0.09)) / 0.09, 0, 1)
                if name == 'skirt':
                    # The front lies over a raised thigh; the back hangs from the hips.
                    behind = np.clip((q[:, 2] - ref.j['hipL'][2] + 0.05) / 0.08, 0, 1)
                    hold = np.maximum(hold, 0.45 * behind)
                for s in 'LR':
                    for b in (f'thigh{s}', f'halfHip{s}'):
                        w[:, B['pelvis']] += w[:, B[b]] * hold
                        w[:, B[b]] *= 1 - hold
        if name == 'shirt':
            armT = through(pieces[name], np.where(info['armT'] < -5, -1, info['armT']))
            armW = through(pieces[name], info['arm'])
            sleeve = (armT > 0.03) & (armW > 0.35)
        loops = tp.boundary_loops(fs) if name not in ('sole', 'lace') else []
        edge = np.full(count, 0.05)
        if loops:
            rim = np.array([a for l in loops for a in l])
            edge = tp.geodesic_rings(count, fs, list(rim), q)
            even = tp.smoother(count, fs)[0]
            for _ in range(5):
                edge = even @ edge
                edge[rim] = 0
            edge = np.minimum(0.05, edge)
        hang = np.zeros(count)
        if name in ('shirt', 'shorts', 'skirt'):
            bottoms = [l for l in loops if q[l][:, 1].mean() < q[:, 1].mean() + (0.2 if name == 'shirt' else 0)]
            collar = max(loops, key=lambda l: q[l][:, 1].mean())
            bottoms = [l for l in loops if l is not collar]
            d = tp.geodesic_rings(count, fs, [a for l in bottoms for a in l], q)
            hang = np.clip(1 - d / {'shirt': 0.24, 'shorts': 0.2, 'skirt': 0.2}[name], 0, 1) ** 1.5
        # Texture: front and back of each garment laid flat; sleeves alongside.
        centroid = np.array([q[f].mean(axis=0) for f in fs])
        nrm = tp.vertex_normals(q, fs)
        fn = np.array([nrm[f].mean(axis=0) for f in fs])
        for f, c, m in zip(fs, centroid, fn):
            k = 0
            if name in ('shirt', 'shorts', 'skirt'):
                k = 1 if m[2] < 0 else 2
                if name == 'shirt' and np.mean(sleeve[f]) > 0.5:
                    k = 3 if m[2] < 0 else 4
            island.append(pi * 10 + k)
            all_faces.append([a + start for a in f])
            all_part.append(pi)
        piece_weights.append(w)
        trim.append(edge)
        loose.append(hang)
        start += count
    cloth_faces, source, isl = split_seams(all_faces, island)
    q = np.concatenate([ref_cloth[k] for k in order])
    part_of = np.concatenate([np.full(len(ref_cloth[k]), i) for i, k in enumerate(order)])[source]
    p = q[source]
    U = np.full(len(p), 0.996)
    V = np.full(len(p), 0.996)
    for pi, name in enumerate(('shirt', 'shorts', 'skirt')):
        for k in (1, 2, 3, 4):
            m = isl == pi * 10 + k
            if m.any():
                U[m], V[m] = sheet(name, k, p[m]).T
    cw = np.concatenate(piece_weights)[source]
    ranges = {}
    tri_all = []
    fpart = np.array(all_part)
    fisl = np.array(island)
    for pi, name in enumerate(order):
        for key, sel in ((name, (fpart == pi) & ~np.isin(fisl, (3, 4))), ('sleeves', (fpart == pi) & np.isin(fisl, (3, 4)))):
            if key == 'sleeves' and pi:
                continue
            t = triangles([cloth_faces[i] for i in np.flatnonzero(sel)])
            ranges[key] = [sum(len(x) for x in tri_all) * 3, len(t) * 3]
            tri_all.append(t)
    cloth_tri = np.concatenate(tri_all)

    # ---- skin shading masks from the sculpting targets themselves
    def push(*names):
        m = np.zeros(n)
        for t in names:
            i, d = mh.load_target(t)
            m[i] = np.maximum(m[i], np.linalg.norm(d, axis=1))
        return np.clip(m / np.percentile(m[m > 0], 92), 0, 1)

    lips = push('mouth/mouth-upperlip-volume-incr', 'mouth/mouth-lowerlip-volume-incr')
    eye = (J['eyeL'] + J['eyeR']) / 2
    bx = np.abs(v[:, 0])
    arch = eye[1] + np.interp(bx, [0.01, 0.022, 0.04, 0.054], [0.0165, 0.0205, 0.0235, 0.0175])
    brow = np.clip(1 - np.abs(v[:, 1] - arch) / 0.0075, 0, 1) * np.clip((bx - 0.008) / 0.005, 0, 1) * np.clip((0.056 - bx) / 0.006, 0, 1)
    brow *= v[:, 2] < J['head'][2] - 0.03
    mouth_i, mouth_d = mh.load_target('mouth/mouth-lowerlip-volume-incr')
    mouth_c = v[mouth_i[np.argsort(-np.linalg.norm(mouth_d, axis=1))[:20]]].mean(axis=0)
    face_h = eye[1] - mouth_c[1]
    fy = (v[:, 1] - mouth_c[1]) / face_h
    fx = np.abs(v[:, 0]) / 0.075
    front = np.clip((J['head'][2] + 0.01 - v[:, 2]) / 0.05, 0, 1)
    under = v[:, 1] > J['neck'][1] + 0.0
    jawline = np.interp(fx, [0, 0.55, 0.9, 1.1], [0.42, 0.34, 0.55, 1.05])
    beard = np.clip((jawline - fy) / 0.16, 0, 1) * np.clip((fy + 1.02) / 0.3, 0, 1) * front * under
    beard *= np.clip(1.25 - fx, 0, 1) ** 0.3
    beard *= 1 - np.clip(lips * 2.2, 0, 1)
    blush = np.clip(1 - np.hypot((np.abs(v[:, 0]) - 0.043) / 0.026, (fy - 0.55) / 0.42), 0, 1) * front
    nose_tip = np.clip(1 - np.linalg.norm((v - (mouth_c + [0, face_h * 0.42, -0.018])) / [0.02, 0.016, 0.02], axis=1), 0, 1)
    ears = np.clip((np.abs(v[:, 0]) - 0.071) / 0.008, 0, 1) * (np.abs(v[:, 1] - eye[1] + 0.012) < 0.05)
    joints_red = np.zeros(n)
    for s in 'LR':
        for at, r in ((J[f'elbow{s}'], 0.055), (J[f'knee{s}'], 0.065), (J[f'knuckle{s}'], 0.05)):
            joints_red = np.maximum(joints_red, np.clip(1 - np.linalg.norm(v - at, axis=1) / r, 0, 1) * 0.6)
    blush = np.clip(np.maximum.reduce([blush, nose_tip * 0.9, ears * 0.7, joints_red]), 0, 1)
    head_c = np.array([0, eye[1] + 0.012, J['head'][2] + 0.012])
    rel = v - head_c
    azimuth = np.abs(np.arctan2(rel[:, 0], -rel[:, 2])) / np.pi
    top = v[:13380, 1].max()
    height = np.clip((v[:, 1] - (mouth_c[1] - 0.03)) / (top - (mouth_c[1] - 0.03)), 0, 1)
    on_head = (W[:, B['head']] > 0.5) & (v[:, 1] > mouth_c[1] - 0.05)

    occlusion = np.ones(n)
    cloth_ao = np.ones(len(source))
    if folds is not None and 'ao_body' in folds:
        occlusion = folds['ao_body']
        cloth_ao = folds['ao_cloth'][source]

    # Tuck skin in where it runs beneath the clothes, so it never shows through.
    tuck = np.zeros(n)
    tuck = np.maximum(tuck, np.clip((-hole - 0.002) / 0.012, 0, 1) * skin_neck * (y < J['neck'][1] + 0.02))
    tuck = np.maximum(tuck, np.clip((0.6 - info['armT']) / 0.06, 0, 1) * (info['arm'] > 0.3))
    tuck = np.maximum(tuck, np.clip((0.61 - info['legT']) / 0.06, 0, 1) * (info['leg'] > 0.5))
    tuck = np.maximum(tuck, np.clip((sock_top - 0.004 - y) / 0.01, 0, 1) * (info['leg'] > 0.5))

    # Lash tips are drawn in towards the lid so they stay a fine line.
    lash_v = np.flatnonzero(is_lash)
    lid = np.unique(np.concatenate(body_faces))
    lid = lid[np.linalg.norm(v[lid] - J['eyeL'], axis=1).clip(0) < 1]
    from scipy.spatial import cKDTree

    _, near_lid = cKDTree(v[lid]).query(v[lash_v])
    near_lid = lid[near_lid]

    # ---- everyone
    people = {}
    skin_pos, cloth_pos = [], []
    joint_names = ['pelvis', 'spine', 'chest', 'neck', 'head', 'top'] + [
        f'{k}{s}' for k in ('clavicle', 'shoulder', 'elbow', 'wrist', 'knuckle', 'hip', 'knee', 'ankle', 'toe', 'eye') for s in 'LR'
    ]
    eye_faces = {s: np.unique(np.concatenate([faces[i][0] for i in groups[f'helper-{s.lower()}-eye']])) for s in 'LR'}
    for name, spec in PEOPLE.items():
        body = curl_hands(g.Body(base, skeleton, spec), skeleton, weights)
        cloth = dress(body)
        inward = tp.vertex_normals(body.v, body_faces)
        body.v = body.v - inward * (tuck * 0.0085)[:, None]
        thin = 0.42 if spec['male'] > 0.5 else 0.72
        body.v[lash_v] = body.v[near_lid] + (body.v[lash_v] - body.v[near_lid]) * thin
        skin_pos.append(body.v[used])
        cloth_pos.append(np.concatenate([cloth[k] for k in order])[source])
        eyes = {}
        for s in 'LR':
            e = body.v[eye_faces[s]]
            c = (e.min(axis=0) + e.max(axis=0)) / 2
            eyes[s] = [*c, float((e.max(axis=0) - e.min(axis=0))[:2].mean() / 2)]
        hv = body.v[:13380]
        hd = hv[(W[:13380, B['head']] > 0.5) & (hv[:, 1] > body.j['eyeL'][1])]
        people[name] = {
            'joints': [round(float(x), 5) for k in joint_names for x in body.j[k]],
            'eyes': [round(float(x), 5) for s in 'LR' for x in eyes[s]],
            'skull': [round(float(x), 5) for x in (*hd.min(axis=0), *hd.max(axis=0))],
            'hands': [round(float(x), 5) for s in 'LR' for k in ('forward', 'across', 'palm') for x in body.hands[s][k]],
            'height': round(float(body.height), 4),
            'male': spec['male'],
        }
    # Expressions, shared by everyone: only the vertices that move are stored.
    unit = 'expression/units/caucasian/'
    faces_of = {
        'blink': {'eye-left-closure': 1, 'eye-right-closure': 1},
        'smile': {'mouth-corner-puller': 1, 'mouth-part-later': 0.35, 'eye-left-slit': 0.35, 'eye-right-slit': 0.35},
        'effort': {'mouth-open': 0.55, 'mouth-retraction': 0.6, 'eyebrows-left-down': 0.9, 'eyebrows-right-down': 0.9, 'eye-left-slit': 0.45, 'eye-right-slit': 0.45, 'nose-compression': 0.4},
    }
    morphs = {}
    for name, parts in faces_of.items():
        d = np.zeros((n, 3))
        for t, k in parts.items():
            i, move = mh.load_target(unit + t)
            d[i] += move * k * mh.FLIP
        d = d[used]
        hit = np.flatnonzero(np.linalg.norm(d, axis=1) > 2e-5)
        morphs[name] = (hit, d[hit])

    si, sw = top_four(W[used])
    ci, cwq = top_four(cw)
    quant = lambda a: np.clip(np.round(a * SCALE), -32767, 32767).astype(np.int16)
    u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
    arrays = {
        'skin.index': np.concatenate([skin['body'], skin['shoulders']]).astype(np.uint16).ravel(),
        'skin.bones': si, 'skin.weights': sw,
        'skin.mask': np.stack([u8(lips[used]), u8(occlusion[used]), u8(beard[used]), u8(blush[used])], axis=1),
        'skin.scalp': np.stack([u8(azimuth[used]), u8(height[used]), u8(on_head[used].astype(float)), u8(brow[used])], axis=1),
        'skin.kind': is_lash[used].astype(np.uint8),
        **{f'morph.{k}.index': i.astype(np.uint16) for k, (i, _) in morphs.items()},
        **{f'morph.{k}.move': quant(d) for k, (_, d) in morphs.items()},
        'cloth.index': cloth_tri.astype(np.uint16).ravel(),
        'cloth.bones': ci, 'cloth.weights': cwq,
        'cloth.uv': np.round(np.stack([U, V], axis=1) * 65535).astype(np.uint16),
        'cloth.part': part_of.astype(np.uint8),
        'cloth.extra': np.stack([u8(np.concatenate(trim)[source] / 0.05), u8(np.concatenate(loose)[source]), u8(cloth_ao), np.zeros(len(source), np.uint8)], axis=1),
        'cloth.weld': source.astype(np.uint16),
        'people.skin': quant(np.array(skin_pos)),
        'people.cloth': quant(np.array(cloth_pos)),
    }
    header = {
        'scale': SCALE, 'bones': BONES, 'joints': joint_names,
        'skinRanges': {'body': [0, len(skin['body']) * 3], 'shoulders': [len(skin['body']) * 3, len(skin['shoulders']) * 3]},
        'clothRanges': ranges, 'parts': order,
        'people': people, 'names': list(PEOPLE),
        'counts': {'skin': len(used), 'cloth': len(source)},
        'arrays': {},
    }
    blob = b''
    for k, a in arrays.items():
        while len(blob) % 4:
            blob += b'\0'
        header['arrays'][k] = [a.dtype.name, len(blob), int(a.size)]
        blob += a.tobytes()
    head = json.dumps(header, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    OUT.write_bytes(struct.pack('<4sI', b'RSC1', len(head)) + head + blob)
    print('skin', len(used), 'verts', len(arrays['skin.index']) // 3, 'tris | cloth', len(source), 'verts', len(cloth_tri), 'tris | file', round(OUT.stat().st_size / 1e6, 2), 'MB')


if __name__ == '__main__':
    data = None
    if '--folds' in sys.argv:
        data = np.load(sys.argv[sys.argv.index('--folds') + 1])
    prepare(data, export=True)
