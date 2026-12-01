// 座標の読み取りと、緯度経度→メートル平面への変換
const R_EARTH = 6378137;

/** テキスト（緯度経度リスト / GeoJSON / KML）から [{lat,lng}] を取り出す */
export function parseCoords(text) {
  const t = (text || '').trim();
  if (!t) return [];
  let pts = [];
  // GeoJSON
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      const j = JSON.parse(t);
      const ring = findRing(j);
      if (ring) pts = ring.map(([lng, lat]) => ({ lat, lng }));
    } catch (e) { /* 通常テキストとして扱う */ }
  }
  // KML
  if (!pts.length && /<coordinates>/i.test(t)) {
    const m = t.match(/<coordinates>([\s\S]*?)<\/coordinates>/i);
    if (m) {
      pts = m[1].trim().split(/\s+/).map(s => s.split(',').map(Number))
        .filter(a => a.length >= 2 && isFinite(a[0]) && isFinite(a[1]))
        .map(([lng, lat]) => ({ lat, lng }));
    }
  }
  // 「緯度, 経度」の行
  if (!pts.length) {
    const re = /(-?\d+(?:\.\d+)?)\s*[,，、\s]\s*(-?\d+(?:\.\d+)?)/g;
    let m;
    while ((m = re.exec(t))) {
      let a = parseFloat(m[1]), b = parseFloat(m[2]);
      // 先頭が90超なら「経度,緯度」の順とみなす
      if (Math.abs(a) > 90 && Math.abs(b) <= 90) [a, b] = [b, a];
      pts.push({ lat: a, lng: b });
    }
  }
  // 閉じた多角形の最後の重複点を除く
  if (pts.length > 1) {
    const f = pts[0], l = pts[pts.length - 1];
    if (Math.abs(f.lat - l.lat) < 1e-9 && Math.abs(f.lng - l.lng) < 1e-9) pts.pop();
  }
  return pts;
}

function findRing(j) {
  if (!j) return null;
  if (Array.isArray(j)) {
    // 座標配列そのもの [[lng,lat],...]
    if (j.length && Array.isArray(j[0]) && typeof j[0][0] === 'number') return j;
    for (const x of j) { const r = findRing(x); if (r) return r; }
    return null;
  }
  if (j.type === 'FeatureCollection') return findRing(j.features);
  if (j.type === 'Feature') return findRing(j.geometry);
  if (j.type === 'Polygon') return j.coordinates[0];
  if (j.type === 'MultiPolygon') return j.coordinates[0][0];
  if (j.coordinates) return findRing(j.coordinates);
  return null;
}

/** 緯度経度 → 重心基準のメートル座標 {x:東, n:北}（反時計回りに揃える） */
export function toLocal(latlngs) {
  const lat0 = latlngs.reduce((s, p) => s + p.lat, 0) / latlngs.length;
  const lng0 = latlngs.reduce((s, p) => s + p.lng, 0) / latlngs.length;
  const k = Math.PI / 180;
  let pts = latlngs.map(p => ({
    x: (p.lng - lng0) * k * R_EARTH * Math.cos(lat0 * k),
    n: (p.lat - lat0) * k * R_EARTH,
  }));
  if (signedArea(pts) < 0) pts = pts.reverse();
  return { pts, origin: { lat: lat0, lng: lng0 } };
}

/** 緯度経度 → 指定原点基準のメートル座標 */
export function project(lat, lng, origin) {
  const k = Math.PI / 180;
  return { x: (lng - origin.lng) * k * R_EARTH * Math.cos(origin.lat * k), n: (lat - origin.lat) * k * R_EARTH };
}

/** ストリートビューのURL → カメラ位置・方位・傾き・画角 */
export function parseStreetViewUrl(url) {
  const m = String(url || '').match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,([\d.]+)a)?(?:,([\d.]+)y)?(?:,([\d.]+)h)?(?:,([\d.]+)t)?/);
  if (!m) return null;
  return {
    lat: +m[1], lng: +m[2],
    fov: m[4] ? +m[4] : 90,
    heading: m[5] ? +m[5] : 0,
    pitch: m[6] ? +m[6] - 90 : 0, // t=90 が水平
  };
}

/** 幅×奥行の長方形（正面が南＝辺1） */
export function rectLocal(w, d) {
  return [
    { x: -w / 2, n: -d / 2 }, { x: w / 2, n: -d / 2 },
    { x: w / 2, n: d / 2 }, { x: -w / 2, n: d / 2 },
  ];
}

export function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.n - q.x * p.n;
  }
  return a / 2;
}

export function edges(pts) {
  return pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length];
    const dx = q.x - p.x, dn = q.n - p.n;
    return { i, p, q, len: Math.hypot(dx, dn), dx, dn };
  });
}
