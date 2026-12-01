import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { parseCoords, toLocal, rectLocal, edges as edgeList, project, parseStreetViewUrl } from './geo.js';
import { buildStore, edgeLabels, parseFloors } from './builder.js';
import * as gh from './github.js';
import defaultTemplates from '../data/templates.json';

const ELEMENTS = [
  ['wall', '外壁・上部帯'], ['signBand', 'ロゴ看板'], ['subPanel', 'デジタル✚ドック'], ['roofSign', '屋上看板'],
  ['glass', 'ガラス面'], ['entrance', '入口'], ['canopy', '庇・風除室'], ['sideSign', '側面看板'],
  ['bladeSign', '袖看板'], ['poleSign', 'ポール看板'], ['windowBanner', '窓ポスター'], ['nobori', 'のぼり'],
  ['parking', '駐車場'],
];
const LS_KEY = 'dospara-store-designer:v1';
const TEMPLATES_PATH = 'data/templates.json';
const PROJECT_DIR = 'projects';
const $ = id => document.getElementById(id);
const FONT = '"Noto Sans JP","Yu Gothic","Meiryo",sans-serif';

// ---------- 状態 ----------
const SAMPLE = `35.68500, 139.70000
35.68500, 139.70028
35.68478, 139.70031
35.68476, 139.70002`;

const newSite = () => ({
  name: '候補物件（サンプル）', signName: '', mode: 'coords', coordsText: SAMPLE, rectW: 24, rectD: 20,
  floors: 1, floorHeight: 6, storeFloors: '1', frontEdge: -1, parking: 'auto', memo: '',
});
let templates = structuredClone(defaultTemplates.templates);
let templatesSource = '初期データ';
let state = {
  site: newSite(),
  mix: Object.fromEntries(ELEMENTS.map(([k]) => [k, 'photo-koriyama'])),
  showLabels: true,
  night: false,
  // 写真合成（ストリートビュー）
  photo: { enabled: false, url: '', lat: null, lng: null, heading: 0, pitch: 0, fov: 90, camH: 2.5, fwd: 0, side: 0,
    crop: { top: 0, bottom: 0, left: 0, right: 0 }, exterior: false, shadow: 0.35, sunAz: 200, exposure: 1.0,
    mode: 'arrange', paint: 0.85, bright: 1.45, contrast: 0.85, roofExtra: 0 },
};
// 共有中の物件（GitHub 上のファイル）
let shared = { id: null, sha: null, thumbSha: null, dirty: false };
let templatesSha = null;
let ghCfg = gh.loadConfig();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (s) {
      const sameVer = s.tv === defaultTemplates.version;
      if (sameVer && s.templates?.length) templates = s.templates;
      if (s.state) state = { ...state, ...s.state, site: { ...state.site, ...s.state.site }, mix: sameVer ? { ...state.mix, ...s.state.mix } : state.mix };
      if (s.shared) shared = { ...shared, ...s.shared };
      state.photo = { mode: 'arrange', paint: 0.85, bright: 1.45, contrast: 0.85, roofExtra: 0, ...state.photo };
    }
  } catch (e) { /* 保存領域が使えない環境 */ }
}
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ tv: defaultTemplates.version, templates, state, shared })); } catch (e) { /* 無視 */ }
}

// ---------- 3D ----------
const canvasWrap = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
canvasWrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// 環境光（ガラスや金属の映り込み）
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;

function skyTexture(top, mid, bottom) {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 512;
  const g = c.getContext('2d').createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, top); g.addColorStop(0.55, mid); g.addColorStop(1, bottom);
  const ctx = c.getContext('2d'); ctx.fillStyle = g; ctx.fillRect(0, 0, 16, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const SKY_DAY = skyTexture('#5f9de0', '#bcd6ee', '#e8eef2');
const SKY_NIGHT = skyTexture('#050a1a', '#14203c', '#2a3550');

const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;

const hemi = new THREE.HemisphereLight('#ffffff', '#9aa38f', 1.0);
const sun = new THREE.DirectionalLight('#fff6ea', 2.4);
sun.position.set(-40, 70, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
const nightFill = new THREE.DirectionalLight('#9fb4ff', 0.0);
scene.add(hemi, sun, sun.target, nightFill, nightFill.target);
const groundMat = new THREE.MeshStandardMaterial({ color: '#cdd3c4', roughness: 1 });
const shadowMat = new THREE.ShadowMaterial({ opacity: 0.35 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), groundMat);
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);

let current = { root: null, labels: null, info: null, pts: [], origin: null };

function resize() {
  layoutPhoto();
  controls.enabled = !photoOn();
  const w = canvasWrap.clientWidth, h = canvasWrap.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  if (photoOn()) updatePhotoCam();
}
window.addEventListener('resize', resize);

function applyLighting() {
  const n = state.night;
  const ph = photoOn();
  scene.background = ph ? null : n ? SKY_NIGHT : SKY_DAY;
  scene.fog = ph ? null : new THREE.Fog(n ? '#1a2236' : '#e2e9ee', 200, 600);
  // 写真合成中は地面を「影だけ映る」素材にする
  ground.material = ph ? shadowMat : groundMat;
  shadowMat.opacity = state.photo.shadow;
  renderer.toneMappingExposure = ph ? state.photo.exposure : 1.0;
  if (ph && current.info) {
    const az = (state.photo.sunAz * Math.PI) / 180;
    sun.position.set(Math.sin(az) * 80, 70, -Math.cos(az) * 80);
  } else sun.position.set(-40, 70, 30);
  hemi.intensity = n ? 0.12 : 1.0;
  sun.intensity = n ? 0.0 : 2.4;
  sun.castShadow = !n;
  scene.environmentIntensity = n ? 0.08 : 0.35;
  groundMat.color.set(n ? '#3a3f46' : '#cdd3c4');
  if (current.root) {
    // 正面から弱い夜の補助光
    if (current.info) {
      const p = current.info.frontMid.clone().add(current.info.nrm.clone().multiplyScalar(40)).setY(15);
      nightFill.position.copy(p); nightFill.target.position.copy(current.info.frontMid);
    }
    nightFill.intensity = n ? 0.5 : 0;
    current.root.traverse(o => {
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      ms.forEach(m => { if (m.userData && m.userData.glow != null) m.emissiveIntensity = m.userData.glow * (n ? 4.5 : 1); });
    });
  }
  $('nightBtn').classList.toggle('on', n);
}

function getPts() {
  const s = state.site;
  if (s.mode === 'rect') return { pts: rectLocal(+s.rectW || 10, +s.rectD || 10), err: '' };
  const ll = parseCoords(s.coordsText);
  if (ll.length < 3) return { pts: [], err: '座標を3点以上入れてください（例：35.685, 139.700 を1行ずつ）' };
  const { pts, origin } = toLocal(ll);
  return { pts, origin, err: '' };
}

function design() {
  const byId = Object.fromEntries(templates.map(t => [t.id, t]));
  const d = {};
  for (const [k] of ELEMENTS) d[k] = (byId[state.mix[k]] || templates[0])[k];
  if ((state.site.signName || '').trim()) d.signBand = { ...d.signBand, subText: state.site.signName.trim() };
  return d;
}

function rebuild(resetCam = false, markDirty = true) {
  const { pts, err, origin = null } = getPts();
  $('err').textContent = err;
  if (current.root) { scene.remove(current.root); dispose(current.root); }
  if (current.labels) { scene.remove(current.labels); dispose(current.labels); }
  current = { root: null, labels: null, info: null, pts, origin };
  if (markDirty && shared.id) { shared.dirty = true; renderShareStatus(); }
  if (!pts.length) { renderInfo(); rebuildMaskMesh(); if (photoOn()) updatePhotoCam(); return; }

  const es = edgeList(pts);
  if (state.site.frontEdge < 0 || state.site.frontEdge >= es.length) {
    state.site.frontEdge = es.reduce((b, e, i) => (e.len > es[b].len ? i : b), 0);
  }
  const { root, info } = buildStore(pts, state.site, design(), { photo: photoOn() && !state.photo.exterior, skin: isArrange() });
  current.root = root; current.info = info;
  scene.add(root);
  current.labels = edgeLabels(pts, state.site.frontEdge, info.H);
  current.labels.visible = state.showLabels && !photoOn();
  scene.add(current.labels);

  const R = Math.max(...pts.map(p => Math.hypot(p.x, p.n))) + 30;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -R * 1.5;
  sun.shadow.camera.right = sun.shadow.camera.top = R * 1.5;
  sun.shadow.camera.far = 400;
  sun.shadow.camera.updateProjectionMatrix();
  renderFrontOptions(es);
  renderInfo();
  applyLighting();
  rebuildMaskMesh();
  if (photoOn()) updatePhotoCam(); // 背景（塗り直し）も更新される
  else if (resetCam) setView('front');
  save();
}

function dispose(obj) {
  obj.traverse(o => {
    o.geometry?.dispose?.();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    ms.forEach(m => { if (m.map && !m.map.userData.cached) m.map.dispose(); m.dispose(); });
  });
}

/** 視点：front / right / back / left / bird / eye */
function setView(kind, cam = camera, ctl = controls) {
  const info = current.info;
  if (!info) return;
  const H = info.H;
  const R = Math.max(...current.pts.map(p => Math.hypot(p.x, p.n)));
  const target = new THREE.Vector3(info.frontMid.x * 0.35, H * 0.45, info.frontMid.z * 0.35);
  const n = info.nrm.clone(), u = info.u.clone();
  const dist = Math.max(30, R * 2.1 + H * 1.3);
  const rot = (v, deg) => v.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180);
  let pos;
  switch (kind) {
    case 'right': pos = rot(n, 55).multiplyScalar(dist).setY(H * 0.6 + 6); break;
    case 'left': pos = rot(n, -55).multiplyScalar(dist).setY(H * 0.6 + 6); break;
    case 'back': pos = n.clone().negate().add(u.clone().multiplyScalar(0.4)).normalize().multiplyScalar(dist).setY(H * 0.8 + 8); break;
    case 'bird': pos = rot(n, 25).multiplyScalar(dist * 0.8).setY(dist * 1.1); break;
    case 'eye': pos = info.frontMid.clone().add(n.clone().multiplyScalar(Math.max(25, R * 1.7))).setY(1.6);
      target.set(info.frontMid.x, Math.min(H, 6) * 0.55, info.frontMid.z); break;
    default: pos = rot(n, -28).multiplyScalar(dist).setY(H * 0.5 + 4);
  }
  cam.position.copy(pos);
  ctl.target.copy(target);
  ctl.update();
}

