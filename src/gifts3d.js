// 3D-подарки: процедурные модели с PBR-материалами. Сборка: npm run build:gifts
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const METALS = [0xffc35c, 0xf2a58f, 0xdfe4ea, 0x34343c];
const STONES = [0x9b4dff, 0x2563ff, 0xe5103c, 0x0fae6c, 0xf4f8ff];
const metal = (c, rough = .18) => new THREE.MeshPhysicalMaterial({ color: c, metalness: 1, roughness: rough, clearcoat: .5, clearcoatRoughness: .2 });
const jewel = c => new THREE.MeshPhysicalMaterial({ color: c, metalness: .55, roughness: .02, clearcoat: 1, iridescence: .7, iridescenceIOR: 1.8, envMapIntensity: 2.4, flatShading: true, emissive: c, emissiveIntensity: .08 });
const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
const lathe = (pts, seg = 72) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg);
const gemGeo = r => { const g = lathe([[0, -.85], [1, .02], [1, .1], [.62, .46], [0, .46]].map(([x, y]) => [x * r, y * r]), 12).toNonIndexed(); g.computeVertexNormals(); return g; };
const extrude = (shape, depth) => { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: .16, bevelSize: .11, bevelSegments: 8, curveSegments: 48 }); g.center(); return g; };
function starShape(R, r) { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r : R; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k, Math.sin(a) * k); } s.closePath(); return s; }

const MODELS = {
  coin(M, S) {
    const g = new THREE.Group();
    const body = mesh(new THREE.CylinderGeometry(1.15, 1.15, .2, 96), M); body.rotation.x = Math.PI / 2; g.add(body);
    for (const z of [.11, -.11]) {
      g.add(mesh(new THREE.TorusGeometry(1.08, .07, 24, 96), M, 0, 0, z));
      g.add(mesh(new THREE.TorusGeometry(.86, .022, 16, 96), M, 0, 0, z));
      // буква N из трёх брусков
      for (const [x, w, h, rot] of [[-.34, .17, .98, 0], [.34, .17, .98, 0], [0, .17, 1.13, .6]]) { const b = mesh(new RoundedBoxGeometry(w, h, .1, 3, .04), M, x, 0, z); b.rotation.z = rot; g.add(b); }
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; const j = mesh(gemGeo(.08), S, Math.cos(a) * .96, Math.sin(a) * .96, z * 1.25); j.rotation.x = z > 0 ? Math.PI / 2 : -Math.PI / 2; g.add(j); }
    }
    return g;
  },
  heart(M, S) {
    const s = new THREE.Shape(); s.moveTo(0, -1); s.bezierCurveTo(-1.7, .1, -1.15, 1.35, 0, .55); s.bezierCurveTo(1.15, 1.35, 1.7, .1, 0, -1);
    const mat = S.clone(); mat.flatShading = false; mat.iridescence = .15; mat.metalness = .75; mat.roughness = .08;
    return new THREE.Group().add(mesh(extrude(s, .34), mat));
  },
  ring(M, S) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.TorusGeometry(.82, .17, 48, 128), M, 0, -.3));
    g.add(mesh(lathe([[0, 0], [.22, 0], [.46, .26], [.4, .3], [0, .1]]), M, 0, .47));
    g.add(mesh(gemGeo(.44), S, 0, .98));
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; const p = mesh(new THREE.CapsuleGeometry(.045, .3, 4, 12), M, Math.cos(a) * .41, .87, Math.sin(a) * .41); p.rotation.set(Math.sin(a) * .28, 0, -Math.cos(a) * .28); g.add(p); }
    return g;
  },
  cup(M, S) {
    const g = new THREE.Group();
    g.add(mesh(lathe([[0, -.05], [.16, 0], [.55, .22], [.76, .65], [.82, 1.15], [.9, 1.22], [.82, 1.26], [.74, 1.18], [.68, .7], [.5, .32], [0, .14]]), M));
    g.add(mesh(lathe([[0, -.95], [.62, -.95], [.62, -.84], [.34, -.74], [.13, -.55], [.1, -.25], [.19, -.14], [.1, -.04], [0, -.04]]), M));
    g.add(mesh(new RoundedBoxGeometry(1.3, .34, 1.3, 4, .06), metal(0x17161d, .35), 0, -1.12));
    for (const d of [-1, 1]) { const h = mesh(new THREE.TorusGeometry(.34, .065, 24, 64, Math.PI * 1.15), M, d * .8, .72); h.rotation.z = d > 0 ? -Math.PI * .57 : Math.PI * .43; g.add(h); }
    const j = mesh(gemGeo(.2), S, 0, .72, .8); j.rotation.x = Math.PI / 2; g.add(j);
    g.position.y = -.05; return g;
  },
  globe(M, S) {
    const g = new THREE.Group();
    g.add(mesh(lathe([[0, -1.3], [.9, -1.3], [.94, -1.16], [.82, -1.08], [.76, -.78], [.66, -.68], [0, -.68]]), metal(0x3a1f12, .35)));
    g.add(mesh(new THREE.TorusGeometry(.69, .06, 20, 96), M, 0, -.68).rotateX(Math.PI / 2));
    g.add(mesh(new THREE.TorusGeometry(.92, .035, 16, 96), M, 0, -1.19).rotateX(Math.PI / 2));
    const snow = new THREE.MeshStandardMaterial({ color: 0xf7faff, roughness: .85 });
    g.add(mesh(new THREE.SphereGeometry(.72, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), snow, 0, -.65).translateY(0));
    g.children.at(-1).scale.y = .35;
    const fir = new THREE.MeshStandardMaterial({ color: 0x0f6b45, roughness: .6, flatShading: true });
    for (const [x, z, s] of [[0, 0, 1], [-.42, .18, .6], [.4, -.2, .7]]) {
      for (let i = 0; i < 3; i++) g.add(mesh(new THREE.ConeGeometry((.36 - i * .08) * s, .4 * s, 14), fir, x, -.3 + i * .22 * s - (1 - s) * .15, z));
      g.add(mesh(gemGeo(.075 * s), S, x, -.3 + .72 * s - (1 - s) * .15, z));
    }
    const pts = []; for (let i = 0; i < 240; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(Math.cbrt(Math.random()) * .98); pts.push(v.x, v.y * .9 + .12, v.z); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const flakes = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: .035 })); flakes.userData.snow = true; g.add(flakes);
    g.add(mesh(new THREE.SphereGeometry(1.12, 64, 48), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .14, roughness: 0, metalness: 0, clearcoat: 1, envMapIntensity: 3, depthWrite: false }), 0, .12));
    return g;
  },
  star(M, S) {
    const g = new THREE.Group();
    g.add(mesh(extrude(starShape(1.25, .56), .2), M));
    for (const z of [.3, -.3]) { const j = mesh(gemGeo(.34), S, 0, 0, z); j.rotation.x = z > 0 ? Math.PI / 2 : -Math.PI / 2; g.add(j); g.add(mesh(new THREE.TorusGeometry(.35, .05, 16, 48), M, 0, 0, z * .95)); }
    return g;
  },
  gem(M, S) { const g = new THREE.Group(); const d = mesh(gemGeo(1.3), S, 0, .2); d.rotation.x = .12; g.add(d); return g; },
  crown(M, S) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(1, .94, .42, 96, 1, true), Object.assign(M.clone(), { side: THREE.DoubleSide }), 0, -.45));
    for (const [r, y] of [[1.01, -.24], [.95, -.66]]) g.add(mesh(new THREE.TorusGeometry(r, .065, 20, 96), M, 0, y).rotateX(Math.PI / 2));
    const s = new THREE.Shape(); s.moveTo(-.27, 0); s.quadraticCurveTo(-.07, .3, 0, .85); s.quadraticCurveTo(.07, .3, .27, 0); s.closePath();
    const spike = new THREE.ExtrudeGeometry(s, { depth: .05, bevelEnabled: true, bevelThickness: .03, bevelSize: .03, bevelSegments: 4 });
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, p = new THREE.Group(); p.rotation.y = a;
      p.add(mesh(spike, M, 0, -.26, .95));
      p.add(mesh(new THREE.SphereGeometry(.095, 24, 16), M, 0, .66, .975));
      const j = mesh(gemGeo(i % 2 ? .1 : .16), S, 0, -.45, 1.02); j.rotation.x = Math.PI / 2; p.add(j);
      g.add(p);
    }
    g.add(mesh(new THREE.SphereGeometry(.93, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x4a0d52, roughness: .9, sheen: 1, sheenColor: 0xc060d0 }), 0, -.45));
    g.position.y = .08; return g;
  },
};

