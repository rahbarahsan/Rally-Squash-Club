"""Mesh topology helpers: region cutting, subdivision matrices, smoothing, normals."""
import numpy as np
import scipy.sparse as sp


def vertex_normals(verts, faces):
    n = np.zeros_like(verts)
    for size in (3, 4):
        f = np.array([q for q in faces if len(q) == size], dtype=int)
        if not len(f):
            continue
        a, b, c = verts[f[:, 0]], verts[f[:, 1]], verts[f[:, 2]]
        k = np.cross(b - a, c - a) if size == 3 else np.cross(c - a, verts[f[:, 3]] - b)
        for i in range(size):
            np.add.at(n, f[:, i], k)
    length = np.linalg.norm(n, axis=1, keepdims=True)
    return n / np.maximum(length, 1e-12)


def compact(faces):
    """Renumber faces to use only the vertices they need."""
    used = np.unique(np.concatenate([np.array(f) for f in faces]))
    remap = {int(v): i for i, v in enumerate(used)}
    return used, [[remap[int(v)] for v in f] for f in faces]


def edges_of(faces):
    count = {}
    for f in faces:
        for i in range(len(f)):
            a, b = f[i], f[(i + 1) % len(f)]
            key = (a, b) if a < b else (b, a)
            count[key] = count.get(key, 0) + 1
    return count


def boundary_loops(faces):
    """Ordered loops of boundary vertices."""
    directed = {}
    count = edges_of(faces)
    for f in faces:
        for i in range(len(f)):
            a, b = f[i], f[(i + 1) % len(f)]
            if count[(min(a, b), max(a, b))] == 1:
                directed[a] = b
    loops = []
    while directed:
        start, nxt = next(iter(directed.items()))
        loop = [start]
        del directed[start]
        while nxt != start and nxt in directed:
            loop.append(nxt)
            following = directed.pop(nxt)
            nxt = following
        loops.append(loop)
    return loops


def smoother(n, faces, keep_boundary=True):
    """Row-stochastic neighbour average. Boundary vertices slide along the edge."""
    count = edges_of(faces)
    edge_boundary = {k for k, c in count.items() if c == 1}
    on_boundary = np.zeros(n, bool)
    for a, b in edge_boundary:
        on_boundary[[a, b]] = True
    rows, cols = [], []
    for a, b in count:
        for i, j in ((a, b), (b, a)):
            if on_boundary[i] and keep_boundary and (min(a, b), max(a, b)) not in edge_boundary:
                continue
            rows.append(i)
            cols.append(j)
    m = sp.csr_matrix((np.ones(len(rows)), (rows, cols)), shape=(n, n))
    d = np.asarray(m.sum(axis=1)).ravel()
    lonely = d == 0
    d[lonely] = 1
    m = sp.diags(1 / d) @ m
    if lonely.any():
        m = m + sp.diags(lonely.astype(float))
    return m.tocsr(), on_boundary


def relax(verts, matrix, amount=0.5, times=1, mask=None):
    v = verts.copy()
    for _ in range(times):
        step = (matrix @ v - v) * amount
        v += step if mask is None else step * mask[:, None]
    return v


def subdivide(n, faces):
    """Catmull-Clark: returns (matrix, faces) so one topology serves every body."""
    count = edges_of(faces)
    edges = list(count)
    edge_index = {e: n + i for i, e in enumerate(edges)}
    face_base = n + len(edges)
    total = face_base + len(faces)
    rows, cols, vals = [], [], []

    def put(r, items):
        for c, w in items:
            rows.append(r)
            cols.append(c)
            vals.append(w)

    edge_faces = {}
    vert_faces = [[] for _ in range(n)]
    for fi, f in enumerate(faces):
        for i, a in enumerate(f):
            vert_faces[a].append(fi)
            b = f[(i + 1) % len(f)]
            edge_faces.setdefault((min(a, b), max(a, b)), []).append(fi)
    for fi, f in enumerate(faces):
        put(face_base + fi, [(v, 1 / len(f)) for v in f])
    for e in edges:
        fs = edge_faces[e]
        if len(fs) == 1:
            put(edge_index[e], [(e[0], 0.5), (e[1], 0.5)])
        else:
            items = [(e[0], 0.25), (e[1], 0.25)]
            for fi in fs:
                items += [(v, 0.25 / len(faces[fi])) for v in faces[fi]]
            put(edge_index[e], items)
    neighbours = [[] for _ in range(n)]
    border = [[] for _ in range(n)]
    for (a, b), c in count.items():
        neighbours[a].append(b)
        neighbours[b].append(a)
        if c == 1:
            border[a].append(b)
            border[b].append(a)
    for v in range(n):
        if border[v]:
            if len(border[v]) == 2:
                put(v, [(v, 0.75), (border[v][0], 0.125), (border[v][1], 0.125)])
            else:
                put(v, [(v, 1.0)])
            continue
        k = len(neighbours[v])
        if k < 3:
            put(v, [(v, 1.0)])
            continue
        items = [(v, (k - 2) / k)]
        items += [(u, 1 / (k * k)) for u in neighbours[v]]
        for fi in vert_faces[v]:
            items += [(u, 1 / (k * k * len(faces[fi]))) for u in faces[fi]]
        put(v, items)
    out = []
    for fi, f in enumerate(faces):
        for i, a in enumerate(f):
            b, z = f[(i + 1) % len(f)], f[i - 1]
            out.append([
                a,
                edge_index[(min(a, b), max(a, b))],
                face_base + fi,
                edge_index[(min(a, z), max(a, z))],
            ])
    m = sp.csr_matrix((vals, (rows, cols)), shape=(total, n))
    m.sum_duplicates()
    return m, out


def geodesic_rings(n, faces, seeds, verts):
    """Shortest edge-path distance from a set of seed vertices."""
    from scipy.sparse.csgraph import dijkstra

    rows, cols, vals = [], [], []
    for a, b in edges_of(faces):
        d = np.linalg.norm(verts[a] - verts[b])
        rows += [a, b]
        cols += [b, a]
        vals += [d, d]
    g = sp.csr_matrix((vals, (rows, cols)), shape=(n, n))
    return dijkstra(g, indices=list(seeds), min_only=True)
