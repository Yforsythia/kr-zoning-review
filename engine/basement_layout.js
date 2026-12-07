// P7 지하주차 배치: 지하로 보낼 대수를 층마다 실제 구획으로 놓고, 경사로(램프) 또는 자동차용 승강기로 도로와 잇는다.
//   치수: law.parking.layout(구획·차로), law.parking.ramp(제6조①5·7), law.parking.ramp_transition(별표1, 미수령·가정),
//   law.parking.car_lift(제6조①6 → 제16조의2①1·3).
// 지하층 바닥 = 대지경계선에서 외벽 거리(기본 0.5m)만큼 들인 다각형 − 코어(계단·승강기).
// 도로 변 좌표틀(u = 변 방향, v = 대지 안쪽)에서
//   램프: 도로에서 v 방향으로 곧게 내려간다. 길이 = 도로 접한 3m(8.5%) + 완화구간(50대 이상) + 나머지(17%).
//   연결 차로: 램프 바닥에서 v 방향으로 이어지는 폭 6m 차로. 층간 램프는 같은 자리에 되돌아 겹친다고 본다(가정).
//   모듈: 연결 차로에서 u 방향으로 뻗는 차로 6m, 양쪽에 직각 구획 5m(5 + 6 + 5 = 16m)를 v 방향으로 되풀이.
//   연결 차로 양옆에도 직각 구획을 놓는다.
// 기둥: fit(구획에 맞춤) = 구획 n대마다 기둥 폭만큼 띄우고 그 자리에 기둥, fixed(격자 고정) = 바닥 전체에 간격 격자를 놓고 피함.
import * as G from "./geometry.js";
import * as PL from "./parking_layout.js";

const r2 = (x) => Math.round(x * 100) / 100;
const U = (list) => (list.length ? G.union(...list) : []);
// 점수 비교(앞 항목부터, 큰 쪽이 좋음)
const cmp = (a, b) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] > b[k] ? 1 : -1; return 0; };

const DEF_RAMP = { width: { straight_1lane: 3.3, straight_2lane: 6.0 }, slope_max: { straight: 0.17 }, near_road: { length: 3, straight: 0.085 },
  two_lane_from_spaces: 50, transition_from_spaces: 50, clear_height_aisle: 2.3, clear_height_parking: 2.1 };
const DEF_TRANS = { rows: [{ from_spaces: 50, to_spaces: 99, convex: 1.7, concave: 0 }, { from_spaces: 100, to_spaces: null, convex: 1.7, concave: 2.0 }], slope_ratio: 0.5, near_road_counts_as_convex: true };
const DEF_LIFT = { per_spaces: 30, front_space: { medium: [8.1, 9.5] }, turntable: { medium: 4.0, margin: 1.0 }, waiting: { from_spaces: 20, every: 20, medium: [5.2, 2.0] }, shaft_default: [3.2, 6.2] };

// 램프 길이(직선): 도로 접한 3m는 8.5% 이하(①5바), 나머지는 17% 이하(①5라).
// 50대 이상은 별표1 완화구간(경사는 최대의 1/2 이하): 볼록형(위쪽 끝) 1.7m, 100대 이상은 오목형(아래쪽 끝) 2m 추가.
// 도로 접한 구간이 볼록형 길이 이상이고 경사가 완화 경사 이하이면 볼록형 완화구간을 겸한다고 본다(가정).
export function rampLength(drop, { total = 0, R = DEF_RAMP, T = DEF_TRANS } = {}) {
  const smax = R.slope_max?.straight ?? 0.17;
  const nr = R.near_road || { length: 3, straight: 0.085 };
  const ts = smax * (T.slope_ratio ?? 0.5);
  const parts = [{ label: "도로 접한 구간", length: nr.length, slope: nr.straight }];
  const row = (T.rows || []).find((r) => total >= r.from_spaces && (r.to_spaces == null || total <= r.to_spaces));
  let convexShared = false;
  if (row?.convex) {
    if (T.near_road_counts_as_convex !== false && nr.length >= row.convex && nr.straight <= ts + 1e-9) { convexShared = true; parts[0].transition = "convex"; }
    else parts.push({ label: "완화구간(볼록형)", length: row.convex, slope: ts, transition: "convex" });
  }
  if (row?.concave) parts.push({ label: "완화구간(오목형)", length: row.concave, slope: ts, transition: "concave" });
  const used = parts.reduce((s, p) => s + p.length * p.slope, 0);
  const rest = Math.max(0, drop - used);
  parts.splice(1, 0, { label: "본 경사", length: r2(rest / smax), slope: smax });
  return { parts, length: r2(parts.reduce((s, p) => s + p.length, 0)), drop, transition: row || null, convex_shared: convexShared };
}