/** 別のレンダラーで指定視点の画像を作る（シート・サムネイル用） */
function renderView(kind, W, H) {
  const cam = new THREE.PerspectiveCamera(40, W / H, 0.5, 2000);
  const ctl = { target: new THREE.Vector3(), update() { cam.lookAt(this.target); } };
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = renderer.toneMapping; r.toneMappingExposure = renderer.toneMappingExposure;
  const vis = current.labels ? current.labels.visible : false;
  if (current.labels) current.labels.visible = false;
  setView(kind, cam, ctl); r.render(scene, cam);
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  out.getContext('2d').drawImage(r.domElement, 0, 0);
  r.dispose(); r.forceContextLoss();
  if (current.labels) current.labels.visible = vis;
  return out;
}

function animate() {
  requestAnimationFrame(animate);
  if (photoOn()) renderer.render(scene, photoCam);
  else { controls.update(); renderer.render(scene, camera); }
}

// ---------- UI 共通 ----------
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  kids.flat().forEach(c => c != null && e.append(c));
  return e;
}
function toast(msg, kind = '') {
  const t = el('div', { className: 'toast ' + kind, textContent: msg });
  $('toasts').append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'err' ? 6000 : 3000);
}
async function busy(label, fn) {
  $('busy').textContent = label; $('busy').hidden = false;
  try { return await fn(); } catch (e) { toast(e.message || String(e), 'err'); throw e; } finally { $('busy').hidden = true; }
}

function renderFrontOptions(es) {
  const sel = $('frontEdge');
  sel.innerHTML = '';
  es.forEach((e, i) => sel.append(el('option', { value: i, textContent: `辺${i + 1}（${e.len.toFixed(1)}m）` })));
  sel.value = state.site.frontEdge;
}

function renderFloorsOptions() {
  const sel = $('storeFloors');
  const n = Math.max(1, Math.round(+state.site.floors || 1));
  sel.innerHTML = '';
  for (let a = 1; a <= n; a++) for (let b = a; b <= n; b++) {
    sel.append(el('option', { value: a === b ? `${a}` : `${a}-${b}`, textContent: a === b ? `${a}F` : `${a}〜${b}F` }));
  }
  const [fa, fb] = parseFloors(state.site.storeFloors, n);
  state.site.storeFloors = fa === fb ? `${fa}` : `${fa}-${fb}`;
  sel.value = state.site.storeFloors;
}

function renderMix() {
  const box = $('mix');
  box.innerHTML = '';
  for (const [k, label] of ELEMENTS) {
    if (!templates.find(t => t.id === state.mix[k])) state.mix[k] = templates[0].id;
    const sel = el('select', { on: { change: e => { state.mix[k] = e.target.value; rebuild(); } } },
      templates.map(t => el('option', { value: t.id, textContent: t.name })));
    sel.value = state.mix[k];
    box.append(el('label', { className: 'row' }, el('span', { textContent: label }), sel));
  }
  const all = $('mixAll');
  all.innerHTML = '';
  all.append(el('option', { value: '', textContent: '— 1店舗をまとめて選ぶ —' }));
  templates.forEach(t => all.append(el('option', { value: t.id, textContent: t.name })));
  const tsel = $('tmplSel');
  const prev = tsel.value;
  tsel.innerHTML = '';
  templates.forEach(t => tsel.append(el('option', { value: t.id, textContent: t.name })));
  tsel.value = templates.find(t => t.id === prev) ? prev : templates[0].id;
  $('tmplSource').textContent = `お手本の読み込み元：${templatesSource}`;
  showTemplate();
}

function showTemplate() {
  const t = templates.find(x => x.id === $('tmplSel').value);
  $('tmplJson').value = t ? JSON.stringify(t, null, 2) : '';
  $('tmplMemo').textContent = t?.memo || '';
  $('tmplMsg').textContent = '';
}

function renderInfo() {
  const i = current.info;
  $('rectBox').style.display = state.site.mode === 'rect' ? '' : 'none';
  $('coordBox').style.display = state.site.mode === 'coords' ? '' : 'none';
  if (!i) { $('info').innerHTML = ''; return; }
  $('info').innerHTML = `
    <div><b>建築面積</b> ${i.area.toFixed(1)}㎡（${i.tsubo.toFixed(1)}坪）</div>
    <div><b>売場（${i.fa === i.fb ? i.fa + 'F' : i.fa + '〜' + i.fb + 'F'}）</b> 約${i.floorAreaStore.toFixed(0)}㎡（${(i.floorAreaStore / 3.30579).toFixed(0)}坪）</div>
    <div><b>正面</b> 辺${i.front + 1}・${i.frontLen.toFixed(1)}m ／ <b>高さ</b> ${i.H.toFixed(1)}m</div>
    <div><b>外周</b> ${i.perim.toFixed(1)}m ／ <b>駐車</b> ${i.usePark ? i.stalls + '台（正面のみ・目安）' : 'なし'}</div>`;
}

function refreshForm() {
  const s = state.site;
  $('siteName').value = s.name; $('signName').value = s.signName || ''; $('siteMemo').value = s.memo || '';
  $('coords').value = s.coordsText; $('rectW').value = s.rectW; $('rectD').value = s.rectD;
  $('floors').value = s.floors; $('floorHeight').value = s.floorHeight; $('parking').value = s.parking;
  document.querySelectorAll('input[name=mode]').forEach(r => { r.checked = r.value === s.mode; });
  $('labels').checked = state.showLabels;
  renderFloorsOptions(); renderMix();
}

