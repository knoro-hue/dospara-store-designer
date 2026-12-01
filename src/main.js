import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { parseCoords, toLocal, rectLocal, edges as edgeList } from './geo.js';
import { buildStore, edgeLabels, parseFloors } from './builder.js';
import defaultTemplates from '../data/templates.json';

const ELEMENTS = [
  ['wall', '外壁・上部帯'], ['signBand', 'ロゴ看板'], ['subPanel', 'デジタル✚ドック'], ['roofSign', '屋上看板'],
  ['glass', 'ガラス面'], ['entrance', '入口'], ['canopy', '庇・風除室'], ['sideSign', '側面看板'],
  ['bladeSign', '袖看板'], ['poleSign', 'ポール看板'], ['windowBanner', '窓ポスター'], ['nobori', 'のぼり'],
  ['parking', '駐車場'],
];
const LS_KEY = 'dospara-store-designer:v1';
const $ = id => document.getElementById(id);

// ---------- 状態 ----------
const SAMPLE = `35.68500, 139.70000
35.68500, 139.70028
35.68478, 139.70031
35.68476, 139.70002`;

let templates = structuredClone(defaultTemplates.templates);
let state = {
  site: {
    name: '候補物件（サンプル）', signName: '', mode: 'coords', coordsText: SAMPLE, rectW: 24, rectD: 20,
    floors: 1, floorHeight: 6, storeFloors: '1', frontEdge: -1, parking: 'auto',
  },
  mix: Object.fromEntries(ELEMENTS.map(([k]) => [k, 'photo-koriyama'])),
  showLabels: true,
};

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (s) {
      // お手本の版が変わったら初期データに戻す（物件の入力は残す）
      const sameVer = s.tv === defaultTemplates.version;
      if (sameVer && s.templates?.length) templates = s.templates;
      if (s.state) state = { ...state, ...s.state, site: { ...state.site, ...s.state.site }, mix: sameVer ? { ...state.mix, ...s.state.mix } : state.mix };
    }
  } catch (e) { /* 保存領域が使えない環境 */ }
}
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ tv: defaultTemplates.version, templates, state })); } catch (e) { /* 無視 */ }
}

// ---------- 3D ----------
const canvasWrap = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
canvasWrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#dfe8ef');
scene.fog = new THREE.Fog('#dfe8ef', 180, 420);
const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;

