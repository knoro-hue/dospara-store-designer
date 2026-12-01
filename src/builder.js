// 物件の外形＋デザイン型から3D店舗を組み立てる
import * as THREE from 'three';
import { edges as edgeList, signedArea } from './geo.js';

const FONT = '"Noto Sans JP","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo",sans-serif';
const PX_PER_M = 128;

// ---------- テクスチャ ----------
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

function fitText(ctx, text, maxW, size, weight = 900) {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${FONT}`; s -= 2; } while (ctx.measureText(text).width > maxW && s > 8);
}

/** 横長の看板 */
export function signTexture(wM, hM, { color, textColor, text, subText, align = 'center' }) {
  return canvasTex(wM, hM, (ctx, w, h) => {
    ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(0, 0, w, h * 0.06);
    ctx.fillStyle = textColor; ctx.textBaseline = 'middle';
    const hasSub = !!(subText && subText.trim());
    const mainH = hasSub ? h * 0.62 : h * 0.78;
    fitText(ctx, text, w * (hasSub ? 0.55 : 0.8), mainH);
    const pad = h * 0.4;
    if (align === 'left') {
      ctx.textAlign = 'left';
      ctx.fillText(text, pad, h * 0.5);
      if (hasSub) {
        const mw = ctx.measureText(text).width;
        fitText(ctx, subText, w - mw - pad * 3, h * 0.32, 700);
        ctx.fillText(subText, pad * 2 + mw, h * 0.55);
      }
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(text, w / 2, hasSub ? h * 0.4 : h * 0.52);
      if (hasSub) {
        fitText(ctx, subText, w * 0.8, h * 0.22, 700);
        ctx.fillText(subText, w / 2, h * 0.82);
      }
    }
  });
}

/** 縦書きの袖看板 */
function verticalTexture(wM, hM, { color, textColor, text }) {
  return canvasTex(wM, hM, (ctx, w, h) => {
    ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = textColor; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const chars = [...text];
    const cell = Math.min(w * 0.78, (h * 0.9) / chars.length);
    ctx.font = `900 ${cell}px ${FONT}`;
    const top = (h - cell * chars.length) / 2 + cell / 2;
    chars.forEach((ch, i) => {
      ctx.save();
      ctx.translate(w / 2, top + i * cell);
      if ('ーｰ-－'.includes(ch)) ctx.rotate(Math.PI / 2);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
  });
}

/** 外壁の質感（パネル目地・タイル・コンクリート） */
const wallTexCache = new Map();
function wallTexture(finish) {
  if (wallTexCache.has(finish)) return wallTexCache.get(finish);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 256);
  if (finish === 'panel') {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, 0, 256, 3); ctx.fillRect(0, 0, 3, 256);
  } else if (finish === 'tile') {
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let i = 0; i < 256; i += 32) { ctx.fillRect(0, i, 256, 2); }
    for (let j = 0; j < 8; j++) for (let i = 0; i < 256; i += 64) ctx.fillRect(i + (j % 2) * 32, j * 32, 2, 32);
  } else {
    for (let i = 0; i < 3000; i++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.10)';
    ctx.beginPath(); ctx.arc(64, 64, 3, 0, 7); ctx.arc(192, 192, 3, 0, 7); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  // 1枚 = パネル3m / タイル2m / コンクリ1.8m
  const size = finish === 'panel' ? 3 : finish === 'tile' ? 2 : 1.8;
  t.repeat.set(1 / size, 1 / size);
  t.userData.cached = true;
  wallTexCache.set(finish, t);
  return t;
}

// ---------- 共通ヘルパー ----------
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...extra });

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

/** 店舗使用階の文字列 "1" "2" "1-3" → [下, 上] */
export function parseFloors(s, total) {
  const m = String(s || '1').match(/(\d+)\s*(?:[-〜~]\s*(\d+))?/);
  let a = m ? +m[1] : 1, b = m && m[2] ? +m[2] : a;
  a = Math.min(Math.max(1, a), total); b = Math.min(Math.max(a, b), total);
  return [a, b];
}

// ---------- 本体 ----------
/**
 * @param pts   外形 [{x,n}]（反時計回り, m）
 * @param site  {floors, floorHeight, storeFloors, frontEdge, parking:'auto'|'on'|'off'}
 * @param d     要素ごとのデザイン {wall, signBand, glass, entrance, canopy, bladeSign, poleSign, windowBanner, parking}
 */
export function buildStore(pts, site, d) {
  const root = new THREE.Group();
  if (pts.length < 3 || signedArea(pts) <= 0) return { root, info: null };

  const fh = Math.max(2.5, +site.floorHeight || 4);
  const floors = Math.max(1, Math.round(+site.floors || 1));
  const H = fh * floors;
  const [fa, fb] = parseFloors(site.storeFloors, floors);
  const sBottom = (fa - 1) * fh, sTop = fb * fh;
  const es = edgeList(pts);
  const fi = Math.min(Math.max(0, site.frontEdge | 0), es.length - 1);
  const front = es[fi];
  const L = front.len;

  // --- 建物本体（他テナント階 / ドスパラ階 / 上階） ---
  const roofMat = std('#8a8d90', { roughness: 0.95 });
  const mkWall = (color) => std(color, { map: wallTexture(d.wall.finish || 'panel') });
  const parts = [
    { y: 0, h: sBottom, mat: mkWall('#b9b8b2'), kind: 'other' },
    { y: sBottom, h: sTop - sBottom, mat: mkWall(d.wall.color), kind: 'store' },
    { y: sTop, h: H - sTop, mat: mkWall(d.wall.upperColor || d.wall.color), kind: 'upper' },
  ];
  for (const p of parts) {
    if (p.h <= 0.01) continue;
    const m = extrudeFootprint(pts, p.h, [roofMat, p.mat]);
    m.position.y = p.y;
    root.add(m);
  }
  // パラペット（屋上の立ち上がり）
  const parapetMat = std(d.wall.upperColor || d.wall.color);
  for (const e of es) {
    const { g } = edgeFrame(e);
    g.add(box(e.len, 0.6, 0.2, parapetMat, e.len / 2, H + 0.3, -0.1));
    // 階ごとの水平ライン
    for (let f = 1; f < floors; f++) g.add(box(e.len, 0.12, 0.06, std('#555'), e.len / 2, f * fh, 0.02));
    root.add(g);
  }

  // --- ドスパラ以外の階に一般的な窓 ---
  const winMat = std('#3d4b57', { roughness: 0.2, metalness: 0.5 });
  for (const e of es) {
    if (e.len < 3) continue;
    const { g } = edgeFrame(e);
    for (let f = 0; f < floors; f++) {
      const isStore = f + 1 >= fa && f + 1 <= fb;
      if (isStore) continue;
      const n = Math.max(1, Math.floor((e.len - 1.5) / 2.2));
      const span = e.len / n;
      for (let i = 0; i < n; i++) g.add(box(span * 0.62, fh * 0.42, 0.05, winMat, span * (i + 0.5), f * fh + fh * 0.5, 0.03));
    }
    root.add(g);
  }

  // --- 正面ファサード ---
  const F = edgeFrame(front);
  const G = F.g;
  root.add(G);
  const glassMat = new THREE.MeshPhysicalMaterial({ color: d.glass.tint, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.45 });
  const frameMat = std(d.glass.frameColor, { metalness: 0.6, roughness: 0.4 });
  const interiorMat = new THREE.MeshStandardMaterial({ color: '#fff7e6', emissive: '#fff1d6', emissiveIntensity: 0.55 });
  const gw = Math.max(2, Math.min(L - 0.6, L * d.glass.ratio));
  const gx0 = (L - gw) / 2;
  const gh = Math.min(fh - 0.4, fh * d.glass.heightRatio);

  // 入口位置
  const ew = Math.min(d.entrance.width, gw - 0.4);
  let ex = L / 2;
  if (d.entrance.position === 'left') ex = gx0 + ew / 2 + 0.6;
  if (d.entrance.position === 'right') ex = gx0 + gw - ew / 2 - 0.6;

  for (let f = fa; f <= fb; f++) {
    const y0 = (f - 1) * fh + 0.05;
    // 室内の明かり（ガラス越しに見える面）
    G.add(plane(gw, gh, interiorMat, L / 2, y0 + gh / 2, -0.25));
    // 室内の棚のシルエット
    const shelfMat = std('#5b5f66');
    for (let x = gx0 + 1; x < gx0 + gw - 1; x += 2.4) G.add(box(1.6, 1.6, 0.4, shelfMat, x, y0 + 0.8, -0.2));
    // ガラス
    G.add(plane(gw, gh, glassMat, L / 2, y0 + gh / 2, 0.06));
    // サッシ（縦枠・上下枠）
    const nM = Math.max(1, Math.round(gw / d.glass.mullion));
    for (let i = 0; i <= nM; i++) G.add(box(0.08, gh, 0.12, frameMat, gx0 + (gw * i) / nM, y0 + gh / 2, 0.06));
    G.add(box(gw + 0.08, 0.1, 0.14, frameMat, L / 2, y0 + gh, 0.06));
    G.add(box(gw + 0.08, 0.1, 0.14, frameMat, L / 2, y0, 0.06));
  }

  // 入口（自動ドア）
  const ey = sBottom + 0.05;
  const doorH = Math.min(2.5, gh - 0.1);
  G.add(box(ew + 0.3, doorH + 0.25, 0.2, frameMat, ex, ey + (doorH + 0.25) / 2, 0.12));
  const doorGlass = new THREE.MeshPhysicalMaterial({ color: '#cfe6f0', roughness: 0.05, transparent: true, opacity: 0.35 });
  G.add(box(ew / 2 - 0.05, doorH, 0.05, doorGlass, ex - ew / 4, ey + doorH / 2, 0.24));
  G.add(box(ew / 2 - 0.05, doorH, 0.05, doorGlass, ex + ew / 4, ey + doorH / 2, 0.24));
  if (sBottom === 0) G.add(box(ew, 0.02, 1.6, std('#333'), ex, 0.02, 0.9)); // 玄関マット
  // 入口上の「入口」サイン
  const entTex = signTexture(ew, 0.35, { color: '#222', textColor: '#fff', text: '入口 ENTRANCE' });
  G.add(plane(ew, 0.35, new THREE.MeshBasicMaterial({ map: entTex }), ex, ey + doorH + 0.45, 0.25));

  // ひさし
  if (d.canopy.enabled) {
    const cy = sBottom + gh + 0.25;
    G.add(box(gw + 0.8, 0.22, d.canopy.depth, std(d.canopy.color), L / 2, cy, d.canopy.depth / 2));
  }

  // ウィンドウバナー（窓ポスター）
  if (d.windowBanner.enabled && d.windowBanner.texts.length) {
    const slots = [];
    const pw = 1.1, ph = 1.5;
    for (let x = gx0 + 0.8; x + pw < gx0 + gw - 0.2; x += 2.0) {
      if (Math.abs(x + pw / 2 - ex) < ew / 2 + 0.9) continue;
      slots.push(x + pw / 2);
    }
    slots.forEach((x, i) => {
      const txt = d.windowBanner.texts[i % d.windowBanner.texts.length];
      const tex = verticalTexture(pw, ph, { color: d.windowBanner.color, textColor: d.windowBanner.textColor, text: txt });
      G.add(plane(pw, ph, new THREE.MeshBasicMaterial({ map: tex }), x, sBottom + 0.5 + ph / 2, 0.1));
    });
  }

  // 看板帯
  if (d.signBand.enabled) {
    const sw = Math.max(2, L * d.signBand.widthRatio);
    const sh = d.signBand.height;
    // 店舗が最上階まで→最上階の上部 / それ以外→入口階の上部
    const baseFloor = fb === floors ? fb : fa;
    const fascia0 = (baseFloor - 1) * fh + gh + (d.canopy.enabled && baseFloor === fa ? 0.5 : 0.1);
    let cy = Math.max(fascia0 + sh / 2, (baseFloor * fh + fascia0) / 2);
    const tex = signTexture(sw, sh, d.signBand);
    const mats = [std(d.signBand.color), std(d.signBand.color), std(d.signBand.color), std(d.signBand.color),
      new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.35 }), std(d.signBand.color)];
    const s = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 0.25), mats);
    s.position.set(L / 2, cy, 0.2); s.castShadow = true;
    G.add(s);
  }

  // 袖看板
  if (d.bladeSign.enabled) {
    const bw = d.bladeSign.width, bt = 0.3;
    const bh = Math.max(1.5, Math.min(d.bladeSign.height, H - 3));
    const top = H - 0.4;
    const bx = d.bladeSign.side === 'left' ? 0.5 : L - 0.5;
    const tex = verticalTexture(bw, bh, { color: d.bladeSign.color, textColor: '#fff', text: d.bladeSign.text });
    const faceA = new THREE.MeshStandardMaterial({ map: tex, emissive: '#fff', emissiveMap: tex, emissiveIntensity: 0.35 });
    const side = std(d.bladeSign.color);
    const b = new THREE.Mesh(new THREE.BoxGeometry(bt, bh, bw), [faceA, faceA, side, side, side, side]);
    b.position.set(bx, top - bh / 2, bw / 2 + 0.25); b.castShadow = true;
    G.add(b);
  }

  // 外階段（2階以上の店舗で1階に入口がない場合）
  if (sBottom > 0) {
    const steps = Math.ceil(sBottom / 0.18), run = 0.28, sw = 1.4;
    const dir = ex > L / 2 ? -1 : 1; // 入口から建物中央側へ下りる
    const stairMat = std('#9a9a9a');
    G.add(box(ew + 1.2, 0.2, 1.8, stairMat, ex, sBottom - 0.1, 1.0)); // 踊り場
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

  // --- 外構（歩道・駐車場・道路・ポール看板） ---
  const usePark = site.parking === 'on' ? true : site.parking === 'off' ? false : !!d.parking.enabled;
  const apron = 2.0;
  const pd = usePark ? Math.max(11, d.parking.depth || 16) : 0;
  const ext = 4;
  const ap = plane(L + ext * 2, apron, std('#bdb9ae'), L / 2, 0.015, apron / 2); ap.rotation.x = -Math.PI / 2; ap.receiveShadow = true; G.add(ap);
  let stalls = 0;
  if (usePark) {
    const asphalt = std('#4a4d52', { roughness: 1 });
    const pl = plane(L + ext * 2, pd, asphalt, L / 2, 0.02, apron + pd / 2);
    pl.rotation.x = -Math.PI / 2; pl.receiveShadow = true; G.add(pl);
    const lineMat = new THREE.MeshBasicMaterial({ color: '#f2f2f2' });
    const sw = d.parking.stallWidth || 2.5, depth = 5;
    const rows = pd >= 16 ? [apron + 0.3, apron + pd - depth - 0.3] : [apron + pd - depth - 0.3];
    for (const z0 of rows) {
      for (let x = -ext + 1; x + sw <= L + ext - 1; x += sw) {
        // 1列目は入口前を空ける
        if (z0 === rows[0] && rows.length > 1 && Math.abs(x + sw / 2 - ex) < ew / 2 + 1.5) continue;
        const ln = plane(0.12, depth, lineMat, x, 0.03, z0 + depth / 2); ln.rotation.x = -Math.PI / 2; G.add(ln);
        const ln2 = plane(0.12, depth, lineMat, x + sw, 0.03, z0 + depth / 2); ln2.rotation.x = -Math.PI / 2; G.add(ln2);
        stalls++;
      }
    }
  }
  // 道路
  const rz = apron + pd;
  const road = plane(L + 80, 10, std('#3b3e43', { roughness: 1 }), L / 2, 0.01, rz + 5);
  road.rotation.x = -Math.PI / 2; road.receiveShadow = true; G.add(road);
  const dashMat = new THREE.MeshBasicMaterial({ color: '#e8e8e8' });
  for (let x = L / 2 - 40; x < L / 2 + 40; x += 6) {
    const dl = plane(3, 0.15, dashMat, x, 0.02, rz + 5); dl.rotation.x = -Math.PI / 2; G.add(dl);
  }
  // ポール看板（道路沿い・通行車両に向ける）
  if (d.poleSign.enabled) {
    const ph = d.poleSign.height, pw = 2.6, pH = 3.2;
    const px = d.entrance.position === 'right' ? -ext + 1 : L + ext - 1;
    const pz = rz - 0.8;
    G.add(box(0.35, ph - pH, 0.35, std('#777', { metalness: 0.6 }), px, (ph - pH) / 2, pz));
    const tex = signTexture(pw, pH * 0.55, { color: d.poleSign.color, textColor: '#fff', text: 'ドスパラ', subText: '' });
    const tex2 = signTexture(pw, pH * 0.45, { color: '#ffffff', textColor: d.poleSign.color, text: 'パソコン買取', subText: 'スマホ買取・修理' });
    const face = new THREE.MeshStandardMaterial({ map: tex, emissive: '#fff', emissiveMap: tex, emissiveIntensity: 0.3 });
    const face2 = new THREE.MeshStandardMaterial({ map: tex2, emissive: '#fff', emissiveMap: tex2, emissiveIntensity: 0.3 });
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.4, pH * 0.55, pw), [face, face, std(d.poleSign.color), std(d.poleSign.color), std('#ddd'), std('#ddd')]);
    s1.position.set(px, ph - pH * 0.55 / 2, pz); s1.castShadow = true; G.add(s1);
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.4, pH * 0.45, pw), [face2, face2, std('#fff'), std('#fff'), std('#ddd'), std('#ddd')]);
    s2.position.set(px, ph - pH * 0.55 - pH * 0.45 / 2, pz); s2.castShadow = true; G.add(s2);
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
      ctx.fillStyle = isF ? '#e60012' : 'rgba(20,20,20,0.8)';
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
    sp.userData.label = true;
    g.add(sp);
  });
  return g;
}
