// P4.5 매스 형태 대안: 층별 건축 가능 외피(height.js buildMass의 floors[].plate) 안에 서로 다른 형태의 매스를 만들고,
// 사용자가 직접 고친 형태를 건폐율·용적률·외피(사선·높이·층수 한도)와 대조한다.
// 좌표는 엔진 지역 좌표(m, x=동 y=북). 형태는 중심(cx, cy), 방향각 angle(동쪽에서 반시계 °), u축 가로 W, v축 세로 D로 정한다.
// clip(기본): 각 층 = 형태 틀 ∩ 그 층 외피 ∩ 아래층, 1층은 건폐율에 맞게 줄임 → 늘 한도 안. clip=false: 틀 그대로 두고 넘는 부분을 위반으로 표시.
// 결과 floors[]는 buildMass와 같은 모양(k, bottom, top, plate=MultiPolygon)이라 3D·단면·스케치업 내보내기가 그대로 받는다.

import * as G from "./geometry.js";

export const FORM_TYPES = {
  stepped: "외피 채움 계단형", bar: "판상형", ell: "ㄱ자형", ushape: "ㄷ자형", court: "중정형", tower: "탑상형", podium: "기단+타워형",
};
// 형태별로 쓰는 치수 입력(화면이 이 목록으로 칸을 보여 준다)
export const FORM_PARAMS = {
  stepped: [], bar: ["W", "D"], ell: ["W", "D", "t"], ushape: ["W", "D", "t"], court: ["W", "D", "t"], tower: ["W", "D"], podium: ["podium_floors", "W", "D"],
};

const r2 = (x) => Math.round(x * 100) / 100;
const frame = (angle) => { const t = (angle || 0) * Math.PI / 180; return { u: [Math.cos(t), Math.sin(t)], v: [-Math.sin(t), Math.cos(t)] }; };
const toXY = (f, c, [a, b]) => [c[0] + f.u[0] * a + f.v[0] * b, c[1] + f.u[1] * a + f.v[1] * b];
const ring = (f, c, uv) => { const r = uv.map((p) => toXY(f, c, p)); return [...r, r[0]]; };
const rect = (w, d) => [[-w, -d], [w, -d], [w, d], [-w, d]];
const area = (mp) => (mp.length ? G.mpArea(mp) : 0);
// polygon-clipping은 거의 겹치는 선에서 가끔 실패한다 → 좌표를 0.1mm 격자에 맞춰 다시, 그래도 안 되면 1mm로 한 번 더.
const snap = (mp, q) => mp.map((poly) => poly.map((rg) => rg.map(([x, y]) => [Math.round(x / q) * q, Math.round(y / q) * q])));
function safe(op, ...ms) {
  try { return op(...ms); } catch (e) {
    for (const q of [1e-4, 1e-3]) { try { return op(...ms.map((m) => snap(m, q))); } catch {} }
    throw e;
  }
}
const I = (a, b) => safe(G.intersect, a, b), U_ = (...ms) => safe(G.union, ...ms), D_ = (a, ...bs) => safe(G.difference, a, ...bs);

// 한 층의 형태 틀(외피로 자르기 전). null이면 그 층 외피 전체를 쓴다(계단형, 기단부).
export function template(spec, k) {
  const f = frame(spec.angle), c = [spec.cx, spec.cy];
  const w = spec.W / 2, d = spec.D / 2, t = Math.max(0.5, Math.min(spec.t ?? 10, w, d));
  switch (spec.type) {
    case "bar": case "tower": return [[ring(f, c, rect(w, d))]];
    case "ell": return [[ring(f, c, [[-w, -d], [w, -d], [w, -d + t], [-w + t, -d + t], [-w + t, d], [-w, d]])]];
    case "ushape": return [[ring(f, c, [[-w, -d], [w, -d], [w, d], [w - t, d], [w - t, -d + t], [-w + t, -d + t], [-w + t, d], [-w, d]])]];
    case "court": return w - t < 0.25 || d - t < 0.25 ? [[ring(f, c, rect(w, d))]] : [[ring(f, c, rect(w, d)), ring(f, c, rect(w - t, d - t)).reverse()]];
    case "podium": return k <= (spec.podium_floors ?? 2) ? null : [[ring(f, c, rect(w, d))]];
    default: return null;
  }
}

// MultiPolygon을 방향 dir 쪽에서 잘라 면적 target에 맞춘다(dir 쪽을 버림). 이분 탐색.
function trimTo(mp, target, dir) {
  if (area(mp) <= target + 1e-6) return mp;
  const vs = mp.flatMap((p) => p[0]).map(([x, y]) => x * dir[0] + y * dir[1]);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  const n = [-dir[1], dir[0]], L = 1e4;
  const half = (s) => [[[[s * dir[0] + n[0] * L, s * dir[1] + n[1] * L], [s * dir[0] - n[0] * L, s * dir[1] - n[1] * L],
    [(s - L) * dir[0] - n[0] * L, (s - L) * dir[1] - n[1] * L], [(s - L) * dir[0] + n[0] * L, (s - L) * dir[1] + n[1] * L],
    [s * dir[0] + n[0] * L, s * dir[1] + n[1] * L]]]];
  let best = [];
  for (let i = 0; i < 40 && hi - lo > 1e-4; i++) {
    const s = (lo + hi) / 2, cut = I(mp, half(s));
    if (area(cut) > target) hi = s; else { lo = s; best = cut; }
  }
  return best;
}

