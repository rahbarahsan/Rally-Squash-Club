// Builds scenery from simple solids and merges them, so a whole venue costs only a
// handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glowTexture } from './textures.js';

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
export class Props {
  constructor(group) {
    this.group = group;
    this.lit = [];
    this.bright = [];
    this.disposables = [];
  }
  put(
    geometry,
    color,
    [x, y, z],
    { rot = [0, 0, 0], glow = 0, scale = 1 } = {},
  ) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const s = Array.isArray(scale) ? scale : [scale, scale, scale];
    M.compose(
      new THREE.Vector3(x, y, z),
      Q.setFromEuler(E.set(...rot)),
      new THREE.Vector3(...s),
    );
    g.applyMatrix4(M);
    const c = new THREE.Color(color).multiplyScalar(glow || 1);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.deleteAttribute('uv');
    (glow ? this.bright : this.lit).push(g);
    return this;
  }
  box(w, h, d, color, at, o) {
    return this.put(new THREE.BoxGeometry(w, h, d), color, at, o);
  }
  tube(r1, r2, h, color, at, o = {}) {
    return this.put(
      new THREE.CylinderGeometry(r1, r2, h, o.sides ?? 12, 1, !!o.open),
      color,
      at,
      o,
    );
  }
  ball(r, color, at, o = {}) {
    return this.put(
      new THREE.SphereGeometry(r, o.sides ?? 12, o.rows ?? 8),
      color,
      at,
      o,
    );
  }
  cone(r, h, color, at, o = {}) {
    return this.put(new THREE.ConeGeometry(r, h, o.sides ?? 12), color, at, o);
  }
  /** A straight bar between two points. */
  bar(a, b, r, color, o = {}) {
    const from = new THREE.Vector3(...a);
    const to = new THREE.Vector3(...b);
    const d = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(r, r, d.length(), o.sides ?? 8);
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        d.clone().normalize(),
      ),
    );
    return this.put(g, color, from.add(to).multiplyScalar(0.5).toArray(), o);
  }
  /** Textured or special surface kept as its own mesh. */
  plane(w, h, material, at, { rot = [0, 0, 0], receive = true } = {}) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    m.position.set(...at);
    m.rotation.set(...rot);
    m.receiveShadow = receive;
    this.group.add(m);
    return m;
  }
  sign(map, w, h, at, rot = [0, 0, 0], intensity = 1) {
    const m = new THREE.MeshBasicMaterial({ map, transparent: true });
    m.color.setScalar(intensity);
    return this.plane(w, h, m, at, { rot, receive: false });
  }
  /** Soft additive light bloom that works even without post-processing. */
  halo(color, size, at, opacity = 0.8) {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(),
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    s.position.set(...at);
    s.scale.setScalar(size);
    this.group.add(s);
    return s;
  }
  /** Cone of light in dusty air. */
  beam(
    color,
    radius,
    length,
    at,
    { rot = [0, 0, 0], opacity = 0.1, top = 0.12 } = {},
  ) {
    const g = new THREE.CylinderGeometry(top, radius, length, 28, 1, true);
    g.translate(0, -length / 2, 0);
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uOpacity: { value: opacity },
        },
        vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main(){ vUv=uv; vec4 p=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-p.xyz; gl_Position=projectionMatrix*p; }`,
        fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main(){ float edge=pow(clamp(abs(dot(normalize(vN),normalize(vV))),0.001,1.),1.6); float fall=pow(clamp(vUv.y,0.001,1.),1.4); gl_FragColor=vec4(uColor*uOpacity*edge*fall,1.); }`,
      }),
    );
    m.position.set(...at);
    m.rotation.set(...rot);
    m.renderOrder = 5;
    this.group.add(m);
    return m;
  }
  finish({ shadows = true, roughness = 0.8 } = {}) {
    const make = (list, material) => {
      if (!list.length) return null;
      const geometry = mergeGeometries(list);
      for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(geometry, material);
      this.group.add(mesh);
      return mesh;
    };
    const lit = make(
      this.lit,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness }),
    );
    if (lit) {
      lit.receiveShadow = shadows;
      lit.castShadow = false;
    }
    make(
      this.bright,
      new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
    );
    this.lit = [];
    this.bright = [];
  }
}
