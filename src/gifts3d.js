// 3D-подарки: процедурные модели с PBR-материалами. Сборка: npm run build:gifts
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const METALS = [0xffc35c, 0xf2a58f, 0xdfe4ea, 0x34343c, 0x5b8cff, 0xd9804a];
const STONES = [0x9b4dff, 0x2563ff, 0xe5103c, 0x0fae6c, 0xf4f8ff, 0xff5fa8, 0x23232b];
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

// ---- вторая коллекция ----
const paint = (c, rough = .22) => new THREE.MeshPhysicalMaterial({ color: c, roughness: rough, metalness: .05, clearcoat: 1, clearcoatRoughness: .08 });
const matte = (c, rough = .85) => new THREE.MeshStandardMaterial({ color: c, roughness: rough });
const glass = (op = .22) => new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: op, roughness: 0, clearcoat: 1, envMapIntensity: 3, depthWrite: false, side: THREE.DoubleSide });
const glow = c => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.4, roughness: .4 });
const ball = (r, m, x = 0, y = 0, z = 0) => mesh(new THREE.SphereGeometry(r, 48, 32), m, x, y, z);
const tube = (pts, r, m, seg = 96) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), seg, r, 20), m);
const ringX = (R, r, m, y) => mesh(new THREE.TorusGeometry(R, r, 20, 96), m, 0, y).rotateX(Math.PI / 2);
const box = (w, h, d, m, x = 0, y = 0, z = 0, r = .05) => mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), m, x, y, z);
const group = (...kids) => new THREE.Group().add(...kids);
const turn = (o, x = 0, y = 0, z = 0) => { o.rotation.set(x, y, z); return o; };
const poly = pts => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => s[i ? 'lineTo' : 'moveTo'](x, y)); s.closePath(); return s; };