// ---------- 入力のひも付け ----------
function bindSite() {
  const bind = (id, key, num = false, resetCam = false) => {
    const e = $(id);
    e.addEventListener(e.tagName === 'SELECT' ? 'change' : 'input', () => {
      const s = state.site;
      s[key] = num ? +e.value : e.value;
      if (['coordsText', 'rectW', 'rectD'].includes(key)) s.frontEdge = -1;
      if (key === 'floors') renderFloorsOptions();
      if (key === 'name' || key === 'memo') { if (shared.id) { shared.dirty = true; renderShareStatus(); } save(); return; }
      rebuild(resetCam);
    });
  };
  bind('siteName', 'name');
  bind('siteMemo', 'memo');
  bind('signName', 'signName');
  bind('coords', 'coordsText', false, true);
  bind('rectW', 'rectW', true, true);
  bind('rectD', 'rectD', true, true);
  bind('floors', 'floors', true);
  bind('floorHeight', 'floorHeight', true);
  bind('parking', 'parking');
  document.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => { state.site.mode = r.value; state.site.frontEdge = -1; rebuild(true); }));
  $('storeFloors').addEventListener('change', e => { state.site.storeFloors = e.target.value; rebuild(); });
  $('frontEdge').addEventListener('change', e => { state.site.frontEdge = +e.target.value; rebuild(true); });
  $('mixAll').addEventListener('change', e => {
    if (!e.target.value) return;
    for (const [k] of ELEMENTS) state.mix[k] = e.target.value;
    e.target.value = '';
    renderMix(); rebuild();
  });
  $('labels').addEventListener('change', e => { state.showLabels = e.target.checked; if (current.labels) current.labels.visible = e.target.checked; save(); });
  $('nightBtn').addEventListener('click', () => { state.night = !state.night; applyLighting(); save(); });
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

  // お手本の編集
  $('tmplSel').addEventListener('change', showTemplate);
  $('tmplApply').addEventListener('click', () => {
    try {
      const t = JSON.parse($('tmplJson').value);
      if (!t.id || !t.name) throw new Error('id と name は必須です');
      const i = templates.findIndex(x => x.id === $('tmplSel').value);
      templates[i] = t;
      renderMix(); $('tmplSel').value = t.id; showTemplate(); rebuild();
      $('tmplMsg').textContent = '反映しました（共有するには「お手本を共有に保存」）';
    } catch (e) { $('tmplMsg').textContent = 'JSONエラー：' + e.message; }
  });
  $('tmplDup').addEventListener('click', () => {
    const t = structuredClone(templates.find(x => x.id === $('tmplSel').value));
    const name = prompt('新しいお手本の名前（例：札幌店）', t.name + ' コピー');
    if (!name) return;
    t.id = 'store-' + Date.now().toString(36); t.name = name; t.memo = '';
    templates.push(t); renderMix(); $('tmplSel').value = t.id; showTemplate(); save();
  });
  $('tmplDel').addEventListener('click', () => {
    if (templates.length <= 1) return;
    if (!confirm('このお手本を削除しますか？')) return;
    templates = templates.filter(t => t.id !== $('tmplSel').value);
    renderMix(); rebuild();
  });
  $('tmplReset').addEventListener('click', () => {
    if (!confirm('お手本をツール同梱の初期データに戻しますか？')) return;
    templates = structuredClone(defaultTemplates.templates); templatesSource = '初期データ'; renderMix(); rebuild();
  });

  // ファイル入出力
  $('pngBtn').addEventListener('click', () => download(renderer.domElement.toDataURL('image/png'), fname('png')));
  $('sheetBtn').addEventListener('click', exportSheet);
  $('glbBtn').addEventListener('click', exportGLB);
  $('saveProj').addEventListener('click', () => downloadText(JSON.stringify(projectData(), null, 2), fname('json')));
  $('loadProj').addEventListener('change', e => readFile(e, j => { openProjectData(j); shared = { id: null, sha: null, thumbSha: null, dirty: false }; renderShareStatus(); }));
  $('saveTmpl').addEventListener('click', () => downloadText(JSON.stringify({ version: defaultTemplates.version, note: defaultTemplates.note, templates }, null, 2), 'templates.json'));
  $('loadTmpl').addEventListener('change', e => readFile(e, j => {
    if (!Array.isArray(j.templates)) throw new Error('templates.json ではありません');
    templates = j.templates; templatesSource = 'ファイル'; renderMix(); rebuild();
  }));

  // 共有（GitHub）
  $('ghSettingsBtn').addEventListener('click', openSettings);
  $('ghSaveBtn').addEventListener('click', () => saveShared().catch(() => {}));
  $('ghListBtn').addEventListener('click', () => openList().catch(() => {}));
  $('ghNewBtn').addEventListener('click', newProject);
  $('ghLinkBtn').addEventListener('click', copyLink);
  $('ghTmplSave').addEventListener('click', () => saveTemplatesShared().catch(() => {}));
  $('ghTmplLoad').addEventListener('click', () => loadTemplatesShared(true).catch(() => {}));
  $('ghForm').addEventListener('submit', submitSettings);
  $('ghDisconnect').addEventListener('click', () => { gh.clearConfig(); ghCfg = gh.loadConfig(); $('ghDialog').close(); renderShareStatus(); toast('共有の接続を解除しました'); });
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  window.addEventListener('beforeunload', e => { if (shared.id && shared.dirty) { e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (gh.isReady(ghCfg)) saveShared().catch(() => {}); }
  });
}

// ---------- 物件データ ----------
function projectData() {
  // 使っているお手本も同梱（後でお手本が変わっても同じ見た目で開ける）
  const used = [...new Set(Object.values(state.mix))];
  return {
    kind: 'dospara-site', version: 2, id: shared.id || undefined,
    site: state.site, mix: state.mix, photo: state.photo,
    templatesUsed: templates.filter(t => used.includes(t.id)),
    updatedAt: new Date().toISOString(), updatedBy: ghCfg.user || '',
  };
}
function openProjectData(j) {
  if (j.kind !== 'dospara-site') throw new Error('物件データではありません');
  state.site = { ...newSite(), ...j.site };
  state.mix = { ...state.mix, ...j.mix };
  const dp = { enabled: false, url: '', lat: null, lng: null, heading: 0, pitch: 0, fov: 90, camH: 2.5, fwd: 0, side: 0, crop: { top: 0, bottom: 0, left: 0, right: 0 }, exterior: false, shadow: 0.35, sunAz: 200, exposure: 1.0, mode: 'arrange', paint: 0.85, bright: 1.45, contrast: 0.85, roofExtra: 0 };
  state.photo = { ...dp, ...(j.photo || {}), crop: { ...dp.crop, ...((j.photo || {}).crop || {}) } };
  photo.img = null; photo.cropped = null; photo.dataUrl = '';
  // 同梱のお手本のうち、手元に無いものは追加
  (j.templatesUsed || []).forEach(t => { if (!templates.find(x => x.id === t.id)) templates.push(t); });
  refreshForm();
  rebuild(true, false);
}

