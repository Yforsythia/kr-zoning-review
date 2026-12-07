// P6 지상·필로티 주차 배치: 법정 대수를 대지 안 지상(옥외)과 1층 필로티 아래에 실제 구획으로 놓는다.
//   치수: law.parking.layout(시행규칙 제3조·제6조①3나), 8대 이하 특례 law.parking.small_lot(제11조⑤⑥),
//   9대 이상 배치 기준 law.parking.attached_layout(제11조①④ → 제6조①1~4·14).
// 도로 변마다 좌표틀(u = 변 방향, v = 대지 안쪽)을 잡고 세 방식으로 후보를 만든다.
//   road  : 도로를 차로로(제11조⑤2·3). 대지 안 차로 = 필요한 차로 − 포함되는 도로 폭
//   front : 도로 변을 따라 대지 안 차로, 그 뒤에 구획 줄
//   spine : 도로에서 안쪽으로 들어가는 차로 하나, 양옆에 구획 줄
// 구획은 줄마다 앞에서부터 들어가는 자리에 넣는다(고정 폭 구간 채우기). 5대 이하는 세로 2대 연속(⑤4).
// 좌표는 엔진 지역 좌표(x=동, y=북, m). 결과 plate는 MultiPolygon.
import * as G from "./geometry.js";

const r2 = (x) => Math.round(x * 100) / 100;
const EPS = 1e-4;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const len = (a) => Math.hypot(a[0], a[1]);

const DEF_LAYOUT = {
  stall: { general: [2.5, 5.0], disabled: [3.3, 5.0], parallel_general: [2.0, 6.0] },
  aisle: { perpendicular: 6.0, parallel: 5.0 },
};
const DEF_SMALL = {
  max_spaces: 8, aisle_min: 2.5, aisle_by_type: { parallel: 3.0, perpendicular: 6.0 },
  road_as_aisle: { no_sidewalk_road_width_lt: 12, aisle_incl_road: 6.0, aisle_incl_road_parallel: 4.0 },
  sidewalk_road: { road_width_ge: 12, max_spaces: 5, types: ["perpendicular"] },
  tandem: { max_spaces: 5, depth: 2 }, entrance_width: 3.0, entrance_width_dead_end: 2.5, walkway: 0.5,
};
const DEF_ATT = { entrance_width: 3.5, entrance_large_from_spaces: 50, entrance_large_width: 5.5, extended_ratio: 0.3, extended_from_spaces: 50 };

// 도로 변 하나의 좌표틀
export function frameOf(a, b) {
  const L = len(sub(b, a));
  const u = mul(sub(b, a), 1 / L);
  return { a, u, v: [-u[1], u[0]], L }; // CCW 대지에서 왼쪽 = 안쪽
}
export const toW = (f, s, t) => add(f.a, add(mul(f.u, s), mul(f.v, t)));
export const rectMP = (f, s0, s1, t0, t1) => [[[toW(f, s0, t0), toW(f, s1, t0), toW(f, s1, t1), toW(f, s0, t1), toW(f, s0, t0)]]];

// 정사각 기둥: 1층 바닥 외곽 꼭짓점에서부터 변을 따라 중심 간격 span마다(남는 칸은 마지막에 짧게), 안쪽으로 c/2 들인 자리.
// 기본 5.5m = 구획 2대(2.5m × 2) + 기둥 0.5m.
export function makeColumns(footprint, { size = 0.5, span = 5.5 } = {}) {
  const out = [];
  for (const poly of footprint || []) {
    const ring = poly[0].slice(0, -1);
    const ccw = G.signedArea(ring) > 0;
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n];
      const L = len(sub(q, p));
      if (L < 1e-6) continue;
      const f = frameOf(p, q);
      if (!ccw) f.v = mul(f.v, -1);
      // 끝 꼭짓점은 다음 변의 시작점으로 넣는다. 끝 기둥과 너무 가까운(기둥 폭 이내) 중간 기둥은 뺀다
      for (let s = 0; s < L - size - 1e-6; s += span) {
        if (s > 0 && L - size - s < size) break;
        out.push(rectMP(f, s, s + size, 0, size));
      }
    }
  }
  return out;
}

// 기둥을 구획에 맞춰 세우기: 1층 바닥 외곽을 따라 구획·차로와 겹치지 않는 자리에, 중심 간격이 span을 넘지 않게 놓는다.
// 구획이 길게 이어져 span 안에 자리가 없으면 다음 빈자리에 세우고 그 간격을 gaps에 남긴다(전이보 등 구조 검토).
export function fitColumns(footprint, blockers, { size = 0.5, span = 5.5, step = 0.1 } = {}) {
  const out = [], gaps = [];
  const block = blockers?.length ? blockers : [];
  const free = (mp) => !block.length || G.mpArea(G.intersect(mp, block)) < 1e-6;
  for (const poly of footprint || []) {
    const ring = poly[0].slice(0, -1);
    const ccw = G.signedArea(ring) > 0;
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n];
      const L = len(sub(q, p));
      if (L < size) continue;
      const f = frameOf(p, q);
      if (!ccw) f.v = mul(f.v, -1);
      const at = (s) => rectMP(f, s, s + size, 0, size);
      const ok = [];
      for (let s = 0; s <= L - size + 1e-9; s += step) ok.push([s, free(at(s))]);
      const last = L - size;
      let pos = null;
      const first = ok.find(([, v]) => v);
      if (!first) { gaps.push({ edge: i, length: r2(L) }); continue; }
      if (first[0] > 1e-9) gaps.push({ edge: i, length: r2(first[0] + size) });
      pos = first[0]; out.push(at(pos));
      while (pos < last - 1e-9) {
        if (last - pos <= span + 1e-9) break; // 끝 꼭짓점은 다음 변의 첫 기둥
        const within = ok.filter(([s, v]) => v && s > pos + size && s <= pos + span + 1e-9);
        let nx = within.length ? within[within.length - 1][0] : null;
        if (nx == null) { const after = ok.find(([s, v]) => v && s > pos + span); nx = after ? after[0] : null; if (nx == null) { gaps.push({ edge: i, length: r2(last - pos) }); break; } gaps.push({ edge: i, length: r2(nx - pos) }); }
        pos = nx; out.push(at(pos));
      }
    }
  }
  return { columns: out, gaps, max_gap: gaps.reduce((m, g) => Math.max(m, g.length), 0) };
}

