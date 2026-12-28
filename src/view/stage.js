// The show: owns the renderer and turns match state into a picture.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { clamp, lerp } from '../core/court.js';
import { Athlete, loadRoster } from './athlete.js';
import { SHARP } from './governor.js';
import { CameraRig } from './camera-rig.js';
import { CourtView } from './court-view.js';
import { loadCrowd } from './crowd.js';
import { Particles, Ribbon, Ripples, TimingRing } from './fx.js';
import { release } from './release.js';
import { glowTexture } from './textures.js';
import { Venue, VENUES } from './venues.js';

export const QUALITY = {
  low: {
    ratio: SHARP.low,
    shadow: 0,
    crowd: 0.35,
    mirror: 0,
    bloom: false,
    hair: 0.55,
  },
  medium: {
    ratio: SHARP.medium,
    shadow: 1024,
    crowd: 0.8,
    mirror: 0.35,
    bloom: false,
    hair: 0.8,
  },
  high: {
    ratio: SHARP.high,
    shadow: 2048,
    crowd: 1,
    mirror: 0.5,
    bloom: true,
    hair: 1,
  },
};
// Along a silhouette the shading maths can blow up for a single pixel. Cap it, or the
// player is outlined in sparks.
THREE.ShaderChunk.opaque_fragment = `#ifdef STANDARD
  outgoingLight = vec3(isnan(outgoingLight.r) ? 0. : outgoingLight.r, isnan(outgoingLight.g) ? 0. : outgoingLight.g, isnan(outgoingLight.b) ? 0. : outgoingLight.b);
  outgoingLight = min(outgoingLight, diffuseColor.rgb * 2.6 + .5);
#endif
${THREE.ShaderChunk.opaque_fragment}`;