// 폭이 minW보다 좁은 부분을 없앤다: 형태 축에 맞춘 정사각형(한 변 minW)으로 열림 연산(침식 후 팽창).
function hull(ps) {
  ps = ps.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of ps) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of ps.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const h = [...lo.slice(0, -1), ...up.slice(0, -1)];
  return [[...h, h[0]]];
}
function sweeps(mp, f, r) {
  const cs = [[r, r], [r, -r], [-r, -r], [-r, r]].map(([p, q]) => [f.u[0] * p + f.v[0] * q, f.u[1] * p + f.v[1] * q]);
  const out = [];
  for (const poly of mp) for (const rg of poly) for (let i = 0; i + 1 < rg.length; i++) {
    const a = rg[i], b = rg[i + 1];
    out.push(hull(cs.flatMap((c) => [[a[0] + c[0], a[1] + c[1]], [b[0] + c[0], b[1] + c[1]]])));
  }
  return out;
}
export function openWidth(mp, minW, angle) {
  if (!mp.length || !(minW > 0)) return mp;
  const f = frame(angle), r = minW / 2;
  const er = D_(mp, ...sweeps(mp, f, r).map((h) => [h]));
  if (area(er) < 1e-4) return [];
  return I(mp, U_(er, ...sweeps(er, f, r).map((h) => [h])));
}
const dropSmall = (mp, min) => mp.filter((p) => area([p]) >= min);

// 코어(계단·승강기 자리) 직사각형. 위치를 안 주면 모든 층 평면 안에 들어가는 곳 중 맨 위층 무게중심에 가장 가까운 곳.
function coreRect(spec, f, c) { return [[ring(f, c, rect(spec.core.w / 2, spec.core.d / 2))]]; }
function centroid(mp) {
  let A = 0, x = 0, y = 0;
  for (const poly of mp) for (const [j, rg] of poly.entries()) for (let i = 0; i + 1 < rg.length; i++) {
    const [x1, y1] = rg[i], [x2, y2] = rg[i + 1], cr = x1 * y2 - x2 * y1;
    A += cr; x += (x1 + x2) * cr; y += (y1 + y2) * cr;
  }
  return Math.abs(A) < 1e-9 ? null : [x / (3 * A), y / (3 * A)];
}
function placeCore(spec, plates) {
  const f = frame(spec.angle);
  if (spec.core.cx != null && spec.core.cy != null) return [spec.core.cx, spec.core.cy];
  const inner = plates.reduce((a, p) => (a ? I(a, p) : p), null) || [];
  const c0 = centroid(inner.length ? inner : plates[plates.length - 1] || []);
  if (!c0) return null;
  const fits = (c) => area(D_(coreRect(spec, f, c), inner)) < 0.01;
  if (fits(c0)) return c0;
  if (spec.core.w !== spec.core.d && !spec.core.fixed) {
    const sw = { ...spec, core: { ...spec.core, w: spec.core.d, d: spec.core.w } };
    if (area(D_(coreRect(sw, f, c0), inner)) < 0.01) { spec.core = sw.core; return c0; }
  }
  const pts = inner.flatMap((p) => p[0]);
  if (!pts.length) return c0;
  const us = pts.map(([x, y]) => (x - c0[0]) * f.u[0] + (y - c0[1]) * f.u[1]), vs = pts.map(([x, y]) => (x - c0[0]) * f.v[0] + (y - c0[1]) * f.v[1]);
  const cand = [];
  for (let a = Math.min(...us); a <= Math.max(...us); a += 0.5) for (let b = Math.min(...vs); b <= Math.max(...vs); b += 0.5) cand.push([a, b]);
  cand.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
  for (const uv of cand.slice(0, 600)) { const c = toXY(f, c0, uv); if (fits(c)) return c; }
  return c0;
}

// 두 번째 계단(P4.6 직통계단 2개소): 모든 층 평면 안에 들어가고 avoid(다른 코어)와 겹치지 않는 곳 중 ref에서 가장 먼 곳.
// 코어 위치를 자동으로 두면 코어도 평면 한쪽 끝으로 보내(가운데에서 가장 먼 곳 → 그곳에서 가장 먼 곳) 두 계단을 최대한 떨어뜨린다.
function placeFar(spec, cs, plates, avoid, ref) {
  const f = frame(spec.angle);
  const inner = plates.reduce((a, p) => (a ? I(a, p) : p), null) || [];
  const free = avoid ? D_(inner, avoid) : inner;
  const pts = inner.flatMap((p) => p[0]);
  if (!pts.length) return null;
  const us = pts.map(([x, y]) => (x - ref[0]) * f.u[0] + (y - ref[1]) * f.u[1]), vs = pts.map(([x, y]) => (x - ref[0]) * f.v[0] + (y - ref[1]) * f.v[1]);
  const dims = [cs];
  if (cs.w !== cs.d && !cs.fixed) dims.push({ ...cs, w: cs.d, d: cs.w });
  const cand = [];
  for (let a = Math.min(...us); a <= Math.max(...us) + 1e-9; a += 0.5) for (let b = Math.min(...vs); b <= Math.max(...vs) + 1e-9; b += 0.5) cand.push([a, b]);
  cand.sort((p, q) => Math.hypot(...q) - Math.hypot(...p));
  for (const uv of cand.slice(0, 2500)) {
    const c = toXY(f, ref, uv);
    for (const dm of dims) if (area(D_(coreRect({ ...spec, core: dm }, f, c), free)) < 0.01) return { c, core: dm };
  }
  return null;
}

