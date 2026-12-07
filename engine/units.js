// P5 세대·실 모듈: 형태(forms.js buildForm 결과)의 층마다 최소 크기 세대(주거)·실(근생 등)이 최대 몇 개 들어가는지 센다.
// 층 바닥 − 계단실·승강기 = 쓸 수 있는 바닥. 접근 방식은 계단실형(코어 면에 바로 붙는 세대, 계단 하나에 최대 per_core개),
// 편복도형(복도 한쪽), 중복도형(복도 양쪽). 최소 실 크기(면적·폭·깊이)와 계단실형 개수는 설정값, 복도 너비는 법정값(law.corridor.width)이 있으면 그 값.
// 세대·실은 형태 축(spec.angle 또는 +90°)에 맞춘 직사각형으로 0.25m 격자에 놓는다. 남는 바닥은 세대(실)에 고르게 나눠 전용면적을 어림한다.
// 층 성립: 세대·실이 1개 이상 들어가는 층(필로티·주차 층은 예외). 위로 쌓다가 성립하지 않는 층이 나오면 그 위는 쓰지 않는다.
// 좌표: 엔진 지역 좌표(m). 형태 축 좌표 u(가로)·v(세로)로 돌려 계산하고 결과 도형은 다시 x·y로 돌려준다.

import * as G from "./geometry.js";

const r2 = (x) => Math.round(x * 100) / 100;
const S = 0.25; // 격자(m)
const EPS = 1e-7;

// 세대 단위(주거)와 실(호실) 단위 용도. 주차·기계실 등은 실을 세지 않는다.
export const UNIT_HOUSING = ["apartment_all", "apartment", "row_house", "multi_family", "multi_household", "urban_lifestyle_apt", "detached_house"];
export const UNIT_SKIP = ["auto_parking", "parking", "auto_related"];
export const unitKind = (use) => (UNIT_HOUSING.includes(use) ? "housing" : UNIT_SKIP.includes(use) ? null : "room");
export const ACCESS_TYPES = { auto: "자동(가장 많이 들어가는 방식)", stair: "계단실형", single: "편복도형", double: "중복도형", whole: "한 층 한 세대(실)" };

export const UNIT_DEFAULT = {
  housing: { min_area: 20, min_w: 3.0, min_d: 6.0 },
  room: { min_area: 20, min_w: 3.5, min_d: 5.0 },
  access: "auto", per_core: 2, door: 1.0,
  corridor_double: null, corridor_single: null, // null = 법정값, 법정값이 없으면 아래 기본
  corridor_fallback: 1.2,
};

// 복도 너비: 피난방화규칙 제15조의2① 표(건축법 시행령 제48조①, 연면적 200㎡ 초과). 해당 줄이 없으면 설정 기본값.
export function corridorWidth({ uses = [], gfa = 0, floorLiving = 0, opts = {}, constantFull = () => null }) {
  const k = constantFull("law.corridor.width");
  const v = k?.value;
  const fb = opts.corridor_fallback ?? UNIT_DEFAULT.corridor_fallback;
  let row = null;
  if (v && gfa > v.applies_gfa_gt) {
    row = v.rows.find((r) => r.uses && uses.some((u) => r.uses.includes(u)))
      || v.rows.find((r) => r.floor_living_ge != null && floorLiving >= r.floor_living_ge) || null;
  }
  const med = uses.includes("medical");
  const law = row ? { double: med && row.double_medical ? row.double_medical : row.double, single: row.single, label: row.label } : null;
  return {
    double: opts.corridor_double ?? law?.double ?? fb,
    single: opts.corridor_single ?? law?.single ?? fb,
    law, source: law ? (k.sources || []).map((s) => `${s.law} ${s.article}`).join(", ") : null,
    note: law ? `${law.label}: 양옆 거실 ${law.double}m, 기타 ${law.single}m` : !v ? "복도 너비 법정값 팩 없음 → 설정값" : gfa <= v.applies_gfa_gt ? `연면적 ${v.applies_gfa_gt}㎡ 이하 → 법정 최소 없음, 설정값` : "표에 해당 없음(거실 200㎡ 미만 층) → 설정값",
  };
}