// 구획이 허용 영역 안에 드는지. 도형 차집합은 비싸므로(배치 한 번에 수천 번) 먼저 점·변 검사로 확실한 경우를 가른다:
// 꼭짓점 하나가 영역 밖으로 5cm 넘게 나가면 안 듦, 꼭짓점이 모두 영역 안쪽(1mm 넘게)이고 영역 경계가 구획을 지나지 않으면 듦.
// 경계에 닿거나 애매하면 차집합으로 정확히 잰다.
const EDGES = new WeakMap();
const edgesOf = (mp) => {
  let e = EDGES.get(mp);
  if (!e) {
    const segs = [], pts = [];
    for (const poly of mp) for (const rg of poly) { const n = rg.length - (rg.length > 1 && rg[0][0] === rg[rg.length - 1][0] && rg[0][1] === rg[rg.length - 1][1] ? 1 : 0); for (let i = 0; i < n; i++) { segs.push([rg[i], rg[(i + 1) % n]]); pts.push(rg[i]); } }
    e = { segs, pts, rings: mp.map((poly) => poly.map((rg) => rg.slice(0, -1))) };
    EDGES.set(mp, e);
  }
  return e;
};
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const segsCross = (a, b, c, d) => { const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d); return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9)); };
// 볼록 다각형 R(꼭짓점 목록)에 선분 ab를 잘라 넣은 매개변수 구간 [t0, t1](Cyrus–Beck). 안 겹치면 null
function clipSeg(a, b, R, sgn) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  for (let i = 0; i < R.length; i++) {
    const p = R[i], q = R[(i + 1) % R.length], nx = -(q[1] - p[1]) * sgn, ny = (q[0] - p[0]) * sgn;
    const num = nx * (a[0] - p[0]) + ny * (a[1] - p[1]), den = nx * dx + ny * dy;
    if (Math.abs(den) < 1e-12) { if (num < 0) return null; continue; }
    const t = -num / den;
    if (den > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}
// 점에서 볼록 다각형 R 경계까지 안쪽 거리(밖이면 음수)
const inDist = (m, R, sgn) => { let d = Infinity; for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; d = Math.min(d, (-(q[1] - p[1]) * (m[0] - p[0]) + (q[0] - p[0]) * (m[1] - p[1])) * sgn / L); } return d; };
// 확실하면 true/false, 애매하면 null(정확 계산으로)
// 1) 꼭짓점이 영역 밖으로 5cm 넘게 → 안 듦. 2) 구획(볼록)이면: 영역 경계가 구획 안쪽을 지나지 않을 때 구획 안은 통째로 영역 안 또는 밖 → 가운데 점으로 가른다.
function quickFits(rect, allowed) {
  const A = edgesOf(allowed);
  const inA = (q) => A.rings.some((poly) => G.inside(q, poly[0]) && !poly.slice(1).some((h) => G.inside(q, h)));
  for (const poly of rect) {
    if (poly.length !== 1) return null;
    const R = poly[0].slice(0, -1);
    for (const v of R) if (!inA(v) && A.segs.reduce((m, [a, b]) => Math.min(m, segDist(v, a, b)), Infinity) > 0.05) return false;
  }
  for (const poly of rect) {
    const R = poly[0].slice(0, -1);
    // 볼록성·방향
    let sgn = 0;
    for (let i = 0; i < R.length; i++) { const c = cross(R[i], R[(i + 1) % R.length], R[(i + 2) % R.length]); if (Math.abs(c) < 1e-12) continue; const sg = Math.sign(c); if (!sgn) sgn = sg; else if (sg !== sgn) return null; }
    if (!sgn) return null;
    for (const [a, b] of A.segs) {
      const t = clipSeg(a, b, R, sgn);
      if (!t || t[1] - t[0] < 1e-9) continue;
      const tm = (t[0] + t[1]) / 2, m = [a[0] + (b[0] - a[0]) * tm, a[1] + (b[1] - a[1]) * tm];
      if (inDist(m, R, sgn) > 1e-6) return null; // 영역 경계가 구획 안을 지난다
    }
    const c = R.reduce((o, q) => [o[0] + q[0] / R.length, o[1] + q[1] / R.length], [0, 0]);
    if (!inA(c)) return false;
  }
  return true;
}
export function fits(rect, allowed) {
  const q = quickFits(rect, allowed);
  if (q !== null) return q;
  return G.mpArea(G.difference(rect, allowed)) < EPS;
}

