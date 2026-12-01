import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { parseCoords, toLocal, rectLocal, edges as edgeList } from './geo.js';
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
    }
  } catch (e) { /* 保存領域が使えない環境 */ }
}
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ tv: defaultTemplates.version, templates, state, shared })); } catch (e) { /* 無視 */ }
}

// ---------- 3D ----------
const canvasWrap = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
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
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshStandardMaterial({ color: '#cdd3c4', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);

let current = { root: null, labels: null, info: null, pts: [] };

function resize() {
  const w = canvasWrap.clientWidth, h = canvasWrap.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

function applyLighting() {
  const n = state.night;
  scene.background = n ? SKY_NIGHT : SKY_DAY;
  scene.fog = new THREE.Fog(n ? '#1a2236' : '#e2e9ee', 200, 600);
  hemi.intensity = n ? 0.12 : 1.0;
  sun.intensity = n ? 0.0 : 2.4;
  sun.castShadow = !n;
  scene.environmentIntensity = n ? 0.08 : 0.35;
  ground.material.color.set(n ? '#3a3f46' : '#cdd3c4');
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
  return { pts: toLocal(ll).pts, err: '' };
}

function design() {
  const byId = Object.fromEntries(templates.map(t => [t.id, t]));
  const d = {};
  for (const [k] of ELEMENTS) d[k] = (byId[state.mix[k]] || templates[0])[k];
  if ((state.site.signName || '').trim()) d.signBand = { ...d.signBand, subText: state.site.signName.trim() };
  return d;
}

function rebuild(resetCam = false, markDirty = true) {
  const { pts, err } = getPts();
  $('err').textContent = err;
  if (current.root) { scene.remove(current.root); dispose(current.root); }
  if (current.labels) { scene.remove(current.labels); dispose(current.labels); }
  current = { root: null, labels: null, info: null, pts };
  if (markDirty && shared.id) { shared.dirty = true; renderShareStatus(); }
  if (!pts.length) { renderInfo(); return; }

  const es = edgeList(pts);
  if (state.site.frontEdge < 0 || state.site.frontEdge >= es.length) {
    state.site.frontEdge = es.reduce((b, e, i) => (e.len > es[b].len ? i : b), 0);
  }
  const { root, info } = buildStore(pts, state.site, design());
  current.root = root; current.info = info;
  scene.add(root);
  current.labels = edgeLabels(pts, state.site.frontEdge, info.H);
  current.labels.visible = state.showLabels;
  scene.add(current.labels);

  const R = Math.max(...pts.map(p => Math.hypot(p.x, p.n))) + 30;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -R * 1.5;
  sun.shadow.camera.right = sun.shadow.camera.top = R * 1.5;
  sun.shadow.camera.far = 400;
  sun.shadow.camera.updateProjectionMatrix();
  renderFrontOptions(es);
  renderInfo();
  applyLighting();
  if (resetCam) setView('front');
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
  controls.update();
  renderer.render(scene, camera);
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
    site: state.site, mix: state.mix,
    templatesUsed: templates.filter(t => used.includes(t.id)),
    updatedAt: new Date().toISOString(), updatedBy: ghCfg.user || '',
  };
}
function openProjectData(j) {
  if (j.kind !== 'dospara-site') throw new Error('物件データではありません');
  state.site = { ...newSite(), ...j.site };
  state.mix = { ...state.mix, ...j.mix };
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
    // サムネイル
    try {
      const png = renderView('front', 480, 300).toDataURL('image/png').split(',')[1];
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
    const pngs = new Map(files.filter(f => f.name.endsWith('.png')).map(f => [f.name.replace(/\.png$/, ''), f]));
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
    const t = await gh.getFile(ghCfg, `${PROJECT_DIR}/${it.id}.png`);
    if (t) await gh.deleteFile(ghCfg, `${PROJECT_DIR}/${it.id}.png`, t.sha, `サムネイル削除：${name}`);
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

// ---------- 起動 ----------
load();
refreshForm();
bindSite();
resize();
rebuild(true, false);
renderShareStatus();
animate();
(async () => {
  if (!gh.isReady(ghCfg)) {
    if (new URLSearchParams(location.search).get('p')) toast('共有リンクの物件を開くには「接続設定」で共有リポジトリに接続してください', 'err');
    return;
  }
  await loadTemplatesShared(false).catch(() => {});
  const p = new URLSearchParams(location.search).get('p');
  if (p && p !== shared.id) await openShared(p).catch(() => {});
})();
window.__app = { state, templates: () => templates, setView, rebuild, exportSheet, applyLighting, gh, shared: () => shared };
