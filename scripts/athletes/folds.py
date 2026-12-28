"""Simulates the sportswear in Blender (as a module) for natural folds, and bakes
contact shading. Writes folds.npz for build.py and the shared wrinkle map.

    MAKEHUMAN=... python scripts/athletes/folds.py folds.npz
"""
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image
from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator
from scipy.ndimage import distance_transform_edt, gaussian_filter

import build
import topology as tp

SIZE = 1024


def to_blender(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(float(p[0]), float(-p[2]), float(p[1])) for p in verts], [], [list(map(int, f)) for f in faces])
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def simulate(body_v, body_f, cloth_v, cloth_f, pins, frames=44, extra=-0.028, bend=0.35):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    used, faces = tp.compact(body_f)
    collider = to_blender('body', body_v[used], faces)
    collider.modifiers.new('hit', 'COLLISION')
    collider.collision.thickness_outer = 0.003
    collider.collision.cloth_friction = 12
    ob = to_blender('cloth', cloth_v, cloth_f)
    group = ob.vertex_groups.new(name='pin')
    for i, w in enumerate(pins):
        if w > 0.001:
            group.add([i], float(w), 'REPLACE')
    mod = ob.modifiers.new('cloth', 'CLOTH')
    s = mod.settings
    s.quality = 7
    s.mass = 0.2
    s.tension_stiffness = 16
    s.compression_stiffness = 10
    s.shear_stiffness = 6
    s.bending_stiffness = bend
    s.shrink_min = extra
    s.vertex_group_mass = 'pin'
    s.pin_stiffness = 1.4
    s.air_damping = 2.5
    mod.collision_settings.distance_min = 0.004
    mod.collision_settings.use_self_collision = False
    mod.collision_settings.collision_quality = 4
    mod.point_cache.frame_end = frames
    scene = bpy.context.scene
    scene.frame_end = frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    mesh = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    r = np.array([v.co[:] for v in mesh.vertices])
    return np.stack([r[:, 0], r[:, 2], -r[:, 1]], axis=1)


def rasterise(uv, values, fill):
    """Scattered values to a texture, extended past the island edges."""
    gx, gy = np.meshgrid((np.arange(SIZE) + 0.5) / SIZE, (np.arange(SIZE) + 0.5) / SIZE)
    out = LinearNDInterpolator(uv, values)(gx, gy)
    hole = np.isnan(out[..., 0])
    # Ignore long thin triangles bridging concave outlines.
    near = NearestNDInterpolator(uv, np.arange(len(uv)))(gx, gy).astype(int)
    far = np.hypot(gx - uv[near, 0], gy - uv[near, 1]) > 0.02
    mask = ~(hole | far)
    out[~mask] = 0
    idx = distance_transform_edt(~mask, return_distances=False, return_indices=True)
    spread = out[idx[0], idx[1]]
    reach = distance_transform_edt(~mask) < 14
    out[reach] = spread[reach]
    out[~reach] = fill
    return out, mask | reach


def occlusion(points, normals, tree, reach=0.45, rays=72, seed=3):
    rng = np.random.default_rng(seed)
    z = rng.random(rays)
    a = rng.random(rays) * 2 * np.pi
    r = np.sqrt(z)
    local = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - z)], axis=1)
    out = np.zeros(len(points))
    for i, (p, n) in enumerate(zip(points, normals)):
        t = np.cross(n, [0, 1, 0] if abs(n[1]) < 0.9 else [1, 0, 0])
        t /= np.linalg.norm(t)
        b = np.cross(n, t)
        d = local[:, :1] * t + local[:, 1:2] * b + local[:, 2:] * n
        hits = 0.0
        origin = Vector(p + n * 0.004)
        for k in d:
            _, _, _, dist = tree.ray_cast(origin, Vector(k), reach)
            if dist is not None:
                hits += 1 - (dist / reach) ** 0.5
        out[i] = 1 - hits / rays
    return out