// ---------- 共有（GitHub） ----------
function renderShareStatus() {
  const ready = gh.isReady(ghCfg);
  $('ghState').innerHTML = ready
    ? `<span class="dot ok"></span>接続中：<b>${esc(ghCfg.owner)}/${esc(ghCfg.repo)}</b>${ghCfg.user ? `（${esc(ghCfg.user)}）` : ''}`
    : '<span class="dot"></span>未接続（「接続設定」から非公開リポジトリを登録）';
  ['ghSaveBtn', 'ghListBtn', 'ghLinkBtn', 'ghTmplSave', 'ghTmplLoad'].forEach(id => { $(id).disabled = !ready; });
  $('ghCurrent').innerHTML = shared.id
    ? `共有中の物件：<b>${esc(state.site.name)}</b> ${shared.dirty ? '<span class="badge warn">未保存の変更あり</span>' : '<span class="badge">保存済み</span>'}
       ${ready ? ` <a href="${gh.historyUrl(ghCfg, `${PROJECT_DIR}/${shared.id}.json`)}" target="_blank" rel="noopener">履歴</a>` : ''}`
    : 'この物件はまだ共有されていません（「共有に保存」で登録）';
  $('ghLinkBtn').disabled = !ready || !shared.id;
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function openSettings() {
  $('ghOwner').value = ghCfg.owner || '';
  $('ghRepo').value = ghCfg.repo || '';
  $('ghBranch').value = ghCfg.branch || 'main';
  $('ghToken').value = ghCfg.token || '';
  $('ghUser').value = ghCfg.user || '';
  $('ghMsg').textContent = '';
  $('ghDialog').showModal();
}
async function submitSettings(e) {
  e.preventDefault();
  const cfg = {
    owner: $('ghOwner').value.trim(), repo: $('ghRepo').value.trim(), branch: $('ghBranch').value.trim() || 'main',
    token: $('ghToken').value.trim(), user: $('ghUser').value.trim(),
  };
  // 「owner/repo」をまとめて貼った場合
  if (!cfg.repo && cfg.owner.includes('/')) [cfg.owner, cfg.repo] = cfg.owner.split('/');
  $('ghMsg').textContent = '確認中…';
  try {
    const info = await gh.checkRepo(cfg);
    if (!info.canPush) throw new Error('このトークンでは書き込みできません（Contents: Read and write が必要）');
    ghCfg = cfg; gh.saveConfig(cfg);
    $('ghDialog').close();
    renderShareStatus();
    if (!info.private) toast('注意：このリポジトリは公開（Public）です。物件データは非公開リポジトリに保存してください', 'err');
    else toast('接続しました');
    await loadTemplatesShared(false);
  } catch (err) {
    $('ghMsg').textContent = err.message;
  }
}

async function loadTemplatesShared(manual) {
  return busy('お手本を読み込み中…', async () => {
    const f = await gh.getJSON(ghCfg, TEMPLATES_PATH);
    if (!f) { templatesSha = null; if (manual) toast('共有のお手本はまだありません（「お手本を共有に保存」で作成）'); return; }
    if (!Array.isArray(f.data.templates)) throw new Error('共有の templates.json の形式が違います');
    templates = f.data.templates; templatesSha = f.sha; templatesSource = `共有（${ghCfg.repo}）`;
    renderMix(); rebuild(false, false);
    if (manual) toast(`共有のお手本を読み込みました（${templates.length}件）`);
  });
}
async function saveTemplatesShared() {
  if (!confirm(`お手本 ${templates.length}件 を共有リポジトリに保存します。全員のお手本が置き換わります。よろしいですか？`)) return;
  return busy('お手本を保存中…', async () => {
    const cur = await gh.getFile(ghCfg, TEMPLATES_PATH);
    if (cur && templatesSha && cur.sha !== templatesSha && !confirm('他の人がお手本を更新しています。上書きしますか？（キャンセルで中止）')) return;
    templatesSha = await gh.putJSON(ghCfg, TEMPLATES_PATH, { version: defaultTemplates.version, note: defaultTemplates.note, templates },
      cur?.sha, `お手本を更新（${templates.length}件）${ghCfg.user ? ' by ' + ghCfg.user : ''}`);
    templatesSource = `共有（${ghCfg.repo}）`; renderMix();
    toast('お手本を共有に保存しました');
  });
}

function slugId() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${ymd}-${Math.random().toString(36).slice(2, 8)}`;
}

async function saveShared() {
  if (!current.info) { toast('建物の形が未入力です', 'err'); return; }
  return busy('共有に保存中…', async () => {
    const isNew = !shared.id;
    if (isNew) shared.id = slugId();
    const path = `${PROJECT_DIR}/${shared.id}.json`;
    const data = projectData();
    data.id = shared.id;
    try {
      shared.sha = await gh.putJSON(ghCfg, path, data, isNew ? undefined : shared.sha,
        `${isNew ? '物件を追加' : '物件を更新'}：${state.site.name}${ghCfg.user ? ' by ' + ghCfg.user : ''}`);
    } catch (e) {
      if (isNew) shared.id = null;
      if (e.status === 409 || e.status === 422) {
        if (confirm('他の人がこの物件を先に更新しています。\nOK：自分の内容で上書き保存\nキャンセル：保存をやめる')) {
          const cur = await gh.getFile(ghCfg, path);
          shared.sha = await gh.putJSON(ghCfg, path, data, cur?.sha, `物件を更新（上書き）：${state.site.name}`);
        } else throw new Error('保存をやめました');
      } else throw e;
    }
    // 写真・前景マスク
    if (photo.cropped && (photo.changed || photo.maskChanged || isNew)) {
      const jp = `${PROJECT_DIR}/${shared.id}-photo.jpg`, mp = `${PROJECT_DIR}/${shared.id}-mask.png`;
      if (photo.changed || isNew) {
        const im = document.createElement('canvas'); im.width = photo.img.width; im.height = photo.img.height;
        im.getContext('2d').drawImage(photo.img, 0, 0);
        const cur = await gh.getFile(ghCfg, jp);
        await gh.putFile(ghCfg, jp, im.toDataURL('image/jpeg', 0.9).split(',')[1], cur?.sha, `写真を更新：${state.site.name}`);
      }
      const curm = await gh.getFile(ghCfg, mp);
      await gh.putFile(ghCfg, mp, photo.mask.toDataURL('image/png').split(',')[1], curm?.sha, `前景マスクを更新：${state.site.name}`);
      photo.changed = false; photo.maskChanged = false;
    }
    // サムネイル
    try {
      const png = (photoOn() ? compositeCanvas(480) : renderView('front', 480, 300)).toDataURL('image/png').split(',')[1];
      const tpath = `${PROJECT_DIR}/${shared.id}.png`;
      const cur = await gh.getFile(ghCfg, tpath);
      shared.thumbSha = await gh.putFile(ghCfg, tpath, png, cur?.sha, `サムネイル更新：${state.site.name}`);
    } catch (e) { console.warn('サムネイル保存に失敗', e); }
    shared.dirty = false;
    history.replaceState(null, '', `?p=${shared.id}`);
    save(); renderShareStatus();
    toast(isNew ? '共有に保存しました（新規）' : '共有に保存しました');
  });
}

async function openShared(id) {
  return busy('物件を開いています…', async () => {
    const f = await gh.getJSON(ghCfg, `${PROJECT_DIR}/${id}.json`);
    if (!f) throw new Error('物件が見つかりません（削除された可能性があります）');
    openProjectData(f.data);
    shared = { id, sha: f.sha, thumbSha: null, dirty: false };
    const ph = await gh.getFile(ghCfg, `${PROJECT_DIR}/${id}-photo.jpg`).catch(() => null);
    if (ph) {
      const mk = await gh.getFile(ghCfg, `${PROJECT_DIR}/${id}-mask.png`).catch(() => null);
      const en = state.photo.enabled;
      await setPhoto(`data:image/jpeg;base64,${ph.b64.replace(/\s/g, '')}`, { maskUrl: mk ? `data:image/png;base64,${mk.b64.replace(/\s/g, '')}` : null, markChanged: false });
      state.photo.enabled = en; refreshPhotoForm(); rebuild(false, false); resize();
      idbSet('photo', photo.dataUrl); saveMaskLocal();
    } else { idbSet('photo', null); state.photo.enabled = false; refreshPhotoForm(); resize(); }
    history.replaceState(null, '', `?p=${id}`);
    save(); renderShareStatus();
    toast(`「${state.site.name}」を開きました`);
  });
}

async function openList() {
  const box = $('ghListBody');
  box.innerHTML = '<p class="hint">読み込み中…</p>';
  $('ghListDialog').showModal();
  try {
    const files = await gh.listDir(ghCfg, PROJECT_DIR);
    const jsons = files.filter(f => f.name.endsWith('.json'));
    const pngs = new Map(files.filter(f => f.name.endsWith('.png') && !f.name.endsWith('-mask.png')).map(f => [f.name.replace(/\.png$/, ''), f]));
    if (!jsons.length) { box.innerHTML = '<p class="hint">共有の物件はまだありません。今の物件を「共有に保存」すると、ここに並びます。</p>'; return; }
    const items = await Promise.all(jsons.map(async f => {
      const id = f.name.replace(/\.json$/, '');
      try { const j = await gh.getJSON(ghCfg, f.path); return { id, sha: j.sha, data: j.data }; } catch (e) { return { id, error: e.message }; }
    }));
    items.sort((a, b) => String(b.data?.updatedAt || '').localeCompare(String(a.data?.updatedAt || '')));
    const q = $('ghFilter');
    const draw = () => {
      const kw = q.value.trim().toLowerCase();
      box.innerHTML = '';
      const grid = el('div', { className: 'cards' });
      items.filter(it => !kw || JSON.stringify(it.data?.site || {}).toLowerCase().includes(kw)).forEach(it => {
        const s = it.data?.site || {};
        const img = el('div', { className: 'thumb' });
        const card = el('div', { className: 'card' + (it.id === shared.id ? ' active' : '') },
          img,
          el('div', { className: 'meta' },
            el('b', { textContent: s.name || '(名称なし)' }),
            el('small', { textContent: `${it.data?.updatedAt ? new Date(it.data.updatedAt).toLocaleString('ja-JP') : ''}${it.data?.updatedBy ? '・' + it.data.updatedBy : ''}` }),
            s.memo ? el('small', { className: 'memo', textContent: s.memo }) : null,
            it.error ? el('small', { className: 'errtxt', textContent: it.error }) : null),
          el('div', { className: 'actions' },
            el('button', { className: 'primary', textContent: '開く', on: { click: () => { $('ghListDialog').close(); confirmLeave() && openShared(it.id).catch(() => {}); } } }),
            el('button', { textContent: '削除', on: { click: () => deleteShared(it).then(() => openList()).catch(() => {}) } })));
        grid.append(card);
        const p = pngs.get(it.id);
        if (p) gh.getFile(ghCfg, p.path).then(f => { if (f) img.style.backgroundImage = `url(data:image/png;base64,${f.b64.replace(/\s/g, '')})`; }).catch(() => {});
      });
      box.append(grid);
    };
    q.oninput = draw;
    draw();
  } catch (e) {
    box.innerHTML = `<p class="errtxt">${esc(e.message)}</p>`;
  }
}

async function deleteShared(it) {
  const name = it.data?.site?.name || it.id;
  if (!confirm(`「${name}」を共有から削除しますか？\n（GitHub の履歴からは復元できます）`)) return;
  return busy('削除中…', async () => {
    await gh.deleteFile(ghCfg, `${PROJECT_DIR}/${it.id}.json`, it.sha, `物件を削除：${name}${ghCfg.user ? ' by ' + ghCfg.user : ''}`);
    for (const suf of ['.png', '-photo.jpg', '-mask.png']) {
      const t = await gh.getFile(ghCfg, `${PROJECT_DIR}/${it.id}${suf}`);
      if (t) await gh.deleteFile(ghCfg, `${PROJECT_DIR}/${it.id}${suf}`, t.sha, `関連ファイル削除：${name}`);
    }
    if (shared.id === it.id) { shared = { id: null, sha: null, thumbSha: null, dirty: false }; history.replaceState(null, '', location.pathname); renderShareStatus(); }
    toast(`「${name}」を削除しました`);
  });
}

function confirmLeave() {
  return !(shared.id && shared.dirty) || confirm('未保存の変更があります。破棄して切り替えますか？');
}
function newProject() {
  if (!confirmLeave()) return;
  state.site = { ...newSite(), name: '新しい物件', coordsText: '' };
  state.photo = { ...state.photo, enabled: false, url: '', lat: null, lng: null, fwd: 0, side: 0 };
  photo.img = null; photo.cropped = null; photo.dataUrl = ''; idbSet('photo', null); idbSet('mask', null);
  refreshPhotoForm(); resize();
  shared = { id: null, sha: null, thumbSha: null, dirty: false };
  history.replaceState(null, '', location.pathname);
  refreshForm(); rebuild(true, false); renderShareStatus();
  $('coords').focus();
}
async function copyLink() {
  const url = `${location.origin}${location.pathname}?p=${shared.id}`;
  try { await navigator.clipboard.writeText(url); toast('共有リンクをコピーしました（開く人も同じリポジトリへの接続が必要です）'); }
  catch (e) { prompt('このリンクをコピーしてください', url); }
}

// ---------- 書き出し ----------
function readFile(e, fn) {
  const f = e.target.files[0];
  if (!f) return;
  f.text().then(t => { try { fn(JSON.parse(t)); } catch (err) { toast('読み込めませんでした：' + err.message, 'err'); } });
  e.target.value = '';
}
function fname(ext) {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${(state.site.name || '物件').replace(/[\\/:*?"<>|]/g, '_')}_${ymd}.${ext}`;
}
function download(url, name) { const a = el('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); }
function downloadText(text, name) { const u = URL.createObjectURL(new Blob([text], { type: 'application/json' })); download(u, name); setTimeout(() => URL.revokeObjectURL(u), 2000); }

/** 上申用：4方向＋情報を1枚の画像に */
function exportSheet() {
  if (!current.info) return;
  const W = 900, Hh = 600;
  const shots = [['front', '正面（斜め）'], ['eye', '正面（目線）'], ['right', '右側面'], ['bird', '俯瞰']].map(([v, t]) => [renderView(v, W, Hh), t]);
  const pad = 24, head = 120, foot = 150;
  const out = document.createElement('canvas');
  out.width = W * 2 + pad * 3; out.height = head + Hh * 2 + pad * 3 + foot;
  const c = out.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
  c.fillStyle = '#1f5fd6'; c.fillRect(0, 0, out.width, 10);
  c.fillStyle = '#111'; c.font = `700 40px ${FONT}`;
  c.fillText(`${state.site.name}　店舗外観イメージ${state.night ? '（夜間）' : ''}`, pad, 70);
  c.font = `400 22px ${FONT}`; c.fillStyle = '#555';
  c.fillText(`作成日 ${new Date().toLocaleDateString('ja-JP')}　※ イメージです。実際の設計・看板仕様は別途確認してください。`, pad, 105);
  shots.forEach(([img, t], i) => {
    const x = pad + (i % 2) * (W + pad), y = head + pad + Math.floor(i / 2) * (Hh + pad);
    c.drawImage(img, x, y);
    c.fillStyle = 'rgba(0,0,0,0.65)'; c.fillRect(x, y, 200, 40);
    c.fillStyle = '#fff'; c.font = `700 22px ${FONT}`; c.fillText(t, x + 12, y + 28);
  });
  const i = current.info;
  const sameAll = new Set(ELEMENTS.map(([k]) => state.mix[k])).size === 1;
  const lines = [
    `建築面積 ${i.area.toFixed(1)}㎡（${i.tsubo.toFixed(1)}坪）／ 売場 ${i.fa === i.fb ? i.fa + 'F' : i.fa + '〜' + i.fb + 'F'} 約${i.floorAreaStore.toFixed(0)}㎡ ／ ${i.floors}階建・高さ${i.H.toFixed(1)}m ／ 正面 ${i.frontLen.toFixed(1)}m ／ 駐車 ${i.usePark ? i.stalls + '台（目安）' : 'なし'}`,
    sameAll ? 'お手本：' + ((templates.find(t => t.id === state.mix.wall) || {}).name || '')
      : 'お手本：' + ELEMENTS.map(([k, l]) => `${l}=${((templates.find(t => t.id === state.mix[k]) || {}).name || '').replace(/（.*?）/, '')}`).join('　'),
  ];
  if (state.site.memo) lines.push('メモ：' + state.site.memo);
  c.fillStyle = '#222'; c.font = `400 22px ${FONT}`;
  let fy = head + Hh * 2 + pad * 3 + 40;
  lines.forEach(l => { fy = wrapText(c, l, pad, fy, out.width - pad * 2, 30) + 34; });
  download(out.toDataURL('image/png'), fname('png').replace('.png', '_上申用.png'));
}
function wrapText(c, text, x, y, maxW, lh) {
  let line = '';
  for (const ch of text) {
    if (c.measureText(line + ch).width > maxW) { c.fillText(line, x, y); line = ch; y += lh; } else line += ch;
  }
  c.fillText(line, x, y);
  return y;
}

function exportGLB() {
  if (!current.root) return;
  new GLTFExporter().parse(current.root, glb => {
    const u = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
    download(u, fname('glb')); setTimeout(() => URL.revokeObjectURL(u), 2000);
  }, err => toast('GLB出力に失敗しました：' + err, 'err'), { binary: true });
}

// ---------- 写真合成（ストリートビュー） ----------
const photoCam = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 3000);
photoCam.rotation.order = 'YXZ';
// 写真本体（元画像・トリミング後・前景マスク）
const photo = { img: null, dataUrl: '', cropped: null, mask: null, tint: null, changed: false, maskChanged: false };
let brushMode = 'off'; // off / paint / erase
let brushSize = 40;
const photoOn = () => !!(state.photo.enabled && photo.cropped);

// IndexedDB（写真は大きいのでブラウザのDBに保存）
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('dospara-store-designer', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbSet(k, v) { try { const db = await idb(); db.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch (e) { /* 使えない環境 */ } }
async function idbGet(k) {
  try { const db = await idb(); return await new Promise(res => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); } catch (e) { return null; }
}

function loadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('画像を読み込めませんでした')); im.src = src; });
}

