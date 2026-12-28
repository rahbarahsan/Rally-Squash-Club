// Ball trail, impact marks, particles and the swing-timing ring.
import * as THREE from 'three';
import { clamp, lerp } from '../core/court.js';
import { glowTexture } from './textures.js';

const v = new THREE.Vector3();
const w = new THREE.Vector3();
const u = new THREE.Vector3();

/** A camera-facing strip through a list of points. */
export class Ribbon {
  constructor(
    max,
    {
      color = '#fff',
      width = 0.08,
      dash = 0,
      additive = true,
      opacity = 0.9,
    } = {},
  ) {
    this.max = max;
    this.width = width;
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(max * 6), 3);
    this.along = new THREE.BufferAttribute(new Float32Array(max * 4), 2);
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.along.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('along', this.along);
    const index = [];
    for (let i = 0; i < max - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    g.setIndex(index);
    this.uniforms = {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uDash: { value: dash },
      uTime: { value: 0 },
    };
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        vertexShader:
          'attribute vec2 along; varying vec2 vA; void main(){ vA=along; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `uniform vec3 uColor; uniform float uOpacity; uniform float uDash; uniform float uTime; varying vec2 vA;
          void main(){ float a=uOpacity*vA.y; if(uDash>0.) a*=smoothstep(.42,.5,fract(vA.x*uDash-uTime*1.4)); gl_FragColor=vec4(uColor,a);
          #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }
  /** `fade(t)` gives opacity and `taper(t)` relative width along the strip. */
  set(points, camera, { fade = () => 1, taper = () => 1 } = {}) {
    const n = Math.min(this.max, points.length);
    let distance = 0;
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(n - 1, i + 1)];
      v.set(b.x - a.x, b.y - a.y, b.z - a.z);
      w.copy(camera.position).sub(p);
      u.crossVectors(v, w);
      const l = u.length();
      const t = n > 1 ? i / (n - 1) : 0;
      u.multiplyScalar(l > 1e-6 ? (this.width * taper(t)) / l : 0);
      this.position.setXYZ(i * 2, p.x + u.x, p.y + u.y, p.z + u.z);
      this.position.setXYZ(i * 2 + 1, p.x - u.x, p.y - u.y, p.z - u.z);
      if (i)
        distance += Math.hypot(
          p.x - points[i - 1].x,
          p.y - points[i - 1].y,
          p.z - points[i - 1].z,
        );
      this.along.setXY(i * 2, distance, fade(t));
      this.along.setXY(i * 2 + 1, distance, fade(t));
    }
    this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
    this.position.needsUpdate = this.along.needsUpdate = true;
  }
}

export class Particles {
  constructor(max = 700) {
    this.max = max;
    this.next = 0;
    this.data = Array.from({ length: max }, () => ({ life: 0 }));
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.color = new THREE.BufferAttribute(new Float32Array(max * 4), 4);
    this.size = new THREE.BufferAttribute(new Float32Array(max * 2), 2);
    g.setAttribute('position', this.position);
    g.setAttribute('tint', this.color);
    g.setAttribute('dot', this.size);
    this.uniforms = { uScale: { value: 600 }, uMap: { value: glowTexture() } };
    this.mesh = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute vec4 tint; attribute vec2 dot; varying vec4 vT; varying float vK; uniform float uScale;
          void main(){ vT=tint; vK=dot.y; vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=min(64.,dot.x*uScale/-p.z); gl_Position=projectionMatrix*p; }`,
        fragmentShader: `uniform sampler2D uMap; varying vec4 vT; varying float vK;
          void main(){ float a = vK > .5 ? 1. : texture2D(uMap, gl_PointCoord).r; if (vK > .5 && abs(gl_PointCoord.y-.5) > .32) discard; gl_FragColor=vec4(vT.rgb, vT.a*a);
          #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
  }
  spawn(o) {
    const p = this.data[this.next];
    this.next = (this.next + 1) % this.max;
    Object.assign(p, {
      drag: 1.5,
      gravity: 3,
      size: 0.06,
      life: 0.6,
      solid: 0,
      spin: 0,
      ...o,
    });
    p.full = p.life;
    p.c = new THREE.Color(p.color || '#fff');
  }
  burst(
    at,
    n,
    { color = '#fff', speed = 2, up = 0.6, spread = 1, ...rest } = {},
  ) {
    const colors = Array.isArray(color) ? color : [color];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = (Math.random() - 0.35) * Math.PI;
      const s = speed * (0.35 + Math.random() * 0.85);
      this.spawn({
        x: at.x,
        y: at.y,
        z: at.z,
        vx: Math.cos(a) * Math.cos(b) * s * spread,
        vy: Math.sin(b) * s + up,
        vz: Math.sin(a) * Math.cos(b) * s * spread,
        color: colors[i % colors.length],
        ...rest,
        life: (rest.life || 0.6) * (0.6 + Math.random() * 0.7),
        size: (rest.size || 0.06) * (0.6 + Math.random() * 0.8),
      });
    }
  }
  confetti(n, colors) {
    for (let i = 0; i < n; i++)
      this.spawn({
        x: (Math.random() - 0.5) * 7,
        y: 5 + Math.random() * 3,
        z: 1 + Math.random() * 8,
        vx: (Math.random() - 0.5) * 1.2,
        vy: -Math.random(),
        vz: (Math.random() - 0.5) * 1.2,
        color: colors[i % colors.length],
        gravity: 1.5,
        drag: 1.6,
        life: 3.4 + Math.random() * 1.8,
        size: 0.1,
        solid: 1,
        spin: 3 + Math.random() * 5,
      });
  }
  update(dt) {
    this.data.forEach((p, i) => {
      if (p.life <= 0) {
        this.size.setXY(i, 0, 0);
        return;
      }
      p.life -= dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vz *= d;
      p.vy = p.vy * d - p.gravity * dt;
      p.x += p.vx * dt + (p.spin ? Math.sin(p.life * p.spin) * dt * 0.5 : 0);
      p.y = Math.max(0.02, p.y + p.vy * dt);
      p.z += p.vz * dt;
      this.position.setXYZ(i, p.x, p.y, p.z);
      this.color.setXYZW(
        i,
        p.c.r,
        p.c.g,
        p.c.b,
        clamp((p.life / p.full) * 1.8, 0, 1) * (p.alpha ?? 1),
      );
      this.size.setXY(
        i,
        p.size *
          (p.spin ? 0.55 + 0.45 * Math.abs(Math.sin(p.life * p.spin)) : 1),
        p.solid,
      );
    });
    this.position.needsUpdate =
      this.color.needsUpdate =
      this.size.needsUpdate =
        true;
  }
}