// 늘어나는 직사각형이 들어가는 가장 큰 길이(0.25m 단위, 이분 탐색). ok(x)는 x가 커지면 한 번 거짓이 된 뒤 계속 거짓
function reach(ok, max = 120, q = 0.25) {
  if (!ok(q)) return 0;
  let lo = q, hi = max;
  if (ok(hi)) return hi;
  while (hi - lo > q) { const m = Math.round((lo + hi) / 2 / q) * q; if (m <= lo || m >= hi) break; if (ok(m)) lo = m; else hi = m; }
  return lo;
}

// 바닥 격자: 좌표틀 g에서 q 간격 칸마다 "쓸 수 있음"을 칠하고 누적합으로 직사각형 판정을 O(1)에 한다.
// 칸은 가운데와 네 귀퉁이가 모두 바닥 안일 때만 쓸 수 있다(보수적). 최종 배치는 다각형 연산으로 다시 확인한다.
function inMP(p, mp) {
  let c = false;
  for (const poly of mp) for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c;
    }
  }
  return c;
}
function makeGrid(g, mp, q = 0.25) {
  const ps = mp.flatMap((poly) => poly[0]);
  const ss = ps.map((p) => (p[0] - g.a[0]) * g.u[0] + (p[1] - g.a[1]) * g.u[1]), ts = ps.map((p) => (p[0] - g.a[0]) * g.v[0] + (p[1] - g.a[1]) * g.v[1]);
  const S0 = Math.floor(Math.min(...ss) / q) * q, T0 = Math.floor(Math.min(...ts) / q) * q;
  const ns = Math.ceil((Math.max(...ss) - S0) / q) + 1, nt = Math.ceil((Math.max(...ts) - T0) / q) + 1;
  const W = (s, t) => [g.a[0] + g.u[0] * s + g.v[0] * t, g.a[1] + g.u[1] * s + g.v[1] * t];
  // 꼭짓점 판정을 먼저 하고 칸은 네 꼭짓점 + 가운데로
  const node = new Uint8Array((ns + 1) * (nt + 1));
  for (let i = 0; i <= ns; i++) for (let j = 0; j <= nt; j++) node[i * (nt + 1) + j] = inMP(W(S0 + i * q, T0 + j * q), mp) ? 1 : 0;
  const sat = new Int32Array((ns + 1) * (nt + 1)); // 막힌 칸 누적합
  for (let i = 0; i < ns; i++) for (let j = 0; j < nt; j++) {
    const ok = node[i * (nt + 1) + j] && node[(i + 1) * (nt + 1) + j] && node[i * (nt + 1) + j + 1] && node[(i + 1) * (nt + 1) + j + 1] && inMP(W(S0 + (i + 0.5) * q, T0 + (j + 0.5) * q), mp);
    sat[(i + 1) * (nt + 1) + j + 1] = (ok ? 0 : 1) + sat[i * (nt + 1) + j + 1] + sat[(i + 1) * (nt + 1) + j] - sat[i * (nt + 1) + j];
  }
  return makeGridFrom(sat, ns, nt, S0, T0, q);
}
function makeGridFrom(sat, ns, nt, S0, T0, q) {
  const N = nt + 1, idx = (x, o) => Math.round((x - o) / q);
  const free = (s0, s1, t0, t1) => { const i0 = idx(s0, S0), i1 = idx(s1, S0), j0 = idx(t0, T0), j1 = idx(t1, T0);
    if (i0 < 0 || j0 < 0 || i1 > ns || j1 > nt || i1 <= i0 || j1 <= j0) return false; return sat[i1 * N + j1] - sat[i0 * N + j1] - sat[i1 * N + j0] + sat[i0 * N + j0] === 0; };
  const block = (rects) => {
    const b = new Uint8Array(ns * nt);
    for (let i = 0; i < ns; i++) for (let j = 0; j < nt; j++) b[i * nt + j] = sat[(i + 1) * N + j + 1] - sat[i * N + j + 1] - sat[(i + 1) * N + j] + sat[i * N + j];
    for (const [s0, s1, t0, t1] of rects) for (let i = Math.max(0, idx(Math.min(s0, s1), S0)); i < Math.min(ns, idx(Math.max(s0, s1), S0)); i++) for (let j = Math.max(0, idx(Math.min(t0, t1), T0)); j < Math.min(nt, idx(Math.max(t0, t1), T0)); j++) b[i * nt + j] = 1;
    for (let i = 0; i < ns; i++) for (let j = 0; j < nt; j++) sat[(i + 1) * N + j + 1] = b[i * nt + j] + sat[i * N + j + 1] + sat[(i + 1) * N + j] - sat[i * N + j];
  };
  return { free, block, q, clone: () => makeGridFrom(sat.slice(), ns, nt, S0, T0, q) };
}

