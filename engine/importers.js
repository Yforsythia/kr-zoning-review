// 대지 파일 불러오기: SHP(연속지적도 등, zip 또는 .shp/.dbf 따로)와 DXF.
// 결과는 모두 { features: [{ id, rings:[[[x,y],...]], props }] } 형태. x=동(E), y=북(N), 단위 m.
// zip 풀기는 JSZip(전역)을 쓴다.

// ---------- SHP ----------
export function parseShp(buf) {
  const dv = new DataView(buf);
  if (dv.getInt32(0, false) !== 9994) throw new Error("SHP 파일 형식이 아닙니다");
  const type = dv.getInt32(32, true);
  if (![5, 15, 25].includes(type)) throw new Error(`폴리곤 SHP가 아닙니다(도형 유형 ${type})`);
  const shapes = [];
  let off = 100;
  while (off + 8 <= buf.byteLength) {
    const len = dv.getInt32(off + 4, false) * 2;
    const rec = off + 8;
    const st = dv.getInt32(rec, true);
    if (st === 0) { shapes.push(null); off = rec + len; continue; }
    const nParts = dv.getInt32(rec + 36, true), nPts = dv.getInt32(rec + 40, true);
    const parts = [];
    for (let i = 0; i < nParts; i++) parts.push(dv.getInt32(rec + 44 + i * 4, true));
    const p0 = rec + 44 + nParts * 4;
    const rings = parts.map((s, i) => {
      const e = i + 1 < nParts ? parts[i + 1] : nPts;
      const ring = [];
      for (let k = s; k < e; k++) ring.push([dv.getFloat64(p0 + k * 16, true), dv.getFloat64(p0 + k * 16 + 8, true)]);
      return ring;
    });
    shapes.push(rings);
    off = rec + len;
  }
  return shapes;
}

export function parseDbf(buf, encoding = "euc-kr") {
  const dv = new DataView(buf);
  const n = dv.getUint32(4, true), hlen = dv.getUint16(8, true), rlen = dv.getUint16(10, true);
  const dec = new TextDecoder(encoding);
  const fields = [];
  for (let o = 32; o < hlen - 1 && dv.getUint8(o) !== 0x0d; o += 32) {
    const name = dec.decode(new Uint8Array(buf, o, 11)).replace(/\0.*$/s, "").trim();
    fields.push({ name, type: String.fromCharCode(dv.getUint8(o + 11)), len: dv.getUint8(o + 16) });
  }
  const rows = [];
  for (let i = 0; i < n; i++) {
    let o = hlen + i * rlen + 1;
    const row = {};
    for (const f of fields) {
      const raw = dec.decode(new Uint8Array(buf, o, f.len)).trim();
      row[f.name] = f.type === "N" || f.type === "F" ? (raw === "" ? null : Number(raw)) : raw;
      o += f.len;
    }
    rows.push(row);
  }
  return rows;
}

function dbfIsUtf8(buf) {
  const dv = new DataView(buf), n = dv.getUint32(4, true), hlen = dv.getUint16(8, true), rlen = dv.getUint16(10, true);
  const body = new Uint8Array(buf, hlen, Math.min(n, 2000) * rlen);
  if (!body.some((b) => b >= 0x80)) return false;
  try { new TextDecoder("utf-8", { fatal: true }).decode(body); return true; } catch { return false; }
}
const isGeographic = (prj) => /^\s*GEOGCS/i.test(prj || "");

// files: [{ name, buffer }] (.shp 필수, .dbf·.prj·.cpg 선택)
export function readShapefile(files) {
  const by = (ext) => files.find((f) => f.name.toLowerCase().endsWith(ext));
  const shp = by(".shp");
  if (!shp) throw new Error(".shp 파일이 없습니다");
  const prj = by(".prj") ? new TextDecoder().decode(by(".prj").buffer) : null;
  if (isGeographic(prj)) throw new Error("경위도(GEOGCS) 좌표계입니다. 미터 단위 TM 좌표계(예: EPSG:5186, 5174)로 변환한 SHP를 넣어 주세요");
  const cpg = by(".cpg") ? new TextDecoder().decode(by(".cpg").buffer).trim().toLowerCase() : "";
  // .cpg가 없으면 글자 칸을 UTF-8로 엄격히 풀어 보고 되면 UTF-8, 안 되면 EUC-KR(국가공간정보포털은 대개 EUC-KR, 브이월드 일부는 UTF-8)
  const enc = /utf-?8/.test(cpg) ? "utf-8" : /949|euc|ksc/.test(cpg) ? "euc-kr" : by(".dbf") && dbfIsUtf8(by(".dbf").buffer) ? "utf-8" : "euc-kr";
  const shapes = parseShp(shp.buffer);
  const rows = by(".dbf") ? parseDbf(by(".dbf").buffer, enc) : [];
  const features = [];
  shapes.forEach((rings, i) => { if (rings) features.push({ id: i, rings, props: rows[i] || {} }); });
  return { features, prj, encoding: enc };
}