// ── 기하 도우미 ─────────────────────────────────────────────
const frame = (deg) => { const t = (deg || 0) * Math.PI / 180; return { u: [Math.cos(t), Math.sin(t)], v: [-Math.sin(t), Math.cos(t)] }; };
const toUV = (f, [x, y]) => [x * f.u[0] + y * f.u[1], x * f.v[0] + y * f.v[1]];
const toXY = (f, [a, b]) => [f.u[0] * a + f.v[0] * b, f.u[1] * a + f.v[1] * b];
const rectXY = (f, u0, u1, v0, v1) => { const r = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map((p) => toXY(f, p)); return [[[...r, r[0]]]]; };
const area = (mp) => (mp.length ? G.mpArea(mp) : 0);
function safeDiff(a, ...bs) {
  try { return G.difference(a, ...bs); } catch (e) {
    const snap = (m, q) => m.map((p) => p.map((rg) => rg.map(([x, y]) => [Math.round(x / q) * q, Math.round(y / q) * q])));
    for (const q of [1e-4, 1e-3]) { try { return G.difference(snap(a, q), ...bs.map((b) => snap(b, q))); } catch {} }
    throw e;
  }
}
// 4방향(0·90·180·270°) 돌린 좌표계. rot r: (u,v) → 바깥쪽이 +v가 되게.
const ROT = [(p) => p, (p) => [p[1], -p[0]], (p) => [-p[0], -p[1]], (p) => [-p[1], p[0]]];
const UNROT = [(p) => p, (p) => [-p[1], p[0]], (p) => [-p[0], -p[1]], (p) => [p[1], -p[0]]];

// net(uv MultiPolygon)의 변 목록과 점 포함 판정
function prep(mpUV) {
  const segs = [];
  for (const poly of mpUV) for (const rg of poly) for (let i = 0; i + 1 < rg.length; i++) segs.push([rg[i], rg[i + 1]]);
  return segs;
}
function inSegs(segs, [px, py]) {
  let c = false;
  for (const [[x1, y1], [x2, y2]] of segs) if ((y1 > py) !== (y2 > py) && px < (x2 - x1) * (py - y1) / (y2 - y1) + x1) c = !c;
  return c;
}
// 띠 [a, b] × [face, ∞) 에서 face부터 net 안으로 막힘 없이 갈 수 있는 깊이. 시작점이 net 밖이면 0.
function depth(segs, a, b, face) {
  // 깊이와 함께, 시작점 (m, face+ε)에서 위로 쏜 반직선이 변을 몇 번 지나는지 세어 안팎도 한 번에 판정한다
  const m = (a + b) / 2, py = face + 1e-4;
  let D = Infinity, cross = false, blocked = false;
  for (const [[x1, y1], [x2, y2]] of segs) {
    if ((x1 > m) !== (x2 > m) && y1 + (y2 - y1) * (m - x1) / (x2 - x1) > py) cross = !cross;
    if (blocked) continue;
    const lo = Math.max(a, Math.min(x1, x2)), hi = Math.min(b, Math.max(x1, x2));
    if (hi - lo < -EPS) continue;
    let ya, yb;
    if (Math.abs(x2 - x1) < EPS) { if (x1 <= a + EPS || x1 >= b - EPS) continue; ya = Math.min(y1, y2); yb = Math.max(y1, y2); }
    else {
      if (hi - lo < EPS) continue; // 끝점만 닿음
      const ylo = y1 + (y2 - y1) * (lo - x1) / (x2 - x1), yhi = y1 + (y2 - y1) * (hi - x1) / (x2 - x1);
      ya = Math.min(ylo, yhi); yb = Math.max(ylo, yhi);
    }
    if (yb <= face + EPS) continue;
    if (ya <= face + EPS) { blocked = true; continue; }
    if (ya - face < D) D = ya - face;
  }
  return !cross || blocked ? 0 : D;
}

// 한 면(face, 바깥 +v)에 붙여 [ra, rb] 안에 최소 크기 실을 왼쪽부터 빈틈없이 채운다. 실 목록(돌린 좌표) 반환.
function fillSide(segs, face, ra, rb, size, dprof) {
  const n = Math.round((rb - ra) / S);
  if (n <= 0) return [];
  const D = dprof || Array.from({ length: n }, (_, i) => depth(segs, ra + i * S, ra + (i + 1) * S, face));
  const wMax = Math.ceil(Math.max(size.min_w, size.min_area / size.min_d) / S - 1e-9) * S;
  const out = [];
  for (let i = 0; i < n;) {
    let placed = false;
    for (let w = Math.ceil(size.min_w / S - 1e-9) * S; w <= wMax + 1e-9 && !placed; w += S) {
      const m = Math.round(w / S); if (i + m > n) break;
      const need = Math.max(size.min_d, size.min_area / w);
      let ok = true; for (let j = i; j < i + m; j++) if (D[j] < need - 1e-6) { ok = false; break; }
      if (ok) { out.push({ u0: ra + i * S, u1: ra + (i + m) * S, v0: face, v1: face + need }); i += m; placed = true; }
    }
    if (!placed) i++;
  }
  return out;
}

