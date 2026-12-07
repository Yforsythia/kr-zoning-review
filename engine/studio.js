// P8 매스 편집: 사용자가 만든 덩어리(블록) 여러 개 → 층별 바닥 → 즉시 법규 판정.
// 덩어리 = { id, name, type: "bar"|"ell"|"ushape"|"court", cx, cy, W, D, t, angle, from, to, pilotis(1층 필로티), uses:[{from, to, use}] }
// 층고는 건물 전체 표 heights[k-1](없으면 1층 h1, 그 위 ht). 좌표는 엔진 지역 좌표(m, x=동 y=북).
// 즉시 판정은 끄는 동안 부르므로 도형 연산을 줄인다: 덩어리 합집합, 층마다 공지·외피 차집합, 수평투영 합집합.
import * as G from "./geometry.js";
import * as F from "./forms.js";

const r2 = (x) => Math.round(x * 100) / 100;
const A = (mp) => (mp?.length ? G.mpArea(mp) : 0);
export const STUDIO_SHAPES = { bar: "사각형", ell: "ㄱ자", ushape: "ㄷ자", court: "중정" };

export function blockPlate(b) {
  return F.template({ type: b.type || "bar", cx: b.cx, cy: b.cy, W: b.W, D: b.D, t: b.t ?? Math.min(b.W, b.D) / 3, angle: b.angle || 0 }, 1) || [];
}
const useOf = (b, k) => (b.uses || []).find((u) => k >= u.from && k <= u.to)?.use ?? b.use ?? null;

// 층별 바닥. 겹치는 덩어리는 앞 덩어리가 먼저 차지한다(뒤 덩어리 면적 = 자기 평면 − 앞 덩어리들).
export function studioFloors(blocks, { heights = [], h1 = 3.3, ht = 3.0 } = {}) {
  const N = Math.max(0, ...blocks.map((b) => b.to || 0));
  const plates = blocks.map(blockPlate);
  const floors = [];
  let z = 0;
  for (let k = 1; k <= N; k++) {
    const h = Number(heights[k - 1]) || (k === 1 ? h1 : ht);
    const has = blocks.map((b, i) => ({ b, i })).filter(({ b }) => k >= (b.from || 1) && k <= b.to);
    const parts = [];
    let acc = [];
    for (const { b, i } of has) {
      const own = acc.length ? G.difference(plates[i], acc) : plates[i];
      const a = A(own);
      if (a > 1e-6) parts.push({ block: b.id ?? i, use: useOf(b, k), area: r2(a), pilotis: !!b.pilotis && k === 1, plate: own });
      acc = acc.length ? G.union(acc, plates[i]) : plates[i];
    }
    const area = A(acc);
    const farArea = parts.filter((p) => !p.pilotis).reduce((s, p) => s + p.area, 0);
    floors.push({ k, bottom: r2(z), top: r2(z + h), height: h, plate: acc, area: r2(area), floor_area: r2(farArea), far_area: r2(farArea), parts, pilotis: parts.length > 0 && parts.every((p) => p.pilotis) });
    z += h;
  }
  return floors;
}