// 줄기 차로(g의 u 범위 [u0, u0+cw], v 방향으로 zoneEnd부터 막힐 때까지, back이 있으면 back부터 뒤로도)에
// 가지 차로(u 방향)와 양쪽 구획을 16m 주기로 붙인다.
function packFloor(f, { u0, cw, zoneEnd, back = null }, grid, { v0 = 0, aisle = 6, stall = [2.5, 5.0], col = null, nDis = 0, disW = 3.3, vMax = 120 }) {
  const [sw, sd] = stall;
  const q = grid.q;
  // 격자 칸에 맞춘다: 줄기 시작은 위로, 뒤쪽 시작은 아래로(램프 끝이 칸 중간이면 그 칸이 막힌 것으로 판정되므로)
  zoneEnd = Math.ceil(zoneEnd / q - 1e-9) * q;
  if (back != null) back = Math.floor(back / q + 1e-9) * q;
  const fitsR = (s0, s1, t0, t1) => grid.free(Math.min(s0, s1), Math.max(s0, s1), Math.min(t0, t1), Math.max(t0, t1));
  const vEnd = zoneEnd + reach((x) => fitsR(u0, u0 + cw, zoneEnd, zoneEnd + x), vMax, q);
  const vBeg = back != null ? back - reach((x) => fitsR(u0, u0 + cw, back - x, back), vMax, q) : zoneEnd;
  if (vEnd - vBeg < 0.5) return null;
  const R_ = [[u0, u0 + cw, vBeg, vEnd]];
  const stalls = [], columns = [];
  const per = col?.mode === "fit" && col.on ? Math.max(1, Math.floor(((col.span ?? 8.1) - (col.size ?? 0.5)) / sw + 1e-9)) : Infinity;
  const csz = col?.on ? (col.size ?? 0.5) : 0;
  let dis = nDis;
  const add = (s0, s1, t0, t1) => { stalls.push({ r: [s0, s1, t0, t1], w: r2(Math.abs(s1 - s0)), d: sd, kind: dis > 0 ? "disabled" : "perpendicular" }); if (dis > 0) dis--; };
  // 줄 하나: s 방향 [a, b] 안에 폭 sw 구획을 앞에서부터(dir = +1 또는 −1). t0, t1은 구획 깊이. 구획 per대마다 기둥 칸
  const row = (a, b, t0, t1, dir) => {
    let s = dir > 0 ? a : b, k = 0;
    while (true) {
      const w = dis > 0 ? disW : sw;
      const s0 = dir > 0 ? s : s - w, s1 = dir > 0 ? s + w : s;
      if (s0 < a - 1e-9 || s1 > b + 1e-9) break;
      if (fitsR(s0, s1, t0, t1)) {
        add(s0, s1, t0, t1);
        s = dir > 0 ? s1 : s0; k++;
        if (k % per === 0 && csz) {
          const c0 = dir > 0 ? s : s - csz, c1 = dir > 0 ? s + csz : s;
          if (c0 >= a - 1e-9 && c1 <= b + 1e-9) { columns.push([c0, c1, t0, t0 + csz], [c0, c1, t1 - csz, t1]); s = dir > 0 ? c1 : c0; }
        }
      } else s += dir * q;
    }
  };
  const P = 2 * sd + aisle;
  const bands = [];
  for (let a0 = vBeg + ((v0 % P) + P) % P; a0 + aisle <= vEnd + 1e-9; a0 += P) {
    const L = reach((x) => fitsR(u0 - x, u0, a0, a0 + aisle), 120, q), R = reach((x) => fitsR(u0 + cw, u0 + cw + x, a0, a0 + aisle), 120, q);
    if (L < sw && R < sw) continue;
    bands.push({ a0, L, R });
    if (L >= sw) R_.push([u0 - L, u0, a0, a0 + aisle]);
    if (R >= sw) R_.push([u0 + cw, u0 + cw + R, a0, a0 + aisle]);
    for (const [t0, t1] of [[a0 - sd, a0], [a0 + aisle, a0 + aisle + sd]]) {
      if (L >= sw) row(u0 - L, u0, t0, t1, -1);
      if (R >= sw) row(u0 + cw, u0 + cw + R, t0, t1, +1);
    }
  }
  // 줄기 차로 양옆 구획(모듈 구획·차로와 겹치지 않는 곳)
  grid.block([...stalls.map((x) => x.r), ...R_.slice(1)]);
  const side = (s0, s1) => {
    let v = vBeg;
    while (v + sw <= vEnd + 1e-9) {
      const w = dis > 0 ? disW : sw;
      if (v + w <= vEnd + 1e-9 && fitsR(s0, s1, v, v + w)) { add(s0, s1, v, v + w); v += w; } else v += q;
    }
  };
  side(u0 - sd, u0); side(u0 + cw, u0 + cw + sd);
  const mp = ([s0, s1, t0, t1]) => PL.rectMP(f, Math.min(s0, s1), Math.max(s0, s1), Math.min(t0, t1), Math.max(t0, t1));
  return { stalls: stalls.map((x) => ({ plate: mp(x.r), w: x.w, d: x.d, kind: x.kind })), aisles: R_.map(mp), columns: columns.map(mp), vEnd, vBeg, bands, count: stalls.length };
}