// 복도형: 복도 띠 v ∈ [c, c+cw]가 계단실에 닿게 두고, 계단실에 이어진 복도 구간을 따라 한쪽(편복도) 또는 양쪽(중복도)에 실을 채운다.
function corridorPack(segs, cores, size, cw, double) {
  if (!cores.length) return null;
  const us = segs.flatMap(([a, b]) => [a[0], b[0]]), U0 = Math.floor(Math.min(...us) / S) * S, U1 = Math.ceil(Math.max(...us) / S) * S;
  const n = Math.round((U1 - U0) / S);
  let best = null;
  const tried = new Set();
  for (const k of cores) for (let c = Math.floor((k.v0 - cw) / S) * S; c <= k.v1 + 1e-9; c += S) {
    const key = c.toFixed(2); if (tried.has(key)) continue; tried.add(key);
    // 복도가 놓이는 칸
    const fit = Array.from({ length: n }, (_, i) => depth(segs, U0 + i * S, U0 + (i + 1) * S, c) >= cw - 1e-6);
    // 계단실에 닿는 연속 구간만
    const runs = [];
    for (let i = 0; i < n;) {
      if (!fit[i]) { i++; continue; }
      let j = i; while (j < n && fit[j]) j++;
      const a = U0 + i * S, b = U0 + j * S;
      const touch = cores.some((q) => q.v1 > c - 1e-6 && q.v0 < c + cw + 1e-6 && q.u0 <= b + 0.3 && q.u1 >= a - 0.3);
      if (touch) runs.push([a, b]);
      i = j;
    }
    if (!runs.length) continue;
    let units = [], corr = 0, corrRects = [];
    for (const [a, b] of runs) {
      const up = fillSide(segs, c + cw, a, b, size);
      // 아래쪽은 v를 뒤집어 같은 함수로
      const dn = double ? fillSide(segs.map(([p, q]) => [[p[0], -p[1]], [q[0], -q[1]]]), -c, a, b, size).map((x) => ({ u0: x.u0, u1: x.u1, v0: -x.v1, v1: -x.v0 })) : [];
      const all = [...up, ...dn];
      if (!all.length) continue;
      // 복도는 계단실에서 가장 먼 실 끝까지만
      const touching = cores.filter((q) => q.v1 > c - 1e-6 && q.v0 < c + cw + 1e-6 && q.u0 <= b + 0.3 && q.u1 >= a - 0.3);
      const ca = Math.max(a, Math.min(...touching.map((q) => q.u0))), cb = Math.min(b, Math.max(...touching.map((q) => q.u1)));
      let lo = Math.min(ca, ...all.map((x) => x.u0)), hi = Math.max(cb, ...all.map((x) => x.u1));
      for (const q of touching) { if (q.u1 <= a + 0.3) lo = Math.min(lo, q.u1); if (q.u0 >= b - 0.3) hi = Math.max(hi, q.u0); } // 계단실까지 잇기
      corr += Math.max(0, hi - lo) * cw; // 계단실 앞 구간도 복도
      corrRects.push({ u0: lo, u1: hi, v0: c, v1: c + cw });
      units = units.concat(all);
    }
    if (!units.length) continue;
    const cand = { units, corridor: corrRects, corridor_area: corr, c };
    if (!best || units.length > best.units.length || (units.length === best.units.length && corr < best.corridor_area - 1e-6)) best = cand;
  }
  return best;
}