function makeRenderer(px, canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !canvas });
  r.setSize(px, px, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), .02).texture; pm.dispose();
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(3, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xb08cff, 2.2); rim.position.set(-4, 1, -3); scene.add(rim);
  const cam = new THREE.PerspectiveCamera(30, 1, .1, 50); cam.position.set(0, .7, 6); cam.lookAt(0, 0, 0);
  return { r, scene, cam };
}
const build = (type, attrs) => (MODELS[type] || MODELS.coin)(metal(METALS[attrs?.metal || 0]), jewel(STONES[attrs?.stone || 0]));
const dispose = obj => obj.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });

let shared;
const cache = new Map();
export function thumbnail(type, attrs) {
  const key = `${type}:${attrs?.metal || 0}:${attrs?.stone || 0}`;
  if (!cache.has(key)) {
    shared ||= makeRenderer(384);
    const obj = build(type, attrs); obj.rotation.y = -.42; shared.scene.add(obj);
    shared.r.render(shared.scene, shared.cam);
    cache.set(key, shared.r.domElement.toDataURL('image/png'));
    shared.scene.remove(obj); dispose(obj);
  }
  return cache.get(key);
}

// живая модель, которую можно крутить; останавливается сама, когда canvas убран со страницы
export function mount(canvas, type, attrs) {
  const px = Math.min(720, Math.round(300 * devicePixelRatio));
  const { r, scene, cam } = makeRenderer(px, canvas);
  const obj = build(type, attrs); scene.add(obj);
  let spin = .008, angle = -.4, tilt = 0, drag = null, seen = false;
  canvas.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY }; spin = 0; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => { if (!drag) return; const dx = (e.clientX - drag.x) * .012; angle += dx; spin = dx * .3; tilt = Math.max(-.8, Math.min(.8, tilt + (e.clientY - drag.y) * .008)); drag = { x: e.clientX, y: e.clientY }; };
  canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
  const frame = () => {
    if (canvas.isConnected) seen = true; else if (seen) { dispose(obj); r.dispose(); r.forceContextLoss(); return; }
    if (!drag) { angle += spin; spin += (.008 - spin) * .03; tilt *= .96; }
    obj.rotation.set(tilt, angle, 0);
    obj.traverse(o => { if (o.userData.snow) o.rotation.y -= .012; });
    r.render(scene, cam); requestAnimationFrame(frame);
  };
  frame();
}