// 승강기(승강로+승강장) 박스: 계단1(ref 박스) 네 변에 붙는 자리부터, 없으면 가까운 빈 곳. 모든 층 평면 안, avoid와 안 겹침.
function placeNear(spec, es, plates, avoid, refC, refBox) {
  const f = frame(spec.angle);
  const inner = plates.reduce((a, p) => (a ? I(a, p) : p), null) || [];
  const free = avoid ? D_(inner, avoid) : inner;
  const dims = [es];
  if (es.w !== es.d && !es.fixed) dims.push({ ...es, w: es.d, d: es.w });
  const fits = (c, dm) => area(D_(coreRect({ ...spec, core: dm }, f, c), free)) < 0.01;
  const cand = [];
  for (const dm of dims) {
    // 계단1 네 변에 붙는 자리(변을 따라 0.25m씩)
    const hu = (refBox.w + dm.w) / 2, hv = (refBox.d + dm.d) / 2;
    for (let t = -1; t <= 1 + 1e-9; t += 0.0625) {
      const su = t * Math.max(0, (refBox.w + dm.w) / 2), sv = t * Math.max(0, (refBox.d + dm.d) / 2);
      cand.push([[hu, sv], dm], [[-hu, sv], dm], [[su, hv], dm], [[su, -hv], dm]);
    }
  }
  cand.sort((a, b) => Math.hypot(...a[0]) - Math.hypot(...b[0]));
  for (const [uv, dm] of cand) { const c = toXY(f, refC, uv); if (fits(c, dm)) return { c, core: dm, touching: true }; }
  const pts = inner.flatMap((p) => p[0]);
  if (!pts.length) return null;
  const us = pts.map(([x, y]) => (x - refC[0]) * f.u[0] + (y - refC[1]) * f.u[1]), vs = pts.map(([x, y]) => (x - refC[0]) * f.v[0] + (y - refC[1]) * f.v[1]);
  const grid = [];
  for (let a = Math.min(...us); a <= Math.max(...us) + 1e-9; a += 0.5) for (let b = Math.min(...vs); b <= Math.max(...vs) + 1e-9; b += 0.5) grid.push([a, b]);
  grid.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
  for (const uv of grid.slice(0, 1500)) { const c = toXY(f, refC, uv); for (const dm of dims) if (fits(c, dm)) return { c, core: dm, touching: false }; }
  return null;
}

