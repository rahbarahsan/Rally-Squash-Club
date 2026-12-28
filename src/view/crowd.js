// Spectators: a few sculpted people, instanced by the hundred. Every one is stored
// sitting and standing, and the vertex shader moves them between the two.
import * as THREE from 'three';
import { seeded } from '../core/court.js';
import { asset, parseRoster } from './assets.js';

const SKIN = ['#e9bd9b', '#d39c73', '#b0744b', '#855032', '#58361f', '#dfa985'];
const HAIR = ['#1d1512', '#2c1c14', '#5b3820', '#a37b41', '#bdb8ae', '#7d3620'];
const LEGS = ['#20242c', '#2c3646', '#3b3a38', '#4a4236', '#1a1c20', '#5a5f68'];

let people = null;
export async function loadCrowd() {
  if (!people) {
    const file = parseRoster(await asset('models/crowd.bin'));
    people = file.people.map((_, i) => unpack(file, i));
  }
}
/** Each colour zone gets its own hard edge, but stays smooth inside. */
function unpack(file, i) {
  const get = (k) => file.data[`${i}.${k}`];
  const index = get('index');
  const seat = Float32Array.from(get('seat'), (v) => v / file.scale);
  const stand = Float32Array.from(get('stand'), (v) => v / file.scale);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(seat, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const up = new THREE.BufferGeometry();
  up.setAttribute('position', new THREE.BufferAttribute(stand, 3));
  up.setIndex(g.index);
  up.computeVertexNormals();
  g.computeVertexNormals();
  g.setAttribute('stand', up.getAttribute('position'));
  g.setAttribute('standNormal', up.getAttribute('normal'));
  g.setAttribute(
    'zone',
    new THREE.BufferAttribute(Float32Array.from(get('zone')), 1),
  );
  return { geometry: g, act: file.people[i].act };
}

export class Crowd {
  /** `seats`: [{ x, y, z, yaw }], colours for shirts, and how full to pack it. */
  constructor(seats, { colors, fill = 0.92, limit = 900, seed = 4 } = {}) {
    const rand = seeded(seed);
    const taken = seats.filter(() => rand() < fill).slice(0, limit);
    this.uniforms = {
      uTime: { value: 0 },
      uCheer: { value: 0 },
      uDim: { value: 1 },
    };
    this.group = new THREE.Group();
    this.cheer = 0;
    this.owned = [];
    if (!taken.length || !people) return;
    const shirts = colors || [
      '#e9e2d0',
      '#b9513a',
      '#2f5d8a',
      '#c79a35',
      '#3d3f52',
      '#5e8468',
      '#8f3644',
      '#1f2b33',
      '#8a8f94',
      '#d8d3c6',
    ];
    const groups = people.map(() => []);
    for (const s of taken) groups[Math.floor(rand() * people.length)].push(s);
    groups.forEach((list, kind) => {
      if (!list.length) return;
      const geometry = people[kind].geometry.clone();
      const tint = (name, options, spread) => {
        const a = new Float32Array(list.length * 3);
        const c = new THREE.Color();
        list.forEach((_, i) =>
          c
            .set(options[Math.floor(rand() * options.length)])
            .multiplyScalar(1 - rand() * spread)
            .toArray(a, i * 3),
        );
        geometry.setAttribute(name, new THREE.InstancedBufferAttribute(a, 3));
      };
      tint('cSkin', SKIN, 0.2);
      tint('cTop', shirts, 0.25);
      tint('cLegs', LEGS, 0.3);
      tint('cHair', HAIR, 0.3);
      const material = new THREE.MeshStandardMaterial({
        roughness: 0.92,
        envMapIntensity: 0.6,
      });
      const clap = people[kind].act === 'clap' ? 1 : 0;
      material.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.uniforms);
        s.vertexShader = s.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform float uTime; uniform float uCheer;
            attribute vec3 stand; attribute vec3 standNormal; attribute float zone;
            attribute vec3 cSkin; attribute vec3 cTop; attribute vec3 cLegs; attribute vec3 cHair;
            varying vec3 vTone; float crowdSeat; float crowdUp;`,
          )
          .replace(
            '#include <beginnormal_vertex>',
            `crowdSeat = fract(sin(dot(instanceMatrix[3].xz, vec2(12.98, 78.23))) * 43758.5);
            crowdUp = smoothstep(0., 1., uCheer * 1.7 - crowdSeat * .8);
            vec3 objectNormal = normalize(mix(normal, standNormal, crowdUp));
            vTone = zone < .5 ? cSkin : zone < 1.5 ? cTop : zone < 2.5 ? cLegs : zone < 3.5 ? cHair : vec3(.09, .09, .1);
            vTone *= mix(.62, 1., smoothstep(-.45, .5, position.y));`,
          )
          .replace(
            '#include <begin_vertex>',
            `float beat = uTime * (6. + crowdSeat * 4.) + crowdSeat * 30.;
            float lively = crowdUp * (.06 + .05 * sin(beat)) * ${clap ? '1.6' : '1.'};
            vec3 transformed = mix(position, stand, crowdUp - lively);
            float tall = max(0., transformed.y + .1);
            transformed.x += sin(uTime * (.5 + crowdSeat * .7) + crowdSeat * 40.) * .022 * tall;
            transformed.z += sin(uTime * .4 + crowdSeat * 20.) * .018 * tall;
            transformed.y += crowdUp * .035 * abs(sin(beat * .5));`,
          );
        s.fragmentShader = s.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vTone; uniform float uDim;',
          )
          .replace(
            '#include <color_fragment>',
            '#include <color_fragment>\ndiffuseColor.rgb *= vTone * uDim;',
          );
      };
      material.customProgramCacheKey = () => `crowd${clap}`;
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      const m = new THREE.Matrix4();
      const size = new THREE.Vector3();
      list.forEach((s, i) => {
        m.makeRotationY(s.yaw + (rand() - 0.5) * 0.5);
        m.scale(size.setScalar(0.95 + rand() * 0.1));
        m.setPosition(s.x + (rand() - 0.5) * 0.06, s.y, s.z);
        mesh.setMatrixAt(i, m);
      });
      mesh.frustumCulled = false;
      this.owned.push(geometry, material, mesh);
      this.group.add(mesh);
    });
  }
  excite(amount) {
    this.cheer = Math.max(this.cheer, amount);
  }
  update(dt) {
    this.uniforms.uTime.value += dt;
    this.cheer = Math.max(0, this.cheer - dt * 0.42);
    const u = this.uniforms.uCheer;
    u.value += (Math.min(1, this.cheer) - u.value) * Math.min(1, dt * 5);
  }
  dispose() {
    for (const o of this.owned) o.dispose();
  }
}
/** Tiered seating beside or behind the court, facing it. */
export function stand({
  x,
  z0,
  z1,
  rows,
  side,
  rise = 0.42,
  depth = 0.8,
  y = 0.3,
  gap = 0.56,
}) {
  const seats = [];
  for (let r = 0; r < rows; r++)
    for (let z = z0; z <= z1; z += gap)
      seats.push({
        x: side * (x + r * depth),
        y: y + r * rise,
        z: z + (r % 2) * gap * 0.5,
        yaw: side * (Math.PI / 2),
      });
  return seats;
}
export function endStand({
  z,
  x0,
  x1,
  rows,
  dir,
  rise = 0.42,
  depth = 0.8,
  y = 0.3,
  gap = 0.56,
}) {
  const seats = [];
  for (let r = 0; r < rows; r++)
    for (let x = x0; x <= x1; x += gap)
      seats.push({
        x: x + (r % 2) * gap * 0.5,
        y: y + r * rise,
        z: z + dir * r * depth,
        yaw: dir > 0 ? 0 : Math.PI,
      });
  return seats;
}