// 한 줄 채우기: s 방향으로 [s0, s1] 안에서 폭 widths(k)인 칸을 앞에서부터 넣는다. mk(s, w) → 시험할 도형(구획 + 그 앞 차로)
// col = { per, gap }: 구획 per대를 잇달아 놓을 때마다 기둥 폭 gap만큼 띄우고 그 가운데를 gaps에 남긴다(도로 기준 격자의 x줄)
function fillRow(s0, s1, widthOf, mk, allowed, maxN = Infinity, step = 0.1, col = null) {
  const got = [];
  got.gaps = [];
  let s = s0, run = 0;
  while (got.length < maxN) {
    const w = widthOf(got.length);
    if (s + w > s1 + 1e-9) break;
    if (fits(mk(s, w), allowed)) {
      got.push({ s, w }); s += w; run++;
      if (col && run >= col.per) { got.gaps.push(s + col.gap / 2); s += col.gap; run = 0; }
    } else { s += step; if (col && run) { got.gaps.push(s - step / 2); run = 0; } }
  }
  return got;
}

// 도로 기준 격자 기둥: 좌표틀 f(u = 도로 방향 = x, v = 도로에 수직 = y)에서 x줄은 구획 사이 자리(gaps)를 쓰고
// 그 밖은 span 간격으로 늘린다. y줄은 1층 바닥 앞면부터 뒷면까지 spanY 이하로 고르게. 바닥 안에 들고 구획·차로·코어와 안 겹치는 교점에 세운다.
export function roadGridColumns(f, gaps, footprint, blockers, { size = 0.5, span = 5.5, span_y = 6.0, min_gap = null, xs: xsUser = null, ys: ysUser = null } = {}) {
  const ps = (footprint || []).flatMap((poly) => poly[0]);
  if (!ps.length) return { columns: [], cells: [], xs: [], ys: [], xs_rel: [], ys_rel: [] };
  const S = ps.map((p) => (p[0] - f.a[0]) * f.u[0] + (p[1] - f.a[1]) * f.u[1]), T = ps.map((p) => (p[0] - f.a[0]) * f.v[0] + (p[1] - f.a[1]) * f.v[1]);
  const sMin = Math.min(...S), tMin = Math.min(...T);
  const s0 = sMin + size / 2, s1 = Math.max(...S) - size / 2, t0 = tMin + size / 2, t1 = Math.max(...T) - size / 2;
  const clampS = (x) => Math.min(s1, Math.max(s0, x)), clampT = (y) => Math.min(t1, Math.max(t0, y));
  const minGap = min_gap ?? Math.max(2, span * 0.4);
  let merged = 0;
  // 타협: 너무 가까운 두 줄은 하나로. 건물 끝 줄은 그대로 두고, 둘 다 안쪽 줄이면 가운데로 옮긴다
  const mergeClose = (arr, e0, e1) => {
    const edge = (x) => Math.abs(x - e0) < 1e-6 || Math.abs(x - e1) < 1e-6;
    for (let again = true; again;) {
      again = false;
      for (let i = 1; i < arr.length; i++) if (arr[i] - arr[i - 1] < minGap - 1e-6) {
        const a = arr[i - 1], b = arr[i];
        arr.splice(i - 1, 2, edge(a) ? a : edge(b) ? b : (a + b) / 2); merged++; again = true; break;
      }
    }
    return arr;
  };
  // 너무 긴 칸은 똑같이 나눈다
  const splitLong = (arr, max) => arr.flatMap((x, i) => { if (!i) return [x]; const d = x - arr[i - 1], k = Math.max(1, Math.ceil(d / max - 1e-9)); return Array.from({ length: k }, (_, j) => arr[i - 1] + d * (j + 1) / k); });
  // 직접 정한 줄: 건물 안으로 당기고(반올림하면 끝 기둥이 바닥 밖으로 나가므로 그대로), 같은 자리는 하나로
  const uniqSorted = (a) => a.sort((x, y) => x - y).filter((x, i, arr) => !i || x - arr[i - 1] > 0.005);
  let xs, ys, manual = false;
  if (Array.isArray(xsUser) && xsUser.length) { xs = uniqSorted(xsUser.map((r) => clampS(sMin + r))); manual = true; }
  else {
    xs = [...new Set(gaps.map((x) => Math.round(x * 100) / 100))].filter((x) => x >= s0 - 1e-6 && x <= s1 + 1e-6).sort((a, b) => a - b);
    if (!xs.length) xs = [s0];
    while (xs[0] - span > s0 + size) xs.unshift(xs[0] - span);
    while (xs[xs.length - 1] + span < s1 - size) xs.push(xs[xs.length - 1] + span);
    if (xs[0] - s0 > size) xs.unshift(s0);
    if (s1 - xs[xs.length - 1] > size) xs.push(s1);
    xs = splitLong(mergeClose(xs, s0, s1), span);
  }
  if (Array.isArray(ysUser) && ysUser.length) { ys = uniqSorted(ysUser.map((r) => clampT(tMin + r))); manual = true; }
  else {
    const ny = Math.max(1, Math.ceil((t1 - t0) / span_y - 1e-9));
    ys = Array.from({ length: ny + 1 }, (_, k) => t0 + (t1 - t0) * k / ny);
  }
  const block = blockers?.length ? blockers : [];
  const columns = [], cells = [];
  let blocked = 0;
  xs.forEach((x, ix) => ys.forEach((y, iy) => {
    const c = rectMP(f, x - size / 2, x + size / 2, y - size / 2, y + size / 2);
    if (G.mpArea(G.difference(c, footprint)) > 1e-4) return;
    if (block.length && G.mpArea(G.intersect(c, block)) > 1e-6) { blocked++; return; }
    columns.push(c); cells.push({ ix, iy });
  }));
  const gapMax = (a) => a.slice(1).reduce((m, x, i) => Math.max(m, x - a[i]), 0);
  const gapMin = (a) => a.slice(1).reduce((m, x, i) => Math.min(m, x - a[i]), Infinity);
  return { columns, cells, xs: xs.map(r2), ys: ys.map(r2), xs_rel: xs.map((x) => r2(x - sMin)), ys_rel: ys.map((y) => r2(y - tMin)),
    max_x: r2(gapMax(xs)), max_y: r2(gapMax(ys)), min_x: xs.length > 1 ? r2(gapMin(xs)) : null, min_y: ys.length > 1 ? r2(gapMin(ys)) : null, min_gap: r2(minGap), merged, blocked, manual };
}