const RINGS = 26;
/** Expanding rings where the ball meets a surface. */
export class Ripples {
  constructor(group) {
    const g = new THREE.RingGeometry(0.82, 1, 40);
    this.items = Array.from({ length: RINGS }, () => {
      const m = new THREE.Mesh(
        g,
        new THREE.MeshBasicMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      m.visible = false;
      m.renderOrder = 7;
      group.add(m);
      return { m, life: 0 };
    });
    this.next = 0;
  }
  add(e, color, size = 0.5, life = 0.42) {
    const r = this.items[this.next];
    this.next = (this.next + 1) % RINGS;
    r.life = r.full = life;
    r.size = size;
    r.m.visible = true;
    r.m.material.color.set(color);
    r.m.rotation.set(0, 0, 0);
    r.m.position.set(e.x, e.y, e.z);
    if (e.surface === 'floor') {
      r.m.rotation.x = -Math.PI / 2;
      r.m.position.y = 0.014;
    } else if (e.surface === 'front') r.m.position.z = 0.02;
    else if (e.surface === 'back') r.m.position.z = 9.72;
    else {
      r.m.rotation.y = Math.PI / 2;
      r.m.position.x = Math.sign(e.x) * 3.18;
    }
  }
  update(dt) {
    for (const r of this.items) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const t = clamp(1 - r.life / r.full, 0, 1);
      const k = 1 - Math.pow(1 - t, 3);
      r.m.scale.setScalar(lerp(0.05, r.size, k));
      r.m.material.opacity = (1 - t) * 0.85;
      r.m.visible = r.life > 0;
    }
  }
}

/** Closes on the ball as the moment to swing arrives. */
export class TimingRing {
  constructor(group) {
    const make = (inner, outer, color, opacity) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(inner, outer, 48),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity,
          depthTest: false,
          depthWrite: false,
          fog: false,
          toneMapped: false,
        }),
      );
      m.renderOrder = 60;
      m.visible = false;
      group.add(m);
      return m;
    };
    this.outer = make(0.9, 1, '#ffffff', 0.9);
    this.inner = make(0.84, 1, '#d5fa68', 0.95);
    this.flash = 0;
  }
  hit() {
    this.flash = 1;
  }
  update(at, t, window, camera, pixel, dt) {
    this.flash = Math.max(0, this.flash - dt * 3.6);
    const on = t !== null && t < 0.95;
    this.outer.visible = on;
    this.inner.visible = on && t < window;
    if (!on) return;
    for (const m of [this.outer, this.inner]) {
      m.position.copy(at);
      m.quaternion.copy(camera.quaternion);
    }
    const base = pixel * 17;
    this.outer.scale.setScalar(base + pixel * 105 * clamp(t, 0, 0.95));
    this.outer.material.opacity = clamp((0.95 - t) * 1.6, 0, 0.9);
    this.outer.material.color.set(t < window ? '#d5fa68' : '#ffffff');
    this.inner.scale.setScalar(
      base * (1 + Math.sin(performance.now() * 0.03) * 0.05),
    );
  }
}