// 형태 하나를 층별로 쌓는다.
// mass: buildMass 결과, bcrArea: 최대 건축면적, maxGfa: 용적률 연면적 한도, siteArea: 대지면적
// spec: {type, angle, cx, cy, W, D, t, podium_floors, floors(null=용적률까지 자동), clip, fit_top, min_width, core:{w,d,cx?,cy?}|null, core2(두 번째 계단, 같은 모양)|null}
export function buildForm({ mass, bcrArea, maxGfa, siteArea, spec, fast = false }) {
  const P = mass.params, env = mass.floors;
  // 치수 단위(spec.grid, m): 형태 틀의 가로·세로·두께는 그 단위로 내리고, 층별 조절은 가까운 단위로. 층 바닥의 직각 변도 단위에 맞춘다(사선 변은 그대로)
  const grid = spec.grid > 0 ? spec.grid : null;
  const down = (v) => (grid && v != null ? Math.floor(v / grid + 1e-6) * grid : v);
  if (grid && spec.type !== "stepped") {
    for (const k of ["W", "D", "t"]) if (spec[k] != null && spec[k] !== "") spec[k] = r3(down(Number(spec[k])));
    if (spec.floor_edit) for (const fe of Object.values(spec.floor_edit)) for (const k of ["u0", "u1", "v0", "v1"]) if (fe[k] != null) fe[k] = r3(Math.round(Number(fe[k]) / grid) * grid);
  }
  const clip = spec.clip !== false, minW = fast ? 0 : (spec.min_width ?? 4), minPlate = P.min_plate ?? 10;
  const n = spec.floors == null || spec.floors === "" ? null : Math.max(1, Math.round(Number(spec.floors)));
  const f = frame(spec.angle);
  // 줄일 때 버리는 쪽: 계단형·기단은 북쪽(사선 쪽), 나머지는 형태의 u축 끝
  const dir = spec.type === "stepped" || spec.type === "podium" ? [0, 1] : f.u;
  const floors = [], violations = [], notes = [];
  // 장애인용 승강기 승강로 등 바닥면적·건축면적에서 빼는 면적(㎡/층, 건축법 시행령 제119조). 코어가 있을 때만.
  const ex = spec.core && spec.core.exclude > 0 ? spec.core.exclude : 0;
  let cum = 0, prev = null, stop = null;
  const limit = n ?? Math.max(env.length, 1);
  for (let k = 1; k <= limit; k++) {
    const e = env[k - 1];
    const envPlate = e ? e.plate : [];
    const hk = (i) => P.floor_heights?.[i - 1] ?? (i === 1 ? P.h1 : P.ht);
    const top = e ? e.top : r2(P.gl + Array.from({ length: k }, (_, i) => hk(i + 1)).reduce((s, h) => s + h, 0)), bottom = r2(top - hk(k));
    if (clip && !e) { stop = { reason: "외피 끝", detail: `외피 ${env.length}층${mass.stop ? ` (${mass.stop.reason}: ${mass.stop.detail})` : ""}` }; break; }
    // 층별 직접 조절(spec.floor_edit[k] = { u0, u1, v0, v1 }: 형태 틀의 네 변을 바깥으로 m만큼, 음수는 안으로).
    // 고친 층은 한도 안으로 자르지 않는다: 넘친 부분은 over로 남겨 빨강·이유로 보인다.
    const fe = spec.type !== "stepped" ? spec.floor_edit?.[k] : null;
    const sk = fe ? floorSpec(spec, fe, f) : spec;
    const ed = !!fe, cl = clip && !ed;
    const tpl = template(sk, k) ?? envPlate;
    let plate = cl ? I(tpl, envPlate) : tpl;
    // 고친 층의 한도 밖(외피: 공지·사선·층수) 부분은 기본으로 잘라 내고(cut), 끄면(spec.cut_over === false) 넘친 채로 둔다
    let cut = [];
    if (ed && spec.cut_over !== false) { cut = D_(tpl, envPlate); plate = envPlate.length ? I(tpl, envPlate) : []; }
    // 위층은 아래층 안에(내민 부분 없음). 층별 계획에서 면적을 정한 층(allow_overhang)은 아래층보다 넓어도 된다(건축면적은 수평투영으로 다시 확인).
    const tgk = spec.targets?.[k - 1];
    if (cl && prev && !(spec.allow_overhang && tgk != null)) plate = I(plate, prev);
    if (cl && minW > 0) plate = openWidth(plate, minW, spec.angle);
    plate = dropSmall(plate, 1);
    let a = area(plate);
    if (k === 1 && cl && bcrArea != null && a - ex > bcrArea + 0.01) {
      plate = trimTo(plate, bcrArea + ex, dir); a = area(plate);
      notes.push(`1층을 최대 건축면적 ${r2(bcrArea)}㎡${ex ? ` + 장애인용 승강기 ${r2(ex)}㎡` : ""}에 맞춰 줄였습니다`);
    }
    // 층별 계획(spec.targets): 그 층 바닥면적 목표(장애인용 승강기 제외 면적 뺀 값)보다 크면 줄이고, 모자라면 표시한다
    const tg = spec.targets?.[k - 1];
    if (tg != null && !ed && a - ex > tg + 0.01) { plate = trimTo(plate, tg + ex, dir); a = area(plate); }
    // 남은 바닥(목표 없음) 층은 용적률에서 위층 목표 면적을 남겨 둔 만큼만 채운다(아래층부터)
    if (spec.targets && tg == null && !ed && maxGfa != null && !(P.pilotis && k === 1)) {
      const rest = maxGfa - cum - spec.targets.slice(k).reduce((t, x) => t + (x ?? 0), 0);
      if (a - ex > rest + 0.01) {
        if (rest < minPlate) { stop = { reason: "용적률", detail: `${k}층에 남은 용적률이 ${r2(Math.max(0, rest))}㎡뿐` }; break; }
        plate = trimTo(plate, rest + ex, dir); a = area(plate);
        notes.push(`${k}층(남은 바닥)을 남은 용적률 ${r2(rest)}㎡에 맞춰 줄였습니다`);
      }
    }
    if (a < minPlate && (clip || !n)) { stop = { reason: "바닥 면적", detail: `${k}층 ${r2(a)}㎡ < ${minPlate}㎡` }; break; }
    const pil = P.pilotis && k === 1;
    if (n == null && maxGfa != null && !pil && !ed) {
      const rest = maxGfa - cum;
      if (rest < minPlate - 1e-6) break;
      if (a - ex > rest + 0.01) {
        if (spec.fit_top === false) { stop = { reason: "용적률", detail: "꼭대기 층을 줄이지 않음" }; break; }
        plate = trimTo(plate, rest + ex, dir); a = area(plate);
        // 잘라서 폭이 minW보다 좁은 판이 되면(열림 연산 후 절반 넘게 사라짐) 그 층은 쌓지 않는다
        if (minW > 0 && area(openWidth(plate, minW, spec.angle)) < a * 0.5) a = 0;
        if (a < minPlate) { stop = { reason: "용적률", detail: `꼭대기 층을 남은 용적률에 맞추면 폭이 ${minW}m보다 좁아짐` }; break; }
        notes.push(`${k}층(꼭대기)을 남은 용적률 ${r2(rest)}㎡에 맞춰 줄였습니다`);
      }
    }
    if (grid && spec.type !== "stepped" && plate.length) { plate = gridSnap(plate, sk, frame(spec.angle), grid); a = area(plate); }
    const far = pil ? 0 : Math.max(0, a - ex);
    cum += far;
    const over = cl ? [] : D_(plate, envPlate);
    const short = tg != null && a - ex < tg - 0.05 ? r2(tg - (a - ex)) : 0;
    if (cut.length && area(cut) > 0.05) notes.push(`${k}층: 한도(외피) 밖 ${fmt(area(cut))}㎡를 잘라 냈습니다`);
    floors.push({ k, edited: ed, cut, cut_area: r2(area(cut)), bottom, top, plate, area: r2(a), floor_area: r2(pil ? 0 : Math.max(0, a - ex)), far_area: r2(far), pilotis: pil, cum_far: r2(cum), env_area: e ? e.env_area : 0, over, over_area: r2(area(over)), target: tg ?? null, short });
    prev = plate;
    if (n == null && maxGfa != null && cum >= maxGfa - 0.01) break;
  }
  if (n != null && floors.length < n) violations.push(`${n}층을 원했지만 ${floors.length}층까지만 됩니다 (${stop ? `${stop.reason}: ${stop.detail}` : ""})`);
  // 위반 검사
  for (const fl of floors) if (fl.short > 0) violations.push(`${fl.k}층: 계획 ${fmt(fl.target)}㎡보다 ${fmt(fl.short)}㎡ 모자람(가능 ${fmt(fl.floor_area)}㎡)`);
  for (const fl of floors) if (fl.over_area > 0.05)
    violations.push(fl.k > env.length ? `${fl.k}층: 외피(${env.length}층${mass.stop ? `, ${mass.stop.reason}` : ""}) 위` : `${fl.k}층: 외피 밖 ${fmt(fl.over_area)}㎡ (사선·공지)`);
  const footprint = U_(...floors.map((x) => x.plate));
  const building_area = Math.max(0, area(footprint) - (floors.length ? ex : 0));
  if (bcrArea != null && building_area > bcrArea + 0.05) violations.push(`건축면적 ${fmt(building_area)}㎡ > 최대 ${fmt(bcrArea)}㎡`);
  if (maxGfa != null && cum > maxGfa + 0.05) violations.push(`연면적 ${fmt(cum)}㎡ > 용적률 한도 ${fmt(maxGfa)}㎡`);
  // 코어
  let core = null;
  const two = spec.core2 && spec.core2.w > 0 && spec.core2.d > 0;
  if (!fast && spec.core && spec.core.w > 0 && spec.core.d > 0 && floors.length) {
    let c = null;
    if (two && (spec.core.cx == null || spec.core.cy == null)) {
      const pl = floors.map((x) => x.plate), mid = centroid(pl[pl.length - 1]) || [spec.cx || 0, spec.cy || 0];
      const a = placeFar(spec, spec.core, pl, null, mid);
      const b = a && placeFar(spec, spec.core2, pl, coreRect({ ...spec, core: a.core }, f, a.c), a.c);
      const a2 = b && placeFar(spec, spec.core, pl, coreRect({ ...spec, core: b.core }, f, b.c), b.c);
      const best = a2 || a;
      if (best) { spec.core = best.core; c = best.c; }
    }
    c ||= placeCore(spec, floors.map((x) => x.plate));
    if (c) {
      const poly = coreRect(spec, f, c);
      const out = floors.filter((x) => area(D_(poly, x.plate)) > 0.01).map((x) => x.k);
      if (out.length) violations.push(`코어가 ${out.join("·")}층 평면 밖으로 나갑니다`);
      core = { cx: r2(c[0]), cy: r2(c[1]), w: spec.core.w, d: spec.core.d, area: r2(spec.core.w * spec.core.d), exclude: ex, plate: poly, outside: out };
    }
  }
  let core2 = null;
  if (!fast && core && two) {
    const pl = floors.map((x) => x.plate);
    const r = spec.core2.cx != null && spec.core2.cy != null ? { c: [spec.core2.cx, spec.core2.cy], core: spec.core2 } : placeFar(spec, spec.core2, pl, core.plate, [core.cx, core.cy]);
    if (!r) violations.push("두 번째 계단이 모든 층 평면 안에 들어가지 않습니다");
    else {
      const poly = coreRect({ ...spec, core: r.core }, f, r.c);
      const out = floors.filter((x) => area(D_(poly, x.plate)) > 0.01).map((x) => x.k);
      if (out.length) violations.push(`두 번째 계단이 ${out.join("·")}층 평면 밖으로 나갑니다`);
      core2 = { cx: r2(r.c[0]), cy: r2(r.c[1]), w: r.core.w, d: r.core.d, area: r2(r.core.w * r.core.d), plate: poly, outside: out };
    }
  }
  // 승강기 박스(P4.6 분리): 위치를 정했으면 그 자리, 아니면 계단1 옆
  let elev = null;
  if (!fast && core && spec.elev && spec.elev.w > 0 && spec.elev.d > 0) {
    const pl = floors.map((x) => x.plate);
    const avoid = core2 ? U_(core.plate, core2.plate) : core.plate;
    const r = spec.elev.cx != null && spec.elev.cy != null ? { c: [spec.elev.cx, spec.elev.cy], core: spec.elev } : placeNear(spec, spec.elev, pl, avoid, [core.cx, core.cy], core);
    if (!r) violations.push("승강기(승강로+승강장)가 모든 층 평면 안에 들어가지 않습니다");
    else {
      const poly = coreRect({ ...spec, core: r.core }, f, r.c);
      const out = floors.filter((x) => area(D_(poly, x.plate)) > 0.01).map((x) => x.k);
      if (out.length) violations.push(`승강기가 ${out.join("·")}층 평면 밖으로 나갑니다`);
      const hit = area(I(poly, avoid)) > 0.01;
      if (hit) violations.push("승강기가 계단실과 겹칩니다");
      elev = { cx: r2(r.c[0]), cy: r2(r.c[1]), w: r.core.w, d: r.core.d, area: r2(r.core.w * r.core.d), cars: spec.elev.cars ?? null, plate: poly, outside: out, touching: r.touching ?? null };
    }
  }
  const coreA = (core?.area || 0) + (core2?.area || 0) + (elev?.area || 0);
  const g = floors[0]?.plate || [];
  const per = g.reduce((s, p) => s + p.reduce((t, rg) => t + rg.slice(1).reduce((q, pt, i) => q + Math.hypot(pt[0] - rg[i][0], pt[1] - rg[i][1]), 0), 0), 0);
  const last = floors[floors.length - 1];
  return {
    spec: { ...spec }, type: spec.type, label: FORM_TYPES[spec.type] || spec.type, floors, footprint,
    building_area: r2(building_area), bcr_used: siteArea ? r2(building_area / siteArea * 100) : null,
    gfa: r2(cum), far_used: siteArea ? r2(cum / siteArea * 100) : null, gfa_ratio: maxGfa ? cum / maxGfa : null,
    total_area: r2(floors.reduce((s, x) => s + x.area, 0)), excluded_area: r2(ex * floors.length),
    floors_n: floors.length, height: last ? last.top : 0, pieces: g.length,
    compactness: per ? r2(4 * Math.PI * area(g) / (per * per)) : 0,
    core, core2, elev, net_ratio: core ? r2(1 - coreA * floors.length / Math.max(1e-9, floors.reduce((s, x) => s + x.area, 0))) : null,
    violations, notes, ok: !violations.length, stop,
  };
}
const fmt = (v) => (Math.round(v * 100) / 100).toLocaleString("ko-KR");