// 도형들의 합 (빈 것 제외)
const U = (list) => (list.length ? G.union(...list) : []);

// 후보 하나를 정리해 결과 구조로
function finish(c, ctx, needIndoor = null) {
  const { target, footprint, buildable, line } = ctx;
  // 법정 대수보다 많으면 건물 밑에 들어간 구획부터 뺀다(세로 연속 뒤 칸 먼저)
  let stalls = c.stalls.slice();
  const ov = (st) => (footprint.length ? G.mpArea(G.intersect(st.plate, footprint)) : 0);
  stalls.forEach((st) => { st.under = r2(ov(st)); });
  if (target != null && stalls.length > target) {
    // 장애인전용 구획은 마지막까지 남긴다
    const order = stalls.slice().sort((x, y) => (x.kind === "disabled") - (y.kind === "disabled") || y.under - x.under || (y.rear ? 1 : 0) - (x.rear ? 1 : 0));
    const drop = new Set();
    for (const st of order) {
      if (stalls.length - drop.size <= target) break;
      if (!st.rear && st.rearOf && !drop.has(st.rearOf)) { drop.add(st.rearOf); continue; }
      drop.add(st);
    }
    stalls = stalls.filter((st) => !drop.has(st));
  }
  const measure = (ss) => {
    const aisles = c.aisleOf ? c.aisleOf(ss) : [];
    const parkMP = U([...ss.map((s) => s.plate), ...aisles]);
    const indoorMP = footprint.length ? G.difference(footprint, ...[parkMP, ...ctx.obstacles].filter((m) => m.length)) : [];
    return { aisles, parkMP, indoorMP, indoor: G.mpArea(indoorMP) };
  };
  let m = measure(stalls);
  // 용도 우선안: 1층 실내 면적이 모자라면 건물 밑을 많이 쓰는 구획부터 뺀다(세로 연속 뒤 칸 먼저)
  while (needIndoor != null && m.indoor + 1e-6 < needIndoor && stalls.some((st) => st.under > 0)) {
    const cand = stalls.filter((st) => st.under > 0 && !(st.rearOf && stalls.includes(st.rearOf)));
    if (!cand.length) break;
    const worst = cand.sort((x, y) => (x.kind === "disabled") - (y.kind === "disabled") || y.under - x.under)[0];
    stalls = stalls.filter((st) => st !== worst);
    m = measure(stalls);
  }
  const { aisles, parkMP, indoorMP } = m;
  const underMP = footprint.length && parkMP.length ? G.intersect(parkMP, footprint) : [];
  const under = G.mpArea(underMP);
  const openBand = G.difference(line, buildable);
  stalls.forEach((st) => { st.on_open_space = openBand.length ? G.mpArea(G.intersect(st.plate, openBand)) > 0.05 : false; });
  const outdoorLeft = G.mpArea(G.difference(line, ...[footprint, parkMP].filter((m) => m.length)));
  return {
    mode: c.mode, type: c.type, edge: c.edge, edge_label: c.edge_label, tandem: !!c.tandem, grid: c.grid,
    aisle_width: c.aisle_width, aisle_in_site: c.aisle_in_site, road_included: c.road_included ?? 0,
    entrance: c.entranceOf ? c.entranceOf(stalls) : null,
    stalls: stalls.map((st, i) => ({ no: i + 1, plate: st.plate, w: st.w, d: st.d, kind: st.kind, rear: !!st.rear, under: st.under, on_open_space: st.on_open_space })),
    aisles, count: stalls.length, max_count: c.stalls.length,
    under_area: r2(under), park_area: r2(G.mpArea(parkMP)),
    indoor_plate: indoorMP, indoor_area: r2(G.mpArea(indoorMP)), outdoor_left: r2(outdoorLeft),
    basis: c.basis,
  };
}