// 계단실형: 계단실(승강기가 붙어 있으면 둘을 묶은 상자) 네 면에 바로 붙는 실. 계단 하나에 최대 perCore개.
function stairPack(segs, cores, size, perCore, door) {
  const placed = [];
  const overlap = (a, b) => a.u0 < b.u1 - 1e-6 && b.u0 < a.u1 - 1e-6 && a.v0 < b.v1 - 1e-6 && b.v0 < a.v1 - 1e-6;
  const segsR = ROT.map((R) => segs.map(([p, q]) => [R(p), R(q)]));
  for (const k of cores) {
    // 네 면을 돌린 좌표계의 윗면으로: 면 높이, 면 구간
    const faces = ROT.map((R, r) => {
      const ps = [[k.u0, k.v0], [k.u1, k.v0], [k.u1, k.v1], [k.u0, k.v1]].map(R);
      const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
      return { r, face: Math.max(...ys), fa: Math.min(...xs), fb: Math.max(...xs) };
    });
    let bestSet = [];
    for (const order of [[0, 1, 2, 3], [0, 2, 1, 3], [1, 3, 0, 2], [2, 0, 3, 1], [3, 1, 2, 0], [1, 0, 3, 2]]) {
      const got = [];
      for (const fi of order) {
        const { r, face, fa, fb } = faces[fi];
        const sg = segsR[r];
        for (let w = Math.ceil(size.min_w / S - 1e-9) * S; w <= Math.ceil(Math.max(size.min_w, size.min_area / size.min_d) / S - 1e-9) * S + 1e-9; w += S) {
          const need = Math.max(size.min_d, size.min_area / w);
          for (let x = Math.floor((fa - w + door) / S) * S; x <= fb - door + 1e-9 && got.length < perCore; x += S) {
            const m = Math.round(w / S);
            let ok = true;
            for (let j = 0; j < m && ok; j++) if (depth(sg, x + j * S, x + (j + 1) * S, face) < need - 1e-6) ok = false;
            if (!ok) continue;
            const ps = [[x, face], [x + w, face + need]].map(UNROT[r]);
            const box = { u0: Math.min(ps[0][0], ps[1][0]), u1: Math.max(ps[0][0], ps[1][0]), v0: Math.min(ps[0][1], ps[1][1]), v1: Math.max(ps[0][1], ps[1][1]) };
            if ([...placed, ...got].some((p) => overlap(p, box))) continue;
            got.push(box); x += w - S;
          }
          if (got.length >= perCore) break;
        }
        if (got.length >= perCore) break;
      }
      if (got.length > bestSet.length) bestSet = got;
      if (bestSet.length >= perCore) break;
    }
    placed.push(...bestSet);
  }
  return { units: placed, corridor: [], corridor_area: 0 };
}

// 한 층 채우기. plate: 층 바닥(MultiPolygon xy), holes: 계단실·승강기 도형, stairs: 계단실 상자 [{cx,cy,w,d}] (승강기가 붙어 있으면 묶음),
// angle: 형태 방향각. 결과 units[]는 xy 직사각형 도형.
// whole = true: 한 층 전체를 한 세대(실)로 본다(복도 없음, 계단실에서 바로 들어감)
export function packFloor({ plate, holes = [], stairs = [], angle = 0, size, access = "auto", cw = { double: 1.8, single: 1.2 }, perCore = 2, door = 1.0, whole = false }) {
  const net = holes.length ? safeDiff(plate, ...holes.filter((h) => h?.length)) : plate;
  const netA = area(net), plateA = area(plate);
  const res = { n: 0, units: [], corridor: [], corridor_area: 0, net_area: r2(netA), plate_area: r2(plateA), access: null, axis: null };
  if (netA < size.min_area - 1e-6 || !stairs.length) return res;
  if (whole) return { ...res, n: 1, access: "whole", axis: r2(((angle % 360) + 360) % 360), units: [{ plate: net, w: null, d: null, area: r2(netA) }], excl_area: r2(netA), avg_excl: r2(netA), min_sum: r2(netA) };
  let best = null;
  for (const ax of [angle, angle + 90]) {
    const f = frame(ax);
    const mpUV = net.map((poly) => poly.map((rg) => rg.map((p) => toUV(f, p))));
    const segs = prep(mpUV);
    const cores = stairs.map((k) => {
      const ps = [[-k.w / 2, -k.d / 2], [k.w / 2, -k.d / 2], [k.w / 2, k.d / 2], [-k.w / 2, k.d / 2]].map(([a, b]) => {
        const g = frame(k.angle ?? angle); return toUV(f, [k.cx + g.u[0] * a + g.v[0] * b, k.cy + g.u[1] * a + g.v[1] * b]);
      });
      return { u0: Math.min(...ps.map((p) => p[0])), u1: Math.max(...ps.map((p) => p[0])), v0: Math.min(...ps.map((p) => p[1])), v1: Math.max(...ps.map((p) => p[1])) };
    });
    const tries = [];
    if (access === "auto" || access === "stair") tries.push(["stair", () => stairPack(segs, cores, size, perCore, door)]);
    if (access === "auto" || access === "single") tries.push(["single", () => corridorPack(segs, cores, size, cw.single, false)]);
    if (access === "auto" || access === "double") tries.push(["double", () => corridorPack(segs, cores, size, cw.double, true)]);
    for (const [kind, fn] of tries) {
      const r = fn();
      if (!r || !r.units.length) continue;
      // 같은 개수면 공용(복도)이 적은 쪽, 계단실형 우선
      if (!best || r.units.length > best.r.units.length || (r.units.length === best.r.units.length && r.corridor_area < best.r.corridor_area - 1e-6))
        best = { r, kind, f, ax };
    }
  }
  if (!best) return res;
  const { r, f } = best;
  const toPoly = (b) => rectXY(f, b.u0, b.u1, b.v0, b.v1);
  const corridor = r.corridor.map(toPoly);
  // 복도가 net 밖(계단실 위)으로 나간 부분은 공용 면적에서 뺀다
  let corrA = 0; for (const c of corridor) { try { corrA += area(G.intersect(c, net)); } catch { corrA += area(c); } }
  const n = r.units.length, excl = Math.max(0, netA - corrA);
  return {
    ...res, n, access: best.kind, axis: r2(((best.ax % 360) + 360) % 360),
    units: r.units.map((b) => ({ plate: toPoly(b), w: r2(b.u1 - b.u0), d: r2(b.v1 - b.v0), area: r2((b.u1 - b.u0) * (b.v1 - b.v0)) })),
    corridor, corridor_area: r2(corrA), excl_area: r2(excl), avg_excl: r2(excl / n), min_sum: r2(r.units.reduce((s, b) => s + (b.u1 - b.u0) * (b.v1 - b.v0), 0)),
  };
}