// 직사각형 형태(판상·탑상)는 틀을 1층 평면에 딱 맞게 줄여 둔다 → 자르기를 끄고 고쳐도 처음 모양이 외피 안에서 시작한다.
function tighten(r) {
  const s = { ...r.spec };
  if (!["bar", "tower"].includes(s.type) || !r.floors.length) return s;
  const f = frame(s.angle), ps = r.floors[0].plate.flatMap((p) => p[0]);
  const us = ps.map(([x, y]) => x * f.u[0] + y * f.u[1]), vs = ps.map(([x, y]) => x * f.v[0] + y * f.v[1]);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  return { ...s, W: r2(u1 - u0), D: r2(v1 - v0), cx: r2(uc * f.u[0] + vc * f.v[0]), cy: r2(uc * f.u[1] + vc * f.v[1]) };
}

// 도로와 평행한 가장 큰 사각형(최대 매스 기본 평면). mp 안에 드는 사각형을 격자(cell m)로 찾는다.
// cap(건폐율 한도 면적)을 넘으면 도로 반대쪽 깊이를 줄인다. 면적이 같으면 도로 면이 긴 안, 그다음 도로에 가까운 안.
// roadV: 도로 변 가운데의 v 좌표(v = 도로에 직각 방향). 반환 { angle, cx, cy, W, D } 또는 null
export function maxRect(mp, angle, { cell = 0.25, cap = Infinity, minW = 4, roadV = null, grid = null } = {}) {
  if (!mp?.length) return null;
  const f = frame(angle), toUV = ([x, y]) => [x * f.u[0] + y * f.u[1], x * f.v[0] + y * f.v[1]];
  const ps = mp.flatMap((p) => p[0]).map(toUV);
  const u0 = Math.min(...ps.map((q) => q[0])), u1 = Math.max(...ps.map((q) => q[0])), v0 = Math.min(...ps.map((q) => q[1])), v1 = Math.max(...ps.map((q) => q[1]));
  // 치수 단위가 있으면 격자를 그 단위(점이 너무 많으면 단위의 배수)로: 가로·세로가 단위의 배수가 된다
  if (grid > 0) { cell = grid; while (((u1 - u0) / cell) * ((v1 - v0) / cell) > 250000) cell += grid; }
  const nu = Math.max(1, Math.floor((u1 - u0) / cell)), nv = Math.max(1, Math.floor((v1 - v0) / cell));
  const rings = mp.map((poly) => poly.map((rg) => rg.slice(0, -1).map(toUV)));
  const inMp = (q) => rings.some((poly) => G.inside(q, poly[0]) && !poly.slice(1).some((h) => G.inside(q, h)));
  // 격자점 안/밖 → 칸(네 꼭짓점 모두 안)
  const node = [];
  for (let j = 0; j <= nv; j++) { const row = []; for (let i = 0; i <= nu; i++) row.push(inMp([u0 + i * cell, v0 + j * cell])); node.push(row); }
  const h = new Array(nu).fill(0);
  let best = null;
  const roadLow = roadV == null ? true : Math.abs(roadV - v0) <= Math.abs(roadV - v1);
  const consider = (i0, i1, j0, j1) => {
    let W = (i1 - i0) * cell, D = (j1 - j0) * cell, va = v0 + j0 * cell, vb = v0 + j1 * cell;
    if (W < minW || D < minW) return;
    if (W * D > cap) { let d2 = cap / W; if (grid > 0) d2 = Math.floor(d2 / grid + 1e-6) * grid; if (d2 >= minW) { D = d2; if (roadLow) vb = va + D; else va = vb - D; } else return; }
    const vc = (va + vb) / 2, dist = roadV == null ? 0 : Math.abs((roadLow ? va : vb) - roadV);
    const sc = [Math.round(W * D * 2) / 2, Math.round(W * 4) / 4, -dist];
    const bt = !best || sc[0] > best.sc[0] || (sc[0] === best.sc[0] && (sc[1] > best.sc[1] || (sc[1] === best.sc[1] && sc[2] > best.sc[2])));
    if (bt) best = { sc, uc: u0 + (i0 + i1) / 2 * cell, vc, W, D };
  };
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) h[i] = node[j][i] && node[j][i + 1] && node[j + 1][i] && node[j + 1][i + 1] ? h[i] + 1 : 0;
    // 막대그래프 최대 사각형: 막대마다 그 높이로 좌우로 넓힌 사각형
    const st = [];
    for (let i = 0; i <= nu; i++) {
      const hi = i < nu ? h[i] : 0;
      let start = i;
      while (st.length && st[st.length - 1][1] >= hi) { const [s0, hs] = st.pop(); if (hs > 0) consider(s0, i, j + 1 - hs, j + 1); start = s0; }
      st.push([start, hi]);
    }
  }
  if (!best) return null;
  const c = [best.uc * f.u[0] + best.vc * f.v[0], best.uc * f.u[1] + best.vc * f.v[1]];
  const fl = (x) => (grid > 0 ? r3(Math.floor(x / grid + 1e-6) * grid) : Math.floor(x * 100) / 100);
  return { angle: r2(angle), cx: r3(c[0]), cy: r3(c[1]), W: fl(best.W), D: fl(best.D) };
}