const MIRRORED = 1;
const CLEAN = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader:
    'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ vec3 c=texture2D(tDiffuse,vUv).rgb; bvec3 bad=isnan(c); c=vec3(bad.x?0.:c.x,bad.y?0.:c.y,bad.z?0.:c.z); gl_FragColor=vec4(clamp(c,0.,24.),1.); }`,
};
const GRADE = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.32 },
    uFocus: { value: 0 },
  },
  vertexShader:
    'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVignette; uniform float uFocus; varying vec2 vUv;
    void main(){ vec2 d=vUv-.5; float r=dot(d,d); vec2 o=d*r*.012*uFocus;
      vec4 c=texture2D(tDiffuse,vUv); if(uFocus>.01){ c.r=texture2D(tDiffuse,vUv+o).r; c.b=texture2D(tDiffuse,vUv-o).b; }
      float g=dot(c.rgb,vec3(.3,.59,.11)); c.rgb=mix(c.rgb,vec3(g)*vec3(.92,1.,1.06),uFocus*.38);
      c.rgb*=1.-smoothstep(.12,.62,r)*(uVignette+uFocus*.35); gl_FragColor=c; }`,
};

export class Stage {
  constructor(container, { quality = 'medium' } = {}) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({
      antialias: quality !== 'high',
      powerPreference: 'high-performance',
    });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.rig = new CameraRig();
    this.camera = this.rig.camera;
    this.hemi = new THREE.HemisphereLight();
    this.key = new THREE.DirectionalLight();
    this.fill = new THREE.DirectionalLight();
    this.key.castShadow = true;
    Object.assign(this.key.shadow.camera, {
      left: -5.6,
      right: 5.6,
      top: 7.4,
      bottom: -7.4,
      near: 1,
      far: 30,
    });
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 5;
    this.key.target.position.set(0, 0, 5);
    // A soft light that follows the camera when someone is posing for it.
    this.face = new THREE.DirectionalLight('#fff3e2', 0);
    this.scene.add(
      this.hemi,
      this.key,
      this.key.target,
      this.fill,
      this.face,
      this.face.target,
    );
    for (const l of [this.hemi, this.key, this.fill, this.face])
      l.layers.enable(MIRRORED);

    this.mirrorCamera = new THREE.PerspectiveCamera();
    this.mirrorCamera.layers.set(MIRRORED);
    this.mirror = {
      uMirrorMap: { value: null },
      uMirrorMatrix: { value: new THREE.Matrix4() },
      uMirror: { value: 0 },
    };

    this.people = [];
    this.buildBall();
    this.fx = new THREE.Group();
    this.scene.add(this.fx);
    this.ripples = new Ripples(this.fx);
    this.dust = new Particles();
    this.fx.add(this.dust.mesh);
    this.ring = new TimingRing(this.fx);
    this.preview = new Ribbon(200, {
      color: '#f4ffd8',
      width: 0.024,
      dash: 3.2,
      opacity: 0.9,
      additive: false,
    });
    this.fx.add(this.preview.mesh);
    this.buildMarkers();
    this.excitement = 0;
    this.scale = 1;
    this.setQuality(quality);
    this.setVenue('club');
    this.resize();
    /** Called when the space for the court has changed, once it really has. */
    this.onresize = null;
    this.observer = new ResizeObserver(() => {
      this.resize();
      this.onresize?.();
    });
    this.observer.observe(container);
  }
  mirrored(object) {
    object.traverse((o) => o.layers.enable(MIRRORED));
    return object;
  }
  buildBall() {
    this.ball = new THREE.Group();
    this.ballCore = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshBasicMaterial({ color: '#ff632e', toneMapped: false }),
    );
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(1.24, 20, 14),
      new THREE.MeshBasicMaterial({
        color: '#0a1512',
        side: THREE.BackSide,
        transparent: true,
        opacity: 0.7,
        fog: false,
      }),
    );
    this.ballShell = shell;
    this.ballGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.5,
        fog: false,
      }),
    );
    this.ballCore.castShadow = true;
    this.ball.add(this.ballCore, shell);
    this.scene.add(this.ball, this.ballGlow);
    this.ball.renderOrder = 20;
    this.mirrored(this.ball);
    this.trail = new Ribbon(40, { width: 0.07, opacity: 0.75 });
    this.trailPoints = [];
    this.scene.add(this.trail.mesh);
    this.mirrored(this.trail.mesh);
    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(1, 28),
      new THREE.MeshBasicMaterial({
        color: '#000',
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.renderOrder = 2;
    this.scene.add(this.blob);
  }
  buildMarkers() {
    const flat = (geometry, color, opacity) => {
      const m = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.012;
      m.renderOrder = 3;
      this.fx.add(m);
      return m;
    };
    this.landing = flat(
      new THREE.RingGeometry(0.17, 0.225, 36),
      '#ffffff',
      0.75,
    );
    this.target = flat(new THREE.RingGeometry(0.2, 0.25, 36), '#d5fa68', 0.95);
    this.targetDot = flat(new THREE.CircleGeometry(0.07, 20), '#d5fa68', 0.95);
    this.feet = [0, 1].map((i) =>
      flat(
        new THREE.RingGeometry(0.39, 0.42, 48),
        i ? '#ff8a6b' : '#d5fa68',
        0.6,
      ),
    );
    this.shade = [0, 1].map(() =>
      flat(new THREE.CircleGeometry(0.42, 30), '#000000', 0.24),
    );
    this.zones = [];
  }
  /** Glowing floor targets for training: [{ x, z, w, d, color }] or `r` for discs. */
  setZones(zones = []) {
    for (const z of this.zones) {
      this.fx.remove(z.mesh);
      z.mesh.geometry.dispose();
      z.mesh.material.dispose();
    }
    this.zones = zones.map((z) => {
      const wall = z.wall === true;
      const mesh = new THREE.Mesh(
        z.r
          ? new THREE.RingGeometry(z.r * 0.86, z.r, 48)
          : new THREE.PlaneGeometry(z.w, z.d),
        new THREE.MeshBasicMaterial({
          color: z.color || '#d5fa68',
          transparent: true,
          opacity: 0.3,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      if (wall) mesh.position.set(z.x, z.y, 0.03);
      else {
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(z.x, 0.01, z.z);
      }
      mesh.renderOrder = 2;
      this.fx.add(mesh);
      return { ...z, mesh, flash: 0 };
    });
    return this.zones;
  }
  setQuality(name) {
    this.quality = name;
    const q = (this.q = QUALITY[name] || QUALITY.medium);
    const r = this.renderer;
    r.shadowMap.enabled = q.shadow > 0;
    this.key.castShadow = q.shadow > 0;
    if (q.shadow && this.key.shadow.mapSize.x !== q.shadow) {
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
      this.key.shadow.mapSize.set(q.shadow, q.shadow);
    }
    this.scale = 1;
    const mirror = this.mirrorTarget;
    this.mirrorTarget = q.mirror
      ? new THREE.WebGLRenderTarget(4, 4, {
          type: THREE.HalfFloatType,
          samples: 0,
        })
      : null;
    this.mirror.uMirrorMap.value = this.mirrorTarget?.texture ?? null;
    this.mirror.uMirror.value = q.mirror ? 1 : 0;
    for (const pass of this.composer?.passes || []) pass.dispose?.();
    this.composer?.dispose();
    this.composer = null;
    if (this.court) {
      this.scene.traverse((o) => {
        if (o.material && !Array.isArray(o.material))
          o.material.needsUpdate = true;
      });
      this.setVenue(this.venueId, true);
    }
    mirror?.dispose();
    this.resize();
  }
  buildComposer() {
    const target = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    const c = new EffectComposer(this.renderer, target);
    c.addPass(new RenderPass(this.scene, this.camera));
    // One bad pixel would spread through the blur and black out the frame.
    c.addPass(new ShaderPass(CLEAN));
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.24,
      0.5,
      0.96,
    );
    c.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    c.addPass(this.grade);
    c.addPass(new OutputPass());
    this.composer = c;
  }
  setVenue(id, force = false) {
    if (this.venueId === id && !force) return;
    this.venueId = id;
    const theme = VENUES[id];
    if (this.venue) {
      this.scene.remove(this.venue.group, this.court.group);
      this.venue.dispose();
      release(this.court.group, [this.mirrorTarget?.texture]);
    }
    this.venue = new Venue(id, { crowd: this.q?.crowd ?? 1 });
    this.court = new CourtView(theme);
    if (this.q?.mirror) this.court.setMirror(this.mirror);
    this.scene.add(this.venue.group, this.court.group);
    for (const o of [this.court.front, this.court.tin]) this.mirrored(o);
    this.court.sides.forEach(
      (s) => theme.wall.kind !== 'glass' && this.mirrored(s),
    );
    const l = theme.light;
    this.scene.background = new THREE.Color(l.bg);
    this.scene.fog = new THREE.Fog(l.fog[0], l.fog[1], l.fog[2]);
    this.hemi.color.set(l.sky);
    this.hemi.groundColor.set(l.ground);
    this.hemi.intensity = l.hemi;
    this.key.color.set(l.key[0]);
    this.key.intensity = l.key[1];
    this.key.position.set(...l.key[2]).add(new THREE.Vector3(0, 0, 5));
    this.fill.color.set(l.fill[0]);
    this.fill.intensity = l.fill[1];
    this.fill.position.set(...l.fill[2]);
    this.renderer.toneMappingExposure = l.exposure;
    this.setEnvironment(l.env);
    this.ballCore.material.color.set(theme.ball);
    this.ballGlow.material.color.set(theme.ball);
    this.trail.uniforms.uColor.value.set(theme.ball);
    for (const a of this.people)
      a.rim.value.set(l.fill[0]).multiplyScalar(0.34);
    this.excitement = theme.crowd;
  }
  /** A ball colour that is easier to see, and a trail from the shop. */
  setBall(color, trail) {
    const c = color || VENUES[this.venueId].ball;
    this.ballCore.material.color.set(c);
    this.ballGlow.material.color.set(trail || c);
    this.trail.uniforms.uColor.value.set(trail || c);
  }
  setEnvironment([top, bottom]) {
    const s = new THREE.Scene();
    const room = new THREE.Mesh(
      new THREE.SphereGeometry(10, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          a: { value: new THREE.Color(top) },
          b: { value: new THREE.Color(bottom) },
        },
        vertexShader:
          'varying vec3 p; void main(){ p=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader:
          'uniform vec3 a; uniform vec3 b; varying vec3 p; void main(){ gl_FragColor=vec4(mix(b*.5,a*.9,smoothstep(-.25,.7,p.y)),1.); }',
      }),
    );
    s.add(room);
    for (const [x, z] of [
      [-3, -2],
      [3, -2],
      [-3, 3],
      [3, 3],
    ]) {
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 0.1, 2.6),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(top).multiplyScalar(7),
        }),
      );
      lamp.position.set(x, 6, z);
      s.add(lamp);
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environment?.dispose();
    this.environment = pmrem.fromScene(s, 0.03);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();
    s.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }
  setLooks(looks) {
    for (const a of this.people) {
      this.scene.remove(a.group);
      a.dispose();
    }
    this.people = looks.map((look, i) => {
      const a = new Athlete(look, { detail: this.q.hair, seed: i * 2 + 1 });
      a.rim.value.set(VENUES[this.venueId].light.fill[0]).multiplyScalar(0.34);
      this.scene.add(a.group);
      this.mirrored(a.group);
      return a;
    });
    this.looks = looks;
  }
  /** Bodies must be loaded once before `setLooks`. */
  static load() {
    return Promise.all([loadRoster(), loadCrowd()]);
  }
  resize() {
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
    // A 4K television does not need 4K shadows: cap the pixels we shade.
    const cap =
      { low: 1.3e6, medium: 2.6e6, high: 5.6e6 }[this.quality] ?? 2.6e6;
    this.ratio =
      Math.min(
        window.devicePixelRatio || 1,
        this.q.ratio,
        Math.sqrt(cap / (this.width * this.height)),
      ) * this.scale;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height);
    this.rig.resize(this.width, this.height);
    if (this.mirrorTarget)
      this.mirrorTarget.setSize(
        Math.max(2, Math.round(this.width * this.ratio * this.q.mirror)),
        Math.max(2, Math.round(this.height * this.ratio * this.q.mirror)),
      );
    if (this.q.bloom) {
      if (!this.composer) this.buildComposer();
      this.composer.setPixelRatio(this.ratio);
      this.composer.setSize(this.width, this.height);
    }
  }
  /** Draw fewer pixels, or more, without touching anything else. */
  setScale(scale) {
    if (Math.abs(scale - this.scale) < 0.005) return;
    this.scale = scale;
    this.resize();
  }
  /** Wait until the picture has really been drawn, and say when that was. */
  finish() {
    const gl = this.renderer.getContext();
    this.pixel ||= new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixel);
    return performance.now();
  }
  // ------------------------------------------------------------- match events
  impact(e) {
    const theme = VENUES[this.venueId];
    const hard = clamp((e.speed - 6) / 20, 0, 1);
    if (e.surface === 'floor') {
      this.ripples.add(
        e,
        e.loose ? '#8a8a7a' : '#ffffff',
        e.loose ? 0.14 : 0.26,
        0.32,
      );
      if (!e.loose)
        this.dust.burst({ x: e.x, y: 0.05, z: e.z }, 4, {
          color: '#ffffff',
          speed: 0.7,
          up: 0.4,
          size: 0.035,
          life: 0.35,
          alpha: 0.5,
        });
      return;
    }
    this.ripples.add(
      e,
      theme.wall.kind === 'glass' ? theme.wall.tint : '#fff4d8',
      lerp(0.22, 0.52, hard),
      0.4,
    );
    if (e.surface === 'front')
      this.dust.burst({ ...e, z: 0.08 }, Math.round(4 + hard * 8), {
        color: theme.ball,
        speed: 1.1 + hard * 1.8,
        up: 0.2,
        size: 0.04,
        life: 0.4,
        alpha: 0.8,
      });
  }
  strike(e) {
    const at = { x: e.x, y: e.y, z: e.z };
    if (e.grade === 'perfect') {
      this.ring.hit();
      this.dust.burst(at, 22, {
        color: ['#d5fa68', '#ffffff', '#fff3a0'],
        speed: 3.4,
        up: 0.5,
        size: 0.055,
        life: 0.45,
        gravity: 2,
      });
      this.ripples.add({ ...at, surface: 'air' }, '#d5fa68', 0.75, 0.32);
      this.ripples.items[(this.ripples.next + 25) % 26].m.quaternion.copy(
        this.camera.quaternion,
      );
    } else if (!e.serve)
      this.dust.burst(at, 5, {
        color: '#ffffff',
        speed: 1.4,
        size: 0.035,
        life: 0.28,
        alpha: 0.7,
      });
    this.trailHeat =
      e.grade === 'perfect' || e.focused
        ? 1
        : clamp((e.speed - 14) / 14, 0, 0.7);
    if (e.shot === 'kill') this.rig.shake = Math.max(this.rig.shake, 0.45);
    if (e.focused) this.rig.shake = 0.8;
  }
  dead(e) {
    if (e.reason === 'Tin') {
      this.court.hitTin();
      this.rig.shake = 0.6;
      this.dust.burst({ x: e.x, y: Math.max(0.2, e.y), z: 0.1 }, 16, {
        color: ['#ffd84a', '#ff8a5c', '#ffffff'],
        speed: 2.4,
        size: 0.045,
        life: 0.4,
      });
    }
  }
  nick(e) {
    this.rig.shake = 0.5;
    this.dust.burst({ x: e.x, y: 0.06, z: e.z }, 30, {
      color: ['#ffffff', '#d5fa68', '#ffd84a'],
      speed: 3,
      up: 1.1,
      size: 0.05,
      life: 0.6,
    });
  }
  /** Dust off the boards while a diving player slides. */
  slide(p, dt) {
    const d = p.dive;
    if (!d || d.t < d.hitAt || d.t > d.hitAt + 0.5) return;
    this.scuff = (this.scuff || 0) + dt * 90;
    while (this.scuff > 1) {
      this.scuff--;
      const s = (Math.random() - 0.5) * 0.7;
      this.dust.burst(
        {
          x: p.x - d.dx * 0.2 - d.dz * s,
          y: 0.04,
          z: p.z - d.dz * 0.2 + d.dx * s,
        },
        1,
        {
          color: '#efe4cd',
          speed: 0.7,
          up: 0.35,
          size: 0.12,
          life: 0.55,
          alpha: 0.28,
          gravity: 0.4,
        },
      );
    }
  }
  celebrate(colors) {
    this.dust.confetti(260, colors);
    this.excite(1.4);
  }
  excite(amount) {
    this.venue.excite(amount);
  }
  // ------------------------------------------------------------------- render
  /**
   * `view` needs players, ball, phase and turn; `ui` carries the player's own
   * guides: { ring: {t,window}, path, target, landing, focus } and `slow`, how fast
   * match time is running, so bodies and dust slow down with it.
   */
  render(view, dt, ui = {}) {
    const { ball } = view;
    const flow = dt * (ui.slow ?? 1);
    this.venue.update(dt);
    const near = this.rig.near;
    const hush = near && (view.phase === 'rally' || view.phase === 'ready');
    this.venue.dim(hush ? 0.34 : 1, dt);
    this.court.veil(hush ? 1 : 0, dt, this.q.bloom);
    this.court.showBack(!near);
    this.court.update(dt);
    view.players.forEach((p, i) => {
      const a = this.people[i];
      if (!a) {
        this.feet[i].visible = this.shade[i].visible = false;
        return;
      }
      const off = view.hide?.[i];
      a.group.visible = !off;
      this.feet[i].visible = !off && !ui.bare;
      this.shade[i].visible = !off && !this.q.shadow;
      if (off) return;
      a.update(p, ball, flow);
      if (p.dive) this.slide(p, flow);
      this.feet[i].position.set(p.x, 0.013, p.z);
      this.feet[i].material.opacity =
        view.phase === 'rally' && view.turn === i ? 0.85 : 0.28;
      this.shade[i].position.set(p.x, 0.008, p.z);
    });
    this.rig.focus +=
      ((ui.focus ? 1 : 0) - this.rig.focus) * Math.min(1, dt * 6);
    this.rig.update(view, dt);
    const posing =
      this.rig.mode === 'portrait' ? 2.1 : this.rig.mode === 'win' ? 1.5 : 0;
    this.face.intensity += (posing - this.face.intensity) * Math.min(1, dt * 7);
    if (this.face.intensity > 0.01) {
      this.face.position
        .copy(this.camera.position)
        .add(v3.set(1.4, 1.5, 0).applyQuaternion(this.camera.quaternion));
      this.face.target.position.set(
        view.players[this.rig.target || 0].x,
        1.1,
        view.players[this.rig.target || 0].z,
      );
    }
    // Hair and skin highlights need the key light as the camera sees it.
    sunlight
      .copy(this.key.position)
      .sub(this.key.target.position)
      .normalize()
      .transformDirection(this.camera.matrixWorldInverse);
    for (const a of this.people) a.key.value.copy(sunlight);

    // Keep the ball readable however far away it is.
    const depth = Math.max(
      0.5,
      -v3
        .set(ball.x, ball.y, ball.z)
        .applyMatrix4(this.camera.matrixWorldInverse).z,
    );
    const pixel =
      (2 * depth) / (this.camera.projectionMatrix.elements[5] * this.height);
    const least = (Math.min(this.width, this.height) < 560 ? 5.2 : 6) * pixel;
    const radius = Math.max(0.062, least);
    this.ball.visible = !view.noBall;
    this.ballGlow.visible = this.ball.visible;
    this.blob.visible = this.ball.visible;
    this.ball.position.set(ball.x, Math.max(ball.y, radius * 0.9), ball.z);
    const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
    this.ball.scale.setScalar(radius);
    this.ballGlow.position.copy(this.ball.position);
    this.ballGlow.scale.setScalar(radius * lerp(4.5, 9, this.trailHeat || 0));
    this.ballGlow.material.opacity = lerp(0.3, 0.75, this.trailHeat || 0);
    this.blob.position.set(ball.x, 0.011, ball.z);
    const lift = clamp(ball.y / 3.5, 0, 1);
    this.blob.scale.setScalar(Math.max(0.1, least * 0.9) * lerp(1, 1.9, lift));
    this.blob.material.opacity = lerp(0.5, 0.2, lift);

    if (flow > 0) {
      const last = this.trailPoints[0];
      const jumped =
        last &&
        Math.hypot(last.x - ball.x, last.y - ball.y, last.z - ball.z) > 2.2;
      if (view.phase !== 'rally' || jumped) this.trailPoints.length = 0;
      if (view.phase === 'rally' && speed > 1)
        this.trailPoints.unshift({
          x: ball.x,
          y: this.ball.position.y,
          z: ball.z,
        });
      const keep = Math.round(clamp(0.2 / Math.max(flow, 1 / 240), 6, 40));
      if (this.trailPoints.length > keep) this.trailPoints.length = keep;
      this.trailHeat = Math.max(0, (this.trailHeat || 0) - flow * 0.55);
    }
    this.trail.width = radius * 0.85;
    this.trail.mesh.visible = this.trailPoints.length > 2 && !view.noBall;
    this.trail.uniforms.uOpacity.value = lerp(0.4, 0.95, this.trailHeat || 0);
    this.trail.set(this.trailPoints, this.camera, {
      fade: (t) => Math.pow(1 - t, 1.6),
      taper: (t) => 1 - t * 0.85,
    });

    // Guides for whoever is playing.
    const { ring, path, landing, target } = ui;
    this.ring.update(
      this.ball.position,
      ring ? ring.t : null,
      ring?.window ?? 0.17,
      this.camera,
      pixel,
      dt,
    );
    this.landing.visible = !!landing;
    if (landing) {
      this.landing.position.set(landing.x, 0.014, landing.z);
      this.landing.scale.setScalar(
        1 + Math.sin(performance.now() * 0.009) * 0.09,
      );
    }
    this.preview.mesh.visible = !!path;
    if (path) {
      this.preview.width = 0.016 + pixel * 1.1;
      this.preview.uniforms.uTime.value += dt;
      this.preview.set(path, this.camera, { fade: (t) => 0.35 + t * 0.65 });
    }
    this.target.visible = this.targetDot.visible = !!target;
    if (target) {
      this.target.position.set(target.x, 0.015, target.z);
      this.targetDot.position.set(target.x, 0.015, target.z);
      this.target.scale.setScalar(
        1.15 + Math.sin(performance.now() * 0.012) * 0.12,
      );
    }
    for (const z of this.zones) {
      z.flash = Math.max(0, z.flash - dt * 2);
      z.mesh.material.opacity =
        (z.dim ? 0.1 : 0.24 + Math.sin(performance.now() * 0.004) * 0.05) +
        z.flash * 0.6;
    }
    this.ripples.update(flow);
    this.dust.uniforms.uScale.value =
      this.height * this.ratio * this.camera.projectionMatrix.elements[5] * 0.5;
    this.dust.update(flow);
    if (this.mirrorTarget) this.renderMirror();
    if (this.q.bloom && this.composer) {
      this.grade.uniforms.uFocus.value = this.rig.focus;
      this.composer.render(dt);
    } else this.renderer.render(this.scene, this.camera);
  }
  renderMirror() {
    const c = this.camera;
    const m = this.mirrorCamera;
    // Reflect the camera in the floor plane.
    m.position.set(c.position.x, -c.position.y, c.position.z);
    const look = v3.set(0, 0, -1).applyQuaternion(c.quaternion).add(c.position);
    m.up.set(0, -1, 0).applyQuaternion(c.quaternion);
    m.up.set(m.up.x, -m.up.y, m.up.z).negate();
    m.up.set(0, 1, 0);
    m.lookAt(look.x, -look.y, look.z);
    m.projectionMatrix.copy(c.projectionMatrix);
    // The virtual view is upside down relative to the real one, so flip the shift.
    m.projectionMatrix.elements[9] *= -1;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    m.updateMatrixWorld();
    this.mirror.uMirrorMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix)
      .multiply(m.matrixWorldInverse);
    const r = this.renderer;
    const auto = r.shadowMap.autoUpdate;
    const { background, fog } = this.scene;
    r.shadowMap.autoUpdate = false;
    this.scene.background = null;
    this.scene.fog = null;
    r.setRenderTarget(this.mirrorTarget);
    r.setClearColor('#000000', 0);
    r.clear();
    r.render(this.scene, m);
    r.setRenderTarget(null);
    this.scene.background = background;
    this.scene.fog = fog;
    r.shadowMap.autoUpdate = auto;
  }
  /** Where on the floor a screen point falls, or null outside the court. */
  courtPoint(clientX, clientY) {
    const box = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((clientX - box.left) / box.width) * 2 - 1,
        1 - ((clientY - box.top) / box.height) * 2,
      ),
      this.camera,
    );
    const hit = ray.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
      new THREE.Vector3(),
    );
    return hit && Math.abs(hit.x) < 3.2 && hit.z > 0 && hit.z < 9.75
      ? { x: hit.x, z: hit.z }
      : null;
  }
  /** Screen position of a world point, in CSS pixels. */
  project(x, y, z) {
    v3.set(x, y, z).project(this.camera);
    return {
      x: ((v3.x + 1) / 2) * this.width,
      y: ((1 - v3.y) / 2) * this.height,
    };
  }
}
const v3 = new THREE.Vector3();
const sunlight = new THREE.Vector3();