export async function readZip(buffer) {
  if (!globalThis.JSZip) throw new Error("zip 라이브러리를 불러오지 못했습니다");
  const zip = await globalThis.JSZip.loadAsync(buffer);
  const files = [];
  for (const [name, f] of Object.entries(zip.files)) {
    if (f.dir || /__MACOSX/.test(name)) continue;
    if (/\.(shp|dbf|prj|cpg)$/i.test(name)) files.push({ name, buffer: await f.async("arraybuffer") });
  }
  // zip 안에 SHP 묶음이 여럿이면 첫 묶음만 쓴다
  const shp = files.find((f) => /\.shp$/i.test(f.name));
  if (!shp) throw new Error("zip 안에 .shp 파일이 없습니다");
  const stem = shp.name.replace(/\.shp$/i, "");
  return readShapefile(files.filter((f) => f.name.replace(/\.[^.]+$/, "") === stem));
}

// 연속지적도 속성 → { jibun: "100-1"(산이면 "산100-1"), jimok: "대", dong: "구의동", label: "100-1대" }
// 필드명이 자료마다 다르다: 브이월드·LSMD는 JIBUN("100-1대")·PNU, 국가공간정보포털 연속지적도형정보는
// A1 = PNU, A2 = 지역코드(숫자), A3 = 지역이름("서울특별시 광진구 구의동"), A4·A5 = 지번(+지목 한 글자).
// 지역코드처럼 숫자만 긴 값은 지번이 아니다. 지번 칸이 없으면 PNU(19자리: 법정동 10 + 산 1 + 본번 4 + 부번 4)로 만든다.
// 법정동 코드(PNU 앞 10자리) → 이름. LSMD 연속지적도는 동 이름 칸이 없어 이 표로 "구의동 100-1" 검색을 한다.
// 지금은 광진구만(법정동 코드와 필지 수로 대조). 없는 동은 코드로 보여 준다
export const BJD_NAMES = { "1121510100": "서울특별시 광진구 중곡동", "1121510200": "서울특별시 광진구 능동", "1121510300": "서울특별시 광진구 구의동",
  "1121510400": "서울특별시 광진구 광장동", "1121510500": "서울특별시 광진구 자양동", "1121510700": "서울특별시 광진구 화양동", "1121510900": "서울특별시 광진구 군자동" };
const JIBUN_RE = /^(산\s*)?(\d{1,4})(?:-(\d{1,4}))?\s*([가-힣]?)$/;
// 같은 속성은 한 번만 풀어 둔다(구 하나 수만 필지를 검색할 때마다 다시 읽지 않게)
const PI_CACHE = new WeakMap();
export function parcelInfo(props) {
  if (PI_CACHE.has(props)) return PI_CACHE.get(props);
  const r = parcelInfo0(props); PI_CACHE.set(props, r); return r;
}
function parcelInfo0(props) {
  const vals = (ks) => ks.map((k) => props[k]).filter((v) => v != null && String(v).trim() !== "").map((v) => String(v).trim());
  let jibun = "", jimok = "";
  for (const v of vals(["JIBUN", "jibun", "지번", "A5", "A4", "BCHK"])) {
    const m = JIBUN_RE.exec(v);
    if (m) { jibun = (m[1] ? "산" : "") + m[2] + (m[3] && m[3] !== "0" ? "-" + m[3] : ""); jimok = m[4] || jimok; if (jimok) break; }
  }
  const pnu = vals(["PNU", "pnu", "A1"]).find((v) => /^\d{19}$/.test(v));
  if (!jibun && pnu) { const bon = Number(pnu.slice(11, 15)), bu = Number(pnu.slice(15, 19)); jibun = (pnu[10] === "2" ? "산" : "") + bon + (bu ? "-" + bu : ""); }
  if (!jimok) jimok = vals(["JIMOK", "jimok", "지목"])[0] || "";
  if (!jibun) { const v = Object.values(props).map(String).find((x) => JIBUN_RE.test(x.trim()) && !/^\d{5,}$/.test(x.trim())); if (v) { const m = JIBUN_RE.exec(v.trim()); jibun = (m[1] ? "산" : "") + m[2] + (m[3] ? "-" + m[3] : ""); jimok = m[4] || jimok; } }
  const area = vals(["A3", "ADDR", "addr", "주소"]).find((v) => /[가-힣]/.test(v)) || (pnu && BJD_NAMES[pnu.slice(0, 10)]) || "";
  const dong = (area.match(/([가-힣0-9.]+(?:동|가|리|로))\s*$/) || [])[1] || "";
  return { jibun, jimok, dong, area, pnu: pnu || "", label: jibun + jimok };
}
export function parcelLabel(props) { return parcelInfo(props).label; }
// 지목이 '도'(도로)인지
export function isRoadParcel(props) { return parcelInfo(props).jimok === "도"; }
// 지번 검색: "100-1", "구의동 100-1", "산12" 모두. 지번은 같은 것 먼저, 그다음 앞부분이 같은 것
export function matchParcel(props, q) {
  // "서울특별시 광진구 구의동 100-1번지", "구의동100-1번" 모두: 번지·번·쉼표를 빼고 동 이름과 지번을 나눈다
  const t = String(q || "").replace(/번지|번(?=\s|$)/g, "").replace(/[,()]/g, " ").replace(/([가-힣])(산?\d)/g, "$1 $2").replace(/\s+/g, " ").trim(); if (!t) return 0;
  const m = /^(.*?)(산?\s*\d{1,4}(?:-\d{0,4})?)?$/.exec(t), dongQ = (m[1] || "").trim(), jq = (m[2] || "").replace(/\s/g, "").replace(/-$/, "");
  const P = parcelInfo(props);
  // 동 이름을 모르는 자료(코드표에 없는 동)는 동으로 거르지 않는다(지번으로만, 화면에서 여럿이면 골라 씀)
  if (dongQ && P.area && !P.area.replace(/\s/g, "").includes(dongQ.replace(/\s/g, ""))) return 0;
  if (!jq) return dongQ ? 1 : 0;
  if (P.jibun === jq) return 3;
  if (P.jibun.startsWith(jq) && (jq.includes("-") || P.jibun[jq.length] === "-")) return 2;
  return 0;
}