// 층 바닥의 직각 변을 치수 단위에 맞춘다: 형태 틀 모서리를 원점으로 한 (u, v)에서 바닥의 바깥 범위를 단위 격자로 안쪽 내림한 상자와 겹친 부분.
// 외피·건폐율 자르기로 생긴 직각 변이 12.249m처럼 끝수가 나지 않게 한다. 비스듬한 변(사선)은 그대로 남는다.
const r3 = (x) => Math.round(x * 1000) / 1000;
function gridSnap(plate, sk, f, grid) {
  if (!(sk.W > 0) || !(sk.D > 0)) return plate;
  const o = [sk.cx - f.u[0] * sk.W / 2 - f.v[0] * sk.D / 2, sk.cy - f.u[1] * sk.W / 2 - f.v[1] * sk.D / 2];
  const ps = plate.flatMap((poly) => poly[0]);
  const us = ps.map((p) => (p[0] - o[0]) * f.u[0] + (p[1] - o[1]) * f.u[1]), vs = ps.map((p) => (p[0] - o[0]) * f.v[0] + (p[1] - o[1]) * f.v[1]);
  const u0 = Math.ceil(Math.min(...us) / grid - 1e-6) * grid, u1 = Math.floor(Math.max(...us) / grid + 1e-6) * grid;
  const v0 = Math.ceil(Math.min(...vs) / grid - 1e-6) * grid, v1 = Math.floor(Math.max(...vs) / grid + 1e-6) * grid;
  if (u1 - u0 < grid || v1 - v0 < grid) return [];
  const P = (u, v) => [o[0] + f.u[0] * u + f.v[0] * v, o[1] + f.u[1] * u + f.v[1] * v];
  const box = [[[P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), P(u0, v0)]]];
  return I(plate, box);
}

