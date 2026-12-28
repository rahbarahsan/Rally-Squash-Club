// The court itself: floor, walls, tin, glass and frame, dressed by a venue theme.
import * as THREE from 'three';
import { COURT, sideOut } from '../core/court.js';
import { Props } from './props.js';
import { floorTexture, signTexture, wallTexture } from './textures.js';

const W = COURT.halfWidth;
const L = COURT.length;

/** Glass that catches light at grazing angles and stays clear straight on. */
export function glassMaterial(
  tint,
  { base = 0.025, edge = 0.3, streak = 0.045 } = {},
) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTint: { value: new THREE.Color(tint) },
      uBase: { value: base },
      uEdge: { value: edge },
      uStreak: { value: streak },
      uVeil: { value: 0 },
      // Blending happens in linear light when effects are on: 2.2 evens it out.
      uLinear: { value: 1 },
      uSmoke: { value: new THREE.Color(tint).multiplyScalar(0.05) },
    },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ vP=position; vec4 p=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-p.xyz; gl_Position=projectionMatrix*p; }`,
    fragmentShader: `uniform vec3 uTint; uniform vec3 uSmoke; uniform float uBase; uniform float uEdge; uniform float uStreak; uniform float uVeil; uniform float uLinear;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){
        float f = pow(clamp(1. - abs(dot(normalize(vN), normalize(vV))), 0.001, 1.), 3.);
        float s = smoothstep(.55, 1., sin((vP.x * .9 + vP.y * .7) * 1.7)) * .7 + smoothstep(.8, 1., sin((vP.x * .9 + vP.y * .7) * 5.1 + 1.)) * .5;
        float a = uBase + f * uEdge + s * uStreak;
        // Smoked glass: a dark layer over the background, reflections on top of it.
        float dark = uVeil * (1. - pow(.32 - f * .1, uLinear));
        float shine = a * (1. - .75 * uVeil) * (1. - dark);
        float whole = 1. - (1. - shine) * (1. - dark);
        vec3 tone = (uTint * (1. + f) * shine + (uSmoke + uTint * (f * .02 + s * .005)) * dark) / max(whole, .0001);
        gl_FragColor = vec4(tone, whole);
        #include <colorspace_fragment>
      }`,
  });
}

function sideWall(theme, side) {
  const front = 4.98;
  const back = 2.62;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(L, 0);
  shape.lineTo(L, back);
  shape.lineTo(0, front);
  shape.closePath();
  const g = new THREE.ShapeGeometry(shape);
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / L, p.getY(i) / 5);
  // Shape x runs along the court. Right wall must face left and vice versa.
  if (side > 0) {
    g.rotateY(-Math.PI / 2);
    g.translate(W, 0, 0);
  } else {
    g.scale(-1, 1, 1);
    g.index.array.reverse();
    g.rotateY(Math.PI / 2);
    g.translate(-W, 0, 0);
  }
  g.computeVertexNormals();
  if (theme.wall.kind === 'glass') {
    const m = glassMaterial(theme.wall.tint, { base: theme.wall.base ?? 0.03 });
    // Smoke to the shade of a dark front wall, so the whole box reads as one room.
    const front = new THREE.Color(theme.wall.color);
    if (front.getHSL({}, THREE.SRGBColorSpace).l < 0.4)
      m.uniforms.uSmoke.value.copy(front).multiplyScalar(0.7);
    else m.uniforms.uSmoke.value.set(theme.wall.smoke || '#12332f');
    return new THREE.Mesh(g, m);
  }
  return new THREE.Mesh(
    g,
    new THREE.MeshStandardMaterial({
      map: wallTexture({
        w: L,
        h: 5,
        color: theme.wall.color,
        scuffs: theme.wall.scuffs ? theme.wall.scuffs * 0.7 : 0,
        theme,
      }),
      roughness: 0.82,
      // Seen only from inside, so outside cameras look straight in.
      side: THREE.FrontSide,
    }),
  );
}

export class CourtView {
  constructor(theme) {
    this.theme = theme;
    this.group = new THREE.Group();
    const add = (m, { cast = false, receive = true } = {}) => {
      m.castShadow = cast;
      m.receiveShadow = receive;
      this.group.add(m);
      return m;
    };
    const { floor, wall, line, frame } = theme;

    this.floorMaterial = new THREE.MeshStandardMaterial({
      map: floorTexture({ ...floor, line: floor.line || line }),
      roughness: floor.type === 'wood' ? 0.42 : 0.36,
      metalness: 0.02,
      envMapIntensity: floor.type === 'wood' ? 0.3 : 0.5,
    });
    this.floor = add(
      new THREE.Mesh(new THREE.PlaneGeometry(6.4, L), this.floorMaterial),
    );
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(0, 0, L / 2);

    const glass = wall.kind === 'glass';
    const frontMap = wallTexture({
      w: 6.4,
      h: 4.9,
      color: wall.color,
      scuffs: wall.scuffs,
      front: true,
      theme: { line, ...wall.mark },
    });
    this.front = add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(6.4, 4.9),
        new THREE.MeshStandardMaterial({
          map: frontMap,
          roughness: glass ? 0.3 : 0.8,
          envMapIntensity: glass ? 0.7 : 0.3,
          emissive: new THREE.Color(wall.glow || '#000'),
          emissiveMap: wall.glow ? frontMap : null,
          emissiveIntensity: wall.glow ? 1 : 0,
        }),
      ),
    );
    this.front.position.set(0, 2.45, 0);
    this.sides = [-1, 1].map((s) =>
      add(sideWall(theme, s), { receive: !glass }),
    );
    this.sides.forEach((m) => (m.renderOrder = 3));

    const back = add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(6.4, 2.6),
        glassMaterial(wall.tint || '#dff4ee', {
          base: 0.012,
          edge: 0.22,
          streak: 0.022,
        }),
      ),
      { receive: false },
    );
    back.position.set(0, 1.3, L);
    back.renderOrder = 6;
    this.back = back;

    const kit = new Props(this.group);
    // Tin: a metal strip that rings when you find it.
    const tin = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, COURT.tin - 0.02, 0.03),
      new THREE.MeshStandardMaterial({
        color: theme.tin.color,
        roughness: 0.4,
        metalness: 0.25,
      }),
    );
    tin.position.set(0, COURT.tin / 2 - 0.01, 0.015);
    this.tin = add(tin);
    if (theme.tin.text) {
      const sign = kit.sign(
        signTexture(theme.tin.text, {
          w: 2048,
          h: 128,
          fg: theme.tin.fg || '#fff',
          size: 0.62,
          width: 125,
        }),
        5.6,
        0.32,
        [0, 0.225, 0.034],
      );
      sign.material.opacity = 0.85;
    }
    kit.box(6.4, 0.05, 0.045, line, [0, COURT.tin, 0.024]);
    // Sloping out lines, drawn just proud of the walls.
    for (const s of [-1, 1]) {
      const x = s * (W - 0.008);
      kit.bar(
        [x, sideOut(0) + 0.02, 0],
        [x, sideOut(L) + 0.02, L],
        0.024,
        line,
      );
    }
    // The back wall's top edge and out line are thin and see-through.
    this.backLines = [];
    for (const [y, h, color, opacity] of [
      [2.62, 0.03, frame || '#8a9a90', 0.55],
      [COURT.backOut, 0.022, line, 0.34],
    ]) {
      const m = add(
        new THREE.Mesh(
          new THREE.PlaneGeometry(6.48, h),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        ),
        { receive: false },
      );
      m.position.set(0, y, L + 0.01);
      m.renderOrder = 6;
      this.backLines.push(m);
    }
    if (glass) {
      const f = frame || '#1a2422';
      for (const s of [-1, 1]) {
        const x = s * (W + 0.035);
        kit.bar([x, 4.98, 0], [x, 2.62, L], 0.03, f);
        kit.box(0.05, 0.07, L, f, [x, 0.0, L / 2]);
        for (const z of [0, 2.44, 4.88, 7.31, L])
          kit.box(0.035, 4.98 - (2.36 * z) / L, 0.045, f, [
            s * (W + 0.07),
            (4.98 - (2.36 * z) / L) / 2,
            z,
          ]);
      }
      kit.box(6.6, 0.06, 0.06, f, [0, 4.92, -0.03]);
      for (const x of [-3.2, 0, 3.2])
        kit.box(0.05, 4.9, 0.05, f, [x, 2.45, -0.06]);
    } else {
      const cap = theme.wall.cap || '#cfc5ab';
      for (const s of [-1, 1])
        kit.bar(
          [s * (W + 0.07), 4.98, -0.05],
          [s * (W + 0.07), 2.62, L],
          0.07,
          cap,
          { sides: 6 },
        );
      kit.box(6.7, 0.12, 0.16, cap, [0, 4.94, -0.08]);
    }
    // Only the corner posts: anything else would sit in front of the players.
    for (const x of [-3.24, 3.24])
      kit.box(0.045, 2.62, 0.05, frame || '#8a9a90', [x, 1.31, L + 0.02]);
    // Plinth.
    kit.box(7.1, 0.3, L + 0.6, theme.plinth || '#22302c', [0, -0.156, L / 2]);
    kit.finish();
    this.tinShake = 0;
  }
  /** Blend a mirrored render of the players into the varnish. */
  setMirror(uniforms) {
    this.floorMaterial.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform mat4 uMirrorMatrix; varying vec4 vMirror;',
        )
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvMirror = uMirrorMatrix * modelMatrix * vec4(transformed, 1.0);',
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform sampler2D uMirrorMap; uniform float uMirror; varying vec4 vMirror;',
        )
        .replace(
          '#include <opaque_fragment>',
          `vec2 mUv = vMirror.xy / vMirror.w;
          vec3 mirror = vec3(0.0);
          for (int i = 0; i < 9; i++) {
            float a = float(i) * 2.399;
            float r = sqrt(float(i) + 0.5) * 0.0016;
            mirror += texture2D(uMirrorMap, mUv + vec2(cos(a), sin(a) * 1.8) * r).rgb;
          }
          mirror /= 9.0;
          float mf = 1.0 - saturate(dot(normalize(normal), normalize(vViewPosition)));
          outgoingLight += mirror * uMirror * (0.07 + 0.6 * mf * mf * mf);
          #include <opaque_fragment>`,
        );
    };
    this.floorMaterial.needsUpdate = true;
  }
  /** Smoke the side glass over during a rally so eyes stay on the players. */
  veil(level, dt, linear) {
    if (this.theme.wall.kind !== 'glass') return;
    for (const m of this.sides) {
      m.material.uniforms.uLinear.value = linear ? 2.2 : 1;
      const u = m.material.uniforms.uVeil;
      u.value += (level - u.value) * (1 - Math.exp(-dt * 3.5));
    }
  }
  /** Clear the back wall away while the camera is right behind it. */
  showBack(on) {
    this.back.visible = on;
    for (const m of this.backLines) m.visible = on;
  }
  hitTin() {
    this.tinShake = 0.4;
  }
  update(dt) {
    if (this.tinShake > 0) {
      this.tinShake = Math.max(0, this.tinShake - dt);
      this.tin.position.z =
        0.015 + Math.sin(this.tinShake * 130) * 0.02 * this.tinShake;
    }
  }
}