def main(path):
    kit = build.prepare()
    result = {}
    normal_map = np.zeros((SIZE, SIZE, 3))
    normal_map[..., 2] = 1
    for tag, person in (('', 'you-1'), ('_f', 'you-5')):
        body, cloth = kit['person'](person)
        for name in ('shirt', 'shorts'):
            piece = kit['pieces'][name]
            low = cloth[name]
            m, fine_faces = tp.subdivide(len(low), piece['faces'])
            fine = m @ low
            loops = tp.boundary_loops(fine_faces)
            top = max(loops, key=lambda l: fine[l][:, 1].mean())
            d = tp.geodesic_rings(len(fine), fine_faces, top, fine)
            pins = np.clip(1 - (d - 0.012) / 0.05, 0, 1)
            sim = simulate(body.v, kit['body_faces'], fine, fine_faces, pins)
            nn = tp.vertex_normals(fine, fine_faces)
            offset = ((sim - fine) * nn).sum(axis=1)
            offset = np.clip(offset, -0.012, 0.02)
            smooth, _ = tp.smoother(len(fine), fine_faces)
            soft = offset.copy()
            for _ in range(6):
                soft = smooth @ soft
            # Vertices of the coarse mesh come first in the subdivided one.
            result[f'{name}_offset{tag}'] = soft[: len(low)] * np.clip(d[: len(low)] / 0.05, 0, 1)
            print(person, name, 'fold depth mm', round(float(np.abs(offset).mean() * 1000), 2))
            if tag:
                continue
            base_n = tp.vertex_normals(fine + nn * soft[:, None], fine_faces)
            sim_n = tp.vertex_normals(sim, fine_faces)
            for k, (uv, sel, du) in kit['islands'](name, fine, nn).items():
                t = np.tile(du, (len(fine), 1)) - base_n * (base_n @ du)[:, None]
                t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-6)
                dv = np.array([0.0, -1.0, 0.0])
                b = np.tile(dv, (len(fine), 1)) - base_n * base_n[:, 1:2] * -1
                b /= np.maximum(np.linalg.norm(b, axis=1, keepdims=True), 1e-6)
                local = np.stack([(sim_n * t).sum(1), (sim_n * b).sum(1), (sim_n * base_n).sum(1)], axis=1)
                tex, mask = rasterise(uv[sel], local[sel], (0, 0, 1))
                normal_map[mask] = tex[mask]
    body, cloth = kit['person']('you-1')
    merged_v, merged_f = [body.v], [f for f in kit['skin_faces']]
    start = len(body.v)
    ao_parts = []
    for name in kit['order']:
        if name != 'skirt':
            merged_f += [[a + start for a in f] for f in kit['faces'][name]]
        merged_v.append(cloth[name])
        start += len(cloth[name])
    allv = np.concatenate(merged_v)
    tree = BVHTree.FromPolygons([Vector(p) for p in allv], [list(map(int, f)) for f in merged_f])
    bn = tp.vertex_normals(body.v, kit['body_faces'])
    ao = np.ones(len(body.v))
    used = np.unique(np.concatenate(kit['skin_faces']))
    ao[used] = occlusion(body.v[used], bn[used], tree)
    result['ao_body'] = ao
    for name in kit['order']:
        q = cloth[name]
        ao_parts.append(occlusion(q, tp.vertex_normals(q, kit['faces'][name]), tree) if name not in ('lace',) else np.ones(len(q)))
    result['ao_cloth'] = np.concatenate(ao_parts)
    np.savez_compressed(path, **result)
    n = normal_map / np.maximum(np.linalg.norm(normal_map, axis=2, keepdims=True), 1e-6)
    image = (np.clip(n * 0.5 + 0.5, 0, 1) * 255).round().astype(np.uint8)
    out = Path(__file__).resolve().parents[2] / 'public/models/folds.webp'
    Image.fromarray(image).save(out, quality=88, method=6)
    print('wrinkle map', out.stat().st_size // 1024, 'KB; ao range', ao[used].min().round(2), ao[used].max().round(2))


if __name__ == '__main__':
    main(sys.argv[1])