const PACK_CACHE = new Map();

// 층별 용도(engine allocateUses 결과 또는 층별 계획의 parts)에서 그 층의 실 종류. 면적이 가장 큰 용도로 정한다.
function floorKind(parts = []) {
  const by = {};
  for (const p of parts) { const k = unitKind(p.use); if (k) by[k] = (by[k] || 0) + (p.area || 0); }
  const ks = Object.keys(by);
  if (!ks.length) return { kind: null, use: parts[0]?.use ?? null };
  const kind = ks.sort((a, b) => by[b] - by[a])[0];
  const use = parts.filter((p) => unitKind(p.use) === kind).sort((a, b) => b.area - a.area)[0].use;
  return { kind, use };
}

// 형태 하나 평가. form: buildForm 결과, floorUses: (층 k(1부터), form) → [{use, area}], pilotis: 1층 필로티.
export function evaluateUnits(form, { floorUses = () => [], opts = {}, constantFull = () => null, pilotis = false } = {}) {
  const o = { ...UNIT_DEFAULT, ...opts, housing: { ...UNIT_DEFAULT.housing, ...(opts.housing || {}) }, room: { ...UNIT_DEFAULT.room, ...(opts.room || {}) } };
  const angle = form.spec?.angle ?? 0;
  const holes = [form.core?.plate, form.core2?.plate, form.elev?.plate].filter(Boolean);
  // 계단실 상자(승강기가 붙어 있으면 계단1과 묶음 → 계단실형에서 승강장 면에도 세대가 붙는다)
  const stairs = [];
  if (form.core) {
    const k = { cx: form.core.cx, cy: form.core.cy, w: form.core.w, d: form.core.d, angle };
    if (form.elev?.touching) {
      const f = frame(angle);
      const ps = [form.core, form.elev].flatMap((b) => [[-b.w / 2, -b.d / 2], [b.w / 2, b.d / 2]].map(([a, c]) => {
        const p = [b.cx + f.u[0] * a + f.v[0] * c, b.cy + f.u[1] * a + f.v[1] * c]; return toUV(f, p);
      }));
      const u0 = Math.min(...ps.map((p) => p[0])), u1 = Math.max(...ps.map((p) => p[0])), v0 = Math.min(...ps.map((p) => p[1])), v1 = Math.max(...ps.map((p) => p[1]));
      const c = toXY(f, [(u0 + u1) / 2, (v0 + v1) / 2]);
      stairs.push({ cx: c[0], cy: c[1], w: u1 - u0, d: v1 - v0, angle });
    } else stairs.push(k);
  }
  if (form.core2) stairs.push({ cx: form.core2.cx, cy: form.core2.cy, w: form.core2.w, d: form.core2.d, angle });
  const rows = [];
  let stopAt = null;
  for (const fl of form.floors) {
    const parts = floorUses(fl.k, form);
    const { kind, use } = floorKind(parts);
    const pil = pilotis && fl.k === 1;
    if (pil || !kind) { rows.push({ k: fl.k, kind: null, use, n: 0, ok: true, skip: pil ? "필로티" : "실을 세지 않는 용도", floor_area: fl.floor_area }); continue; }
    const living = Math.max(0, fl.floor_area - (form.core?.area || 0) - (form.core2?.area || 0) - (form.elev?.area || 0));
    // 복도 너비 표는 그 층 용도로 고른다(공동주택 층은 1.8/1.2, 근생 층은 거실 200㎡ 이상이면 1.5/1.2). 200㎡ 기준은 건물 연면적.
    const cw = corridorWidth({ uses: parts.map((q) => q.use), gfa: form.gfa, floorLiving: living, opts: o, constantFull });
    const size = o[kind];
    // 같은 바닥·코어·조건이면 다시 계산하지 않는다(위층이 같은 모양인 경우가 많음)
    const whole = !!o.whole_floor?.[kind];
    const key = JSON.stringify([fl.plate, holes, stairs, angle, size, o.access, cw.double, cw.single, o.per_core, o.door, whole], (k, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v));
    let p = PACK_CACHE.get(key);
    if (!p) { p = packFloor({ plate: fl.plate, holes, stairs, angle, size, access: o.access, cw, perCore: o.per_core, door: o.door, whole }); PACK_CACHE.set(key, p); if (PACK_CACHE.size > 400) PACK_CACHE.delete(PACK_CACHE.keys().next().value); }
    const ok = p.n >= 1;
    // 위층은 아래층 위에 쌓이므로 성립하지 않는 층부터 위를 쓰지 않는다. 1층은 주차·출입 때문에 실이 안 들어가도 위층과 상관없으니 건너뛴다
    if (!ok && stopAt == null && fl.k > 1) stopAt = fl.k;
    rows.push({ k: fl.k, kind, use, ...p, cw, ok, floor_area: fl.floor_area, far_area: fl.far_area,
      excl_ratio: ok ? r2(p.excl_area / Math.max(1e-9, fl.area) * 100) : 0 });
  }
  // 성립하지 않는 첫 층부터 위는 쓰지 않는다
  const used = rows.filter((r) => stopAt == null || r.k < stopAt);
  const sum = (f) => r2(used.reduce((s, r) => s + (f(r) || 0), 0));
  const housing = used.filter((r) => r.kind === "housing"), room = used.filter((r) => r.kind === "room");
  const floorsOk = used.filter((r) => r.ok !== false).length;
  const gfaUsed = r2(form.floors.filter((fl) => stopAt == null || fl.k < stopAt).reduce((s, fl) => s + fl.far_area, 0));
  // 주차 계산용 세대(호실) 구성: 용도·층마다 평균 전용 × 개수
  const mix = [];
  for (const r of used) if (r.kind && r.n) {
    const m = mix.find((x) => x.use === r.use && Math.abs(x.excl - r.avg_excl) < 0.05);
    if (m) m.n += r.n; else mix.push({ use: r.use, kind: r.kind, excl: r.avg_excl, n: r.n });
  }
  return {
    rows, stop_at: stopAt, floors_ok: floorsOk, floors_n: form.floors.length, gfa_used: gfaUsed,
    units: sum((r) => (r.kind === "housing" ? r.n : 0)), rooms: sum((r) => (r.kind === "room" ? r.n : 0)),
    housing_excl: sum((r) => (r.kind === "housing" ? r.excl_area : 0)), room_excl: sum((r) => (r.kind === "room" ? r.excl_area : 0)),
    excl_ratio: gfaUsed ? r2(sum((r) => r.excl_area) / Math.max(1e-9, used.reduce((s, r) => s + (form.floors.find((x) => x.k === r.k)?.area || 0), 0)) * 100) : 0,
    has_housing: housing.length > 0, has_room: room.length > 0, mix,
    opts: o,
  };
}