// 층별 조절을 반영한 그 층의 형태 틀: 가로(u)·세로(v)를 변마다 늘리거나 줄이고 중심을 그만큼 옮긴다
export function floorSpec(spec, fe, f = frame(spec.angle)) {
  const u0 = Number(fe.u0) || 0, u1 = Number(fe.u1) || 0, v0 = Number(fe.v0) || 0, v1 = Number(fe.v1) || 0;
  const W = Math.max(1, spec.W + u0 + u1), D = Math.max(1, spec.D + v0 + v1);
  const du = (u1 - u0) / 2, dv = (v1 - v0) / 2;
  return { ...spec, W, D, cx: spec.cx + f.u[0] * du + f.v[0] * dv, cy: spec.cy + f.u[1] * du + f.v[1] * dv };
}

// 형태 대안 자동 생성: 유형마다 방향·치수를 바꿔 쌓아 보고 가장 좋은 안을 하나씩 고른다.
// 점수: 용적률 연면적(많을수록) → 1층 평면 덩어리 수(적을수록) → 1층 평면의 단순함(4πA/P²).
export function makeForms({ mass, bcrArea, maxGfa, siteArea, pts, edges = [], opt = {} }) {
  const env1 = mass.floors[0]?.plate;
  if (!env1?.length) return { forms: [], skipped: Object.keys(FORM_TYPES).map((t) => ({ type: t, reason: "건축 가능한 1층 외피가 없음" })) };
  const minW = opt.min_width ?? 4, core = opt.core ?? null, core2 = opt.core2 ?? null, elev = opt.elev ?? null, types = opt.types || Object.keys(FORM_TYPES);
  // 방향 후보: 가장 긴 변, 도로 변, 정동(0°). 90° 단위로 접어 중복을 뺀다.
  const n = pts.length, cand = [];
  const ang = (i) => { const a = pts[i], b = pts[(i + 1) % n]; return ((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI) % 90 + 90) % 90; };
  const lens = pts.map((p, i) => Math.hypot(pts[(i + 1) % n][0] - p[0], pts[(i + 1) % n][1] - p[1]));
  const longest = lens.indexOf(Math.max(...lens));
  cand.push(ang(longest));
  edges.forEach((e, i) => { if (e.type === "road") cand.push(ang(i)); });
  cand.push(0);
  const angles = [];
  // opt.angles가 있으면 그 방향만(예: 건물 한 면을 도로와 평행하게)
  for (const a of opt.angles?.length ? opt.angles.map((x) => ((x % 90) + 90) % 90) : cand) if (!angles.some((b) => Math.min(Math.abs(a - b), 90 - Math.abs(a - b)) < 2)) angles.push(r2(a));
  const nEnv = mass.floors.length;
  const base = { clip: true, fit_top: true, min_width: minW, core, core2, elev, floors: null, grid: opt.grid ?? null };
  const tries = {};
  const push = (type, spec) => (tries[type] ||= []).push({ ...base, ...spec, type });
  for (const a0 of angles) for (let rot = 0; rot < 360; rot += 90) {
    const a360 = (a0 + rot) % 360, angle = r2(a360 > 180 ? a360 - 360 : a360), f = frame(angle);
    const ps = env1.flatMap((p) => p[0]);
    const us = ps.map(([x, y]) => x * f.u[0] + y * f.u[1]), vs = ps.map(([x, y]) => x * f.v[0] + y * f.v[1]);
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
    const U = u1 - u0, V = v1 - v0;
    const at = (uc, vc) => { const p = [uc * f.u[0] + vc * f.v[0], uc * f.u[1] + vc * f.v[1]]; return { cx: r2(p[0]), cy: r2(p[1]) }; };
    const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
    if (rot === 0 && a0 === angles[0]) push("stepped", { angle, ...at(um, vm), W: r2(U), D: r2(V) });
    // 판상형: u축으로 길게, 깊이 D를 바꾸고 v 방향 남·중·북 정렬(rot 0/90만, 180/270은 같은 모양)
    if (rot < 180) for (let D = Math.max(minW * 2, 8); D <= Math.min(V, 20) + 1e-9; D += 1)
      for (const vc of [v0 + D / 2, vm, v1 - D / 2]) push("bar", { angle, ...at(um, vc), W: r2(U + 1), D });
    for (const sc of [1, 0.9, 0.8]) {
      const W = r2(U * sc), Dd = r2(V * sc), uc = u0 + W / 2, vc = v0 + Dd / 2;
      for (const t of [7, 8.5, 10, 12]) {
        if (t < minW || t > Math.min(W, Dd) - minW) continue;
        push("ell", { angle, ...at(uc, vc), W, D: Dd, t });
        if (W - 2 * t >= Math.max(4, minW)) push("ushape", { angle, ...at(uc, vc), W, D: Dd, t });
      }
      if (rot === 0) for (const t of [6, 7.5, 9, 10.5]) if (t >= minW && W - 2 * t >= 6 && Dd - 2 * t >= 6) push("court", { angle, ...at(um, vm), W, D: Dd, t });
    }
    // 탑상형: 외피 층수를 다 쓰는 작은 평면
    if (rot < 180 && nEnv >= 2 && maxGfa != null) {
      for (const nf of [...new Set([nEnv, Math.ceil(nEnv * 0.8), Math.ceil(nEnv * 0.6)])]) for (const asp of [1, 1.5]) {
        const a = maxGfa / nf;
        const W = r2(Math.sqrt(a * asp)), D = r2(Math.sqrt(a / asp));
        if (W > U + 0.5 || D > V + 0.5) continue;
        for (const fu of [0.5, 0.25, 0.75]) for (const fv of [0.5, 0.25, 0.75])
          push("tower", { angle, ...at(u0 + W / 2 + (U - W) * fu, v0 + D / 2 + (V - D) * fv), W, D });
      }
    }
    if (rot === 0 && nEnv >= 3) for (const pf of [1, 2]) for (const sc of [0.6, 0.75])
      push("podium", { angle, ...at(um, v0 + V * sc / 2), W: r2(U * sc), D: r2(V * sc), podium_floors: pf });
  }
  const forms = [], skipped = [];
  // 탑상형은 같은 연면적이면 층을 더 쌓은(평면이 작은) 안, 나머지는 층이 적은 안
  const score = (r) => [Math.round(r.gfa * 2) / 2, -r.pieces, r.type === "tower" ? r.floors_n : r.compactness, r.type === "tower" ? r.compactness : -r.floors_n];
  const better = (a, b) => { const x = score(a), y = score(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
  for (const type of types) {
    const list = tries[type] || [];
    const rs = [];
    for (const spec of list) {
      let r; try { r = buildForm({ mass, bcrArea, maxGfa, siteArea, spec, fast: true }); } catch { continue; }
      if (!r.floors_n) continue;
      if (type === "tower" && r.floors_n < Math.min(nEnv, 2)) continue;
      rs.push(r);
    }
    rs.sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
    if (!rs.length) { skipped.push({ type, reason: !list.length ? (type === "court" ? "대지가 작아 중정(최소 6m)을 둘 수 없음" : type === "podium" ? "외피가 3층 미만" : "치수 조건에 맞는 안이 없음") : "외피 안에 들어가는 안이 없음" }); continue; }
    // 빠른 계산(폭·코어 검사 생략)으로 줄 세운 뒤, 위에서부터 전부 검사해 위반 없는 첫 안을 고른다
    let full = null, first = null;
    for (const r of rs.slice(0, 20)) {
      let x; try { x = buildForm({ mass, bcrArea, maxGfa, siteArea, spec: tighten(r) }); } catch { continue; }
      if (!x.floors_n) continue;
      first ||= x;
      if (x.ok) { full = x; break; }
    }
    full ||= first;
    if (!full) { skipped.push({ type, reason: `최소 폭 ${minW}m를 지키면 평면이 남지 않음` }); continue; }
    full.tried = list.length;
    forms.push(full);
  }
  // 같은 결과(층별 면적이 모두 같음)는 하나만 남긴다
  const uniq = [];
  for (const f of forms) {
    const key = f.floors.map((x) => Math.round(x.area)).join(",") + "|" + f.pieces;
    const dup = uniq.find((u) => u.key === key && u.f.type !== "stepped" && f.type !== "stepped" && Math.abs(u.f.compactness - f.compactness) < 0.02);
    if (dup) { skipped.push({ type: f.type, reason: `${dup.f.label}과 결과가 같음` }); continue; }
    uniq.push({ key, f });
  }
  return { forms: uniq.map((x) => x.f), skipped, angles };
}