/** 写真をセット（keepMask=true なら同じ大きさのマスクを引き継ぐ） */
async function setPhoto(dataUrl, { maskUrl = null, markChanged = true } = {}) {
  photo.img = await loadImage(dataUrl);
  photo.dataUrl = dataUrl;
  photo.changed = markChanged;
  applyCrop(false);
  if (maskUrl) {
    const m = await loadImage(maskUrl).catch(() => null);
    if (m && m.width === photo.mask.width && m.height === photo.mask.height) photo.mask.getContext('2d').drawImage(m, 0, 0);
  }
  drawFg();
  if (markChanged) { idbSet('photo', dataUrl); idbSet('mask', null); }
  state.photo.enabled = true;
  refreshPhotoForm();
  rebuild(false, markChanged);
  resize();
}

/** トリミングを反映（マスクは作り直し） */
function applyCrop(resetMask = true) {
  if (!photo.img) return;
  const c = state.photo.crop, W = photo.img.width, H = photo.img.height;
  const l = Math.min(W - 10, Math.max(0, c.left | 0)), r = Math.min(W - l - 10, Math.max(0, c.right | 0));
  const t = Math.min(H - 10, Math.max(0, c.top | 0)), b = Math.min(H - t - 10, Math.max(0, c.bottom | 0));
  const w = W - l - r, h = H - t - b;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(photo.img, l, t, w, h, 0, 0, w, h);
  photo.cropped = cv;
  const old = photo.mask;
  photo.mask = document.createElement('canvas'); photo.mask.width = w; photo.mask.height = h;
  if (old && !resetMask && old.width === w && old.height === h) photo.mask.getContext('2d').drawImage(old, 0, 0);
  const bg = $('photoBg'); bg.width = w; bg.height = h; bg.getContext('2d').drawImage(cv, 0, 0);
  schedulePhotoBg();
  const fg = $('fgCanvas'); fg.width = w; fg.height = h;
  drawFg();
}