Object.assign(MODELS, {
  bauble(M, S) {
    const c = paint(S.color.getHex(), .1); c.metalness = .55;
    const g = group(ball(.95, c, 0, -.2), mesh(new THREE.CylinderGeometry(.24, .27, .26, 48), M, 0, .82), turn(mesh(new THREE.TorusGeometry(.17, .035, 16, 48), M, 0, 1.11)));
    for (const [y, r] of [[.12, .9], [-.52, .9]]) g.add(ringX(r, .035, M, y));
    for (let i = 0; i < 18; i++) { const a = i * Math.PI / 9; g.add(ball(.055, M, Math.cos(a) * .955, -.2 + Math.sin(a * 3) * .12, Math.sin(a) * .955)); }
    return g;
  },
  tree(M, S) {
    const fir = new THREE.MeshStandardMaterial({ color: 0x0f7a4c, roughness: .55, flatShading: true });
    const g = group(mesh(new THREE.CylinderGeometry(.16, .2, .4, 24), matte(0x4a2a16), 0, -1.05), mesh(new THREE.CylinderGeometry(.42, .34, .2, 48), M, 0, -1.25));
    for (let i = 0; i < 4; i++) {
      const r = .95 - i * .18, y = -.6 + i * .42;
      g.add(mesh(new THREE.ConeGeometry(r, .68, 22), fir, 0, y));
      for (let k = 0; k < 7 - i; k++) { const a = k * Math.PI * 2 / (7 - i) + i; g.add(ball(.08, k % 2 ? M : S, Math.cos(a) * r * .84, y - .24, Math.sin(a) * r * .84)); }
    }
    g.add(turn(mesh(extrude(starShape(.24, .11), .04), M, 0, 1.18)));
    return g;
  },
  snowman(M, S) {
    const snow = matte(0xeef3ff, .7), coal = matte(0x15151a, .5);
    const g = group(ball(.72, snow, 0, -.65), ball(.5, snow, 0, .3), ball(.36, snow, 0, .97));
    g.add(turn(mesh(new THREE.ConeGeometry(.08, .4, 24), paint(0xff7a1a), 0, .95, .5), Math.PI / 2));
    for (const x of [-.12, .12]) g.add(ball(.045, coal, x, 1.07, .33));
    for (const y of [.42, .22, .02]) g.add(ball(.055, S, 0, y, .49));
    g.add(ringX(.34, .09, paint(S.color.getHex()), .68), box(.17, .46, .08, paint(S.color.getHex()), .2, .45, .42));
    g.add(mesh(new THREE.CylinderGeometry(.34, .34, .05, 48), coal, 0, 1.25), mesh(new THREE.CylinderGeometry(.23, .23, .34, 48), coal, 0, 1.43), ringX(.235, .035, M, 1.31));
    g.position.y = -.08; return g;
  },
  candy() {
    const pts = [[0, -1.2, 0], [0, -.4, 0], [0, .45, 0], [.12, .92, 0], [.5, 1.1, 0], [.86, .9, 0], [.92, .5, 0]];
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 256); x.strokeStyle = '#d5112f'; x.lineWidth = 46;
    for (let i = -256; i < 512; i += 128) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 256, 256); x.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(7, 1); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshPhysicalMaterial({ map: t, roughness: .15, clearcoat: 1 });
    const g = group(mesh(new THREE.TubeGeometry(curve, 160, .19, 32), m), ball(.19, m, 0, -1.2), ball(.19, m, .92, .5));
    g.position.x = -.4; return g;
  },
  giftbox(M, S) {
    const c = paint(S.color.getHex());
    const g = group(box(1.45, 1.1, 1.45, c, 0, -.45), box(1.6, .3, 1.6, c, 0, .22), box(.26, 1.12, 1.48, M, 0, -.45, 0, .02), box(1.48, 1.12, .26, M, 0, -.45, 0, .02), box(.28, .32, 1.62, M, 0, .22, 0, .02), box(1.62, .32, .28, M, 0, .22, 0, .02));
    for (const d of [-1, 1]) g.add(turn(mesh(new THREE.TorusGeometry(.3, .09, 20, 64), M, d * .28, .6), 0, 0, d * -.5));
    g.add(ball(.15, M, 0, .45)); g.rotation.x = .1; return g;
  },
  clover(M) {
    const c = paint(0x10a860, .18);
    const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(-.85, .35, -.62, 1.15, 0, .82); s.bezierCurveTo(.62, 1.15, .85, .35, 0, 0);
    const leaf = new THREE.ExtrudeGeometry(s, { depth: .1, bevelEnabled: true, bevelThickness: .08, bevelSize: .05, bevelSegments: 6, curveSegments: 32 });
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) g.add(turn(mesh(leaf, c), 0, 0, i * Math.PI / 2 + Math.PI / 4));
    g.add(ball(.14, M, 0, 0, .18), tube([[0, -.1, -.05], [.12, -.75, -.05], [.42, -1.3, -.05]], .06, c));
    g.position.y = .15; return g;
  },
  bell(M, S) {
    const g = group(mesh(lathe([[1.02, -.75], [1, -.68], [.82, -.5], [.66, -.05], [.56, .45], [.4, .72], [.18, .84], [0, .86]]), Object.assign(M.clone(), { side: THREE.DoubleSide })));
    g.add(ringX(1.01, .07, M, -.73), ringX(.69, .03, M, -.12), ball(.2, M, 0, -.86), turn(mesh(new THREE.TorusGeometry(.19, .07, 20, 48), M, 0, 1.02)));
    g.add(turn(mesh(gemGeo(.16), S, 0, .2, .66), Math.PI / 2 - .18));
    return g;
  },
  key(M, S) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.TorusGeometry(.52, .12, 28, 96), M, 0, .72), mesh(new THREE.TorusGeometry(.36, .035, 16, 64), M, 0, .72));
    g.add(turn(mesh(gemGeo(.27), S, 0, .72, .03), Math.PI / 2));
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; g.add(ball(.13, M, Math.cos(a) * .64, .72 + Math.sin(a) * .64)); }
    g.add(mesh(new THREE.CylinderGeometry(.11, .11, 1.55, 32), M, 0, -.55), ringX(.15, .05, M, .08), ball(.14, M, 0, -1.34));
    g.add(box(.42, .16, .14, M, .25, -1.02), box(.3, .15, .14, M, .19, -.74));
    g.rotation.z = -.55; return g;
  },
  medal(M, S) {
    const r = paint(S.color.getHex(), .5);
    const g = group(turn(box(.34, 1.2, .09, r, -.3, .75), 0, 0, .45), turn(box(.34, 1.2, .09, r, .3, .75, -.04), 0, 0, -.45));
    g.add(turn(mesh(new THREE.CylinderGeometry(.78, .78, .16, 96), M, 0, -.45), Math.PI / 2), mesh(new THREE.TorusGeometry(.74, .07, 20, 96), M, 0, -.45, .08), mesh(new THREE.TorusGeometry(.14, .045, 16, 40), M, 0, .38));
    g.add(turn(mesh(extrude(starShape(.42, .19), .03), M, 0, -.45, .15)), turn(mesh(gemGeo(.13), S, 0, -.45, .3), Math.PI / 2));
    return g;
  },
  dice(M) {
    const g = new THREE.Group(), ivory = paint(0xf3efe6);
    const faces = [[[0, 0]], [[-.24, -.24], [.24, .24]], [[-.24, -.24], [0, 0], [.24, .24]], [[-.24, -.24], [.24, -.24], [-.24, .24], [.24, .24]], [[-.24, -.24], [.24, -.24], [0, 0], [-.24, .24], [.24, .24]], [[-.24, -.26], [.24, -.26], [-.24, 0], [.24, 0], [-.24, .26], [.24, .26]]];
    const die = () => {
      const d = group(box(1, 1, 1, ivory, 0, 0, 0, .17));
      const rots = [[0, 0, 0], [0, Math.PI / 2, 0], [-Math.PI / 2, 0, 0], [Math.PI / 2, 0, 0], [0, -Math.PI / 2, 0], [0, Math.PI, 0]];
      faces.forEach((pips, i) => { const f = new THREE.Group(); f.rotation.set(...rots[i]); for (const [x, y] of pips) { const p = ball(.085, M, x, y, .49); p.scale.z = .4; f.add(p); } d.add(f); });
      return d;
    };
    const a = turn(die(), .35, .55, .1); a.position.set(-.45, -.35, 0);
    const b = turn(die(), -.3, -.4, .35); b.position.set(.55, .48, -.2); b.scale.setScalar(.85);
    return g.add(a, b);
  },
  potion(M, S) {
    const liquid = paint(S.color.getHex(), .05); liquid.emissive = S.color.clone(); liquid.emissiveIntensity = .35;
    const g = group(ball(.72, liquid, 0, -.55));
    g.add(mesh(new THREE.CylinderGeometry(.24, .26, .72, 48, 1, true), glass(.35), 0, .34), ball(.84, glass(), 0, -.55), ringX(.29, .07, M, .72), ringX(.29, .045, M, .12));
    g.add(mesh(new THREE.CylinderGeometry(.22, .18, .28, 32), matte(0x9a6b3f), 0, .86), ball(.15, M, 0, 1.08));
    for (const [x, y, r] of [[-.2, .42, .07], [.08, .62, .045], [.02, .2, .09]]) g.add(ball(r, liquid, x * .5, y));
    return g;
  },
  hourglass(M, S) {
    const sand = paint(S.color.getHex(), .6);
    const g = group(mesh(lathe([[0, -.95], [.6, -.95], [.58, -.7], [.1, -.08], [.07, 0], [.1, .08], [.58, .7], [.6, .95], [0, .95]]), glass(.25)));
    g.add(mesh(new THREE.ConeGeometry(.52, .55, 48), sand, 0, -.67), turn(mesh(new THREE.ConeGeometry(.34, .36, 48), sand, 0, .28), Math.PI), mesh(new THREE.CylinderGeometry(.014, .014, .6, 8), sand, 0, -.2));
    for (const y of [1.05, -1.05]) g.add(mesh(new THREE.CylinderGeometry(.82, .82, .18, 64), M, 0, y), ringX(.82, .05, M, y));
    for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3 + .5; g.add(mesh(new THREE.CylinderGeometry(.055, .055, 2, 20), M, Math.cos(a) * .72, 0, Math.sin(a) * .72), ball(.1, M, Math.cos(a) * .72, 0, Math.sin(a) * .72)); }
    return g;
  },
  lantern(M, S) {
    const g = group(mesh(new THREE.CylinderGeometry(.55, .66, .26, 6), M, 0, -.98), mesh(new THREE.CylinderGeometry(.66, .55, .16, 6), M, 0, .48), mesh(new THREE.ConeGeometry(.74, .5, 6), M, 0, .8), turn(mesh(new THREE.TorusGeometry(.24, .05, 16, 48), M, 0, 1.24)));
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 2; g.add(mesh(new THREE.CylinderGeometry(.04, .04, 1.32, 12), M, Math.cos(a) * .55, -.22, Math.sin(a) * .55)); }
    const flame = mesh(lathe([[0, -.3], [.17, -.18], [.16, .02], [0, .4]]), glow(0xffa326), 0, -.35);
    g.add(flame, mesh(new THREE.CylinderGeometry(.14, .14, .3, 24), matte(0xf3e9d2), 0, -.72), mesh(new THREE.CylinderGeometry(.53, .53, 1.3, 6, 1, true), glass(.18), 0, -.22));
    const light = new THREE.PointLight(0xff9a2e, 6, 4); light.position.y = -.25; g.add(light);
    return g;
  },
  planet(M, S) {
    const cv = document.createElement('canvas'); cv.width = 8; cv.height = 256;
    const x = cv.getContext('2d'); const base = S.color.clone();
    for (let y = 0; y < 256; y += 4) { const k = .55 + .45 * Math.sin(y * .09) * Math.cos(y * .031) + .25; const c = base.clone().multiplyScalar(k); x.fillStyle = '#' + c.getHexString(); x.fillRect(0, y, 8, 4); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const g = group(ball(.72, new THREE.MeshPhysicalMaterial({ map: t, roughness: .5, clearcoat: .6 })));
    for (const [R, r] of [[1.02, .055], [1.18, .09], [1.36, .025]]) { const o = ringX(R, r, M, 0); o.scale.z = .25; g.add(o); }
    g.add(ball(.14, M, -.95, .75, .2));
    return turn(g, .42, 0, .3);
  },
  moon(M, S) {
    const s = new THREE.Shape(); s.absarc(0, 0, 1.15, Math.PI * .32, Math.PI * 1.68, false); s.quadraticCurveTo(-.55, 0, 1.15 * Math.cos(Math.PI * .32), 1.15 * Math.sin(Math.PI * .32));
    const g = group(mesh(extrude(s, .2), M));
    const star = mesh(extrude(starShape(.3, .14), .05), M, .55, .1, 0); g.add(star, turn(mesh(gemGeo(.1), S, .55, .1, .2), Math.PI / 2));
    g.add(tube([[.45, .93, 0], [.55, .65, 0], [.55, .4, 0]], .016, M, 24));
    return turn(g, 0, 0, -.2);
  },
  bolt(M, S) {
    const s = poly([[.2, 1.3], [-.66, -.08], [-.1, -.08], [-.34, -1.3], [.68, .22], [.1, .22], [.52, 1.3]]);
    const m = paint(0xffc61a, .12); m.metalness = .75;
    return group(mesh(extrude(s, .24), m), turn(mesh(gemGeo(.16), S, .02, .06, .3), Math.PI / 2));
  },
  shield(M, S) {
    const s = new THREE.Shape(); s.moveTo(0, -1.25); s.bezierCurveTo(-.85, -.75, -1.02, -.1, -.98, .92); s.quadraticCurveTo(-.45, .86, 0, 1.18); s.quadraticCurveTo(.45, .86, .98, .92); s.bezierCurveTo(1.02, -.1, .85, -.75, 0, -1.25);
    const g = group(mesh(extrude(s, .12), M));
    const face = mesh(extrude(s, .1), paint(S.color.getHex()), 0, 0, .14); face.scale.set(.8, .8, 1); g.add(face);
    g.add(turn(mesh(extrude(starShape(.5, .22), .05), M, 0, .05, .36)), turn(mesh(gemGeo(.17), S, 0, .05, .56), Math.PI / 2));
    return g;
  },
  sword(M, S) {
    const steel = metal(0xe8edf5, .1);
    const blade = poly([[-.19, -.45], [-.16, 1.15], [0, 1.6], [.16, 1.15], [.19, -.45]]);
    const g = group(mesh(new THREE.ExtrudeGeometry(blade, { depth: .04, bevelEnabled: true, bevelThickness: .05, bevelSize: .03, bevelSegments: 2 }), steel, 0, 0, -.02));
    g.add(box(.035, 1.4, .17, M, 0, .35, 0, .015), box(1.05, .17, .24, M, 0, -.52), ball(.12, M, -.56, -.52), ball(.12, M, .56, -.52), mesh(new THREE.CylinderGeometry(.1, .1, .55, 24), matte(0x2a1a14, .6), 0, -.87));
    for (let i = 0; i < 4; i++) g.add(ringX(.11, .022, M, -.67 - i * .13));
    g.add(ball(.18, M, 0, -1.22), turn(mesh(gemGeo(.14), S, 0, -.52, .15), Math.PI / 2), turn(mesh(gemGeo(.09), S, 0, -1.22, .2), Math.PI / 2));
    g.scale.setScalar(.92); g.position.y = -.1; return turn(g, 0, 0, -.6);
  },
  rocket(M, S) {
    const white = paint(0xf2f4f8), red = paint(S.color.getHex());
    const g = group(mesh(lathe([[.24, -.82], [.44, -.6], [.52, -.05], [.46, .5], [.3, .9]]), white), mesh(lathe([[.3, .9], [.17, 1.15], [0, 1.34]]), red));
    g.add(ringX(.31, .035, M, .9), ringX(.47, .04, M, -.5), mesh(new THREE.TorusGeometry(.2, .05, 16, 48), M, 0, .22, .5), mesh(new THREE.SphereGeometry(.19, 32, 16), jewel(0x57c8ff), 0, .22, .4));
    const fin = new THREE.ExtrudeGeometry(poly([[0, 0], [.46, -.45], [.46, -.82], [0, -.42]]), { depth: .06, bevelEnabled: true, bevelThickness: .025, bevelSize: .025 });
    for (let i = 0; i < 3; i++) { const p = group(mesh(fin, red, .42, -.28, -.03)); p.rotation.y = i * Math.PI * 2 / 3 + Math.PI / 6; g.add(p); }
    g.add(mesh(new THREE.CylinderGeometry(.24, .18, .16, 32), M, 0, -.9), mesh(lathe([[0, -1.5], [.17, -1.12], [.13, -.98], [0, -.95]]), glow(0xff8a1f)));
    return turn(g, 0, 0, -.45);
  },
  crystals(M, S) {
    const g = group(mesh(new THREE.DodecahedronGeometry(.75), matte(0x2b2833, .9), 0, -.95));
    g.children[0].scale.set(1.3, .5, 1);
    for (const [x, h, r, tilt, z] of [[0, 1.7, .3, 0, 0], [-.45, 1.1, .2, .42, .1], [.48, 1.2, .22, -.38, -.05], [-.2, .75, .15, .15, .45], [.3, .65, .13, -.3, .45], [-.7, .6, .12, .85, 0]]) {
      const c = mesh(lathe([[0, 0], [r, .06], [r, h * .72], [0, h]], 6).toNonIndexed(), S); c.geometry.computeVertexNormals();
      c.position.set(x, -.8, z); c.rotation.z = tilt; g.add(c);
    }
    g.add(ringX(.8, .05, M, -.92));
    return g;
  },
  egg(M, S) {
    const pts = []; for (let i = 0; i <= 40; i++) { const t = -Math.PI / 2 + i * Math.PI / 40; pts.push([Math.cos(t) * .76 * (1 - .16 * Math.sin(t)), Math.sin(t) * 1.05]); }
    const shell = paint(S.color.getHex(), .2); shell.metalness = .6;
    const g = group(mesh(lathe(pts), shell));
    const scale = new THREE.SphereGeometry(.13, 20, 12);
    for (let row = 0; row < 9; row++) {
      const t = -1.15 + row * .29, r = Math.cos(t) * .76 * (1 - .16 * Math.sin(t)), n = Math.max(5, Math.round(r * 24));
      for (let k = 0; k < n; k++) { const a = (k + row * .5) * Math.PI * 2 / n; const o = mesh(scale, shell, Math.cos(a) * r, Math.sin(t) * 1.05, Math.sin(a) * r); o.lookAt(o.position.x * 2, o.position.y * 1.5, o.position.z * 2); o.scale.z = .35; g.add(o); }
    }
    g.add(ringX(.8, .07, M, -.45), ringX(.56, .09, M, -1.08), mesh(new THREE.CylinderGeometry(.55, .7, .24, 48), M, 0, -1.2));
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.add(ball(.075, M, Math.cos(a) * .82, -.45, Math.sin(a) * .82)); }
    return g;
  },
  lamp(M, S) {
    const g = group(mesh(lathe([[0, -.95], [.5, -.95], [.46, -.84], [.16, -.68], [.14, -.55], [.55, -.42], [.82, -.12], [.7, .14], [.34, .27], [.3, .34], [0, .36]]), M));
    g.add(tube([[.65, -.2, 0], [1.05, -.12, 0], [1.3, .18, 0], [1.5, .34, 0]], .11, M), mesh(lathe([[0, .34], [.3, .36], [.22, .52], [.08, .62], [0, .64]]), M), ball(.1, M, 0, .72));
    g.add(tube([[-.7, -.05, 0], [-1.15, .18, 0], [-1.22, -.25, 0], [-.66, -.34, 0]], .08, M));
    g.add(turn(mesh(gemGeo(.19), S, 0, -.14, .84), Math.PI / 2), ringX(.8, .03, M, -.12));
    const smoke = glow(S.color.getHex()); smoke.transparent = true; smoke.opacity = .5;
    g.add(tube([[1.5, .36, 0], [1.3, .7, 0], [1.55, .95, 0], [1.3, 1.25, 0]], .045, smoke));
    g.position.set(-.18, .05, 0); g.scale.setScalar(.92); return g;
  },
  scepter(M, S) {
    const g = group(mesh(new THREE.CylinderGeometry(.09, .07, 2, 32), M, 0, -.35));
    for (const y of [-1.2, -.95, .25, .55]) g.add(ringX(.11, .045, M, y));
    g.add(ball(.14, M, 0, -1.4), turn(mesh(gemGeo(.36), S, 0, 1.06), 0, 0, 0));
    for (let i = 0; i < 4; i++) { const p = group(tube([[.08, .6, 0], [.44, .82, 0], [.46, 1.2, 0], [.12, 1.45, 0]], .045, M, 48)); p.rotation.y = i * Math.PI / 2; g.add(p); }
    g.add(ball(.11, M, 0, 1.5), box(.05, .26, .05, M, 0, 1.68, 0, .02), box(.18, .05, .05, M, 0, 1.7, 0, .02));
    g.scale.setScalar(.88); g.position.y = -.1; return turn(g, 0, 0, -.38);
  },
});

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
const dispose = obj => obj.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose?.(); });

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