// ---------- DXF ----------
// LWPOLYLINE, POLYLINE(VERTEX)만 읽는다. 닫힌 것만 대지 후보로 쓴다.
export function parseDxf(text) {
  const lines = text.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([parseInt(lines[i].trim(), 10), lines[i + 1].trim()]);
  let insunits = null;
  const feats = [];
  let i = 0, inEntities = false;
  for (; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 9 && v === "$INSUNITS") insunits = parseInt(pairs[i + 1]?.[1], 10);
    if (c === 2 && v === "ENTITIES") inEntities = true;
    if (!inEntities || c !== 0) continue;
    if (v === "LWPOLYLINE") {
      let layer = "0", flags = 0; const pts = []; let cur = null;
      for (i++; i < pairs.length && pairs[i][0] !== 0; i++) {
        const [cc, vv] = pairs[i];
        if (cc === 8) layer = vv;
        else if (cc === 70) flags = parseInt(vv, 10);
        else if (cc === 10) { cur = [parseFloat(vv), 0]; pts.push(cur); }
        else if (cc === 20 && cur) cur[1] = parseFloat(vv);
      }
      i--;
      feats.push({ layer, closed: !!(flags & 1), pts });
    } else if (v === "POLYLINE") {
      let layer = "0", flags = 0; const pts = [];
      for (i++; i < pairs.length && pairs[i][0] !== 0; i++) {
        if (pairs[i][0] === 8) layer = pairs[i][1];
        if (pairs[i][0] === 70) flags = parseInt(pairs[i][1], 10);
      }
      while (i < pairs.length && pairs[i][1] === "VERTEX") {
        let p = [0, 0];
        for (i++; i < pairs.length && pairs[i][0] !== 0; i++) {
          if (pairs[i][0] === 10) p[0] = parseFloat(pairs[i][1]);
          if (pairs[i][0] === 20) p[1] = parseFloat(pairs[i][1]);
        }
        pts.push(p);
      }
      i--;
      feats.push({ layer, closed: !!(flags & 1), pts });
    }
  }
  // 닫힘 플래그가 없어도 첫 점과 끝 점이 같으면 닫힌 것으로 본다
  for (const f of feats) {
    const a = f.pts[0], b = f.pts[f.pts.length - 1];
    if (!f.closed && f.pts.length > 3 && a && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) { f.closed = true; f.pts.pop(); }
  }
  const closed = feats.filter((f) => f.closed && f.pts.length >= 3);
  return {
    insunits, // 4=mm, 6=m
    layers: [...new Set(closed.map((f) => f.layer))],
    features: closed.map((f, k) => ({ id: k, rings: [f.pts], props: { layer: f.layer } })),
  };
}

// ---------- 공통 ----------
const ringArea = (r) => {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; }
  return a / 2;
};
export const featureArea = (f) => Math.abs(ringArea(f.rings[0])) - f.rings.slice(1).reduce((s, r) => s + Math.abs(ringArea(r)), 0);