/** 前景（マスクで塗った部分だけ写真を建物の手前に出す） */
function drawFg() {
  const fg = $('fgCanvas');
  if (!photo.cropped) return;
  const ctx = fg.getContext('2d');
  ctx.clearRect(0, 0, fg.width, fg.height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(photo.cropped, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(photo.mask, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  if (brushMode !== 'off') {
    // 塗った範囲を赤く表示
    if (!photo.tint || photo.tint.width !== fg.width) { photo.tint = document.createElement('canvas'); photo.tint.width = fg.width; photo.tint.height = fg.height; }
    const t = photo.tint.getContext('2d');
    t.clearRect(0, 0, fg.width, fg.height);
    t.drawImage(photo.mask, 0, 0);
    t.globalCompositeOperation = 'source-in'; t.fillStyle = '#ff2a55'; t.fillRect(0, 0, fg.width, fg.height);
    t.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.4; ctx.drawImage(photo.tint, 0, 0); ctx.globalAlpha = 1;
  }
}

/** 写真の縦横比に合わせて表示枠を決める */
function layoutPhoto() {
  const main = document.querySelector('main');
  const els = [canvasWrap, $('photoBg'), $('fgCanvas')];
  const on = photoOn();
  $('photoBg').hidden = !on; $('fgCanvas').hidden = !on;
  document.body.classList.toggle('photo-mode', on);
  if (!on) { canvasWrap.style.cssText = ''; return; }
  const W = main.clientWidth, H = main.clientHeight - 0;
  const a = photo.cropped.width / photo.cropped.height;
  let w = W, h = W / a;
  if (h > H) { h = H; w = H * a; }
  const css = `position:absolute;left:${(W - w) / 2}px;top:${(H - h) / 2}px;width:${w}px;height:${h}px;inset:auto;`;
  els.forEach(e => { e.style.cssText = css; });
  $('fgCanvas').style.pointerEvents = brushMode === 'off' ? 'none' : 'auto';
  $('fgCanvas').style.cursor = brushMode === 'off' ? '' : 'crosshair';
}

/** カメラ位置・向き（URLの値＋微調整） */
function updatePhotoCam(cam = photoCam, aspect = null, refreshBg = true) {
  const p = state.photo;
  const info = current.info;
  const asp = aspect || (photo.cropped ? photo.cropped.width / photo.cropped.height : 16 / 9);
  let base;
  if (p.lat != null && p.lng != null) {
    const q = current.origin ? project(p.lat, p.lng, current.origin) : { x: 0, n: 0 };
    base = new THREE.Vector3(q.x, 0, -q.n);
  } else if (info) {
    // 座標がない時は正面の25m先から
    base = info.frontMid.clone().add(info.nrm.clone().multiplyScalar(25));
  } else base = new THREE.Vector3(0, 0, 25);
  const h = (p.heading * Math.PI) / 180;
  const fwd = new THREE.Vector3(Math.sin(h), 0, -Math.cos(h));
  const right = new THREE.Vector3(Math.cos(h), 0, Math.sin(h));
  cam.position.copy(base).addScaledVector(fwd, +p.fwd || 0).addScaledVector(right, +p.side || 0).setY(+p.camH || 2.5);
  cam.rotation.set((p.pitch * Math.PI) / 180, -h, 0, 'YXZ');
  // URL の「…y」は縦方向の画角
  cam.fov = Math.min(150, Math.max(5, +p.fov || 90));
  cam.aspect = asp;
  cam.updateProjectionMatrix();
  if (refreshBg && cam === photoCam) schedulePhotoBg();
}

const PHOTO_SLIDERS = [
  ['heading', '方位', 0, 360, 0.1, '°'], ['pitch', '上下の傾き', -30, 30, 0.1, '°'], ['fov', '画角（縦）', 15, 120, 0.1, '°'],
  ['camH', 'カメラ高さ', 0.5, 15, 0.05, 'm'], ['fwd', '前後に移動', -40, 40, 0.1, 'm'], ['side', '左右に移動', -40, 40, 0.1, 'm'],
  ['paint', '外壁の塗り', 0, 1, 0.01, ''], ['bright', '塗りの明るさ', 0.6, 2.2, 0.01, ''], ['contrast', '凹凸の強さ', 0.3, 1.5, 0.01, ''],
  ['roofExtra', '塗る高さ＋', -6, 6, 0.1, 'm'],
  ['sunAz', '太陽の向き', 0, 360, 1, '°'], ['shadow', '影の濃さ', 0, 0.8, 0.01, ''], ['exposure', '建物の明るさ', 0.4, 1.8, 0.01, ''],
];

function buildPhotoUI() {
  const box = $('photoSliders');
  box.innerHTML = '';
  for (const [k, label, min, max, step, unit] of PHOTO_SLIDERS) {
    const val = el('input', { type: 'number', min, max, step, className: 'num' });
    const rng = el('input', { type: 'range', min, max, step });
    const set = v => {
      state.photo[k] = +v;
      rng.value = v; val.value = v;
      if (['sunAz', 'shadow', 'exposure'].includes(k)) applyLighting();
      else if (k === 'roofExtra') { rebuildMaskMesh(); schedulePhotoBg(); }
      else if (['paint', 'bright', 'contrast'].includes(k)) schedulePhotoBg();
      else updatePhotoCam();
      markPhotoDirty();
    };
    rng.addEventListener('input', () => set(rng.value));
    val.addEventListener('input', () => set(val.value));
    rng.dataset.key = k; val.dataset.key = k;
    box.append(el('label', { className: 'slider' + (['paint', 'bright', 'contrast', 'roofExtra'].includes(k) ? ' arrange-only' : '') }, el('span', { textContent: label }), rng, el('span', { className: 'unitbox' }, val, unit)));
  }
}
function refreshPhotoForm() {
  const p = state.photo;
  document.querySelectorAll('#photoSliders input').forEach(i => { i.value = p[i.dataset.key]; });
  $('svUrl').value = p.url || '';
  ['top', 'bottom', 'left', 'right'].forEach(k => { $('crop_' + k).value = p.crop[k] || 0; });
  $('photoExterior').checked = !!p.exterior;
  document.querySelectorAll('input[name=photoMode]').forEach(r => { r.checked = r.value === (p.mode || 'arrange'); });
  document.querySelectorAll('.arrange-only').forEach(e => { e.style.display = (p.mode || 'arrange') === 'arrange' ? '' : 'none'; });
  $('photoToggle').textContent = p.enabled && photo.cropped ? '写真合成：ON（クリックで3D表示に戻る）' : '写真合成：OFF（クリックで写真に重ねる）';
  $('photoToggle').classList.toggle('primary', p.enabled && !!photo.cropped);
  $('photoInfo').textContent = photo.cropped
    ? `写真 ${photo.cropped.width}×${photo.cropped.height}px ／ カメラ ${p.lat != null ? `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}` : '位置未設定（URLを貼ると自動）'}`
    : '写真がまだありません';
  ['paint', 'erase', 'off'].forEach(m => $('brush_' + m).classList.toggle('primary', brushMode === m));
}
function markPhotoDirty() { if (shared.id) { shared.dirty = true; renderShareStatus(); } save(); }

function bindPhoto() {
  buildPhotoUI();
  $('photoFile').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader(); r.onload = () => setPhoto(r.result).catch(err => toast(err.message, 'err')); r.readAsDataURL(f);
    e.target.value = '';
  });
  // Ctrl+V で画像を貼り付け
  window.addEventListener('paste', e => {
    if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && document.activeElement.id !== 'svUrl') return;
    const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    const r = new FileReader(); r.onload = () => setPhoto(r.result).then(() => toast('写真を貼り付けました')).catch(err => toast(err.message, 'err'));
    r.readAsDataURL(item.getAsFile());
  });
  $('svUrl').addEventListener('input', e => {
    const v = parseStreetViewUrl(e.target.value);
    state.photo.url = e.target.value.trim();
    if (!v) { $('svMsg').textContent = state.photo.url ? 'URLからカメラ位置を読み取れません（@緯度,経度,…h,…t の形式）' : ''; return; }
    Object.assign(state.photo, { lat: v.lat, lng: v.lng, heading: v.heading, pitch: v.pitch, fov: v.fov, fwd: 0, side: 0 });
    $('svMsg').textContent = `読み取りOK：方位 ${v.heading.toFixed(1)}° ／ 傾き ${v.pitch.toFixed(1)}° ／ 画角 ${v.fov}°`;
    refreshPhotoForm(); updatePhotoCam(); markPhotoDirty();
  });
  ['top', 'bottom', 'left', 'right'].forEach(k => $('crop_' + k).addEventListener('change', e => {
    state.photo.crop[k] = Math.max(0, +e.target.value || 0);
    applyCrop(true); photo.maskChanged = true; resize(); markPhotoDirty();
  }));
  $('cropAuto').addEventListener('click', () => {
    if (!photo.img) return;
    const c = autoCrop(photo.img);
    state.photo.crop = c; refreshPhotoForm(); applyCrop(true); resize(); markPhotoDirty();
    toast(`ブラウザの枠を切り取りました（上 ${c.top}px）`);
  });
  $('photoToggle').addEventListener('click', () => {
    if (!photo.cropped) { toast('先に写真を読み込んでください（ファイル選択 または Ctrl+V）', 'err'); return; }
    state.photo.enabled = !state.photo.enabled;
    if (!state.photo.enabled) setBrush('off');
    refreshPhotoForm(); rebuild(!state.photo.enabled, false); resize();
  });
  $('photoExterior').addEventListener('change', e => { state.photo.exterior = e.target.checked; rebuild(false); });
  document.querySelectorAll('input[name=photoMode]').forEach(r => r.addEventListener('change', () => {
    state.photo.mode = r.value; refreshPhotoForm(); rebuild(false); schedulePhotoBg();
  }));
  $('findBtn').addEventListener('click', () => findBuilding().catch(() => {}));
  $('pickBtn').addEventListener('click', startPicking);
  $('photoExport').addEventListener('click', exportComposite);
  ['paint', 'erase', 'off'].forEach(m => $('brush_' + m).addEventListener('click', () => setBrush(m)));
  $('brushSize').addEventListener('input', e => { brushSize = +e.target.value; });
  $('brushClear').addEventListener('click', () => {
    if (!photo.mask || !confirm('前景の塗りをすべて消しますか？')) return;
    photo.mask.getContext('2d').clearRect(0, 0, photo.mask.width, photo.mask.height);
    photo.maskChanged = true; drawFg(); saveMaskLocal(); markPhotoDirty();
  });

  // 前景ブラシ
  const fg = $('fgCanvas');
  let drawing = false, last = null;
  const pos = e => { const r = fg.getBoundingClientRect(); return { x: (e.clientX - r.left) * (fg.width / r.width), y: (e.clientY - r.top) * (fg.height / r.height), k: fg.width / r.width }; };
  const stroke = (a, b) => {
    const c = photo.mask.getContext('2d');
    c.globalCompositeOperation = brushMode === 'erase' ? 'destination-out' : 'source-over';
    c.strokeStyle = '#fff'; c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = brushSize * b.k;
    c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x + 0.01, b.y); c.stroke();
    c.globalCompositeOperation = 'source-over';
  };
  fg.addEventListener('pointerdown', e => { if (brushMode === 'off') return; drawing = true; fg.setPointerCapture(e.pointerId); last = pos(e); stroke(last, last); drawFg(); });
  fg.addEventListener('pointermove', e => { if (!drawing) return; const p = pos(e); stroke(last, p); last = p; drawFg(); });
  const end = () => { if (!drawing) return; drawing = false; photo.maskChanged = true; saveMaskLocal(); markPhotoDirty(); };
  fg.addEventListener('pointerup', end); fg.addEventListener('pointercancel', end);

  // 3D画面のドラッグで向きを合わせる（Shift+ドラッグで前後左右に移動）、ホイールで画角
  const cv = renderer.domElement;
  let drag = null;
  cv.addEventListener('pointerdown', e => { if (!photoOn()) return; if (handlePick(e)) return; drag = { x: e.clientX, y: e.clientY, shift: e.shiftKey }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    if (!drag || !photoOn()) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    const p = state.photo, w = cv.clientWidth;
    if (drag.shift) { p.side = +(p.side - dx * 0.05).toFixed(2); p.fwd = +(p.fwd + dy * 0.05).toFixed(2); }
    else {
      const hf = 2 * Math.atan(Math.tan((photoCam.fov * Math.PI) / 360) * photoCam.aspect) * 180 / Math.PI;
      p.heading = +(((p.heading - dx * (hf / w)) % 360 + 360) % 360).toFixed(2);
      p.pitch = +Math.max(-30, Math.min(30, p.pitch + dy * (photoCam.fov / cv.clientHeight))).toFixed(2);
    }
    refreshPhotoForm(); updatePhotoCam();
  });
  cv.addEventListener('pointerup', () => { if (drag) { drag = null; markPhotoDirty(); } });
  cv.addEventListener('wheel', e => {
    if (!photoOn()) return;
    e.preventDefault();
    state.photo.fov = +Math.max(20, Math.min(120, state.photo.fov * (e.deltaY > 0 ? 1.02 : 0.98))).toFixed(2);
    refreshPhotoForm(); updatePhotoCam(); markPhotoDirty();
  }, { passive: false });
  controls.addEventListener('start', () => { if (photoOn()) controls.enabled = false; });
}