// 직사각형이 net(uv 변 목록) 안에 있는지: 폭을 S 띠로 나눠 아랫면부터 깊이가 높이 이상인지
function fitsRect(segs, u0, u1, v0, v1) {
  for (let x = u0; x < u1 - 1e-9; x += S) if (depth(segs, x, Math.min(u1, x + S), v0) < v1 - v0 - 1e-6) return false;
  return true;
}
const boxPlate = (f, cx, cy, w, d) => { const r = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([a, b]) => [cx + f.u[0] * a + f.v[0] * b, cy + f.u[1] * a + f.v[1] * b]); return [[[...r, r[0]]]]; };

// 코어(계단실) 위치 바꿔 보기: 모든 층 바닥 안에서 형태 축 양끝·네 귀퉁이로 옮긴 형태들. 바닥 모양은 그대로(코어는 층 모양에 영향 없음).
// 승강기는 계단실 네 면 중 들어가는 곳에 붙인다. 두 번째 계단이 있는 형태는 피난 이격 때문에 옮기지 않는다.
export function coreVariants(form) {
  if (!form.core || form.core2 || !form.floors.length) return [];
  const angle = form.spec?.angle ?? 0, f = frame(angle);
  let inner = form.floors[0].plate;
  for (const fl of form.floors.slice(1)) { try { inner = G.intersect(inner, fl.plate); } catch { return []; } }
  if (!inner.length) return [];
  const segs = prep(inner.map((poly) => poly.map((rg) => rg.map((p) => toUV(f, p)))));
  const us = segs.flatMap(([a, b]) => [a[0], b[0]]), vs = segs.flatMap(([a, b]) => [a[1], b[1]]);
  const E = form.elev;
  const out = [];
  for (const [w, d] of form.core.w === form.core.d ? [[form.core.w, form.core.d]] : [[form.core.w, form.core.d], [form.core.d, form.core.w]]) {
    const fit = [];
    for (let cu = Math.min(...us) + w / 2; cu <= Math.max(...us) - w / 2 + 1e-9; cu += 0.5)
      for (let cv = Math.min(...vs) + d / 2; cv <= Math.max(...vs) - d / 2 + 1e-9; cv += 0.5)
        if (fitsRect(segs, cu - w / 2, cu + w / 2, cv - d / 2, cv + d / 2)) fit.push([cu, cv]);
    if (!fit.length) continue;
    const um = fit.reduce((s, p) => s + p[0], 0) / fit.length, vm = fit.reduce((s, p) => s + p[1], 0) / fit.length;
    const picks = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) =>
      fit.slice().sort((p, q) => (a * (q[0] - um) + b * (q[1] - vm) - 0.01 * (a ? Math.abs(q[1] - vm) : 0) - 0.01 * (b ? Math.abs(q[0] - um) : 0))
        - (a * (p[0] - um) + b * (p[1] - vm) - 0.01 * (a ? Math.abs(p[1] - vm) : 0) - 0.01 * (b ? Math.abs(p[0] - um) : 0)))[0]);
    for (const [cu, cv] of picks) {
      if (out.some((o) => o.key === `${w}|${cu}|${cv}`)) continue;
      const c = toXY(f, [cu, cv]);
      const core = { ...form.core, cx: r2(c[0]), cy: r2(c[1]), w, d, plate: boxPlate(f, c[0], c[1], w, d), outside: [] };
      let elev = null;
      if (E) {
        for (const [ew, ed] of [[E.w, E.d], [E.d, E.w]]) {
          for (const [du, dv] of [[(w + ew) / 2, 0], [-(w + ew) / 2, 0], [0, (d + ed) / 2], [0, -(d + ed) / 2]]) {
            const eu = cu + du, ev = cv + dv;
            if (!fitsRect(segs, eu - ew / 2, eu + ew / 2, ev - ed / 2, ev + ed / 2)) continue;
            const e = toXY(f, [eu, ev]);
            elev = { ...E, cx: r2(e[0]), cy: r2(e[1]), w: ew, d: ed, plate: boxPlate(f, e[0], e[1], ew, ed), outside: [], touching: true };
            break;
          }
          if (elev) break;
        }
        if (!elev) continue;
      }
      out.push({ key: `${w}|${cu}|${cv}`, form: { ...form, core, elev, core_moved: true } });
    }
  }
  return out.map((x) => x.form);
}