scene.add(new THREE.HemisphereLight('#ffffff', '#9aa38f', 1.1));
const sun = new THREE.DirectionalLight('#ffffff', 2.2);
sun.position.set(-40, 70, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshStandardMaterial({ color: '#cfd5c6', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);

let current = { root: null, labels: null, info: null, pts: [] };

function resize() {
  const w = canvasWrap.clientWidth, h = canvasWrap.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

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
  // 看板の店名は物件側で上書き
  if ((state.site.signName || '').trim()) d.signBand = { ...d.signBand, subText: state.site.signName.trim() };
  return d;
}

function rebuild(resetCam = false) {
  const { pts, err } = getPts();
  $('err').textContent = err;
  if (current.root) { scene.remove(current.root); dispose(current.root); }
  if (current.labels) { scene.remove(current.labels); dispose(current.labels); }
  current = { root: null, labels: null, info: null, pts };
  if (!pts.length) { renderInfo(); return; }

  // 正面の辺：未指定なら最長辺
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

  const R = Math.max(...pts.map(p => Math.hypot(p.x, p.n))) + 25;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -R * 1.6;
  sun.shadow.camera.right = sun.shadow.camera.top = R * 1.6;
  sun.shadow.camera.updateProjectionMatrix();
  renderFrontOptions(es);
  renderInfo();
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

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

// ---------- UI ----------
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  kids.flat().forEach(c => e.append(c));
  return e;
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
    const v = a === b ? `${a}` : `${a}-${b}`;
    sel.append(el('option', { value: v, textContent: a === b ? `${a}F` : `${a}〜${b}F` }));
  }
  const [fa, fb] = parseFloors(state.site.storeFloors, n);
  state.site.storeFloors = fa === fb ? `${fa}` : `${fa}-${fb}`;
  sel.value = state.site.storeFloors;
}

function renderMix() {
  const box = $('mix');
  box.innerHTML = '';
  for (const [k, label] of ELEMENTS) {
    const sel = el('select', { on: { change: e => { state.mix[k] = e.target.value; rebuild(); } } },
      templates.map(t => el('option', { value: t.id, textContent: t.name })));
    sel.value = state.mix[k];
    if (!templates.find(t => t.id === state.mix[k])) { sel.value = templates[0].id; state.mix[k] = templates[0].id; }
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
  showTemplate();
}

function showTemplate() {
  const t = templates.find(x => x.id === $('tmplSel').value);
  $('tmplJson').value = t ? JSON.stringify(t, null, 2) : '';
  $('tmplMsg').textContent = '';
}

function renderInfo() {
  const i = current.info;
  if (!i) { $('info').innerHTML = ''; return; }
  const mixNames = ELEMENTS.map(([k, l]) => `${l}：${(templates.find(t => t.id === state.mix[k]) || {}).name || '-'}`);
  $('info').innerHTML = `
    <div><b>建築面積</b> ${i.area.toFixed(1)}㎡（${i.tsubo.toFixed(1)}坪）</div>
    <div><b>売場（${i.fa === i.fb ? i.fa + 'F' : i.fa + '〜' + i.fb + 'F'}）</b> 約${i.floorAreaStore.toFixed(0)}㎡（${(i.floorAreaStore / 3.30579).toFixed(0)}坪）</div>
    <div><b>正面</b> 辺${i.front + 1}・${i.frontLen.toFixed(1)}m ／ <b>高さ</b> ${i.H.toFixed(1)}m</div>
    <div><b>外周</b> ${i.perim.toFixed(1)}m ／ <b>駐車</b> ${i.usePark ? i.stalls + '台（正面のみ・目安）' : 'なし'}</div>
    <details><summary>お手本の組み合わせ</summary>${mixNames.join('<br>')}</details>`;
  $('rectBox').style.display = state.site.mode === 'rect' ? '' : 'none';
  $('coordBox').style.display = state.site.mode === 'coords' ? '' : 'none';
}

function bindSite() {
  const s = state.site;
  const bind = (id, key, num = false, rebuildCam = false) => {
    const e = $(id);
    e.value = s[key];
    e.addEventListener(e.tagName === 'TEXTAREA' || e.type === 'text' ? 'input' : 'change', () => {
      s[key] = num ? +e.value : e.value;
      if (key === 'coordsText' || key === 'mode' || key === 'rectW' || key === 'rectD') s.frontEdge = -1;
      if (key === 'floors') renderFloorsOptions();
      rebuild(rebuildCam);
    });
  };
  bind('siteName', 'name');
  bind('signName', 'signName');
  bind('coords', 'coordsText', false, true);
  bind('rectW', 'rectW', true, true);
  bind('rectD', 'rectD', true, true);
  bind('floors', 'floors', true);
  bind('floorHeight', 'floorHeight', true);
  bind('parking', 'parking');
  document.querySelectorAll('input[name=mode]').forEach(r => {
    r.checked = r.value === s.mode;
    r.addEventListener('change', () => { s.mode = r.value; s.frontEdge = -1; rebuild(true); });
  });
  $('storeFloors').addEventListener('change', e => { s.storeFloors = e.target.value; rebuild(); });
  $('frontEdge').addEventListener('change', e => { s.frontEdge = +e.target.value; rebuild(true); });
  $('mixAll').addEventListener('change', e => {
    if (!e.target.value) return;
    for (const [k] of ELEMENTS) state.mix[k] = e.target.value;
    e.target.value = '';
    renderMix(); rebuild();
  });
  $('labels').checked = state.showLabels;
  $('labels').addEventListener('change', e => { state.showLabels = e.target.checked; if (current.labels) current.labels.visible = e.target.checked; save(); });
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

  // お手本の編集
  $('tmplSel').addEventListener('change', showTemplate);
  $('tmplApply').addEventListener('click', () => {
    try {
      const t = JSON.parse($('tmplJson').value);
      if (!t.id || !t.name) throw new Error('id と name は必須です');
      const i = templates.findIndex(x => x.id === $('tmplSel').value);
      templates[i] = { ...templates[i], ...t };
      renderMix(); $('tmplSel').value = t.id; showTemplate(); rebuild();
      $('tmplMsg').textContent = '反映しました';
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
    const id = $('tmplSel').value;
    if (!confirm('このお手本を削除しますか？')) return;
    templates = templates.filter(t => t.id !== id);
    renderMix(); rebuild();
  });
  $('tmplReset').addEventListener('click', () => {
    if (!confirm('お手本を初期状態（templates.json）に戻しますか？')) return;
    templates = structuredClone(defaultTemplates.templates); renderMix(); rebuild();
  });

  // 入出力
  $('pngBtn').addEventListener('click', () => download(renderer.domElement.toDataURL('image/png'), fname('png')));
  $('sheetBtn').addEventListener('click', exportSheet);
  $('glbBtn').addEventListener('click', exportGLB);
  $('saveProj').addEventListener('click', () => downloadText(JSON.stringify({ kind: 'dospara-site', version: 1, site: state.site, mix: state.mix }, null, 2), fname('json')));
  $('loadProj').addEventListener('change', e => readFile(e, j => {
    if (j.kind !== 'dospara-site') throw new Error('物件JSONではありません');
    state.site = { ...state.site, ...j.site }; state.mix = { ...state.mix, ...j.mix };
    refreshForm(); rebuild(true);
  }));
  $('saveTmpl').addEventListener('click', () => downloadText(JSON.stringify({ version: defaultTemplates.version, note: defaultTemplates.note, templates }, null, 2), 'templates.json'));
  $('loadTmpl').addEventListener('change', e => readFile(e, j => {
    if (!Array.isArray(j.templates)) throw new Error('templates.json ではありません');
    templates = j.templates; renderMix(); rebuild();
  }));
}

function refreshForm() {
  const s = state.site;
  $('siteName').value = s.name; $('signName').value = s.signName || ''; $('coords').value = s.coordsText; $('rectW').value = s.rectW; $('rectD').value = s.rectD;
  $('floors').value = s.floors; $('floorHeight').value = s.floorHeight; $('parking').value = s.parking;
  document.querySelectorAll('input[name=mode]').forEach(r => { r.checked = r.value === s.mode; });
  renderFloorsOptions(); renderMix();
}

function readFile(e, fn) {
  const f = e.target.files[0];
  if (!f) return;
  f.text().then(t => { try { fn(JSON.parse(t)); } catch (err) { alert('読み込めませんでした：' + err.message); } });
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
  const cam = new THREE.PerspectiveCamera(40, W / Hh, 0.5, 2000);
  const ctl = { target: new THREE.Vector3(), update() { cam.lookAt(this.target); } };
  const rt = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  rt.setSize(W, Hh); rt.shadowMap.enabled = true; rt.shadowMap.type = THREE.PCFSoftShadowMap;
  rt.toneMapping = renderer.toneMapping; rt.toneMappingExposure = renderer.toneMappingExposure;
  const labelsVis = current.labels.visible; current.labels.visible = false;
  const shots = [['front', '正面（斜め）'], ['eye', '正面（目線）'], ['right', '右側面'], ['bird', '俯瞰']].map(([v, t]) => {
    setView(v, cam, ctl); rt.render(scene, cam);
    const img = document.createElement('canvas'); img.width = W; img.height = Hh;
    img.getContext('2d').drawImage(rt.domElement, 0, 0);
    return [img, t];
  });
  rt.dispose(); current.labels.visible = labelsVis;
  const pad = 24, head = 120, foot = 150;
  const out = document.createElement('canvas');
  out.width = W * 2 + pad * 3; out.height = head + Hh * 2 + pad * 3 + foot;
  const c = out.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
  c.fillStyle = '#1f5fd6'; c.fillRect(0, 0, out.width, 10);
  c.fillStyle = '#111'; c.font = '700 40px "Noto Sans JP","Yu Gothic","Meiryo",sans-serif';
  c.fillText(`${state.site.name}　店舗外観イメージ`, pad, 70);
  c.font = '400 22px "Noto Sans JP","Yu Gothic","Meiryo",sans-serif'; c.fillStyle = '#555';
  c.fillText(`作成日 ${new Date().toLocaleDateString('ja-JP')}　※ イメージです。実際の設計・看板仕様は別途確認してください。`, pad, 105);
  shots.forEach(([img, t], i) => {
    const x = pad + (i % 2) * (W + pad), y = head + pad + Math.floor(i / 2) * (Hh + pad);
    c.drawImage(img, x, y);
    c.fillStyle = 'rgba(0,0,0,0.65)'; c.fillRect(x, y, 200, 40);
    c.fillStyle = '#fff'; c.font = '700 22px "Noto Sans JP","Yu Gothic","Meiryo",sans-serif'; c.fillText(t, x + 12, y + 28);
  });
  const i = current.info;
  const lines = [
    `建築面積 ${i.area.toFixed(1)}㎡（${i.tsubo.toFixed(1)}坪）／ 売場 ${i.fa === i.fb ? i.fa + 'F' : i.fa + '〜' + i.fb + 'F'} 約${i.floorAreaStore.toFixed(0)}㎡ ／ ${i.floors}階建・高さ${i.H.toFixed(1)}m ／ 正面 ${i.frontLen.toFixed(1)}m ／ 駐車 ${i.usePark ? i.stalls + '台（目安）' : 'なし'}`,
    new Set(ELEMENTS.map(([k]) => state.mix[k])).size === 1
      ? 'お手本：' + ((templates.find(t => t.id === state.mix.wall) || {}).name || '')
      : 'お手本：' + ELEMENTS.map(([k, l]) => `${l}=${((templates.find(t => t.id === state.mix[k]) || {}).name || '').replace(/（.*?）/, '')}`).join('　'),
  ];
  c.fillStyle = '#222'; c.font = '400 22px "Noto Sans JP","Yu Gothic","Meiryo",sans-serif';
  const fy = head + Hh * 2 + pad * 3 + 40;
  lines.forEach((l, k) => wrapText(c, l, pad, fy + k * 34, out.width - pad * 2, 30));
  download(out.toDataURL('image/png'), fname('png').replace('.png', '_上申用.png'));
  setView('front');
}
function wrapText(c, text, x, y, maxW, lh) {
  let line = '';
  for (const ch of text) {
    if (c.measureText(line + ch).width > maxW) { c.fillText(line, x, y); line = ch; y += lh; } else line += ch;
  }
  c.fillText(line, x, y);
}

function exportGLB() {
  if (!current.root) return;
  new GLTFExporter().parse(current.root, glb => {
    const u = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
    download(u, fname('glb')); setTimeout(() => URL.revokeObjectURL(u), 2000);
  }, err => alert('GLB出力に失敗しました：' + err), { binary: true });
}

// ---------- 起動 ----------
load();
refreshForm();
bindSite();
resize();
rebuild(true);
animate();
window.__app = { state, templates: () => templates, setView, rebuild, exportSheet };
