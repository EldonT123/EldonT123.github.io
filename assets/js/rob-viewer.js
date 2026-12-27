// Interactive 3D ROB for projects/rob.html (Hardware chapter), loaded on
// demand by rob-model.js. Click a part (or a pill) to fly the camera to it;
// drag to turn the robot. The model comes from rob-model-data.js (built by
// tools/rob-model/build.py). No innerHTML / eval: the DOM is only read, plus
// classList and .checked.
import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { toCreasedNormals } from './vendor/BufferGeometryUtils.js';
import modelData from './rob-model-data.js';

export function start(root, view) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const css = getComputedStyle(document.documentElement);
  const token = (name) => new THREE.Color(css.getPropertyValue(name).trim() || '#888');

  // ---- Decode the packed model ----
  const bin = atob(modelData);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const dv = new DataView(bytes.buffer);
  const headLen = dv.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headLen)));
  const base = 4 + headLen;

  const materialFor = {
    light: () => new THREE.MeshStandardMaterial({ color: token('--model-light'), roughness: 0.55, metalness: 0}),
    dark: () => new THREE.MeshStandardMaterial({ color: token('--model-dark'), roughness: 0.6, metalness: 0.05}),
    glass: () => new THREE.MeshStandardMaterial({ color: token('--model-glass'), roughness: 0.15, metalness: 0.4}),
  };

  const robot = new THREE.Group();
  const meshes = [];
  for (const m of header.meshes) {
    const q = new Uint16Array(bytes.buffer, base + m.pos, m.n * 3);
    const pos = new Float32Array(m.n * 3);
    for (let i = 0; i < m.n; i++) {
      for (let k = 0; k < 3; k++) {
        pos[i * 3 + k] = m.lo[k] + (q[i * 3 + k] / 65535) * (m.hi[k] - m.lo[k]);
      }
    }
    const idx = m.wide ? new Uint32Array(bytes.buffer, base + m.idx, m.m) : new Uint16Array(bytes.buffer, base + m.idx, m.m);
    const raw = new THREE.BufferGeometry();
    raw.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    raw.setIndex(new THREE.BufferAttribute(idx, 1));
    // Smooth across gentle curves, keep edges sharper than 35 degrees crisp
    const geo = toCreasedNormals(raw, THREE.MathUtils.degToRad(35));
    raw.dispose();
    geo.computeBoundingSphere();
    const mat = materialFor[m.mat]();
    mat.userData.base = mat.color.clone();
    // A mesh with `inst` (the omni wheel) is drawn once per matrix
    for (const matrix of m.inst || [null]) {
      const mesh = new THREE.Mesh(geo, mat);
      if (matrix) {
        mesh.matrixAutoUpdate = false;
        mesh.matrix.fromArray(matrix);
      }
      mesh.userData.part = m.part;
      robot.add(mesh);
      meshes.push(mesh);
    }
  }

  // ---- Scene ----
  const scene = new THREE.Scene();
  scene.add(robot);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(1.2, 2.0, 1.6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.9);
  rim.position.set(-1.5, 1.0, -1.2);
  scene.add(rim);

  // Soft contact shadow under the base
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.001;
  scene.add(shadow);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'bot__canvas';
  view.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 0.12;
  controls.maxDistance = 4;
  controls.maxPolarAngle = Math.PI * 0.66;
  controls.rotateSpeed = 0.7;

  // ---- Views: where the camera looks from for each part ----
  const box = (part) => {
    const b = new THREE.Box3();
    for (const m of meshes) if (part.includes(m.userData.part)) b.expandByObject(m);
    return b;
  };
  const centerOf = (parts) => box(parts).getCenter(new THREE.Vector3());
  const sizeOf = (parts) => box(parts).getSize(new THREE.Vector3()).length();

  const VIEWS = {
    all: { parts: ['base', 'arm_l', 'arm_r', 'eyes', 'brain'], dir: [0.75, 0.32, 1], fit: 1.0 },
    arms: { parts: ['arm_r'], dir: [-0.9, 0.35, 1], fit: 1.25, lit: ['arm_r'] },
    base: { parts: ['base'], dir: [0.8, 0.45, 1], fit: 0.95, lit: ['base'] },
    eyes: { parts: ['eyes'], dir: [0.55, -0.3, 1], fit: 0.75, lit: ['eyes'] },
    brain: { parts: ['brain'], dir: [0.5, 0.8, -1], fit: 0.6, lit: ['brain'] },
  };
  const available = new Set(meshes.map((m) => m.userData.part));

  function goal(name) {
    const v = VIEWS[name];
    const parts = v.parts.filter((p) => available.has(p));
    if (!parts.length) return null;
    const target = centerOf(parts);
    const radius = Math.max(sizeOf(parts) / 2, 0.06);
    const fov = THREE.MathUtils.degToRad(camera.fov);
    const aspectFit = camera.aspect < 1 ? 1 / camera.aspect : 1;
    const dist = (radius / Math.sin(fov / 2)) * aspectFit / v.fit * 1.05;
    const dir = new THREE.Vector3(...v.dir).normalize();
    return { target, position: target.clone().addScaledVector(dir, dist) };
  }

  // ---- Highlighting ----
  let accent = token('--accent');
  let current = 'all';
  let hoverPart = null;
  function paint() {
    const lit = VIEWS[current].lit;
    for (const m of meshes) {
      const mat = m.material;
      const isLit = lit && lit.includes(m.userData.part);
      const faded = lit && !isLit;
      mat.color.copy(mat.userData.base);
      if (isLit) mat.color.lerp(accent, 0.55);
      else if (!lit && hoverPart && hoverPart === m.userData.part) mat.color.lerp(accent, 0.3);
      mat.transparent = faded;
      mat.opacity = faded ? 0.16 : 1;
      mat.depthWrite = !faded;
      mat.needsUpdate = true;
    }
    needsRender = true;
  }

  // ---- Camera flights ----
  let flight = null;
  function fly(name, instant) {
    const g = goal(name);
    if (!g) return;
    if (instant || reduceMotion.matches) {
      camera.position.copy(g.position);
      controls.target.copy(g.target);
      controls.update();
      flight = null;
      needsRender = true;
      return;
    }
    // Swing around the target (spherical path) so going to the back turns the robot
    const fromT = controls.target.clone();
    const fromOff = new THREE.Spherical().setFromVector3(camera.position.clone().sub(fromT));
    const toOff = new THREE.Spherical().setFromVector3(g.position.clone().sub(g.target));
    let dTheta = toOff.theta - fromOff.theta;
    if (dTheta > Math.PI) dTheta -= Math.PI * 2;
    if (dTheta < -Math.PI) dTheta += Math.PI * 2;
    flight = { t0: performance.now(), dur: 1100, fromT, toT: g.target, fromOff, toOff, dTheta };
  }
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function stepFlight(now) {
    const f = flight;
    const t = Math.min(1, (now - f.t0) / f.dur);
    const e = ease(t);
    controls.target.lerpVectors(f.fromT, f.toT, e);
    const s = new THREE.Spherical(
      f.fromOff.radius + (f.toOff.radius - f.fromOff.radius) * e,
      f.fromOff.phi + (f.toOff.phi - f.fromOff.phi) * e,
      f.fromOff.theta + f.dTheta * e,
    );
    camera.position.setFromSpherical(s).add(controls.target);
    camera.lookAt(controls.target);
    if (t >= 1) flight = null;
  }

  function select(name, fromModel) {
    if (!VIEWS[name]) return;
    current = name;
    const input = root.querySelector('#bot-' + name);
    if (input && !input.checked) input.checked = true;
    paint();
    fly(name);
  }

  // Pills (radios) drive the model; the CSS shows the matching note.
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('bot__input')) select(t.id.replace('bot-', ''));
  });

  // ---- Picking ----
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function partAt(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const visible = meshes.filter((m) => !m.material.transparent);
    const hit = ray.intersectObjects(visible, false)[0];
    return hit ? hit.object.userData.part : null;
  }
  const toView = { arm_l: 'arms', arm_r: 'arms', base: 'base', eyes: 'eyes', brain: 'brain' };
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const p = partAt(e);
    if (p) select(toView[p] === current ? 'all' : toView[p], true);
  });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    const p = partAt(e);
    renderer.domElement.classList.toggle('is-pointing', Boolean(p));
    const hp = p && current === 'all' ? p : null;
    const group = hp && (hp === 'arm_l' || hp === 'arm_r') ? hp : hp;
    if (group !== hoverPart) { hoverPart = group; paint(); }
  });
  renderer.domElement.addEventListener('pointerleave', () => {
    if (hoverPart) { hoverPart = null; paint(); }
  });

  // ---- Size, colours, loop ----
  let needsRender = true;
  function resize() {
    const w = view.clientWidth, h = view.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    needsRender = true;
  }
  new ResizeObserver(() => { resize(); if (!flight) fly(current, true); }).observe(view);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    const c = getComputedStyle(document.documentElement);
    accent = new THREE.Color(c.getPropertyValue('--accent').trim());
    paint();
  });
  controls.addEventListener('change', () => { needsRender = true; });

  let onScreen = true;
  new IntersectionObserver((entries) => { onScreen = entries[0].isIntersecting; }).observe(view);

  function loop(now) {
    requestAnimationFrame(loop);
    if (!onScreen) return;
    if (flight) { stepFlight(now); needsRender = true; } else controls.update();
    if (needsRender) { renderer.render(scene, camera); needsRender = false; }
  }

  resize();
  fly('all', true);
  paint();
  root.classList.add('is-live');
  requestAnimationFrame(loop);
}