// 격자 고정 기둥: 바닥 범위에 (u, v) 간격 격자
function gridColumns(f, plate, { size = 0.5, span = 8.1 } = {}) {
  const ps = plate.flatMap((p) => p[0]);
  const us = ps.map((q) => (q[0] - f.a[0]) * f.u[0] + (q[1] - f.a[1]) * f.u[1]), vs = ps.map((q) => (q[0] - f.a[0]) * f.v[0] + (q[1] - f.a[1]) * f.v[1]);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const out = [];
  for (let u = u0; u <= u1; u += span) for (let v = v0; v <= v1; v += span) {
    const c = PL.rectMP(f, u, u + size, v, v + size);
    if (G.mpArea(G.intersect(c, plate)) > size * size * 0.5) out.push(c);
  }
  return out;
}

// 지하 배치
// input: { line, lineEdges, footprint(1층 바닥), cores:[MP](계단·승강기, 지하까지), groundBlock:[MP](지상에서 램프가 피할 것),
//          total(법정 전체 대수), under(지하로 보낼 대수), disabled(지하에 둘 장애인 구획 수),
//          opts:{ offset 0.5, height 3.5, foundation 1.0, max_floors 6, ramp_loc "auto"|"outdoor"|"under"|"lift",
//                 columns:{on, mode "fit"|"fixed", size 0.5, span 8.1}, lift:{w, d, front "space"|"turntable"}, roads:{[edge]:{...}} } }
export function planBasement({ line, lineEdges, footprint = [], cores = [], groundBlock = [], total = 0, under = 0, disabled = 0, opts = {}, constantFull = () => null }) {
  const L = { stall: { general: [2.5, 5.0], disabled: [3.3, 5.0] }, aisle: { perpendicular: 6.0 }, ...(constantFull("law.parking.layout")?.value || {}) };
  const R = { ...DEF_RAMP, ...(constantFull("law.parking.ramp")?.value || {}) };
  const T = { ...DEF_TRANS, ...(constantFull("law.parking.ramp_transition")?.value || {}) };
  const LF = { ...DEF_LIFT, ...(constantFull("law.parking.car_lift")?.value || {}) };
  const tVer = constantFull("law.parking.ramp_transition")?.verification?.status ?? "unverified";
  const o = { offset: 0.5, height: 3.5, foundation: 1.0, max_floors: 6, ramp_loc: "auto", ...opts };
  const col = { on: true, mode: "fit", size: 0.5, span: 8.1, ...(opts.columns || {}) };
  if (!(under > 0)) return { ok: true, under: 0, floors: [], note: "지하로 보낼 대수가 없습니다" };
  const n = line.length;
  const site = [[[...line, line[0]]]];
  const plate0 = G.buildable(line, line.map(() => o.offset)).multipolygon;
  const plate = cores.length ? G.difference(plate0, ...cores.filter((c) => c?.length)) : plate0;
  const plateArea = G.mpArea(plate0);
  const two = total >= (R.two_lane_from_spaces ?? 50);
  const rampW = two ? (R.width?.straight_2lane ?? 6.0) : (R.width?.straight_1lane ?? 3.3);
  const aisle = L.aisle?.perpendicular ?? 6.0;
  const cw = Math.max(rampW, aisle);
  const ramp = rampLength(o.height, { total, R, T });
  const groundFree = G.difference(site, ...[...cores, ...groundBlock].filter((m) => m?.length));
  const footA = (mp) => (footprint.length ? G.mpArea(G.intersect(mp, footprint)) : 0);
  const stall = L.stall.general || [2.5, 5.0];
  const disW = (L.stall.disabled || [3.3, 5.0])[0];
  const roads = [];
  lineEdges.forEach((e, i) => { if (e.type === "road" && e.kind !== "corner_cut" && e.kind !== "step") roads.push({ i, f: PL.frameOf(line[i], line[(i + 1) % n]), label: e.label ?? `${i + 1}`, road: e.road || {} }); });
  if (!roads.length) return { ok: false, reason: "도로에 접한 변이 없어 경사로·승강기를 둘 수 없습니다" };
  // 진입 수단 후보: 램프(직선) 또는 자동차용 승강기
  const access = [];
  const lifts = Math.ceil(under / (LF.per_spaces ?? 30));
  const [lw, ld] = [o.lift?.w ?? LF.shaft_default?.[0] ?? 3.2, o.lift?.d ?? LF.shaft_default?.[1] ?? 6.2];
  const front = o.lift?.front === "turntable" ? "turntable" : "space";
  const [fsw, fsd] = front === "space" ? (LF.front_space?.medium || [8.1, 9.5]) : [(LF.turntable?.medium ?? 4) + 2 * (LF.turntable?.margin ?? 1), (LF.turntable?.medium ?? 4) + 2 * (LF.turntable?.margin ?? 1)];
  for (const rd of roads) {
    const f = rd.f;
    for (let u0 = 0; u0 + cw <= f.L + 1e-9; u0 += 1.0) {
      if (o.ramp_loc !== "lift") {
        const rr = PL.rectMP(f, u0, u0 + rampW, 0, ramp.length);
        if (PL.fits(rr, groundFree)) {
          const ov = footA(rr), loc = ov > 0.05 ? "under" : "outdoor";
          if (o.ramp_loc === "auto" || o.ramp_loc === loc)
            access.push({ kind: "ramp", loc, edge: rd.i, edge_label: rd.label, f, u0, zoneEnd: ramp.length, ground: rr, under_overlap: r2(ov), zone: rr });
        }
      }
      if (o.ramp_loc === "auto" || o.ramp_loc === "lift") {
        // 승강기: 도로 쪽 전면공지(또는 방향전환장치 칸) 뒤에 승강로. 지하에서는 승강로 앞에 연결 차로
        const w = Math.max(lifts * lw, fsw);
        if (u0 + w > f.L + 1e-9) continue;
        const fr = PL.rectMP(f, u0, u0 + w, 0, fsd), sh = PL.rectMP(f, u0, u0 + lifts * lw, fsd, fsd + ld);
        if (PL.fits(U([fr, sh]), groundFree))
          access.push({ kind: "lift", loc: footA(U([fr, sh])) > 0.05 ? "under" : "outdoor", edge: rd.i, edge_label: rd.label, f, u0, zoneEnd: fsd + ld, ground: U([fr, sh]), front: fr, shaft: sh,
            zone: PL.rectMP(f, u0, u0 + lifts * lw, Math.max(0, fsd - 0.01), fsd + ld), under_overlap: r2(footA(U([fr, sh]))) });
      }
    }
  }
  if (!access.length) return { ok: false, reason: `경사로(길이 ${ramp.length}m, 폭 ${rampW}m)와 자동차용 승강기(전면 ${fsw}×${fsd}m + 승강로)가 도로 변에서 대지 안에 들어가지 않습니다(코어·지상 구획을 피해서). 대지가 작으면 지상·필로티 주차나 기계식 주차를 검토하세요`, ramp };
  // 층 배치: 진입 수단마다 모듈 시작 v를 바꿔 보고 층당 대수가 가장 많은 것
  const colFixed = col.on && col.mode === "fixed";
  let best = null;
  const bestKind = {};
  const tryAcc = (ac, v0s) => {
    // 램프 자리는 램프 폭만 막는다(연결 차로 폭 6m는 램프 바닥부터)
    const zone = ac.kind === "ramp" ? PL.rectMP(ac.f, ac.u0, ac.u0 + rampW, -5, ac.zoneEnd) : ac.zone;
    const cols = colFixed ? gridColumns(ac.f, plate0, col) : [];
    const allowed = G.difference(plate, ...[zone, ...cols].filter((m) => m?.length));
    const ucw = ac.kind === "ramp" ? cw : Math.max(aisle, lifts * lw);
    const f = ac.f, gB = { a: f.a, u: f.v, v: f.u, L: f.L };
    const zw = ac.kind === "ramp" ? rampW : ucw;
    const plans = [["A", f, { u0: ac.u0, cw: ucw, zoneEnd: ac.zoneEnd }], ["B", gB, { u0: ac.zoneEnd, cw: aisle, zoneEnd: ac.u0 + zw, back: ac.u0 }]];
    const grids = { A: makeGrid(f, allowed), B: makeGrid(gB, allowed) };
    for (const v0 of v0s) for (const [shape, g, tr] of plans) {
      const gr = grids[shape];
      const p = packFloor(g, tr, gr.clone(), { v0, aisle, stall, col, nDis: disabled, disW });
      if (!p) continue;
      p.shape = shape; p.g = g; p.tr = tr;
      // 층수가 적은 것 → 램프 → 옥외 → 층당 대수 → 건물과 덜 겹침
      const score = [-Math.ceil(under / Math.max(1, p.count)), ac.kind === "ramp" ? 1 : 0, ac.loc === "outdoor" ? 1 : 0, p.count, -ac.under_overlap];
      if (!best || cmp(score, best.score) > 0) best = { ac, p, v0, score, allowed, cols, ucw, shape, g, tr, grid: gr };
      const bk = bestKind[ac.kind];
      if (!bk || cmp(score, bk.score) > 0) bestKind[ac.kind] = { ac, p, score };
    }
  };
  const v0s = [];
  for (let v = 0; v < 2 * stall[1] + aisle; v += 4) v0s.push(v);
  // 먼저 거칠게(진입 위치 2m 간격), 좋은 것 주변을 1m로
  const coarse = access.filter((a) => Math.round(a.u0) % 3 === 0 || access.length < 12);
  for (const ac of coarse) tryAcc(ac, v0s);
  if (best) { const b0 = best; for (const ac of access.filter((a) => a.kind === b0.ac.kind && a.edge === b0.ac.edge && Math.abs(a.u0 - b0.ac.u0) <= 2.01)) tryAcc(ac, [b0.v0 - 2, b0.v0 - 1, b0.v0, b0.v0 + 1, b0.v0 + 2].filter((v) => v >= 0)); }
  if (!best || !best.p.count) return { ok: false, reason: `지하 바닥 ${r2(plateArea)}㎡에 진입 수단(경사로 ${ramp.length}m 또는 승강기)·코어를 두면 구획이 들어가지 않습니다. 대지가 작으면 지상·필로티 주차나 기계식 주차를 검토하세요`, ramp, access_n: access.length };
  const perFloor = best.p.count;
  const floorsN = Math.ceil(under / perFloor);
  const tooMany = floorsN > o.max_floors;
  const nF = Math.min(floorsN, o.max_floors);
  const floors = [];
  let left = under;
  for (let k = 1; k <= nF; k++) {
    const take = Math.min(perFloor, left);
    // 장애인 구획은 지하 1층에만(가까운 층)
    const pk = k === 1 ? best.p : packFloor(best.g, best.tr, best.grid.clone(), { v0: best.v0, aisle, stall, col, nDis: 0, disW });
    // 격자 판정은 보수적이지만 혹시 바닥 밖으로 나간 구획이 있으면 뺀다(다각형 연산으로 확인)
    const st = pk.stalls.filter((x) => PL.fits(x.plate, best.allowed)).slice(0, take);
    floors.push({ k: -k, stalls: st, aisles: pk.aisles, columns: [...pk.columns, ...best.cols], count: st.length, capacity: pk.count });
    left -= st.length;
  }
  const placed = under - left;
  const depth = r2(nF * o.height + o.foundation);
  const ac = best.ac;
  const res = {
    ok: true, under, total, placed, short: Math.max(0, left), per_floor: perFloor, floors_n: nF, floors_needed: floorsN, too_many: tooMany,
    plate: plate0, plate_area: r2(plateArea), area: r2(nF * plateArea), depth, height: o.height, foundation: o.foundation, offset: o.offset,
    access: ac.kind, loc: ac.loc, edge: ac.edge, edge_label: ac.edge_label, ground_plate: ac.ground,
    ramp: ac.kind === "ramp" ? { lanes: two ? 2 : 1, width: rampW, ...ramp, plate: ac.zone, entrance: [PL.toW(ac.f, ac.u0, 0), PL.toW(ac.f, ac.u0 + rampW, 0)], under_overlap: ac.under_overlap } : null,
    lift: ac.kind === "lift" ? { cars: lifts, shaft: [lw, ld], front, front_size: [fsw, fsd], plate: ac.shaft, front_plate: ac.front,
      waiting: total > (LF.waiting?.from_spaces ?? 20) ? Math.ceil((total - (LF.waiting?.from_spaces ?? 20)) / (LF.waiting?.every ?? 20)) : 0, entrance: [PL.toW(ac.f, ac.u0, 0), PL.toW(ac.f, ac.u0 + Math.max(lifts * lw, fsw), 0)] } : null,
    floors, cands: access.length, columns_mode: col.on ? col.mode : "off", shape: best.shape,
    // 다른 진입 수단으로 했을 때(비교용)
    alternatives: Object.values(bestKind).filter((x) => x.ac.kind !== ac.kind).map((x) => { const fn = Math.ceil(under / Math.max(1, x.p.count));
      return { kind: x.ac.kind, loc: x.ac.loc, per_floor: x.p.count, floors: fn, depth: r2(Math.min(fn, o.max_floors) * o.height + o.foundation) }; }),
  };
  res.rows = basementRows(res, { R, T, tVer, LF, total, col });
  return res;
}

