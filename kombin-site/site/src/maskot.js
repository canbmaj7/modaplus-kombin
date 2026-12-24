// 3B maskot: Blender'da modellenen robot stilisti (maskot/model.py) sahneye koyar ve hareket ettirir.
//   const m = createMascot(kutu, { mood: "selam" });
//   await m.ready;  m.setMood("al");  m.setOutfit("#7a2233");  m.dispose();
// WebGL yoksa createMascot hata fırlatır, model yüklenemezse ready reddedilir; çağıran maskotsuz devam etmeli.
import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// Kol: [omuz öne, omuz yana, dirsek öne, dirsek yana]; yana açı 0 iken kol aşağı bakar.
// El: [bilek dönüşü, parmak kıvrımı]; dönüş 0 iken avuç gövdeye, -1.57 iken karşıya bakar. Bilek hep ön kolla düz gider.
// Bacak: sol ve sağ için [kalça yana, kalça öne, diz yana, diz öne]; shift gövdeyi yana, drop aşağı alır.
// Beldeki el: kol açıları, avuç cekete yaslanacak ve bilek düz kalacak biçimde hesaplandı.
const HIP = [-0.94, 0.96, 0.17, -1.5], ON_HIP = [0.8, 0.12];
const REST = { head: [0, 0, 0], left: [0, 0.55, 0, 0], right: [0, 0.55, 0, 0], handL: [0.85, 0.22], handR: [0.85, 0.22], legs: [0, 0, 0, 0, 0, 0, 0, 0], shift: 0, drop: 0, brow: 0, face: "gulen", happy: false, look: [0, 0] };
const POSES = {
  bekle: { ...REST, head: [0.02, 0.02, -0.115], left: HIP, handL: ON_HIP, right: [-0.05, 0.62, -0.1, -0.05], legs: [0.62, -0.42, -0.44, 0.24, -0.74, 0.35, 0.62, -0.33], shift: -0.05, drop: 0.085, face: "acik" },
  selam: { ...REST, head: [0, 0, -0.09], right: [0, 1.45, 0, 0.85], handR: [-1.5, 0.05], face: "acik" },
  dusun: { ...REST, head: [-0.06, -0.16, 0.12], right: [-0.98, 0.04, -0.85, -0.72], handR: [-0.21, 0.55], brow: -0.14, look: [0.5, 0.9] },
  al: { ...REST, head: [-0.08, 0, 0], left: [0, 1.6, 0, 0.75], right: [0, 1.6, 0, 0.75], handL: [-1.5, 0.05], handR: [-1.5, 0.05], legs: [-0.3, -0.25, 0.1, 0.5, 0.3, -0.25, -0.1, 0.5], face: "acik", happy: true },
  yerine: { ...REST, head: [0, 0.32, -0.07], left: HIP, handL: ON_HIP, right: [-0.3, 1.35, 0, 0.15], handR: [-1.4, 0.1], face: "acik", look: [0.8, -0.1] },
  alma: { ...REST, head: [0.05, 0, 0], left: HIP, handL: ON_HIP, right: [-0.1, 0.8, -0.15, 1.75], handR: [-1.45, 0], brow: 0.3, face: "uzgun" },
};
export const MOODS = Object.keys(POSES);
const MODEL_ARM_ANGLE = THREE.MathUtils.degToRad(38);
// Dinlenme duruşunda sol ve sağ kolun yönü: elin dönme ekseni
const ARM_AXIS = { L: new THREE.Vector3(-Math.sin(MODEL_ARM_ANGLE), -Math.cos(MODEL_ARM_ANGLE), 0), R: new THREE.Vector3(Math.sin(MODEL_ARM_ANGLE), -Math.cos(MODEL_ARM_ANGLE), 0) };
const BASE = `${import.meta.env?.BASE_URL ?? "/"}maskot/`;

const CLOTH = "#f4eadf";
const HEAD_SCALE = 0.96;

