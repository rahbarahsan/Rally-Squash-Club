"""Cuts sportswear from the MakeHuman "tights" helper and hangs it on any body."""
import numpy as np
from scipy.spatial import ConvexHull

import makehuman as mh
import topology as tp

ARM = ('upperarm01', 'upperarm02')
FORE = ('lowerarm01', 'lowerarm02')
HAND = ('wrist', 'metacarpal', 'finger')
THIGH = ('upperleg01', 'upperleg02')
SHIN = ('lowerleg01', 'lowerleg02')


class Body:
    """One person: every MakeHuman vertex, plus the joints we animate."""

    def __init__(self, base, skeleton, spec):
        self.spec = spec
        v = mh.compose(base, spec) * mh.FLIP
        v[:, 1] -= v[:13380, 1].min()
        self.v = v
        bones = skeleton['bones']

        def at(bone, end='head'):
            return mh.joint_position(skeleton, v, bones[bone][end])

        self.j = {
            'pelvis': at('spine05'),
            'spine': at('spine03'),
            'chest': at('spine02', 'tail'),
            'neck': at('neck01'),
            'head': at('head'),
            'top': np.array([0, v[:13380, 1].max(), at('head')[2]]),
        }
        for i, s in enumerate('LR'):
            self.j[f'clavicle{s}'] = at(f'clavicle.{s}')
            self.j[f'shoulder{s}'] = at(f'upperarm01.{s}')
            self.j[f'elbow{s}'] = at(f'lowerarm01.{s}')
            self.j[f'wrist{s}'] = at(f'wrist.{s}')
            self.j[f'knuckle{s}'] = at(f'metacarpal2.{s}', 'tail')
            self.j[f'hip{s}'] = at(f'upperleg01.{s}')
            self.j[f'knee{s}'] = at(f'lowerleg01.{s}')
            self.j[f'ankle{s}'] = at(f'foot.{s}')
            self.j[f'toe{s}'] = at(f'toe3-1.{s}')
            self.j[f'eye{s}'] = at(f'eye.{s}')
        self.height = v[:13380, 1].max()


def along(p, a, b):
    """Fraction along a->b and distance from that axis."""
    d = b - a
    t = ((p - a) @ d) / (d @ d)
    foot = a + t[..., None] * d
    return t, np.linalg.norm(p - foot, axis=-1), foot


def regions(body, verts, weights):
    """Limb coordinates for each vertex: which limb, and how far along it."""
    n = len(verts)

    def total(names):
        w = np.zeros(n)
        for b, rows in weights.items():
            if b.startswith(names):
                w += rows
        return w

    arm = total(ARM) + total(FORE) + total(HAND)
    leg = total(THIGH) + total(SHIN) + total(('foot', 'toe'))
    left = verts[:, 0] < 0
    J = body.j
    armT = np.full(n, -9.0)
    legT = np.full(n, -9.0)
    for s, mask in (('L', left), ('R', ~left)):
        t, _, _ = along(verts, J[f'shoulder{s}'], J[f'elbow{s}'])
        t2, _, _ = along(verts, J[f'elbow{s}'], J[f'wrist{s}'])
        armT[mask] = np.where(t > 1, 1 + np.maximum(t2, 0), t)[mask]
        t, _, _ = along(verts, J[f'hip{s}'], J[f'knee{s}'])
        t2, _, _ = along(verts, J[f'knee{s}'], J[f'ankle{s}'])
        legT[mask] = np.where(t > 1, 1 + np.maximum(t2, 0), t)[mask]
    return {'arm': arm, 'leg': leg, 'armT': armT, 'legT': legT}


def neckline(body, verts):
    """Signed height above a crew neckline that dips at the front."""
    neck = body.j['neck']
    z = verts[:, 2] - neck[2]
    front = np.clip((-z + 0.02) / 0.12, 0, 1)
    return verts[:, 1] - (neck[1] - 0.034 - 0.062 * front)


def cut(faces, keep):
    return [f for f in faces if all(keep[v] for v in f)]


def drape(v, torso, axis, waist, hip):
    """Cloth spans hollows instead of following them, and below the widest part
    of the body it falls almost straight."""
    bins = 72
    around = (np.arange(bins) + 0.5) / bins * 2 * np.pi - np.pi
    toward = np.stack([np.sin(around), -np.cos(around)], axis=1)
    hem = v[torso, 1].min()
    levels = np.arange(waist + 0.06, hem - 0.012, -0.012)
    reach = np.zeros((len(levels), bins))
    for i, y in enumerate(levels):
        band = torso & (np.abs(v[:, 1] - y) < 0.013)
        ring = v[band][:, [0, 2]] - [0, axis(y)]
        if len(ring) > 8:
            edges = ConvexHull(ring).equations
            facing = toward @ edges[:, :2].T
            with np.errstate(divide='ignore'):
                r = np.where(facing > 1e-6, -edges[:, 2] / facing, np.inf)
            reach[i] = r.min(axis=1)
        if i:
            reach[i] = np.maximum(reach[i], reach[i - 1] - 0.0016)
    x = v[:, 0]
    z = v[:, 2] - axis(v[:, 1])
    r = np.hypot(x, z)
    row = np.clip((levels[0] - v[:, 1]) / 0.012, 0, len(levels) - 1.001)
    col = (np.arctan2(x, -z) + np.pi) / (2 * np.pi) * bins - 0.5
    i, j = row.astype(int), np.floor(col).astype(int)
    a, b = row - i, col - j
    at = lambda di, dj: reach[i + di, (j + dj) % bins]
    want = (at(0, 0) * (1 - b) + at(0, 1) * b) * (1 - a) + (at(1, 0) * (1 - b) + at(1, 1) * b) * a
    t = np.clip((waist - v[:, 1]) / (waist - hip), 0, 1)
    grow = np.where(torso, np.maximum(want - r, 0) * t * t * (3 - 2 * t), 0)
    k = 1 + grow / np.maximum(r, 1e-6)
    out = v.copy()
    out[:, 0] = x * k
    out[:, 2] = z * k + axis(v[:, 1])
    return out