// 후보 만들기
function candidates(ctx) {
  const { edges, line, allowed, target, L, S, opts } = ctx;
  const small = target != null && target <= S.max_spaces;
  const out = [];
  const types = opts.types || ["perpendicular", "parallel"];
  const nDis = ctx.disabled || 0;
  for (const e of edges) {
    const f = frameOf(e.a, e.b);
    if (f.L < 2.5) continue;
    const rd = e.road || {};
    const W = Number(rd.width) || 0;
    for (const type of types) {
      const perp = type === "perpendicular";
      const [sw, sd] = perp ? (L.stall.general || [2.5, 5.0]) : (L.stall.parallel_general || [2.0, 6.0]);
      // 줄 방향 폭(along)과 깊이(depth)
      const along = perp ? sw : sd, depth = perp ? sd : sw;
      const disW = perp ? (L.stall.disabled || [3.3, 5.0])[0] : along;
      const widthOf = (k) => (k < nDis ? disW : along);
      const aisleW = small ? (S.aisle_by_type?.[type] ?? 6.0) : (L.aisle?.[type] ?? 6.0);
      const tandemOK = perp && target != null && target <= (S.tandem?.max_spaces ?? 5);
      const variants = [];
      // road: 도로를 차로로
      const ra = S.road_as_aisle || {};
      if (small && !rd.sidewalk && W > 0 && W < (ra.no_sidewalk_road_width_lt ?? 12)) {
        const incl = rd.centerline ? W / 2 : W;
        const need = perp ? (ra.aisle_incl_road ?? 6.0) : (ra.aisle_incl_road_parallel ?? 4.0);
        variants.push({ mode: "road", da: Math.max(0, need - incl), incl, need,
          basis: `시행규칙 제11조⑤2: 보도·차도 구분 없는 ${W}m 도로를 차로로, 도로 포함 ${r2(incl)}m(${rd.centerline ? "중앙선까지" : "반대쪽 경계선까지"}) + 대지 안 ${r2(Math.max(0, need - incl))}m = ${need}m 이상` });
      }
      const swr = S.sidewalk_road || {};
      if (rd.sidewalk && W >= (swr.road_width_ge ?? 12) && perp && target != null && target <= (swr.max_spaces ?? 5))
        variants.push({ mode: "road", da: 0, incl: W, need: 0, basis: `시행규칙 제11조⑤3: 보도 있는 ${W}m 도로를 차로로 직각주차(5대 이하, 이용 지장 없는 경우)` });
      variants.push({ mode: "front", da: aisleW, incl: 0, need: aisleW,
        basis: `대지 안 차로 ${aisleW}m (${small ? "시행규칙 제11조⑤1 표" : "제11조① → 제6조①3나 표, 출입구 1개"})` });
      for (const vr of variants) {
        for (const tandem of tandemOK ? [false, true] : [false]) {
          const mk = (t0) => (s, w) => rectMP(f, s, s + w, 0, t0 + depth);
          const row1 = fillRow(0, f.L, widthOf, mk(vr.da), allowed, Infinity, 0.1, ctx.colGrid ? { per: Math.max(1, Math.floor((ctx.colGrid.span - ctx.colGrid.size) / along + 1e-9)), gap: ctx.colGrid.size } : null);
          const stalls = row1.map((g, k) => ({ plate: rectMP(f, g.s, g.s + g.w, vr.da, vr.da + depth), w: g.w, d: depth, s: g.s, kind: k < nDis && perp ? "disabled" : type }));
          if (tandem) {
            for (const st of stalls.slice()) {
              const rear = rectMP(f, st.s, st.s + st.w, vr.da + depth, vr.da + 2 * depth);
              if (fits(rear, allowed)) { const r = { plate: rear, w: st.w, d: depth, s: st.s, kind: type, rear: true }; st.rearOf = r; stalls.push(r); }
            }
          }
          if (!stalls.length) continue;
          const da = vr.da;
          out.push({
            mode: vr.mode, type, edge: e.i, edge_label: e.label, tandem, stalls, basis: vr.basis, grid: { f, gaps: row1.gaps },
            aisle_width: vr.mode === "road" ? vr.need : aisleW, aisle_in_site: r2(da), road_included: vr.mode === "road" ? r2(vr.incl) : 0,
            aisleOf: (ss) => {
              if (!(da > 0) || !ss.length) return [];
              const fr = ss.filter((x) => !x.rear);
              const s0 = Math.min(...fr.map((x) => x.s)), s1 = Math.max(...fr.map((x) => x.s + x.w));
              return [rectMP(f, s0, s1, 0, da)];
            },
            entranceOf: (ss) => {
              const fr = ss.filter((x) => !x.rear);
              if (!fr.length) return null;
              const s0 = Math.min(...fr.map((x) => x.s)), s1 = Math.max(...fr.map((x) => x.s + x.w));
              return { edge: e.i, width: r2(s1 - s0), seg: [toW(f, s0, 0), toW(f, s1, 0)], dead_end: !!rd.dead_end };
            },
          });
        }
      }
      // spine: 안쪽으로 들어가는 차로
      for (let u0 = 0; u0 + aisleW <= f.L + 1e-9; u0 += opts.spine_step ?? 0.5) {
        let vmax = 0;
        for (let v = depth; v <= 80; v += 0.5) { if (fits(rectMP(f, u0, u0 + aisleW, 0, v), allowed)) vmax = v; else break; }
        if (vmax < along) continue;
        const left = fillRow(0, vmax, widthOf, (s, w) => rectMP(f, u0 - depth, u0, s, s + w), allowed);
        const nL = left.length;
        const right = fillRow(0, vmax, (k) => widthOf(k + nL), (s, w) => rectMP(f, u0 + aisleW, u0 + aisleW + depth, s, s + w), allowed);
        const stalls = [
          ...left.map((g) => ({ plate: rectMP(f, u0 - depth, u0, g.s, g.s + g.w), w: g.w, d: depth, s: g.s, kind: type })),
          ...right.map((g) => ({ plate: rectMP(f, u0 + aisleW, u0 + aisleW + depth, g.s, g.s + g.w), w: g.w, d: depth, s: g.s, kind: type })),
        ];
        stalls.forEach((st, k) => { if (k < nDis && perp) st.kind = "disabled"; });
        if (!stalls.length) continue;
        out.push({
          mode: "spine", type, edge: e.i, edge_label: e.label, stalls, aisle_width: aisleW, aisle_in_site: aisleW, grid: { f, gaps: [] },
          basis: `안쪽 차로 ${aisleW}m (${small ? "시행규칙 제11조⑤1 표" : "제11조① → 제6조①3나 표, 출입구 1개"}), 출입구 ${aisleW}m`,
          aisleOf: (ss) => (ss.length ? [rectMP(f, u0, u0 + aisleW, 0, Math.max(...ss.map((x) => x.s + x.w)))] : []),
          entranceOf: () => ({ edge: e.i, width: aisleW, seg: [toW(f, u0, 0), toW(f, u0 + aisleW, 0)], dead_end: !!rd.dead_end }),
        });
      }
    }
  }
  return out;
}