function basementRows(b, { R, T, tVer, LF, total, col }) {
  const rows = [];
  const row = (id, label, status, value, need, source) => rows.push({ id, label, status, value, need, source });
  const small = total <= 8;
  if (small) row("small", "8대 이하 특례와 경사로 조문", "check", `법정 ${total}대`, "제11조⑤가 제1항 본문을 대신함 — 제6조 경사로 기준 적용 여부 확인", "주차장법 시행규칙 제11조제5항");
  if (b.ramp) {
    const rp = b.ramp;
    row("ramp_width", "경사로 너비(직선)", "ok", `${rp.width}m (${rp.lanes}차로)`, rp.lanes === 2 ? "6.0m 이상(50대 이상 2차로)" : "3.3m 이상", "주차장법 시행규칙 제6조제1항제5호다목");
    if (total >= (R.two_lane_from_spaces ?? 50)) row("two_lane", "50대 이상 2차로", "ok", `${rp.width}m`, "6m 이상 2차로 또는 진입·진출 분리", "주차장법 시행규칙 제6조제1항제5호사목1)");
    for (const p of rp.parts) {
      const near = p.label === "도로 접한 구간", tr = !near && p.transition;
      row(`ramp_${p.label}`, `경사로 ${p.label}`, tVer === "primary" || !p.transition ? "ok" : "check", `${r2(p.length)}m × ${r2(p.slope * 100)}%`,
        near ? `도로 접한 3m 이내 8.5% 이하${p.transition ? " (볼록형 완화구간 겸함)" : ""}` : tr ? `별표1: ${p.transition === "convex" ? "볼록형 1.7m" : "오목형 2m"} 이상, 최대 경사의 1/2 이하` : "직선 17% 이하",
        near ? "주차장법 시행규칙 제6조제1항제5호바목" : tr ? "주차장법 시행규칙 제6조제1항제5호사목2), 별표1" : "주차장법 시행규칙 제6조제1항제5호라목");
    }
    if (rp.convex_shared) row("ramp_convex_shared", "볼록형 완화구간", "check", `도로 접한 ${rp.parts[0].length}m × ${r2(rp.parts[0].slope * 100)}%가 겸함`, "별표1 볼록형 1.7m 이상(위쪽 끝)", "해석 가정 — 별표1, 제6조제1항제5호바목");
    row("ramp_len", "경사로 길이", "ok", `${rp.length}m (내려가는 높이 ${b.height}m)`, "위 구간 합", "계산");
    row("ramp_loc", "경사로 위치", b.loc === "under" ? "check" : "ok", b.loc === "under" ? `건물 밑(겹침 ${rp.under_overlap}㎡)` : "대지 안 옥외", "건물 밑이면 1층 바닥·필로티 구조 확인", "배치");
    row("ramp_stack", "층간 경사로", b.floors_n > 1 ? "check" : "ok", b.floors_n > 1 ? "같은 자리에 되돌아 겹친다고 봄" : "지하 1개층", "층마다 경사로 자리 확인", "가정");
  }
  if (b.lift) {
    const l = b.lift;
    row("lift_n", "자동차용 승강기 대수", "ok", `${l.cars}대`, `${LF.per_spaces ?? 30}대마다 1대 (지하 ${b.under}대)`, "주차장법 시행규칙 제6조제1항제6호");
    row("lift_front", l.front === "space" ? "전면공지" : "방향전환장치", "ok", `${l.front_size.join(" × ")}m`, l.front === "space" ? "중형 8.1 × 9.5m 이상" : "지름 4m + 여유 1m", "주차장법 시행규칙 제16조의2제1항제1호");
    row("lift_wait", "정류장", l.waiting ? "check" : "ok", l.waiting ? `${l.waiting}대분 필요(배치에 그리지 않음)` : "필요 없음", "20대 초과 20대마다 1대분(5.2 × 2.0m)", "주차장법 시행규칙 제16조의2제1항제3호");
    row("lift_shaft", "승강로 크기", "check", `${l.shaft.join(" × ")}m`, "제조사 카탈로그 값", "가정");
  }
  const clear = r2(b.height - 1.0);
  row("height", "지하 층고", clear >= (R.clear_height_aisle ?? 2.3) ? "check" : "fail", `층고 ${b.height}m (보·설비 1.0m 빼면 ${clear}m)`, `차로 ${R.clear_height_aisle ?? 2.3}m, 주차 ${R.clear_height_parking ?? 2.1}m 이상`, "주차장법 시행규칙 제6조제1항제5호가목·제7호");
  row("aisle", "지하 차로 너비", "ok", "6.0m", "직각 6.0m 이상", "주차장법 시행규칙 제6조제1항제3호나목");
  if (total >= 50) row("extended", "확장형 구획 30%", "check", "배치에 반영 안 함", "총수(평행 제외)의 30% 이상", "주차장법 시행규칙 제11조제4항, 제6조제1항제14호");
  if (total > 30) row("cctv", "방범설비·조도", "check", "확인 필요", "30대 초과 지하식(판매·업무 등) CCTV, 조도 10럭스", "주차장법 시행규칙 제11조제2항·제3항, 제6조제1항제9호·제11호");
  if (col.on) row("columns", col.mode === "fit" ? "기둥(구획 사이에 맞춤)" : "기둥(격자 고정)", "check", `${col.size}m각 · 중심 ${col.span}m`, "구조 검토", "구조 가정(설정값)");
  row("turn", "차로 끝 회차", "check", "판정 안 함", "막다른 차로는 회차 공간 확인", "가정");
  if (b.floors_needed >= 4 || b.per_floor < 5) row("mech", "기계식 주차 검토", "check", `층당 ${b.per_floor}대 · 지하 ${b.floors_needed}층 필요`, "층당 대수가 적거나 4층 이상이면 기계식(P8) 비교 권장", "검토 의견");
  row("count", "지하 배치 대수", b.short ? "fail" : "ok", `${b.placed}대 (층당 ${b.per_floor}대 × ${b.floors_n}층)`, `지하 ${b.under}대${b.too_many ? ` — ${b.floors_needed}층 필요, 최대 층수로 자름` : ""}`, "주차장법 시행령 별표1");
  return rows;
}