// 즉시 판정. env: 엔진 최대 매스 외피(out.mass.floors, 같은 층고), buildable: 대지안의 공지 반영 영역,
// limits: { bcr, far, site_area, bcr_area, max_gfa, floors_cap, height_cap, stop }, window: out.fire.window(있으면), checkWindows: fire.js
export function studioCheck(floors, { env = [], buildable = [], limits = {}, window = null, checkWindows = null, pts = null, edges = null } = {}) {
  const rows = [], bad = [];
  const row = (id, label, status, value, limit, source, where = null) => rows.push({ id, label, status, value, limit, source, where });
  const used = floors.filter((f) => f.area > 1e-6);
  // 건폐율: 수평투영(모든 층 바닥의 합집합)
  const proj = used.length ? G.union(...used.map((f) => f.plate)) : [];
  const ba = A(proj);
  const bcrUsed = limits.site_area ? ba / limits.site_area * 100 : null;
  row("bcr", "건폐율", limits.bcr_area != null && ba > limits.bcr_area + 0.01 ? "fail" : "ok", `${r2(ba)}㎡ (${bcrUsed != null ? r2(bcrUsed) : "?"}%)`,
    limits.bcr_area != null ? `${r2(limits.bcr_area)}㎡ (${limits.bcr}%)` : "–", "건축법 제55조, 국토계획법 제77조·조례");
  const gfa = used.reduce((s, f) => s + f.far_area, 0);
  row("far", "용적률", limits.max_gfa != null && gfa > limits.max_gfa + 0.01 ? "fail" : "ok", `${r2(gfa)}㎡ (${limits.site_area ? r2(gfa / limits.site_area * 100) : "?"}%)`,
    limits.max_gfa != null ? `${r2(limits.max_gfa)}㎡ (${limits.far}%)` : "–", "건축법 제56조, 국토계획법 제78조·조례");
  // 대지안의 공지: 층 바닥 − 건축 가능 영역
  const os = [];
  for (const f of used) {
    const out = buildable.length ? G.difference(f.plate, buildable) : [];
    const a = A(out);
    if (a > 0.01) { os.push({ k: f.k, area: r2(a), plate: out }); bad.push({ k: f.k, kind: "open_space", plate: out }); }
  }
  row("open_space", "대지안의 공지·건축선", os.length ? "fail" : "ok", os.length ? os.map((x) => `${x.k}층 ${x.area}㎡`).join(", ") : "모든 층 안", "건축 가능 영역 안", "건축법 제58조, 시행령 제80조의2·별표2, 조례", os);
  // 외피(정북일조·채광 사선·높이·층수 한도): 층 바닥 − (외피 ∪ 공지 밖이라 이미 센 부분)
  const env_ = [], over = [];
  for (const f of used) {
    const e = env[f.k - 1];
    if (!e || !e.plate?.length) { over.push({ k: f.k, area: f.area, plate: f.plate }); bad.push({ k: f.k, kind: "envelope_floor", plate: f.plate }); continue; }
    let out = G.difference(f.plate, e.plate);
    if (buildable.length && out.length) out = G.intersect(out, buildable); // 공지 밖은 위에서 셌다
    const a = A(out);
    if (a > 0.01) { env_.push({ k: f.k, area: r2(a), plate: out }); bad.push({ k: f.k, kind: "envelope", plate: out }); }
  }
  row("envelope", "정북일조·채광 사선", env_.length ? "fail" : "ok", env_.length ? env_.map((x) => `${x.k}층 ${x.area}㎡`).join(", ") : "모든 층 외피 안",
    "층마다 사선 외피 안", "건축법 제61조, 시행령 제86조, 조례", env_);
  const envN = env.filter((e) => e?.plate?.length).length;
  const N = used.length ? Math.max(...used.map((f) => f.k)) : 0;
  const top = used.length ? Math.max(...used.map((f) => f.top)) : 0;
  row("floors", "층수·높이 한도", over.length ? "fail" : "ok", `${N}층 · ${r2(top)}m`, `외피 ${envN}층${limits.stop ? ` (${limits.stop})` : ""}${limits.height_cap != null ? ` · 높이 ${limits.height_cap}m` : ""}${limits.floors_cap != null ? ` · ${limits.floors_cap}층` : ""}`,
    "건축법 제60조, 국토계획법 시행령 별표, 조례(층수), 다른 법령", over);
  if (window?.applies && checkWindows && pts) {
    const ck = checkWindows(used, pts, edges, window);
    const ks = [...new Set((ck?.close || []).flatMap((r) => r.close))].sort((a, b) => a - b);
    row("fire_window", "인접대지경계선 1.5m 창호", ks.length ? "check" : "ok", ks.length ? `${ks.join(", ")}층이 경계에서 ${r2(Math.min(...ck.close.map((r) => r.d)))}m (1.5m 이내)` : "1.5m 넘음",
      "1.5m 이내 창호는 방화유리(또는 스프링클러 헤드 60cm 이내)", "건축법 제52조④, 시행령 제61조②, 피난방화규칙 제24조⑫");
  }
  return { rows, bad, building_area: r2(ba), gfa: r2(gfa), floors_n: N, height: r2(top), proj, ok: rows.every((r) => r.status !== "fail") };
}

// 용도별 면적 합계(엔진 alt.uses 형식)
export function studioUses(floors) {
  const m = new Map();
  for (const f of floors) for (const p of f.parts) if (p.use && !p.pilotis) m.set(p.use, (m.get(p.use) || 0) + p.area);
  return [...m].map(([use, area]) => ({ use, area: r2(area) }));
}
// 층별 용도(피난·소방 program_alloc 형식)
export function studioAlloc(floors) {
  return floors.filter((f) => f.area > 1e-6).map((f) => ({ k: f.k, area: f.floor_area, top: f.top, bottom: f.bottom,
    uses: Object.values(f.parts.filter((p) => p.use && !p.pilotis).reduce((o, p) => { (o[p.use] ||= { use: p.use, area: 0 }).area += p.area; return o; }, {})).map((x) => ({ ...x, area: r2(x.area) })) }));
}

// 검토 엔진이 쓰는 형태 모양으로(피난·세대·주차·3D가 그대로 받는다). core: { cx, cy, w, d, angle }(계단실), elev(승강기)
export function toForm(blocks, floors, chk, { core = null, elev = null, core2 = null, angle = 0 } = {}) {
  const box = (c) => {
    if (!c || !(c.w > 0 && c.d > 0)) return null;
    const t = (c.angle ?? angle) * Math.PI / 180, u = [Math.cos(t), Math.sin(t)], v = [-Math.sin(t), Math.cos(t)];
    const r = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [c.cx + u[0] * a * c.w / 2 + v[0] * b * c.d / 2, c.cy + u[1] * a * c.w / 2 + v[1] * b * c.d / 2]);
    const plate = [[[...r, r[0]]]];
    const pf = floors.filter((f) => f.area > 1e-6);
    const outside = pf.some((f) => A(G.difference(plate, f.plate)) > 0.01);
    return { cx: r2(c.cx), cy: r2(c.cy), w: c.w, d: c.d, area: r2(c.w * c.d), plate, outside, exclude: c.exclude || 0, cars: c.cars ?? null, touching: c.touching ?? null };
  };
  const fl = floors.filter((f) => f.area > 1e-6).map((f) => ({ ...f, env_area: 0, over: [], over_area: 0, target: null, short: 0 }));
  return {
    type: "studio", label: "매스 편집", spec: { type: "studio", angle }, floors: fl, floors_n: fl.length, gfa: chk.gfa, height: chk.height,
    building_area: chk.building_area, bcr_used: null, far_used: null, core: box(core), core2: box(core2), elev: box(elev),
    violations: chk.rows.filter((r) => r.status === "fail").map((r) => `${r.label}: ${r.value} (한도 ${r.limit})`), ok: chk.ok, blocks,
  };
}