// 판정표
function checks(lay, ctx) {
  const { target, S, A, L, roadsN } = ctx;
  const small = target != null && target <= S.max_spaces;
  const rows = [];
  const row = (id, label, status, value, need, source) => rows.push({ id, label, status, value, need, source });
  const [sw, sd] = L.stall.general || [2.5, 5.0];
  row("stall", "주차단위구획", "ok", lay.type === "parallel" ? `평행 ${(L.stall.parallel_general || [2, 6]).join("×")}m` : `직각 ${sw}×${sd}m`, "제3조① 표 이상", "주차장법 시행규칙 제3조제1항");
  if (lay.mode === "road")
    row("road_aisle", "도로를 차로로 사용", "check", `도로 포함 ${lay.road_included}m + 대지 안 ${lay.aisle_in_site}m`, small ? "보도 유무·폭·중앙선 조건" : "8대 이하만", lay.road_included && ctx.sidewalkOf(lay.edge) ? "주차장법 시행규칙 제11조제5항제3호" : "주차장법 시행규칙 제11조제5항제2호");
  else row("aisle", "차로 너비", "ok", `${lay.aisle_width}m`, small ? `${lay.type === "parallel" ? "평행 3.0" : "직각 6.0"}m 이상` : `${lay.type === "parallel" ? "평행 5.0" : "직각 6.0"}m 이상(출입구 1개)`, small ? "주차장법 시행규칙 제11조제5항제1호" : "주차장법 시행규칙 제11조제1항, 제6조제1항제3호나목");
  if (lay.tandem) row("tandem", "세로 2대 연속 배치", target <= (S.tandem?.max_spaces ?? 5) ? "ok" : "fail", `${lay.stalls.filter((s) => s.rear).length}대 뒤 칸`, "5대 이하", "주차장법 시행규칙 제11조제5항제4호");
  const ew = lay.entrance?.width ?? null;
  const needE = small ? (lay.entrance?.dead_end ? S.entrance_width_dead_end : S.entrance_width) : (target >= (A.entrance_large_from_spaces ?? 50) ? A.entrance_large_width : A.entrance_width);
  row("entrance", "출입구 너비", ew != null && ew + 1e-9 >= needE ? (small && lay.entrance?.dead_end ? "check" : "ok") : "fail", ew != null ? `${ew}m` : "–",
    `${needE}m 이상${small && lay.entrance?.dead_end ? "(막다른 도로, 구청장 인정 시)" : ""}`, small ? "주차장법 시행규칙 제11조제5항제5호" : "주차장법 시행규칙 제11조제1항, 제6조제1항제4호");
  if (ctx.opts.walkway) row("walkway", "시설물과 구획 사이 보행 통로", "ok", `${S.walkway ?? 0.5}m 띄움`, "통행로가 필요한 경우 0.5m 이상", "주차장법 시행규칙 제11조제5항제6호");
  else row("walkway", "시설물과 구획 사이 보행 통로", "check", "띄우지 않음", "통행로가 필요한 경우 0.5m 이상", "주차장법 시행규칙 제11조제5항제6호");
  if (lay.mode === "road") row("obstacle", "도로와 구획선 사이 장애물", "check", "담장 등 두지 않음(배치에 그리지 않음)", "장애물 금지", "주차장법 시행규칙 제11조제6항");
  if (target >= 10) row("disabled", "장애인전용주차구획", ctx.disabled ? (ctx.ratioGiven ? "ok" : "check") : "fail", `${ctx.disabled}대${ctx.ratioGiven ? "" : " (비율 미입력: 법 하한 2%로 계산)"}`, `${Math.round(ctx.ratio * 100)}% 이상(조례), 총 10대 이상`, "주차장법 시행령 별표1 비고10, 장애인등편의법 시행령 별표2");
  if (target >= (A.extended_from_spaces ?? 50)) row("extended", "확장형 주차단위구획", "check", "배치에 반영 안 함", `${Math.round((A.extended_ratio ?? 0.3) * 100)}% 이상`, "주차장법 시행규칙 제11조제4항, 제6조제1항제14호");
  if (!small) row("sight", "출구 부근 시야", "check", "확인 필요", "출구에서 2m 후퇴, 높이 1.4m에서 좌우 60°", "주차장법 시행규칙 제6조제1항제2호");
  if (!small && roadsN >= 2) row("two_roads", "출입구 위치(도로 둘 이상)", "check", `변 ${lay.edge_label}`, "교통 지장이 적은 도로", "주차장법 시행규칙 제11조제1항, 제5조제6호");
  if (lay.mode === "spine") row("turn", "차로 끝 회차", "check", "판정 안 함", "막다른 차로는 회차 공간 확인", "가정");
  const onOpen = lay.stalls.filter((s) => s.on_open_space).length;
  if (onOpen) row("open_space", "대지안의 공지 위 구획", "check", `${onOpen}대`, "공지에 주차 가능 여부는 구청 해석 확인", "건축법 제58조 (가정: 가능)");
  row("count", "배치 대수", lay.count >= (target ?? 0) ? "ok" : "fail", `${lay.count}대`, `법정 ${target ?? "?"}대`, "주차장법 시행령 별표1");
  return rows;
}

