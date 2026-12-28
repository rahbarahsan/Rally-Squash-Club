// Finds binary assets beside the page, or inside it for the single-file build.
const cache = new Map();
const decode = (text) => {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
};
export function asset(name) {
  if (!cache.has(name)) {
    const inline = globalThis.RALLY_ASSETS?.[name];
    cache.set(
      name,
      inline
        ? Promise.resolve(decode(inline))
        : fetch(new URL(name, document.baseURI)).then((r) => {
            if (!r.ok) throw new Error(`${name}: ${r.status}`);
            return r.arrayBuffer();
          }),
    );
  }
  return cache.get(name);
}
export async function assetImage(name, type) {
  const blob = new Blob([await asset(name)], { type });
  if (globalThis.createImageBitmap) return createImageBitmap(blob);
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  await image.decode();
  return image;
}
const TYPES = { uint8: Uint8Array, uint16: Uint16Array, int16: Int16Array };
/** Unpack athletes.bin (see scripts/athletes/build.py). */
export function parseRoster(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x31435352)
    throw new Error('Not a roster file');
  const length = view.getUint32(4, true);
  const head = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 8, length)),
  );
  const data = {};
  for (const [name, [type, offset, count]] of Object.entries(head.arrays))
    data[name] = new TYPES[type](buffer, 8 + length + offset, count);
  return { ...head, data };
}
