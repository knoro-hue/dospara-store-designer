// 物件の外形＋デザイン型から3D店舗を組み立てる
import * as THREE from 'three';
import { edges as edgeList, signedArea } from './geo.js';

const FONT = '"Noto Sans JP","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo",sans-serif';
const LOGO_FONT = '"Arial Black","Helvetica Neue","Arial","Noto Sans JP",sans-serif';
const PX_PER_M = 128;

// ---------- キャンバス・テクスチャ ----------
function canvasTex(wM, hM, draw, maxPx = 2048) {
  let w = Math.max(8, Math.round(wM * PX_PER_M)), h = Math.max(8, Math.round(hM * PX_PER_M));
  const s = Math.min(1, maxPx / Math.max(w, h));
  w = Math.round(w * s); h = Math.round(h * s);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function setFont(ctx, size, weight = 900, family = FONT, italic = false) {
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${Math.max(6, size)}px ${family}`;
}
function fitText(ctx, text, maxW, size, weight = 900, family = FONT, italic = false) {
  let s = size;
  setFont(ctx, s, weight, family, italic);
  while (ctx.measureText(text).width > maxW && s > 8) { s -= Math.max(1, s * 0.05); setFont(ctx, s, weight, family, italic); }
  return s;
}

/**
 * ドスパラのロゴ（Dospara / COMPUTER SHOP ドスパラ）を描く
 * onBlue=true：白文字＋縁取り、false：青文字
 */
function drawLogo(ctx, x, y, w, h, color, onBlue) {
  ctx.save();
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  // 上段：Dospara（斜体の太字）
  const topH = h * 0.6;
  const s = fitText(ctx, 'Dospara', w, topH * 1.25, 900, LOGO_FONT, true);
  const topW = ctx.measureText('Dospara').width;
  const tx = x + (w - topW) / 2, ty = y + topH;
  ctx.lineJoin = 'round';
  if (onBlue) {
    ctx.lineWidth = s * 0.16; ctx.strokeStyle = '#0d2f86'; ctx.strokeText('Dospara', tx, ty);
    ctx.lineWidth = s * 0.07; ctx.strokeStyle = '#7cc0ff'; ctx.strokeText('Dospara', tx, ty);
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillText('Dospara', tx + s * 0.03, ty + s * 0.03);
  }
  ctx.fillStyle = color; ctx.fillText('Dospara', tx, ty);
  // 下段：COMPUTER SHOP ＋ ドスパラ
  const bh = h * 0.3, by = y + h * 0.95;
  setFont(ctx, bh * 0.62, 700, LOGO_FONT);
  const cs = 'COMPUTER SHOP';
  const csW = ctx.measureText(cs).width;
  setFont(ctx, bh, 900, FONT, true);
  const kaW = ctx.measureText('ドスパラ').width;
  const total = csW + kaW + bh * 0.3;
  const k = Math.min(1, (w * 0.95) / total);
  const bx = x + (w - total * k) / 2;
  ctx.fillStyle = onBlue ? '#ffffff' : '#4a4f57';
  setFont(ctx, bh * 0.62 * k, 700, LOGO_FONT);
  ctx.fillText(cs, bx, by - bh * 0.05);
  setFont(ctx, bh * k, 900, FONT, true);
  ctx.fillStyle = onBlue ? '#ffffff' : color;
  if (onBlue) { ctx.lineWidth = bh * 0.12; ctx.strokeStyle = '#0d2f86'; ctx.strokeText('ドスパラ', bx + (csW + bh * 0.3) * k, by); }
  ctx.fillText('ドスパラ', bx + (csW + bh * 0.3) * k, by);
  ctx.restore();
}

/** デジタル✚ドック のパネル */
function drawDigitalDock(ctx, x, y, w, h, { text, sub, bg }) {
  ctx.save();
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
  const parts = (text || 'デジタル✚ドック').split('✚');
  const mainH = sub ? h * 0.42 : h * 0.6;
  setFont(ctx, mainH, 900);
  const plus = mainH * 0.85;
  const w1 = ctx.measureText(parts[0]).width, w2 = ctx.measureText(parts[1] || '').width;
  let total = w1 + w2 + (parts.length > 1 ? plus * 1.25 : 0);
  const k = Math.min(1, (w * 0.88) / total);
  setFont(ctx, mainH * k, 900);
  const tw1 = w1 * k, pl = plus * k;
  total = tw1 + w2 * k + (parts.length > 1 ? pl * 1.25 : 0);
  let cx = x + (w - total) / 2;
  const ty = y + (sub ? h * 0.52 : h * 0.68);
  ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.fillText(parts[0], cx, ty); cx += tw1;
  if (parts.length > 1) {
    // 黄色い十字（4つの四角＋中央の白）
    const px = cx + pl * 0.12, py = ty - mainH * k * 0.82, q = pl / 3;
    ctx.fillStyle = '#f2d22e';
    [[1, 0], [0, 1], [2, 1], [1, 2]].forEach(([i, j]) => ctx.fillRect(px + i * q + 1, py + j * q + 1, q - 2, q - 2));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px + q + 1, py + q + 1, q - 2, q - 2);
    cx += pl * 1.25;
    ctx.fillText(parts[1], cx, ty);
  }
  if (sub) {
    ctx.textAlign = 'center';
    fitText(ctx, sub, w * 0.9, h * 0.18, 700);
    ctx.fillText(sub, x + w / 2, y + h * 0.84);
  }
  ctx.restore();
}

/** 看板帯（青地 or 白地）のテクスチャ */
function bandTexture(wM, hM, sb, sub) {
  return canvasTex(wM, hM, (ctx, w, h) => {
    const onBlue = sb.style === 'blue';
    ctx.fillStyle = sb.color; ctx.fillRect(0, 0, w, h);
    if (onBlue) {
      ctx.fillStyle = '#4f9cf0'; ctx.fillRect(0, h * 0.86, w, h * 0.06);
      ctx.fillStyle = '#163f9e'; ctx.fillRect(0, h * 0.92, w, h * 0.08);
    }
    const hasTag = !!(sb.tagline && sb.tagline.trim());
    const hasSub = !!(sb.subText && sb.subText.trim());
    const logoH = hasTag ? h * 0.56 : hasSub ? h * 0.6 : h * 0.74;
    const usePanel = sub && sub.enabled && sub.placement === 'band';
    const logoAreaW = usePanel ? w * 0.52 : w;
    const lw = Math.min(logoAreaW * 0.9, logoH * 3.4);
    let lx = (logoAreaW - lw) / 2;
    if (sb.align === 'left' && !usePanel) lx = h * 0.3;
    drawLogo(ctx, lx, h * 0.05, lw, logoH, sb.logoColor, onBlue);
    if (sb.subText && sb.subText.trim()) {
      ctx.fillStyle = onBlue ? '#ffffff' : sb.logoColor; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      fitText(ctx, sb.subText, lw, h * 0.12, 700);
      ctx.fillText(sb.subText, lx + lw * 0.04, h * 0.82);
    }
    if (hasTag) {
      ctx.textBaseline = 'middle';
      fitText(ctx, sb.tagline, w * 0.9, h * 0.2, 700);
      const parts = sb.tagline.split(/(●)/);
      let tot = 0; parts.forEach(p => tot += ctx.measureText(p).width);
      let cx = (w - tot) / 2; ctx.textAlign = 'left';
      parts.forEach(p => { ctx.fillStyle = p === '●' ? sb.logoColor : (onBlue ? '#fff' : '#2b2f36'); ctx.fillText(p, cx, h * 0.8); cx += ctx.measureText(p).width; });
    }
    if (usePanel) drawDigitalDock(ctx, w * 0.55, h * 0.1, w * 0.42, h * 0.66, sub);
  });
}

/** 文字だけの看板 */
function textTexture(wM, hM, { bg, color, text, size = 0.6, weight = 900, align = 'center' }) {
  return canvasTex(wM, hM, (ctx, w, h) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.textAlign = align;
    fitText(ctx, text, w * 0.92, h * size, weight);
    ctx.fillText(text, align === 'left' ? h * 0.4 : w / 2, h * 0.54);
  });
}

/** 縦書き（のぼり・窓ポスター・袖看板） */
function verticalTexture(wM, hM, { color, textColor, text, border }) {
  return canvasTex(wM, hM, (ctx, w, h) => {
    ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
    if (border) { ctx.fillStyle = border; ctx.fillRect(0, 0, w * 0.1, h); }
    ctx.fillStyle = textColor; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (/^[\x20-\x7e]+$/.test(text)) {
      // 英字は横に寝かせて縦に流す
      ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(Math.PI / 2);
      fitText(ctx, text, h * 0.9, w * 0.6, 900);
      ctx.fillText(text, 0, 0); ctx.restore();
      return;
    }
    const chars = [...text];
    const cell = Math.min(w * 0.72, (h * 0.9) / chars.length);
    setFont(ctx, cell, 900);
    const top = (h - cell * chars.length) / 2 + cell / 2;
    chars.forEach((ch, i) => {
      ctx.save(); ctx.translate(w / 2 + (border ? w * 0.05 : 0), top + i * cell);
      if ('ーｰ-－'.includes(ch)) ctx.rotate(Math.PI / 2);
      ctx.fillText(ch, 0, 0); ctx.restore();
    });
  });
}

/** 側面のパネル看板 */
function sidePanelTexture(wM, hM, { title, items, color }) {
  return canvasTex(wM, hM, (ctx, w, h) => {
    ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    fitText(ctx, title, w * 0.9, h * 0.16, 900);
    ctx.fillText(title, w * 0.06, h * 0.13);
    const n = items.length || 1;
    const lh = (h * 0.7) / n;
    items.forEach((it, i) => {
      const y = h * 0.28 + lh * (i + 0.5);
      ctx.fillStyle = '#f2d22e'; ctx.beginPath(); ctx.arc(w * 0.1, y, lh * 0.2, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; fitText(ctx, it, w * 0.75, lh * 0.55, 800);
      ctx.fillText(it, w * 0.18, y);
    });
  });
}

/** 外壁の質感 */
const wallTexCache = new Map();
function wallTexture(finish) {
  if (wallTexCache.has(finish)) return wallTexCache.get(finish);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 256);
  let size = 3;
  if (finish === 'rib') {
    // 縦リブの金属サイディング（1枚=2m、リブ間隔25cm）
    size = 2;
    for (let i = 0; i < 8; i++) {
      const g = ctx.createLinearGradient(i * 32, 0, i * 32 + 32, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.10)'); g.addColorStop(0.15, 'rgba(255,255,255,0)');
      g.addColorStop(0.85, 'rgba(0,0,0,0.02)'); g.addColorStop(1, 'rgba(0,0,0,0.07)');
      ctx.fillStyle = g; ctx.fillRect(i * 32, 0, 32, 256);
    }
  } else if (finish === 'panel') {
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, 0, 256, 3); ctx.fillRect(0, 0, 3, 256);
  } else if (finish === 'tile') {
    size = 2;
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let i = 0; i < 256; i += 32) ctx.fillRect(0, i, 256, 2);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 256; i += 64) ctx.fillRect(i + (j % 2) * 32, j * 32, 2, 32);
  } else {
    size = 1.8;
    for (let i = 0; i < 3000; i++) { ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(1 / size, 1 / size);
  t.userData.cached = true;
  wallTexCache.set(finish, t);
  return t;
}

// ---------- 共通ヘルパー ----------
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...extra });
// 光る素材（夜景モードで明るくなる）
const lit = (tex, k = 0.3) => {
  const m = new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: k, roughness: 0.6 });
  m.userData.glow = k;
  return m;
};

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function plane(w, h, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(x, y, z);
  return m;
}
function flat(w, d, mat, x, y, z) {
  const m = plane(w, d, mat, x, y, z);
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
  return m;
}
const v3 = p => new THREE.Vector3(p.x, 0, -p.n);

/** 辺ごとのローカル座標系（x:辺方向 y:上 z:外向き） */
function edgeFrame(e) {
  const u = new THREE.Vector3(e.dx, 0, -e.dn).normalize();
  const nrm = new THREE.Vector3(e.dn, 0, e.dx).normalize();
  const g = new THREE.Group();
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, new THREE.Vector3(0, 1, 0), nrm));
  g.position.copy(v3(e.p));
  return { g, u, nrm };
}

function extrudeFootprint(pts, h, mats) {
  const shape = new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.n)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mats);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** 投光器（看板の上に腕を出して下向きのライト） */
function spotlights(G, x0, x1, y, z, spacing = 2.4) {
  const arm = std('#d8d8d8', { metalness: 0.5 });
  const head = std('#eeeeee', { metalness: 0.3, emissive: '#fff8e0', emissiveIntensity: 0.2 });
  head.userData.glow = 0.2;
  const n = Math.max(1, Math.floor((x1 - x0) / spacing));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    G.add(box(0.05, 0.3, 0.05, arm, x, y + 0.15, z));
    G.add(box(0.05, 0.05, 0.9, arm, x, y + 0.3, z + 0.45));
    const h = box(0.28, 0.16, 0.36, head, x, y + 0.28, z + 0.95);
    h.rotation.x = 0.5; G.add(h);
  }
}

/** 店舗使用階の文字列 "1" "2" "1-3" → [下, 上] */
export function parseFloors(s, total) {
  const m = String(s || '1').match(/(\d+)\s*(?:[-〜~]\s*(\d+))?/);
  let a = m ? +m[1] : 1, b = m && m[2] ? +m[2] : a;
  a = Math.min(Math.max(1, a), total); b = Math.min(Math.max(a, b), total);
  return [a, b];
}

/** 項目が足りないお手本でも動くように既定値を補う */
function normalize(d) {
  const def = {
    wall: { color: '#f3f4f5', upperColor: '#f3f4f5', finish: 'rib', apronColor: '#bdb9ae', topBand: { enabled: false, color: '#1f50c2', lineColor: '#5fb0f5', height: 1 } },
    signBand: { enabled: true, style: 'blue', color: '#1f5fd6', logoColor: '#ffffff', subText: '', tagline: '', height: 2, widthRatio: 1, align: 'center', spotlights: false },
    subPanel: { enabled: false, placement: 'band', text: 'デジタル✚ドック', sub: '', bg: '#5b7894' },
    glass: { ratio: 0.8, heightRatio: 0.7, mullion: 1.5, frameColor: '#dddddd', tint: '#9db3c1', transom: false, pillarEvery: 0, pillarColor: '#f3f4f5' },
    entrance: { position: 'center', width: 2.4 },
    canopy: { enabled: false, style: 'flat', depth: 1.2, color: '#1f5bd0', text: '', wrap: false },
    roofSign: { enabled: false, style: 'box', color: '#1f50c2', width: 10, height: 3.4, side: 'right', tagline: '' },
    bladeSign: { enabled: false, height: 6, width: 1, side: 'right', color: '#1f5bd0', text: 'ドスパラ' },
    poleSign: { enabled: false, height: 10, color: '#1f4fb8' },
    windowBanner: { enabled: false, texts: [], colors: ['#1f5bd0'], textColor: '#ffffff' },
    sideSign: { enabled: false, title: 'パソコン専門店', items: [], color: '#1f5bd0' },
    nobori: { enabled: false, texts: [], colors: ['#e60012'] },
    parking: { enabled: false, depth: 16, stallWidth: 2.5 },
  };
  const out = {};
  for (const k of Object.keys(def)) {
    out[k] = { ...def[k], ...(d[k] || {}) };
    if (k === 'wall') out.wall.topBand = { ...def.wall.topBand, ...((d.wall || {}).topBand || {}) };
  }
  if (!Array.isArray(out.windowBanner.colors) || !out.windowBanner.colors.length) out.windowBanner.colors = [out.windowBanner.color || '#1f5bd0'];
  if (!Array.isArray(out.nobori.colors) || !out.nobori.colors.length) out.nobori.colors = ['#e60012'];
  return out;
}

// ---------- 本体 ----------
/**
 * @param pts  外形 [{x,n}]（反時計回り, m）
 * @param site {floors, floorHeight, storeFloors, frontEdge, parking:'auto'|'on'|'off'}
 * @param dd   要素ごとのデザイン
 */
export function buildStore(pts, site, dd, opts = {}) {
  const root = new THREE.Group();
  if (pts.length < 3 || signedArea(pts) <= 0) return { root, info: null };
  const d = normalize(dd);

  const fh = Math.max(2.5, +site.floorHeight || 4);
  const floors = Math.max(1, Math.round(+site.floors || 1));
  const H = fh * floors;
  const [fa, fb] = parseFloors(site.storeFloors, floors);
  const sBottom = (fa - 1) * fh, sTop = fb * fh;
  const es = edgeList(pts);
  const nE = es.length;
  const fi = Math.min(Math.max(0, site.frontEdge | 0), nE - 1);
  const front = es[fi];
  const L = front.len;
  // skin=true：写真の建物を活かす「外観アレンジ」。建物本体は描かず、看板・帯・庇などだけを壁面に付ける
  const skin = !!opts.skin;

  // --- 建物本体 ---
  const roofMat = std('#9a9da1', { roughness: 0.95 });
  const mkWall = color => std(color, { map: wallTexture(d.wall.finish) });
  if (skin) {
    // 見えない建物（奥の看板が透けないよう奥行きだけ書き込む）
    const occ = extrudeFootprint(pts, H, new THREE.MeshBasicMaterial({ colorWrite: false }));
    occ.castShadow = false; occ.receiveShadow = false; occ.renderOrder = -1;
    root.add(occ);
  } else for (const p of [
    { y: 0, h: sBottom, mat: mkWall('#bdbcb6') },
    { y: sBottom, h: sTop - sBottom, mat: mkWall(d.wall.color) },
    { y: sTop, h: H - sTop, mat: mkWall(d.wall.upperColor || d.wall.color) },
  ]) {
    if (p.h <= 0.01) continue;
    const m = extrudeFootprint(pts, p.h, [roofMat, p.mat]);
    m.position.y = p.y;
    root.add(m);
  }
  const tb = d.wall.topBand;
  const frontTopBand = [];
  const parapetMat = std(d.wall.upperColor || d.wall.color);
  const topY = skin ? H : H + 0.6;
  for (const e of es) {
    const { g } = edgeFrame(e);
    if (!skin) {
      g.add(box(e.len, 0.6, 0.2, parapetMat, e.len / 2, H + 0.3, -0.1));
      for (let f = 1; f < floors; f++) g.add(box(e.len, 0.12, 0.06, std('#666'), e.len / 2, f * fh, 0.02));
    }
    // 上部の青帯＋水色ライン（写真③）
    if (tb.enabled) {
      const b1 = box(e.len + 0.02, tb.height, 0.12, std(tb.color), e.len / 2, topY - tb.height / 2, 0.07);
      const b2 = box(e.len + 0.02, 0.14, 0.13, std(tb.lineColor), e.len / 2, topY - tb.height - 0.12, 0.075);
      g.add(b1, b2);
      if (e === front) frontTopBand.push(b1, b2);
    }
    root.add(g);
  }

  // --- ドスパラ以外の階は一般的な窓 ---
  const winMat = std('#3d4b57', { roughness: 0.2, metalness: 0.5 });
  if (!skin) for (const e of es) {
    if (e.len < 3) continue;
    const { g } = edgeFrame(e);
    for (let f = 0; f < floors; f++) {
      if (f + 1 >= fa && f + 1 <= fb) continue;
      const n = Math.max(1, Math.floor((e.len - 1.5) / 2.2));
      const span = e.len / n;
      for (let i = 0; i < n; i++) g.add(box(span * 0.62, fh * 0.42, 0.05, winMat, span * (i + 0.5), f * fh + fh * 0.5, 0.03));
    }
    root.add(g);
  }

  // --- 正面 ---
  const F = edgeFrame(front);
  const G = F.g;
  root.add(G);
  const glassMat = new THREE.MeshPhysicalMaterial({ color: d.glass.tint, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.42 });
  const frameMat = std(d.glass.frameColor, { metalness: 0.4, roughness: 0.4 });
  const pillarMat = mkWall(d.glass.pillarColor || d.wall.color);
  const interiorMat = new THREE.MeshStandardMaterial({ color: '#fff7e6', emissive: '#fff1d6', emissiveIntensity: 0.55 });
  interiorMat.userData.glow = 0.55;
  const gw = Math.max(2, Math.min(L - 0.8, L * d.glass.ratio));
  const gx0 = (L - gw) / 2;
  const gh = skin ? Math.min(3.0, fh * 0.72) : Math.min(fh - 0.6, fh * d.glass.heightRatio);

  // 入口位置
  const ew = Math.min(d.entrance.width, gw - 0.4);
  let ex = L / 2;
  if (d.entrance.position === 'left') ex = gx0 + ew / 2 + 0.9;
  if (d.entrance.position === 'right') ex = gx0 + gw - ew / 2 - 0.9;

  // ガラス面（柱で区切る）
  const pw = 0.7;
  const nb = d.glass.pillarEvery > 0 ? Math.max(1, Math.round(gw / d.glass.pillarEvery)) : 1;
  const bays = [];
  for (let i = 0; i < nb; i++) bays.push([gx0 + (gw * i) / nb + (i > 0 ? pw / 2 : 0), gx0 + (gw * (i + 1)) / nb - (i < nb - 1 ? pw / 2 : 0)]);
  const shelfMat = std('#5b5f66');
  if (!skin) for (let f = fa; f <= fb; f++) {
    const y0 = (f - 1) * fh + 0.1;
    G.add(plane(gw, gh, interiorMat, L / 2, y0 + gh / 2, -0.3));
    for (let x = gx0 + 1; x < gx0 + gw - 1; x += 2.4) G.add(box(1.6, 1.5, 0.4, shelfMat, x, y0 + 0.75, -0.25));
    for (const [a, b] of bays) {
      const bw = b - a, cx = (a + b) / 2;
      G.add(plane(bw, gh, glassMat, cx, y0 + gh / 2, 0.06));
      const nM = Math.max(1, Math.round(bw / d.glass.mullion));
      for (let i = 0; i <= nM; i++) G.add(box(0.09, gh, 0.12, frameMat, a + (bw * i) / nM, y0 + gh / 2, 0.07));
      G.add(box(bw + 0.09, 0.12, 0.14, frameMat, cx, y0 + gh, 0.07));
      G.add(box(bw + 0.09, 0.12, 0.14, frameMat, cx, y0, 0.07));
      if (d.glass.transom) G.add(box(bw + 0.09, 0.1, 0.14, frameMat, cx, y0 + gh * 0.74, 0.07));
    }
    for (let i = 1; i < nb; i++) G.add(box(pw, gh + 0.4, 0.3, pillarMat, gx0 + (gw * i) / nb, y0 + (gh + 0.4) / 2 - 0.1, 0.1));
  }

  // 入口（自動ドア）。風除室なら前に出す
  const ey = sBottom + 0.05;
  const doorH = Math.min(2.4, gh - 0.1);
  const doorGlass = new THREE.MeshPhysicalMaterial({ color: '#d5e7f0', roughness: 0.05, transparent: true, opacity: 0.35 });
  const isVest = d.canopy.enabled && d.canopy.style === 'vestibule' && sBottom === 0 && !skin;
  const vd = isVest ? Math.max(1.8, d.canopy.depth) : 0;
  const vw = ew + 2.6;
  const doorZ = vd + 0.12;
  if (!skin) {
    G.add(box(ew + 0.3, doorH + 0.2, 0.18, frameMat, ex, ey + (doorH + 0.2) / 2, doorZ));
    G.add(box(ew / 2 - 0.05, doorH, 0.05, doorGlass, ex - ew / 4, ey + doorH / 2, doorZ + 0.11));
    G.add(box(ew / 2 - 0.05, doorH, 0.05, doorGlass, ex + ew / 4, ey + doorH / 2, doorZ + 0.11));
    if (sBottom === 0) G.add(box(ew, 0.02, 1.4, std('#2f3b33'), ex, 0.03, doorZ + 0.8));
  }

  let vestTop = 0;
  if (isVest) {
    // 風除室（ガラスの箱＋青い庇、写真②）
    const vh = doorH + 0.9;
    const vf = std('#f4f5f6', { metalness: 0.3 });
    for (const sx of [-1, 1]) {
      const x = ex + (sx * vw) / 2;
      G.add(box(0.16, vh, 0.16, vf, x, vh / 2, vd));
      G.add(box(0.12, vh, 0.12, vf, x, vh / 2, 0.2));
      const sg = plane(vd - 0.2, vh - 0.2, glassMat, x, vh / 2, vd / 2 + 0.1); sg.rotation.y = Math.PI / 2; G.add(sg);
      G.add(box(0.1, 0.1, vd, vf, x, vh * 0.72, vd / 2));
      const sw = (vw - ew - 0.3) / 2;
      G.add(plane(sw, vh - 0.2, glassMat, ex + sx * (ew / 2 + 0.15 + sw / 2), vh / 2, vd));
    }
    G.add(box(vw, 0.1, 0.12, vf, ex, doorH + 0.25, vd));
    const ch = 0.9;
    G.add(box(vw + 1.4, ch, vd + 0.8, std(d.canopy.color), ex, vh + ch / 2, (vd + 0.8) / 2));
    G.add(box(vw + 1.42, 0.12, vd + 0.82, std('#4f9cf0'), ex, vh + ch - 0.18, (vd + 0.8) / 2));
    G.add(flat(vw + 2, vd + 1.4, std(d.wall.apronColor, { roughness: 0.9 }), ex, 0.025, (vd + 1.4) / 2));
    vestTop = vh + ch;
  } else if (!skin) {
    const entTex = textTexture(ew, 0.32, { bg: '#2a2d33', color: '#fff', text: 'ドスパラ　入口', size: 0.6 });
    G.add(plane(ew, 0.32, new THREE.MeshBasicMaterial({ map: entTex }), ex, ey + doorH + 0.32, 0.2));
  }

  // ひさし（平板）
  if (d.canopy.enabled && (d.canopy.style === 'flat' || (skin && d.canopy.style === 'vestibule'))) {
    G.add(box(gw + 0.8, 0.22, d.canopy.depth, std(d.canopy.color), L / 2, sBottom + gh + 0.3, d.canopy.depth / 2));
  }

  // オーニング（青い傾斜の帯＋文字、写真①）
  const awnY = sBottom + gh + 0.25;
  const awnH = 1.1, awnD = d.canopy.depth;
  const addAwning = (grp, len) => {
    const mat = std(d.canopy.color, { roughness: 0.5 });
    const top = awnY + awnH + 0.4;
    const tex = d.canopy.text ? textTexture(len, awnH, { bg: d.canopy.color, color: '#ffffff', text: d.canopy.text, size: 0.48, align: 'left' }) : null;
    const face = tex ? lit(tex, 0.25) : mat;
    const fm = new THREE.Mesh(new THREE.BoxGeometry(len, awnH, 0.08), [mat, mat, mat, mat, face, mat]);
    fm.position.set(len / 2, awnY + awnH / 2, awnD); fm.castShadow = true; grp.add(fm);
    const rise = top - (awnY + awnH);
    const slope = Math.hypot(awnD, rise);
    const sm = box(len, 0.06, slope, mat, len / 2, (top + awnY + awnH) / 2, awnD / 2);
    sm.rotation.x = Math.atan2(rise, awnD);
    grp.add(sm);
    grp.add(box(len, 0.06, 0.1, std('#4f9cf0'), len / 2, awnY + 0.03, awnD + 0.02));
  };
  if (d.canopy.enabled && d.canopy.style === 'awning') {
    addAwning(G, L);
    if (d.canopy.wrap) {
      for (const k of [(fi + 1) % nE, (fi - 1 + nE) % nE]) {
        const { g } = edgeFrame(es[k]);
        addAwning(g, es[k].len);
        root.add(g);
      }
    }
  }

  // 窓ポスター
  if (!skin && d.windowBanner.enabled && d.windowBanner.texts.length) {
    const pwid = 0.9, ph = Math.min(1.6, gh - 0.6);
    let i = 0;
    for (const [a, b] of bays) {
      for (let x = a + 0.4; x + pwid < b - 0.2; x += 1.9) {
        const cx = x + pwid / 2;
        if (Math.abs(cx - ex) < ew / 2 + 0.8) continue;
        const txt = d.windowBanner.texts[i % d.windowBanner.texts.length];
        const col = d.windowBanner.colors[i % d.windowBanner.colors.length];
        const tex = verticalTexture(pwid, ph, { color: col, textColor: d.windowBanner.textColor, text: txt });
        G.add(plane(pwid, ph, new THREE.MeshBasicMaterial({ map: tex }), cx, sBottom + 0.35 + ph / 2, 0.1));
        i++;
      }
    }
  }

  // 看板帯
  const sb = d.signBand;
  let signTopY = H;
  let raisedTop = 0;
  if (sb.enabled) {
    // 外観アレンジでは建物の一番上（屋上の際）に看板を付ける
    const baseFloor = skin || fb === floors ? floors : fa;
    let low = (baseFloor - 1) * fh + gh + 0.35;
    if (baseFloor === fa && d.canopy.enabled) {
      if (d.canopy.style === 'awning') low = Math.max(low, awnY + awnH + 0.55);
      if (d.canopy.style === 'flat' || (skin && d.canopy.style === 'vestibule')) low = Math.max(low, sBottom + gh + 0.6);
    }
    let high = skin
      ? (baseFloor === floors ? H - 0.25 - (tb.enabled ? tb.height + 0.25 : 0) : baseFloor * fh - 0.2)
      : tb.enabled && baseFloor === floors ? H + 0.6 - tb.height - 0.35 : baseFloor * fh + (baseFloor === floors ? 0.6 : 0);
    // 白地ロゴの高さが足りない平屋は、正面の壁を上に伸ばす（看板壁）
    if (!skin && sb.style === 'white' && baseFloor === floors) {
      const need = sb.height + 0.3 - (high - low);
      if (need > 0) {
        const raise = new THREE.Mesh(new THREE.BoxGeometry(L, need, 0.4), mkWall(d.wall.color));
        raise.position.set(L / 2, H + 0.6 + need / 2, -0.2); raise.castShadow = true; G.add(raise);
        if (tb.enabled) {
          // 上部の青帯を伸ばした壁の上に付け直す
          G.add(box(L + 0.02, tb.height, 0.12, std(tb.color), L / 2, H + 0.6 + need - tb.height / 2, 0.07));
          G.add(box(L + 0.02, 0.14, 0.13, std(tb.lineColor), L / 2, H + 0.6 + need - tb.height - 0.12, 0.075));
        }
        frontTopBand.forEach(m => { m.visible = false; });
        high += need; raisedTop = H + 0.6 + need;
      }
    }
    let sh, cy;
    if (sb.style === 'white') {
      sh = Math.min(sb.height, Math.max(1.2, high - low - 0.1));
      cy = (low + high) / 2;
    } else {
      sh = sb.height;
      cy = Math.max(low + sh / 2, high - sh / 2);
    }
    signTopY = cy + sh / 2;
    const usePanelWall = d.subPanel.enabled && d.subPanel.placement === 'wall';
    let sw = Math.max(2, L * sb.widthRatio);
    let sx = L / 2;
    if (usePanelWall) { sw = Math.min(sw, L * 0.55); sx = sb.align === 'left' ? 0.6 + sw / 2 : L * 0.4; }
    else if (sb.align === 'left' && sb.widthRatio < 1) sx = 0.6 + sw / 2;
    const tex = bandTexture(sw, sh, sb, d.subPanel);
    if (sb.style === 'blue') {
      const side = std(sb.color);
      const s = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 0.35), [side, side, side, side, lit(tex, 0.25), side]);
      s.position.set(sx, cy, 0.25); s.castShadow = true; G.add(s);
      if (sb.spotlights) spotlights(G, sx - sw / 2 + 0.5, sx + sw / 2 - 0.5, cy + sh / 2, 0.45, 3);
    } else {
      G.add(plane(sw, sh, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }), sx, cy, 0.06));
      if (sb.spotlights) spotlights(G, 0.6, L - 0.6, raisedTop || (tb.enabled ? topY : cy + sh / 2), 0.1, 3);
    }
    if (usePanelWall) {
      const pw2 = Math.min(L * 0.32, 7), ph2 = Math.min(Math.max(sh, 1.6) * 1.1, pw2 * 0.55);
      const ptex = canvasTex(pw2, ph2, (ctx, w, h) => drawDigitalDock(ctx, 0, 0, w, h, d.subPanel));
      const px2 = L - pw2 / 2 - 1.2;
      G.add(box(pw2, ph2, 0.12, std(d.subPanel.bg), px2, cy, 0.1));
      G.add(plane(pw2, ph2, lit(ptex, 0.2), px2, cy, 0.17));
    }
  }

  // 屋上看板
  const rs = d.roofSign;
  if (rs.enabled && rs.style === 'box') {
    // 青い箱看板＋投光器（写真①）
    const bw = Math.min(rs.width || 10, L * 0.6), bh = rs.height, bd = 3;
    const bx = rs.side === 'left' ? bw / 2 + 0.3 : L - bw / 2 - 0.3;
    const base = Math.max(H, raisedTop - 0.6);
    const by = base + 0.9 + bh / 2;
    const ftex = canvasTex(bw, bh, (ctx, w, h) => {
      ctx.fillStyle = rs.color; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#4f9cf0'; ctx.fillRect(0, h * 0.9, w, h * 0.05);
      drawLogo(ctx, w * 0.06, h * 0.12, w * 0.88, h * 0.7, '#ffffff', true);
    });
    const stex = canvasTex(bd, bh, (ctx, w, h) => {
      ctx.fillStyle = rs.color; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const parts = (rs.tagline || 'パソコン専門店').split(/\s+/).filter(Boolean);
      const lh = h / (parts.length + 0.6);
      parts.forEach((p, i) => { fitText(ctx, p, w * 0.86, lh * (i ? 0.62 : 0.72), 800); ctx.fillText(p, w * 0.07, lh * (i + 0.8)); });
    });
    const side = std(rs.color);
    const sideFace = lit(stex, 0.2);
    // 面順：+x, -x, +y, -y, +z, -z
    const faces = rs.side === 'left' ? [side, sideFace, side, side, lit(ftex, 0.25), side] : [sideFace, side, side, side, lit(ftex, 0.25), side];
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), faces);
    b.position.set(bx, by, -bd / 2 - 0.2); b.castShadow = true; G.add(b);
    for (const sx of [-1, 1]) for (const sz of [0.3, bd - 0.3]) G.add(box(0.2, 0.9 + base - H, 0.2, std('#888'), bx + sx * (bw / 2 - 0.5), (H + base + 0.9) / 2, -sz - 0.2));
    spotlights(G, bx - bw / 2 + 0.4, bx + bw / 2 - 0.4, by + bh / 2, -0.1, 1.6);
  }
  if (rs.enabled && rs.style === 'frame') {
    // 白い鉄骨フレーム（写真②）
    const fm = std(rs.color, { metalness: 0.3 });
    const fy0 = Math.max(H, signTopY), fh2 = rs.height;
    const n = Math.max(2, Math.round(L / 3.5));
    for (const z of [0.15, -2.5]) {
      for (let i = 0; i <= n; i++) G.add(box(0.25, fh2, 0.25, fm, 0.3 + ((L - 0.6) * i) / n, fy0 + fh2 / 2, z));
      for (const yy of [fy0 + fh2 * 0.5, fy0 + fh2]) G.add(box(L - 0.4, 0.2, 0.2, fm, L / 2, yy, z));
    }
    for (let i = 0; i <= n; i++) G.add(box(0.15, 0.15, 2.65, fm, 0.3 + ((L - 0.6) * i) / n, fy0 + fh2, -1.18));
  }

  // 袖看板
  if (d.bladeSign.enabled) {
    const bw = d.bladeSign.width, bt = 0.3;
    const bh = Math.max(1.5, Math.min(d.bladeSign.height, H - 3));
    const top = H - 0.4;
    const bx = d.bladeSign.side === 'left' ? 0.5 : L - 0.5;
    const tex = verticalTexture(bw, bh, { color: d.bladeSign.color, textColor: '#fff', text: d.bladeSign.text });
    const faceA = lit(tex, 0.3);
    const side = std(d.bladeSign.color);
    const b = new THREE.Mesh(new THREE.BoxGeometry(bt, bh, bw), [faceA, faceA, side, side, side, side]);
    b.position.set(bx, top - bh / 2, bw / 2 + 0.25); b.castShadow = true;
    G.add(b);
  }

  // 側面のパネル看板（正面の隣の辺の、正面寄り）
  if (d.sideSign.enabled) {
    const e = es[(fi - 1 + nE) % nE];
    if (e.len > 4) {
      const { g } = edgeFrame(e);
      const w = Math.min(5, e.len * 0.4), h = Math.min(4.2, Math.max(2.4, (sTop - sBottom) * 0.7));
      const tex = sidePanelTexture(w, h, d.sideSign);
      g.add(box(w, h, 0.1, std(d.sideSign.color), e.len - w / 2 - 1.0, sBottom + 0.9 + h / 2, 0.06));
      g.add(plane(w, h, lit(tex, 0.2), e.len - w / 2 - 1.0, sBottom + 0.9 + h / 2, 0.12));
      root.add(g);
    }
  }

  // 外階段（2階以上の店舗）
  if (sBottom > 0 && !skin) {
    const steps = Math.ceil(sBottom / 0.18), run = 0.28, sw = 1.4;
    const dir = ex > L / 2 ? -1 : 1;
    const stairMat = std('#9a9a9a');
    G.add(box(ew + 1.2, 0.2, 1.8, stairMat, ex, sBottom - 0.1, 1.0));
    for (let i = 0; i < steps; i++) {
      const y = sBottom - (i + 1) * (sBottom / steps);
      const x = ex + dir * ((ew + 1.2) / 2 + run * (i + 0.5));
      G.add(box(run, 0.15, sw, stairMat, x, y + 0.075, 2.0 - sw / 2 + 0.1));
    }
    const railLen = steps * run;
    const rail = box(railLen + 0.2, 0.05, 0.05, std('#444'), ex + dir * ((ew + 1.2) / 2 + railLen / 2), sBottom / 2 + 1.0, 2.0);
    rail.rotation.z = -dir * Math.atan2(sBottom, railLen);
    G.add(rail);
  }

  // --- 外構 ---
  const usePark = site.parking === 'on' ? true : site.parking === 'off' ? false : !!d.parking.enabled;
  const apron = Math.max(2.0, vd + 1.0);
  const pd = usePark ? Math.max(11, d.parking.depth || 16) : 0;
  const ext = 4;
  // 写真合成モードでは地面まわり（歩道・駐車場・道路）は写真のままにする
  const ground = !opts.photo;
  if (ground) G.add(flat(L + ext * 2, apron, std(d.wall.apronColor, { roughness: 0.95 }), L / 2, 0.015, apron / 2));
  let stalls = 0;
  if (usePark && ground) {
    G.add(flat(L + ext * 2, pd, std('#4a4d52', { roughness: 1 }), L / 2, 0.02, apron + pd / 2));
    const lineMat = new THREE.MeshBasicMaterial({ color: '#f2f2f2' });
    const stopMat = std('#c9c9c4');
    const sw = d.parking.stallWidth || 2.5, depth = 5;
    const rows = pd >= 16 ? [apron + 0.3, apron + pd - depth - 0.3] : [apron + pd - depth - 0.3];
    rows.forEach((z0, ri) => {
      for (let x = -ext + 1; x + sw <= L + ext - 1; x += sw) {
        if (ri === 0 && rows.length > 1 && Math.abs(x + sw / 2 - ex) < ew / 2 + 1.8) continue;
        G.add(flat(0.12, depth, lineMat, x, 0.03, z0 + depth / 2));
        G.add(flat(0.12, depth, lineMat, x + sw, 0.03, z0 + depth / 2));
        G.add(box(0.7, 0.12, 0.18, stopMat, x + sw / 2, 0.08, ri === 0 ? z0 + 0.6 : z0 + depth - 0.6));
        stalls++;
      }
    });
  }
  // のぼり
  if (d.nobori.enabled && d.nobori.texts.length) {
    let i = 0;
    for (let x = 0.8; x < L - 0.4; x += 3.6) {
      if (Math.abs(x - ex) < ew / 2 + 1.2) continue;
      const t = d.nobori.texts[i % d.nobori.texts.length], col = d.nobori.colors[i % d.nobori.colors.length];
      const yellow = /^#f/i.test(col);
      const tex = verticalTexture(0.6, 1.8, { color: col, textColor: yellow ? '#c4001a' : '#ffffff', text: t, border: yellow ? '#c4001a' : '#ffffff' });
      G.add(box(0.04, 2.6, 0.04, std('#eeeeee'), x, 1.3, apron - 0.4));
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.8), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9 }));
      fl.position.set(x + 0.32, 1.55, apron - 0.4); fl.castShadow = true; G.add(fl);
      G.add(box(0.5, 0.1, 0.5, std('#d8d8d8'), x, 0.05, apron - 0.4));
      i++;
    }
  }
  // 道路
  const rz = apron + pd;
  if (ground) {
    G.add(flat(L + 80, 10, std('#3b3e43', { roughness: 1 }), L / 2, 0.01, rz + 5));
    const dashMat = new THREE.MeshBasicMaterial({ color: '#e8e8e8' });
    for (let x = L / 2 - 40; x < L / 2 + 40; x += 6) G.add(flat(3, 0.15, dashMat, x, 0.02, rz + 5));
  }
  // ポール看板（写真③：上段 濃紺「ドスパラ」、下段 青「パソコン専門店」）
  if (d.poleSign.enabled) {
    const top = d.poleSign.height, pw3 = 3.0, h1 = 1.4, h2 = 2.0;
    const px = opts.photo ? (d.entrance.position === 'right' ? -1.5 : L + 1.5) : d.entrance.position === 'right' ? -ext + 1 : L + ext - 1;
    // 写真合成では道路の位置が分からないので建物の角の少し手前に立てる
    const pz = opts.photo ? apron + 1.5 : rz - 0.8;
    G.add(box(0.5, top - h1 - h2, 0.5, std('#7d838a', { metalness: 0.5 }), px, (top - h1 - h2) / 2, pz));
    const t1 = textTexture(pw3, h1, { bg: '#16307a', color: '#ffffff', text: 'ドスパラ', size: 0.62 });
    const t2 = canvasTex(pw3, h2, (ctx, w, h) => {
      ctx.fillStyle = d.poleSign.color; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = h * 0.04; ctx.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      fitText(ctx, 'パソコン', w * 0.7, h * 0.3, 900); ctx.fillText('パソコン', w / 2, h * 0.33);
      fitText(ctx, '専門店', w * 0.7, h * 0.3, 900); ctx.fillText('専門店', w / 2, h * 0.68);
    });
    const c1 = std('#16307a'), c2 = std(d.poleSign.color);
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, h1, pw3), [lit(t1, 0.3), lit(t1, 0.3), c1, c1, c1, c1]);
    s1.position.set(px, top - h1 / 2, pz); s1.castShadow = true; G.add(s1);
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, h2, pw3), [lit(t2, 0.3), lit(t2, 0.3), c2, c2, c2, c2]);
    s2.position.set(px, top - h1 - h2 / 2, pz); s2.castShadow = true; G.add(s2);
    const pg = new THREE.Group(); pg.position.set(px, 0, pz); pg.rotation.y = Math.PI / 2;
    spotlights(pg, -pw3 / 2 + 0.3, pw3 / 2 - 0.3, top, 0.2, 1.2);
    G.add(pg);
  }

  // 情報
  let perim = 0; es.forEach(e => perim += e.len);
  const area = signedArea(pts);
  const info = {
    area, tsubo: area / 3.30579, floorAreaStore: area * (fb - fa + 1), perim, H, fh, floors, fa, fb,
    front: fi, frontLen: L, stalls, usePark, edges: es.map(e => e.len),
    frontMid: v3({ x: (front.p.x + front.q.x) / 2, n: (front.p.n + front.q.n) / 2 }),
    nrm: F.nrm.clone(), u: F.u.clone(),
  };
  return { root, info };
}

/** 辺番号ラベル */
export function edgeLabels(pts, frontIdx, H) {
  const g = new THREE.Group();
  edgeList(pts).forEach((e, i) => {
    const isF = i === frontIdx;
    const tex = canvasTex(2.6, 0.8, (ctx, w, h) => {
      ctx.fillStyle = isF ? '#1f5fd6' : 'rgba(20,20,20,0.8)';
      ctx.beginPath(); ctx.roundRect(0, 0, w, h, h * 0.3); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${h * 0.5}px ${FONT}`;
      ctx.fillText(`辺${i + 1} ${e.len.toFixed(1)}m${isF ? ' 正面' : ''}`, w / 2, h / 2);
    });
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    sp.scale.set(5.2, 1.6, 1);
    const mid = v3({ x: (e.p.x + e.q.x) / 2, n: (e.p.n + e.q.n) / 2 });
    const out = new THREE.Vector3(e.dn, 0, e.dx).normalize().multiplyScalar(1.5);
    sp.position.copy(mid).add(out).setY(H + 2);
    sp.renderOrder = 10;
    g.add(sp);
  });
  return g;
}