// 링 끝의 중복 점 제거
export function cleanRing(r) {
  const out = r.slice();
  if (out.length > 1) { const a = out[0], b = out[out.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) out.pop(); }
  return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 1e-6);
}

function pointInRing(p, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// 반직선 p + t·d 가 링 경계를 처음 지나는 t(>0)
function rayExit(p, d, r) {
  let best = Infinity;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const e = [b[0] - a[0], b[1] - a[1]];
    const den = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(den) < 1e-12) continue;
    const w = [a[0] - p[0], a[1] - p[1]];
    const t = (w[0] * e[1] - w[1] * e[0]) / den;
    const u = (w[0] * d[1] - w[1] * d[0]) / den;
    if (t > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.min(best, t);
  }
  return best;
}

// 대지 링(x=E, y=N)의 변마다 바깥쪽에 도로 필지가 붙어 있는지 보고, 있으면 폭을 잰다.
// 폭은 변 중점에서 바깥 법선 방향으로 도로 필지를 가로지른 거리(참고값).
export function detectRoads(ring, features) {
  const roads = features.filter((f) => isRoadParcel(f.props));
  const n = ring.length;
  const sgn = Math.sign(ringArea(ring)) || 1; // CCW면 +1
  return ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.3) return null;
    const out = [sgn * (b[1] - a[1]) / L, -sgn * (b[0] - a[0]) / L];
    const m = [(a[0] + b[0]) / 2 + out[0] * 0.05, (a[1] + b[1]) / 2 + out[1] * 0.05];
    for (const f of roads) {
      const r = cleanRing(f.rings[0]);
      if (!pointInRing(m, r)) continue;
      const t = rayExit(m, out, r);
      return { road: parcelLabel(f.props), width: Number.isFinite(t) ? Math.round((t + 0.05) * 100) / 100 : null };
    }
    return null;
  });
}

// ---------- 경계점 좌표 글 ----------
// 경계점좌표등록부 표를 복사해 붙인 글(PDF가 그림이면 보기 프로그램의 글자 인식 결과)을 읽는다. 한 줄 "부호 X Y",
// 표가 두 칸이면 한 줄에 두 점(부호 X Y 부호 X Y). 숫자 안 쉼표는 뒤가 세 자리 + 소수점·끝이면 천 단위, 한두 자리면 소수점.
// 한글이 든 줄(머리글·지번·발급번호·"이하 여백")은 건너뛴다. 큰 좌표(1,000 넘음)가 있으면 작은 수 줄은 잘못 읽은 것으로 뺀다.
export function parseCoordText(text) {
  const rows = [], skipped = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/[가-힣]/.test(line)) { skipped.push(line); continue; }
    const s = line
      .replace(/(\d),(\d{3})(?=\.\d|\s|$|,\s)/g, "$1$2") // 450,000.00 → 450000.00
      .replace(/(\d),(\d{1,2})(?!\d)/g, "$1.$2") // 200000,51 → 200000.51
      .replace(/[,;|\t]/g, " ");
    const nums = s.split(/\s+/).filter(Boolean).map(Number).filter((x) => Number.isFinite(x));
    if (nums.length >= 3 && nums.length % 3 === 0) for (let i = 0; i < nums.length; i += 3) rows.push({ no: nums[i], X: nums[i + 1], Y: nums[i + 2], line });
    else if (nums.length === 2) rows.push({ no: null, X: nums[0], Y: nums[1], line });
    else if (nums.length) skipped.push(line);
  }
  const big = rows.some((p) => Math.abs(p.X) > 1000 || Math.abs(p.Y) > 1000);
  const dropped = big ? rows.filter((p) => !(Math.abs(p.X) > 1000 && Math.abs(p.Y) > 1000)) : [];
  let pts = rows.filter((p) => !dropped.includes(p));
  pts.forEach((p, i) => { if (p.no == null) p.no = i + 1; });
  // 두 칸 표: 부호가 겹치지 않는 정수면 부호 순서로
  const nos = pts.map((p) => p.no);
  if (nos.every((n) => Number.isInteger(n)) && new Set(nos).size === nos.length) pts = [...pts].sort((a, b) => a.no - b.no);
  // 끝 점이 첫 점과 같으면(닫는 점) 뺀다
  if (pts.length > 3) { const a = pts[0], z = pts[pts.length - 1]; if (Math.abs(a.X - z.X) < 1e-6 && Math.abs(a.Y - z.Y) < 1e-6) pts = pts.slice(0, -1); }
  return { pts: pts.map(({ no, X, Y }) => ({ no, X, Y })), skipped, dropped: dropped.map((p) => p.line) };
}