// Mat yüzeyler için geniş ve yumuşak ışık kutuları; keskin yansıma vermez.
function studio() {
  const scene = new THREE.Scene();
  const panel = (w, h, power, tint, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff8f0").multiplyScalar(0.62), side: THREE.BackSide }));
  scene.add(dome);
  panel(16, 12, 2.6, "#fffaf2", [-3, 11, 6]);
  panel(9, 12, 1.5, "#fff3e6", [-12, 3, 5]);
  panel(9, 12, 1.1, "#f6f0ff", [12, 4, 3]);
  panel(4, 3, 9, "#ffffff", [3.2, 6.2, 7.5]);
  panel(3, 4, 5, "#ffffff", [-6.5, 4, 6]); // alın, diz ve elde geniş, yumuşak parlama
  return scene;
}

export function createMascot(container, { model = "lila", mood = "bekle" } = {}) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.domElement.setAttribute("aria-hidden", "true");
  renderer.domElement.style.cssText = "display:block;width:100%;height:100%";
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = studio();
  const envMap = pmrem.fromScene(room, 0.045);
  room.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  pmrem.dispose();
  scene.environment = envMap.texture;
  scene.environmentIntensity = 0.8;
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 40);

  const key = new THREE.DirectionalLight("#fff1e2", 2.0);
  key.position.set(-3.6, 4.4, 3.4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 8;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.025;
  Object.assign(key.shadow.camera, { left: -1.7, right: 1.7, top: 2.4, bottom: -1.7, near: 1, far: 12 });
  const fill = new THREE.DirectionalLight("#fdf4ff", 0.25);
  fill.position.set(3.5, 1.4, 4);
  const rim = new THREE.DirectionalLight("#fff6ff", 0.7);
  rim.position.set(2.4, 3.2, -4);
  scene.add(key, fill, rim);

  // Yerdeki yumuşak temas gölgesi
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const fade = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  fade.addColorStop(0, "rgba(58,44,60,.5)");
  fade.addColorStop(0.45, "rgba(58,44,60,.2)");
  fade.addColorStop(1, "rgba(58,44,60,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.15), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0.04, 0.001, 0.02);
  scene.add(ground);

  let current = POSES[mood] ? mood : "bekle", since = 0, time = 0, last = 0, frame = 0, nextBlink = 2, visible = true, disposed = false;
  let bone = null, home = null, parts = null, cloths = null;
  const state = structuredClone(POSES[current]);
  const gaze = new THREE.Vector2(), gazeTarget = new THREE.Vector2();
  const outfit = new THREE.Color(CLOTH);
  const mix = THREE.MathUtils.lerp;

  const unpack = new DRACOLoader().setDecoderPath(`${BASE}draco/`);
  const ready = new GLTFLoader().setDRACOLoader(unpack).loadAsync(`${BASE}${model}.glb`).finally(() => unpack.dispose()).then(({ scene: robot }) => {
    if (disposed) return;
    bone = {}, home = {}, parts = {}, cloths = [];
    robot.traverse((o) => {
      if (o.name === "boyun") o.scale.setScalar(HEAD_SCALE);
      if (o.isBone) { bone[o.name] = o; home[o.name] = o.position.clone(); }
      if (!o.isMesh) return;
      const kind = o.name.split("__")[0];
      (parts[kind] ??= []).push(o);
      o.frustumCulled = false;
      o.receiveShadow = kind === "sabit";
      o.castShadow = kind === "sabit" && !o.material.metalness;
      if (o.material.name === "ceket" || o.material.name === "dikis") { o.material.color.copy(outfit); cloths.push(o.material); }
    });
    scene.add(robot);
    refresh();
  });

  const show = (kind, on) => { for (const o of parts[kind] ?? []) o.visible = on; };

  function pose(dt) {
    const still = calm.matches, target = POSES[current], k = still ? 1 : 1 - Math.exp(-dt * 9);
    for (const key of ["head", "left", "right", "handL", "handR", "legs", "look"]) state[key] = state[key].map((a, i) => mix(a, target[key][i], k));
    state.brow = mix(state.brow, target.brow, k);
    state.drop = mix(state.drop, target.drop, k);
    state.shift = mix(state.shift, target.shift, k);
    if (!still) gaze.lerp(gazeTarget, k * 0.6);

    const wave = (speed, size) => (still ? 0 : Math.sin(time * speed) * size);
    const beat = (speed, size) => (still ? 0 : Math.sin(since * speed) * size);
    const breathe = wave(2.1, 1);
    let [hx, hy, hz] = state.head, jump = 0, squash = breathe * 0.006, sway = wave(1.05, 0.016), shake = 0, wag = 0;
    if (current === "selam") wag = beat(9, 0.32);
    if (current === "al" && !still) {
      jump = Math.abs(Math.sin(since * 5.2));
      squash += (jump - 0.4) * 0.06;
      shake = beat(10.4, 0.15);
      sway += beat(5.2, 0.05);
    }
    if (current === "alma") hy += beat(7.5, 0.4) * Math.max(0, 1 - since / 2.4);
    if (current === "dusun") hz += wave(1.5, 0.045);
    if (current === "yerine") wag = beat(5, 0.07);

    bone.kok.position.x = home.kok.x + state.shift;
    bone.kok.position.y = home.kok.y - state.drop + jump * 0.22;
    bone.kok.rotation.z = sway;
    ground.scale.setScalar(1 - jump * 0.28);
    ground.material.opacity = 1 - jump * 0.45;
    bone.govde.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);
    bone.boyun.rotation.set(hx - gaze.y * 0.12, hy + gaze.x * 0.28, hz - sway * 0.6);
    for (const [side, name, s] of [["left", "L", -1], ["right", "R", 1]]) {
      const [sx, sz, ex, ez] = state[side], swing = side === "right" ? wag : 0;
      bone[`omuz_${name}`].rotation.set(sx, 0, s * (sz - MODEL_ARM_ANGLE + breathe * 0.02 + shake));
      bone[`dirsek_${name}`].rotation.set(ex, 0, s * (ez + swing));
      const [twist, curl] = state[`hand${name}`];
      bone[`el_${name}`].quaternion.setFromAxisAngle(ARM_AXIS[name], s * twist);
      bone[`kivrim_${name}`].rotation.z = -s * curl;
      const [lz, lx, kz, kx] = state.legs.slice(s < 0 ? 0 : 4), lift = current === "al" ? jump : 1;
      bone[`bacak_${name}`].rotation.set(lx * lift, 0, lz * lift);
      bone[`diz_${name}`].rotation.set(kx * lift, 0, kz * lift);
      bone[`kas_${name}`].rotation.z = -s * state.brow;
      const eye = bone[`iris_${name}`];
      eye.position.x = home[`iris_${name}`].x + (gaze.x + state.look[0]) * 0.011;
      eye.position.y = home[`iris_${name}`].y + (gaze.y + state.look[1]) * 0.014;
      let lid = 1;
      if (!still && time > nextBlink) lid = Math.max(0.05, Math.abs(Math.cos(((time - nextBlink) / 0.17) * Math.PI)));
      bone[`goz_${name}`].scale.y = lid;
    }
    if (time > nextBlink + 0.17) nextBlink = time + 2 + Math.random() * 3.2;
    show("goz_acik", !target.happy);
    show("goz_mutlu", target.happy);
    show("kas", Math.abs(state.brow) > 0.06);
    for (const f of ["gulen", "uzgun", "acik"]) show(`agiz_${f}`, target.face === f);
    bone.agiz.scale.y = target.face === "acik" ? 1 + beat(8, 0.06) : 1;
    for (const m of cloths) m.color.lerp(outfit, still ? 1 : 1 - Math.exp(-dt * 6));
  }

  function draw(now) {
    const dt = THREE.MathUtils.clamp((now - last) / 1000 || 0.016, 0, 0.05);
    last = now;
    time += dt;
    since += dt;
    if (bone) pose(dt);
    renderer.render(scene, camera);
  }
  const loop = (now) => { frame = requestAnimationFrame(loop); draw(now); };
  function refresh() {
    cancelAnimationFrame(frame);
    if (disposed || !visible) return;
    if (calm.matches) draw(performance.now());
    else frame = requestAnimationFrame(loop);
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const distance = 9.1 * Math.max(1, 0.8 / camera.aspect); // dar kutuda açılan kollar da sığsın
    camera.position.set(0, 1.85, distance);
    camera.lookAt(0, 1.58, 0);
    camera.updateProjectionMatrix();
    draw(performance.now());
  }
  const onPointer = (e) => {
    const r = container.getBoundingClientRect();
    gazeTarget.set(
      THREE.MathUtils.clamp((e.clientX - r.left - r.width / 2) / (innerWidth / 2), -1, 1),
      THREE.MathUtils.clamp(-(e.clientY - r.top - r.height * 0.4) / (innerHeight / 2), -1, 1),
    );
  };
  const sizeWatch = new ResizeObserver(resize);
  const viewWatch = new IntersectionObserver(([e]) => { visible = e.isIntersecting; refresh(); });
  sizeWatch.observe(container);
  viewWatch.observe(container);
  addEventListener("pointermove", onPointer, { passive: true });
  calm.addEventListener("change", refresh);
  resize();

  return {
    ready,
    get mood() { return current; },
    setMood(name) {
      if (!POSES[name]) return;
      current = name;
      since = 0;
      if (calm.matches) refresh();
    },
    // Önerilen ürünün rengi cekete geçer; parametresiz çağrı kendi rengine döner.
    setOutfit(color) {
      outfit.set(color ?? CLOTH);
      if (calm.matches) refresh();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      sizeWatch.disconnect();
      viewWatch.disconnect();
      removeEventListener("pointermove", onPointer);
      calm.removeEventListener("change", refresh);
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const v of Object.values(o.material ?? {})) if (v?.isTexture) v.dispose();
        o.material?.dispose?.();
      });
      envMap.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