// 배치 계산
// input: { line, lineEdges, buildable, footprint(1층 바닥 MP), obstacles:[MP...](코어·계단·승강기), required(법정 대수),
//          need1F(용도 우선안의 1층 실내 면적, 없으면 null), roads:[{edge,width,sidewalk,centerline,dead_end}],
//          opts:{ under_building(필로티 아래 허용, 기본 true), columns:{on,size,span,mode:"fit"(구획에 맞춰 세움, 기본)|"fixed"(모서리부터 간격 고정, 피함)},
//                 walkway, types, ratio(장애인 비율) } }
export function planParking({ line, lineEdges, buildable, footprint = [], obstacles = [], required, need1F = null, opts = {}, constantFull = () => null }) {
  const L = { ...DEF_LAYOUT, ...(constantFull("law.parking.layout")?.value || {}) };
  const S = { ...DEF_SMALL, ...(constantFull("law.parking.small_lot")?.value || {}) };
  const A = { ...DEF_ATT, ...(constantFull("law.parking.attached_layout")?.value || {}) };
  const lineMP = [[[...line, line[0]]]];
  const under = opts.under_building !== false;
  const colMode = opts.columns?.mode === "fixed" ? "fixed" : opts.columns?.mode === "fit" ? "fit" : "grid";
  const colOn = under && opts.columns?.on !== false && footprint.length > 0;
  const cols = colOn && colMode === "fixed" ? makeColumns(footprint, opts.columns || {}) : [];
  let block = [...obstacles.filter((m) => m?.length), ...cols];
  if (!under && footprint.length) block.push(footprint);
  if (opts.walkway && block.length) {
    const w = S.walkway ?? 0.5;
    const caps = [];
    for (const mp of [...obstacles.filter((m) => m?.length), ...(under ? [] : [footprint])]) for (const poly of mp) {
      const ring = poly[0];
      for (let i = 0; i < ring.length - 1; i++) caps.push(G.bufferSegment(ring[i], ring[i + 1], w));
    }
    block = [...block, ...caps];
  }
  const allowed = block.length ? G.difference(lineMP, ...block) : lineMP;
  const target = required ?? null;
  const ratioGiven = opts.ratio != null && opts.ratio !== "";
  const ratio = ratioGiven ? Number(opts.ratio) / (Number(opts.ratio) > 1 ? 100 : 1) : 0.02;
  const disabled = target != null && target >= 10 ? Math.ceil(target * ratio - 1e-9) : 0;
  const n = line.length;
  const edges = [];
  lineEdges.forEach((e, i) => {
    if (e.type !== "road" || e.kind === "corner_cut" || e.kind === "step") return;
    const rd = { ...(e.road || {}), ...(opts.roads?.[e._i ?? i] || {}) };
    edges.push({ i, a: line[i], b: line[(i + 1) % n], road: rd, label: e.label ?? `${i + 1}` });
  });
  const roadsN = edges.length;
  const ctx = { edges, line: lineMP, allowed, target, L, S, A, opts, footprint, buildable,
    colGrid: colOn && colMode === "grid" ? { size: opts.columns?.size ?? 0.5, span: opts.columns?.span ?? 5.5 } : null, obstacles: [...obstacles.filter((m) => m?.length), ...cols], disabled, ratio, ratioGiven, roadsN,
    sidewalkOf: (i) => !!edges.find((x) => x.i === i)?.road?.sidewalk };
  if (!edges.length) return { ok: false, reason: "도로에 접한 변이 없어 출입구를 둘 수 없습니다", columns: cols, target };
  if (target == null) return { ok: false, reason: "법정 주차대수가 없어 배치하지 않았습니다(세대 구성 등 입력 필요)", columns: cols, target };
  if (target === 0) return { ok: true, target: 0, parking_first: null, use_first: null, columns: cols, note: "법정 주차대수 0대" };
  const raw = candidates(ctx);
  // 같은 결과(대수·건물 밑 면적·방식) 하나만
  const dedup = (list) => { const seen = new Set(); return list.filter((x) => { const k = `${x.mode}|${x.type}|${x.edge}|${x.count}|${x.under_area}|${x.tandem}`; if (seen.has(k)) return false; seen.add(k); return true; }); };
  const uniq = dedup(raw.map((c) => finish(c, ctx)));
  const simple = (x) => (x.mode === "road" ? 0 : x.mode === "front" ? 1 : 2) + (x.tandem ? 0.5 : 0);
  const byParking = (x, y) => Math.min(y.count, target) - Math.min(x.count, target) || y.indoor_area - x.indoor_area || x.under_area - y.under_area || simple(x) - simple(y) || x.park_area - y.park_area;
  const pf = uniq.slice().sort(byParking)[0] || null;
  let uf = null;
  if (need1F != null) {
    const okUse = dedup(raw.map((c) => finish(c, ctx, need1F))).filter((x) => x.indoor_area + 1e-6 >= need1F);
    uf = okUse.sort(byParking)[0] || null;
  }
  const pack = (lay, id, label) => {
    if (!lay) return null;
    if (colOn && colMode === "grid") {
      const rg = roadGridColumns(lay.grid.f, lay.grid.gaps, footprint, U([...lay.stalls.map((x) => x.plate), ...lay.aisles, ...obstacles.filter((m) => m?.length)]), opts.columns || {});
      lay = { ...lay, columns: rg.columns, col_grid: rg, col_max_gap: Math.max(rg.max_x, rg.max_y) };
    } else if (colOn && colMode === "fit") {
      const fc = fitColumns(footprint, U([...lay.stalls.map((x) => x.plate), ...lay.aisles]), opts.columns || {});
      lay = { ...lay, columns: fc.columns, col_gaps: fc.gaps, col_max_gap: fc.max_gap };
    } else lay = { ...lay, columns: cols };
    const rows = checks(lay, ctx);
    if (colOn) {
      const span = opts.columns?.span ?? 5.5;
      const spanY = opts.columns?.span_y ?? 6.0;
      if (colMode === "grid") rows.splice(rows.length - 1, 0, { id: "columns", label: "기둥(도로 기준 x·y 격자)",
        status: (() => { const g = lay.col_grid, close = (g.min_x != null && g.min_x < g.min_gap - 1e-6) || (g.min_y != null && g.min_y < g.min_gap - 1e-6); return g.max_x > span + 1e-6 || g.max_y > spanY + 1e-6 || close || g.blocked ? "check" : "ok"; })(),
        value: `${lay.col_grid.manual ? "직접 정함 · " : ""}x줄 ${lay.col_grid.xs.length}개(도로와 평행 방향, ${lay.col_grid.min_x ?? "–"}~${lay.col_grid.max_x}m) × y줄 ${lay.col_grid.ys.length}개(${lay.col_grid.min_y ?? "–"}~${lay.col_grid.max_y}m), 기둥 ${lay.columns.length}개${lay.col_grid.merged ? ` · 가까운 줄 ${lay.col_grid.merged}곳을 하나로 합침` : ""}${lay.col_grid.blocked ? ` · 구획·차로·코어와 겹쳐 뺀 기둥 ${lay.col_grid.blocked}개` : ""}`,
        need: `x ${span}m · y ${spanY}m 이하, 줄 사이 ${lay.col_grid.min_gap}m 이상, ${opts.columns?.size ?? 0.5}m각`, source: "구조 가정(설정값)" });
      else rows.splice(rows.length - 1, 0, colMode === "fit"
        ? { id: "columns", label: "기둥(구획에 맞춰 세움)", status: lay.col_max_gap > span + 1e-6 ? "check" : "ok", value: lay.col_max_gap > span + 1e-6 ? `가장 긴 간격 ${lay.col_max_gap}m` : `${lay.columns.length}개`, need: `중심 간격 ${span}m 이하`, source: "구조 가정(설정값)" }
        : { id: "columns", label: "기둥(간격 고정)", status: "ok", value: `${lay.columns.length}개를 피함`, need: `중심 간격 ${span}m, ${opts.columns?.size ?? 0.5}m각`, source: "구조 가정(설정값)" });
    }
    return { ...lay, id, label, rows, ok: rows.every((r) => r.status !== "fail"), short: Math.max(0, target - lay.count),
      need1F: id === "use_first" ? need1F : null };
  };
  const res = {
    ok: true, target, columns: cols, disabled, small: target <= S.max_spaces,
    parking_first: pack(pf, "parking_first", "주차 우선안"),
    use_first: need1F != null ? pack(uf, "use_first", "용도 우선안") : null,
    cands_n: uniq.length,
    max_possible: uniq.reduce((m, x) => Math.max(m, x.max_count), 0),
  };
  if (need1F != null && !uf) res.use_first_reason = `1층 용도 ${r2(need1F)}㎡를 남기는 배치가 없습니다`;
  return res;
}

// 결과를 근거(trace) 줄로
export function parkingTrace(res, trace) {
  if (!res) return;
  for (const lay of [res.parking_first, res.use_first].filter(Boolean)) {
    trace.push({ label: `주차 배치 (${lay.label})`, value: lay.count, unit: "대", key: `parking_layout_${lay.id}`,
      sources: [...new Set(lay.rows.map((r) => r.source))], verification: lay.rows.some((r) => r.status === "check") ? "secondary" : "primary",
      note: `${lay.basis} · 법정 ${res.target}대${lay.short ? `, 부족 ${lay.short}대` : ""} · 1층 건물 밑 주차 ${lay.under_area}㎡ · 1층 실내 남음 ${lay.indoor_area}㎡` });
  }
}