def hang_shirt(body, verts, normals, info, ease=0.011, loose=1.0):
    """Offset from the skin, then fall straight from the chest instead of clinging."""
    J = body.j
    # Worn outside the shorts, so the hem needs room for the waistband beneath.
    low = np.clip((J['pelvis'][1] + 0.06 - verts[:, 1]) / 0.1, 0, 1)
    v = verts + normals * (ease + 0.017 * low)[:, None]
    centre = np.array([0.0, 0.0])
    chestY = J['chest'][1] - 0.01
    torso = (info['armT'] < 0.05) | (info['arm'] < 0.25)
    # Room is made sideways only, so that the hem stays level all the way round.
    v[:, 1] = np.where(torso, v[:, 1] + (verts[:, 1] - v[:, 1]) * low, v[:, 1])
    xz = v[:, [0, 2]]
    axis_z = np.interp(v[:, 1], [J['pelvis'][1], J['chest'][1]], [J['pelvis'][2] - 0.02, J['chest'][2] - 0.045])
    rel = np.stack([xz[:, 0] - centre[0], xz[:, 1] - axis_z], axis=1)
    r = np.linalg.norm(rel, axis=1)
    th = np.arctan2(rel[:, 0], -rel[:, 1])
    bins = 48
    band = torso & (np.abs(v[:, 1] - chestY) < 0.05)
    ring = np.zeros(bins)
    centres = (np.arange(bins) + 0.5) / bins * 2 * np.pi - np.pi
    for i, c in enumerate(centres):
        d = np.abs(np.angle(np.exp(1j * (th[band] - c))))
        w = np.exp(-((d / 0.2) ** 2))
        ring[i] = (r[band] * w).sum() / max(w.sum(), 1e-9)
    ring = (np.roll(ring, 1) + ring * 2 + np.roll(ring, -1)) / 4
    chest = np.interp(th, np.r_[centres[-1] - 2 * np.pi, centres, centres[0] + 2 * np.pi], np.r_[ring[-1], ring, ring[0]])
    fall = np.clip((chestY - v[:, 1]) / 0.28, 0, 1)
    want = chest * (0.985 - 0.05 * fall)
    # Shirts bridge the small of the back and the waist rather than follow them.
    amount = np.clip((chestY + 0.02 - v[:, 1]) / 0.09, 0, 1) * 0.74 * loose
    grow = np.where(torso, np.maximum(want - r, 0) * amount, 0)
    scale = (r + grow) / np.maximum(r, 1e-6)
    v[:, 0] = np.where(torso, rel[:, 0] * scale, v[:, 0])
    v[:, 2] = np.where(torso, rel[:, 1] * scale + axis_z, v[:, 2])
    v = drape(
        v,
        torso,
        lambda y: np.interp(y, [J['pelvis'][1], J['chest'][1]], [J['pelvis'][2] - 0.02, J['chest'][2] - 0.045]),
        J['spine'][1],
        J['pelvis'][1] + 0.01,
    )
    # Sleeves open out towards the hem and sag a little underneath.
    for s, mask in (('L', verts[:, 0] < 0), ('R', verts[:, 0] >= 0)):
        t, d, foot = along(v, J[f'shoulder{s}'], J[f'elbow{s}'])
        inside = mask & (info['armT'] > 0.02) & (info['arm'] > 0.2)
        open_ = np.clip((t - 0.05) / 0.45, 0, 1)
        k = 1 + open_ * 0.2 * loose
        out = foot + (v - foot) * k[:, None]
        out[:, 1] -= open_ * 0.008 * loose
        v = np.where(inside[:, None], out, v)
    return v


def under_shirt(body, y):
    """0 beneath the shirt, 1 once the shorts are in the open."""
    t = np.clip((body.j['pelvis'][1] - 0.05 - y) / 0.075, 0, 1)
    return t * t * (3 - 2 * t)


def hang_shorts(body, verts, normals, info, ease=0.0095, flare=1.0):
    J = body.j
    v = verts + normals * (0.0008 + ease * under_shirt(body, verts[:, 1]))[:, None]
    for s, mask in (('L', verts[:, 0] < 0), ('R', verts[:, 0] >= 0)):
        t, d, foot = along(v, J[f'hip{s}'], J[f'knee{s}'])
        open_ = np.clip((t - 0.17) / 0.45, 0, 1)
        # Hold the width of the upper thigh all the way to the hem.
        upper = d[mask & (t > 0.12) & (t < 0.28)]
        hold = np.percentile(upper, 72) if len(upper) else 0.09
        want = np.maximum(d, hold * (0.96 + 0.06 * open_ * flare))
        k = 1 + (want / np.maximum(d, 1e-6) - 1) * open_
        k = k * (1 + 0.05 * open_ * flare)
        out = foot + (v - foot) * k[:, None]
        v = np.where((mask & (t > 0.05))[:, None], out, v)
    return v