function setBrush(m) {
  brushMode = m;
  controls.enabled = !photoOn();
  refreshPhotoForm(); drawFg(); layoutPhoto();
}
function saveMaskLocal() { if (photo.mask) idbSet('mask', photo.mask.toDataURL('image/png')); }

/** スクショのブラウザ枠（上部のタブ・ブックマークバー）を自動で切る */
function autoCrop(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, img.width, Math.min(img.height, 260)).data;
  // 横一列がほぼ同じ明るい色の行（ブラウザのUI）が続く範囲を上から探す
  let top = 0;
  for (let y = 0; y < Math.min(img.height, 260); y++) {
    let sum = 0, sum2 = 0, n = 0;
    for (let x = 0; x < img.width; x += 7) {
      const i = (y * img.width + x) * 4; const v = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += v; sum2 += v * v; n++;
    }
    const mean = sum / n, varc = sum2 / n - mean * mean;
    if (mean > 200 && varc < 1600) top = y + 1;
  }
  return { top: top > 20 ? top + 2 : 0, bottom: 0, left: 0, right: 0 };
}

/** 合成画像（写真＋建物＋前景）を写真の解像度で書き出す */
function compositeCanvas(maxW = null) {
  const W0 = photo.cropped.width, H0 = photo.cropped.height;
  const s = maxW ? Math.min(1, maxW / W0) : 1;
  const W = Math.round(W0 * s), H = Math.round(H0 * s);
  const cam = photoCam.clone(); updatePhotoCam(cam, W / H, false);
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
  r.setSize(W, H); r.setClearColor(0x000000, 0);
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = renderer.toneMapping; r.toneMappingExposure = renderer.toneMappingExposure;
  r.render(scene, cam);
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const c = out.getContext('2d');
  c.drawImage(renderBase(W, H, cam), 0, 0);
  c.drawImage(r.domElement, 0, 0);
  // 前景（マスク部分の写真）を上に重ねる
  const fg = document.createElement('canvas'); fg.width = W; fg.height = H;
  const f = fg.getContext('2d');
  f.drawImage(photo.cropped, 0, 0, W, H); f.globalCompositeOperation = 'destination-in'; f.drawImage(photo.mask, 0, 0, W, H);
  c.drawImage(fg, 0, 0);
  r.dispose(); r.forceContextLoss();
  return out;
}
function exportComposite() {
  if (!photoOn()) { toast('写真合成をONにしてください', 'err'); return; }
  const out = compositeCanvas();
  const c = out.getContext('2d');
  const fs = Math.max(14, Math.round(out.width / 90));
  c.font = `700 ${fs}px ${FONT}`; c.textBaseline = 'bottom';
  const label = `${state.site.name}　出店イメージ（合成）`;
  const w = c.measureText(label).width;
  c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, out.height - fs * 2, w + fs * 1.6, fs * 2);
  c.fillStyle = '#fff'; c.fillText(label, fs * 0.8, out.height - fs * 0.5);
  c.font = `400 ${Math.round(fs * 0.75)}px ${FONT}`; c.textAlign = 'right'; c.fillStyle = 'rgba(255,255,255,0.9)';
  c.fillText('背景：Google ストリートビュー　※建物はイメージ', out.width - fs * 0.6, out.height - fs * 0.4);
  download(out.toDataURL('image/jpeg', 0.92), fname('jpg').replace('.jpg', '_合成.jpg'));
}

async function restorePhotoLocal() {
  const d = await idbGet('photo');
  if (!d) { refreshPhotoForm(); return; }
  const m = await idbGet('mask');
  await setPhoto(d, { maskUrl: m, markChanged: false }).catch(() => {});
  resize();
}


