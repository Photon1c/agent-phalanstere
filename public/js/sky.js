// Sky, sun and lamps for any hour of the day.
import * as THREE from 'three';
import { extGlow } from './building.js';
const C = h => new THREE.Color(h);
//        hour  zenith     horizon    sun colour  sun  hemi  sky-hemi   ground-hemi
const K = [[0,  0x0b1540, 0x26357c, 0x8fa4ff, .5, .55, 0x5a6fd0, 0x2a2f5c], [5, 0x13205a, 0x4a4f9c, 0x9fb0ff, .5, .6, 0x6a78d0, 0x333766], [6.6, 0x3d5fc4, 0xffb08a, 0xffb27a, 1.9, 1.1, 0xb8c0f0, 0x9a7a70],
  [9, 0x2f66d8, 0xbfe0ff, 0xfff0d2, 3.0, 1.5, 0xdcebff, 0xb9a786], [16, 0x2f66d8, 0xbfe0ff, 0xfff0d2, 3.0, 1.5, 0xdcebff, 0xb9a786], [18.6, 0x3a4fb8, 0xff9d6e, 0xff9a5c, 2.3, 1.1, 0xc0b4ea, 0xa0705c], [20, 0x182663, 0x6a529c, 0x9fb0ff, .5, .65, 0x6f7bd6, 0x3a3566], [24, 0x0b1540, 0x26357c, 0x8fa4ff, .5, .55, 0x5a6fd0, 0x2a2f5c]];
export class Sky {
  constructor(scene) {
    this.u = { top: { value: C(0) }, bot: { value: C(0) }, sunD: { value: new THREE.Vector3() }, sunC: { value: C(0) }, night: { value: 0 } };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform vec3 top, bot, sunD, sunC; uniform float night; varying vec3 vD;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
        void main(){ vec3 d = normalize(vD); float y = clamp(d.y * 1.7 + .04, 0., 1.); vec3 c = mix(bot, top, pow(y, .62)); float s = max(dot(d, sunD), 0.); c += sunC * (pow(s, 900.) * 1.6 + pow(s, 14.) * .16 * (1. - night));
          vec3 g = floor(d * 190.); float st = step(.9975, h(g)) * smoothstep(.02, .3, d.y); c += st * night * (.35 + .65 * h(g + 3.)); gl_FragColor = vec4(c, 1.);
#include <colorspace_fragment>
        }` })); this.dome.renderOrder = -10; scene.add(this.dome);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1); this.sun = new THREE.DirectionalLight(0xffffff, 2); this.sun.castShadow = true; this.sun.shadow.mapSize.set(4096, 4096); this.sun.shadow.bias = -.0004; this.sun.shadow.normalBias = .05; scene.add(this.hemi, this.sun, this.sun.target); scene.fog = new THREE.Fog(0xffffff, 130, 360); this.scene = scene; this.night = 0; this.fit(30, 10, 14);
    const g = new THREE.SphereGeometry(1, 10, 8), n = 70, im = this.clouds = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .9, fog: false }), n), m = new THREE.Matrix4(); let i = 0;
    for (let c = 0; c < 10; c++) { const a = c * .63 + (c % 3) * .2, R = 230, y = 62 + (c * 37 % 50); for (let j = 0; j < 7; j++, i++) { const s = 9 - Math.abs(j - 3) * 1.7; m.makeScale(s * 1.35, s * .62, s).setPosition(Math.cos(a + (j - 3) * .036) * R, y + (j % 2) * 1.5, Math.sin(a + (j - 3) * .036) * R); im.setMatrixAt(i, m); } } scene.add(im);
  }
  fit(halfW, halfH, z) { this.half = [halfW, halfH, z]; const c = this.sun.shadow.camera, r = Math.hypot(halfW, z) + 6; c.left = -r; c.right = r; c.top = r * .8; c.bottom = -r * .8; c.near = 1; c.far = 260; c.updateProjectionMatrix(); }
  set(h) {
    let i = 0; while (i < K.length - 2 && h > K[i + 1][0]) i++; const a = K[i], b = K[i + 1], t = Math.max(0, Math.min(1, (h - a[0]) / (b[0] - a[0]))), mix = n => C(a[n]).lerp(C(b[n]), t), val = n => a[n] + (b[n] - a[n]) * t;
    this.u.top.value.copy(mix(1)); this.u.bot.value.copy(mix(2)); const day = h > 5.6 && h < 19.4, p = day ? (h - 5.6) / 13.8 : .38, el = day ? Math.max(.16, Math.sin(p * Math.PI) * .82) : .8, az = day ? (.5 - p) * 2.1 : -.5;
    const d = new THREE.Vector3(-Math.sin(az), el, Math.cos(az) * .95).normalize(); this.u.sunD.value.copy(d); this.sun.position.copy(d).multiplyScalar(130).add(new THREE.Vector3(0, 0, this.half[2] * .4)); this.sun.target.position.set(0, this.half[1] * .4, this.half[2] * .4);
    this.sun.color.copy(mix(3)); this.u.sunC.value.copy(mix(3)); this.sun.intensity = val(4); this.hemi.intensity = val(5); this.hemi.color.copy(mix(6)); this.hemi.groundColor.copy(mix(7)); this.scene.fog.color.copy(mix(2));
    this.night = h < 5 || h > 20 ? 1 : h < 7.2 ? 1 - (h - 5) / 2.2 : h > 18 ? (h - 18) / 2 : 0; this.u.night.value = this.night; extGlow.color.copy(C(0x5f7fa8).lerp(C(0xffd994), Math.min(1, this.night * 1.4))); this.clouds.material.color.copy(C(0xffffff).lerp(mix(2), .25 + this.night * .6)); this.clouds.material.opacity = .92 - this.night * .55;
  }
}