// 층 바닥 목표를 물 채우듯 정한다: 외피가 작은 층은 외피만큼, 나머지는 남은 용적률을 고르게.
function waterfill(caps, total) {
  const t = caps.map(() => 0); let left = total, open = caps.map((_, i) => i);
  while (open.length && left > 1e-6) {
    const share = left / open.length, next = [];
    for (const i of open) { const add = Math.min(share, caps[i] - t[i]); t[i] += add; left -= add; if (caps[i] - t[i] > 1e-6) next.push(i); }
    if (next.length === open.length) break;
    open = next;
  }
  return t;
}

// 세 가지 안: 최대 연면적안, 최대 층수안, 최대 세대수안(주거가 있을 때만).
// F: forms.js 모듈({buildForm, makeForms}), base: {mass, bcrArea, maxGfa, siteArea, pts, edges}, formOpt: makeForms opt(코어 크기 등)
export function planUnits(F, base, { formOpt = {}, floorUses = () => [], opts = {}, constantFull = () => null, pilotis = false, forms = null } = {}) {
  const evalOpts = { floorUses, opts, constantFull, pilotis };
  const minW = Math.min(opts.housing?.min_w ?? UNIT_DEFAULT.housing.min_w, opts.room?.min_w ?? UNIT_DEFAULT.room.min_w);
  const cands = [];
  const add = (form, how) => { if (!form?.floors?.length) return; const u = evaluateUnits(form, evalOpts); cands.push({ form, u, how }); };
  // 1) 형태 자동 대안(최소 폭은 최소 실 폭으로)
  const list = forms || F.makeForms({ ...base, opt: { ...formOpt, min_width: minW } }).forms;
  for (const f of list) add(f, "auto");
  // 2) 층수를 정해 고르게 쌓은 계단형(외피 층수부터 줄여 가며)
  const env = base.mass.floors;
  const caps = env.map((e, i) => Math.max(0, (i === 0 && base.bcrArea != null ? Math.min(G.mpArea(e.plate), base.bcrArea) : G.mpArea(e.plate)) - (formOpt.core?.exclude || 0)));
  const ang = list.find((f) => f.type === "stepped")?.spec.angle ?? list[0]?.spec.angle ?? 0;
  for (let nf = env.length; nf >= 1; nf--) {
    const pil = pilotis ? 1 : 0;
    const t = waterfill(caps.slice(pil, nf), base.maxGfa ?? Infinity);
    const targets = [...Array(pil).fill(null), ...t.map((x) => r2(Math.max(0, x - 0.01)))];
    if (targets.slice(pil).some((x) => x < 1)) continue;
    let form;
    try {
      form = F.buildForm({ ...base, spec: { type: "stepped", angle: ang, cx: 0, cy: 0, W: 0, D: 0, clip: true, fit_top: true, min_width: minW,
        core: formOpt.core ? { ...formOpt.core } : null, core2: formOpt.core2 ? { ...formOpt.core2 } : null, elev: formOpt.elev ? { ...formOpt.elev } : null,
        floors: nf, targets, allow_overhang: false } });
    } catch { continue; }
    if (form.floors.length < nf) continue;
    add(form, `floors:${nf}`);
  }
  if (!cands.length) return { plans: [], cands: [] };
  // 목표별 상위 형태는 코어 위치를 바꿔 다시 센다(코어가 가운데면 복도가 바닥을 갈라 실이 덜 들어가는 경우가 많다)
  if (opts.core_search !== false) {
    const keys = [(c) => c.u.gfa_used * 1e3 + c.u.units + c.u.rooms, (c) => c.u.floors_ok * 1e6 + c.u.gfa_used, (c) => (c.u.units + c.u.rooms) * 1e4 + c.u.gfa_used];
    const top = new Set();
    for (const key of keys) cands.slice().sort((a, b) => key(b) - key(a)).slice(0, opts.core_search_top ?? 2).forEach((c) => top.add(c));
    for (const c of top) for (const v of coreVariants(c.form)) add(v, c.how + "+core");
  }
  const by = (...keys) => cands.slice().sort((a, b) => { for (const k of keys) { const d = k(b) - k(a); if (Math.abs(d) > 1e-6) return d; } return 0; })[0];
  const total = (c) => c.u.units + c.u.rooms, g = (c) => Math.round(c.u.gfa_used * 10) / 10;
  const plans = [];
  const gfa = by(g, total);
  plans.push({ id: "max_gfa", label: "최대 연면적안", ...gfa });
  const fl = by((c) => c.u.floors_ok, total, g);
  plans.push({ id: "max_floors", label: "최대 층수안", ...fl });
  if (cands.some((c) => c.u.has_housing)) {
    const un = by((c) => c.u.units, (c) => c.u.rooms, g);
    plans.push({ id: "max_units", label: "최대 세대수안", ...un });
  } else {
    const rm = by((c) => c.u.rooms, g);
    plans.push({ id: "max_rooms", label: "최대 실수안", ...rm });
  }
  return { plans, cands: cands.map((c) => ({ type: c.form.type, label: c.form.label, how: c.how, core: c.form.core ? [c.form.core.cx, c.form.core.cy] : null, floors_ok: c.u.floors_ok, gfa_used: c.u.gfa_used, units: c.u.units, rooms: c.u.rooms })) };
}