// ---------- 外観アレンジ：写真の壁を塗り直す ----------
const maskScene = new THREE.Scene();
let maskMesh = null;
let maskRenderer = null;
function rebuildMaskMesh() {
  if (maskMesh) { maskScene.remove(maskMesh); maskMesh.geometry.dispose(); maskMesh = null; }
  if (!current.info || !current.pts.length) return;
  const shape = new THREE.Shape(current.pts.map(p => new THREE.Vector2(p.x, p.n)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: current.info.H + (+state.photo.roofExtra || 0), bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  maskMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  maskScene.add(maskMesh);
}
const isArrange = () => photoOn() && state.photo.mode === 'arrange';

/** 写真（＋外観アレンジなら壁を塗り直したもの）を W×H で作る */
function renderBase(W, H, cam) {
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const c = out.getContext('2d');
  c.drawImage(photo.cropped, 0, 0, W, H);
  if (!isArrange() || !maskMesh || !(state.photo.paint > 0)) return out;
  if (!maskRenderer) { maskRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); maskRenderer.setClearColor(0x000000, 0); }
  maskRenderer.setSize(W, H, false);
  maskRenderer.render(maskScene, cam);
  // 壁の色に塗り直した写真（窓や凹凸の明暗は残す）
  const t = document.createElement('canvas'); t.width = W; t.height = H;
  const tc = t.getContext('2d');
  tc.filter = `grayscale(1) brightness(${state.photo.bright}) contrast(${state.photo.contrast})`;
  tc.drawImage(photo.cropped, 0, 0, W, H);
  tc.filter = 'none';
  tc.globalCompositeOperation = 'multiply';
  tc.fillStyle = design().wall.color || '#ffffff'; tc.fillRect(0, 0, W, H);
  tc.globalCompositeOperation = 'destination-in';
  tc.filter = `blur(${Math.max(0.5, W / 1600)}px)`;
  tc.drawImage(maskRenderer.domElement, 0, 0, W, H);
  tc.filter = 'none';
  c.globalAlpha = state.photo.paint;
  c.drawImage(t, 0, 0);
  c.globalAlpha = 1;
  return out;
}

let bgQueued = false;
function schedulePhotoBg() {
  if (bgQueued || !photo.cropped) return;
  bgQueued = true;
  requestAnimationFrame(() => {
    bgQueued = false;
    if (!photo.cropped) return;
    const bg = $('photoBg');
    // 画面表示は表示サイズに合わせて軽くする
    const scale = Math.min(1, (bg.clientWidth * Math.min(2, devicePixelRatio || 1)) / photo.cropped.width) || 1;
    const W = Math.max(64, Math.round(photo.cropped.width * scale)), H = Math.max(36, Math.round(photo.cropped.height * scale));
    const cam = photoCam.clone(); updatePhotoCam(cam, W / H, false);
    const base = renderBase(W, H, cam);
    bg.width = W; bg.height = H; bg.getContext('2d').drawImage(base, 0, 0);
  });
}

// ---------- 建物の形を自動で探す（OpenStreetMap） ----------
let candidates = []; // {id, ll:[{lat,lng}], tags}
let candGroup = null;
let picking = false;
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

async function fetchBuildings(lat, lng, r = 150) {
  const q = `[out:json][timeout:25];(way["building"](around:${r},${lat},${lng});relation["building"](around:${r},${lat},${lng}););out geom;`;
  let lastErr;
  for (const url of OVERPASS) {
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      return (j.elements || []).map(e => {
        let geom = e.geometry;
        if (!geom && e.members) geom = (e.members.find(m => m.role === 'outer' && m.geometry) || {}).geometry;
        if (!geom || geom.length < 4) return null;
        const ll = geom.map(g => ({ lat: g.lat, lng: g.lon }));
        if (Math.abs(ll[0].lat - ll[ll.length - 1].lat) < 1e-9 && Math.abs(ll[0].lng - ll[ll.length - 1].lng) < 1e-9) ll.pop();
        return { id: `${e.type}/${e.id}`, ll, tags: e.tags || {} };
      }).filter(Boolean);
    } catch (e) { lastErr = e; }
  }
  throw new Error('建物データを取得できませんでした（' + (lastErr?.message || '通信エラー') + '）');
}

/** カメラから見て正面にある建物を選ぶ */
function pickByView(cands) {
  const p = state.photo, cam = { lat: p.lat, lng: p.lng };
  const h = (p.heading * Math.PI) / 180;
  const dir = { x: Math.sin(h), n: Math.cos(h) };
  let best = null;
  for (const c of cands) {
    const pts = c.ll.map(q => project(q.lat, q.lng, cam));
    // 視線（画面中央）との交点までの距離
    let hit = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const ex = b.x - a.x, en = b.n - a.n;
      const den = dir.x * en - dir.n * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = (a.x * en - a.n * ex) / den, u = (a.x * dir.n - a.n * dir.x) / den;
      if (t > 0 && u >= 0 && u <= 1) hit = Math.min(hit, t);
    }
    const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length, cn = pts.reduce((s, q) => s + q.n, 0) / pts.length;
    const ang = Math.abs(Math.atan2(cx * dir.n - cn * dir.x, cx * dir.x + cn * dir.n));
    const score = hit < Infinity ? hit : 1000 + ang * 200 + Math.hypot(cx, cn);
    if (!best || score < best.score) best = { c, score };
  }
  return best?.c || null;
}

function applyCandidate(c) {
  state.site.mode = 'coords';
  state.site.coordsText = c.ll.map(q => `${q.lat.toFixed(7)}, ${q.lng.toFixed(7)}`).join('\n');
  state.site.frontEdge = -1;
  const lv = parseInt(c.tags['building:levels'], 10);
  const ht = parseFloat(c.tags.height);
  if (lv > 0) state.site.floors = lv;
  if (ht > 0) state.site.floorHeight = +(ht / (state.site.floors || 1)).toFixed(2);
  refreshForm();
  rebuild(false);
  // 正面はカメラに一番向いている辺
  chooseFrontFacingCamera();
  const info = `建物を選択：${c.tags.name || c.id}${lv > 0 ? `（${lv}階）` : '（階数不明→物件欄で調整）'}`;
  $('findMsg').textContent = info;
  toast(info);
}

function chooseFrontFacingCamera() {
  if (!current.info || state.photo.lat == null) return;
  const q = project(state.photo.lat, state.photo.lng, current.origin);
  const cam = new THREE.Vector3(q.x, 0, -q.n);
  let best = -1, bi = 0;
  edgeList(current.pts).forEach((e, i) => {
    const mid = new THREE.Vector3((e.p.x + e.q.x) / 2, 0, -(e.p.n + e.q.n) / 2);
    const nrm = new THREE.Vector3(e.dn, 0, e.dx).normalize();
    const to = cam.clone().sub(mid);
    const dist = to.length(); to.normalize();
    const facing = nrm.dot(to); // 1 に近いほどカメラを向いている
    const score = facing * Math.min(1, e.len / 6) - dist * 0.001;
    if (facing > 0 && score > best) { best = score; bi = i; }
  });
  state.site.frontEdge = bi;
  rebuild(false);
}

async function findBuilding() {
  const p = state.photo;
  if (p.lat == null) { toast('先にストリートビューのURLを貼ってください', 'err'); return; }
  await busy('周辺の建物を探しています…', async () => {
    candidates = await fetchBuildings(p.lat, p.lng);
    if (!candidates.length) throw new Error('周辺に建物データがありません。座標を手入力してください');
    const c = pickByView(candidates);
    if (c) applyCandidate(c);
    showCandidates(true);
    $('findMsg').textContent += ` ／ 周辺 ${candidates.length}棟。違う建物なら「写真で選び直す」`;
  });
}

/** 候補の建物の輪郭を写真の上に表示 */
function showCandidates(on) {
  if (candGroup) { scene.remove(candGroup); candGroup.traverse(o => o.geometry?.dispose?.()); candGroup = null; }
  if (!on || !candidates.length) return;
  const origin = current.origin || { lat: state.photo.lat, lng: state.photo.lng };
  candGroup = new THREE.Group();
  const H0 = 8;
  for (const c of candidates) {
    const pts = c.ll.map(q => project(q.lat, q.lng, origin));
    const pos = [];
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      pos.push(a.x, 0.05, -a.n, b.x, 0.05, -b.n, a.x, H0, -a.n, b.x, H0, -b.n, a.x, 0.05, -a.n, a.x, H0, -a.n);
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.85, depthTest: false }));
    line.renderOrder = 20;
    // クリック判定用（見えない立体）
    const shape = new THREE.Shape(pts.map(q => new THREE.Vector2(q.x, q.n)));
    const eg = new THREE.ExtrudeGeometry(shape, { depth: H0, bevelEnabled: false }); eg.rotateX(-Math.PI / 2);
    const hitMesh = new THREE.Mesh(eg, new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
    hitMesh.userData.cand = c;
    candGroup.add(line, hitMesh);
  }
  scene.add(candGroup);
  setTimeout(() => { if (!picking) showCandidates(false); }, 4000);
}

function startPicking() {
  if (!candidates.length) { toast('先に「建物を自動で探す」を押してください', 'err'); return; }
  picking = true;
  showCandidates(true);
  $('pickBtn').classList.add('primary');
  toast('写真の中の建物をクリックしてください（水色の線が建物データ）');
}
function handlePick(e) {
  if (!picking || !candGroup) return false;
  const cv = renderer.domElement, r = cv.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, photoCam);
  const hits = ray.intersectObjects(candGroup.children.filter(o => o.isMesh));
  picking = false; $('pickBtn').classList.remove('primary');
  if (!hits.length) { toast('建物が見つかりませんでした。もう一度「写真で選び直す」', 'err'); showCandidates(false); return true; }
  applyCandidate(hits[0].object.userData.cand);
  showCandidates(false);
  return true;
}

// ---------- 起動 ----------
load();
refreshForm();
bindSite();
bindPhoto();
resize();
rebuild(true, false);
renderShareStatus();
animate();
restorePhotoLocal();
(async () => {
  if (!gh.isReady(ghCfg)) {
    if (new URLSearchParams(location.search).get('p')) toast('共有リンクの物件を開くには「接続設定」で共有リポジトリに接続してください', 'err');
    return;
  }
  await loadTemplatesShared(false).catch(() => {});
  const p = new URLSearchParams(location.search).get('p');
  if (p && p !== shared.id) await openShared(p).catch(() => {});
})();
window.__app = { applyCandidate, pickByView, findBuilding, photo, setPhoto, updatePhotoCam, exportComposite, compositeCanvas, state, templates: () => templates, setView, rebuild, exportSheet, applyLighting, gh, shared: () => shared };
