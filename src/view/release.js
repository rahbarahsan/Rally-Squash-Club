// three.js keeps textures, buffers and shaders on the graphics card until told to let
// them go. Phones run out quickly, so everything that is replaced is released.

/** Free everything under `root`, apart from textures listed in `keep`. */
export function release(root, keep = []) {
  const kept = new Set(keep);
  root.traverse((o) => {
    o.geometry?.dispose();
    const materials = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of materials) {
      if (!m) continue;
      const values = [
        ...Object.values(m),
        ...Object.values(m.uniforms || {}).map((u) => u?.value),
      ];
      for (const v of values) if (v?.isTexture && !kept.has(v)) v.dispose();
      m.dispose();
    }
  });
}
