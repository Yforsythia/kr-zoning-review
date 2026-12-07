// 규모검토 엔진: 대지 입력 + 룰셋 → 대지면적·건축선·대지안의 공지·건폐율·용적률 → 최대 건축면적·연면적(P2)
// → 정북일조·채광 사선·높이 한도를 층마다 적용한 최대 매스(P3, height.js).
// 계산 단계마다 trace에 값과 근거 규칙을 남긴다.

import { Resolver, pickVersion, evalCond } from "./resolver.js";
import * as G from "./geometry.js";
import { buildMass } from "./height.js";
import { computeExtras } from "./extras.js";
import { computeRelax } from "./relax.js";
import { estimateBasement } from "./basement.js";
import { computePermits } from "./permits.js";
import { computeEgress, allocateUses } from "./egress.js";
import { computeFire, windowTargets, checkWindows } from "./fire.js";
import { computeAccess } from "./access.js";

const r2 = (x) => Math.round(x * 100) / 100;

function sourcesOf(item) {
  if (!item?.version) return [];
  const own = (item.version.sources || []).map((s) => `${s.law} ${s.article}`);
  const viaSlot = (item.slots || []).flatMap((t) => (t.sources || []).map((s) => `${s.law} ${s.article}`));
  return [...own, ...viaSlot];
}

// 세대 구성 요약: 세대(호실) 구성이 있는 용도만. 하나도 없으면 null(모름)
const unitRows = (uses) => uses.flatMap((u) => (u.units || []).filter((x) => Number(x.excl) > 0 && Number(x.n) > 0).map((x) => ({ excl: Number(x.excl), n: Number(x.n) })));
function unitMax(uses) { const r = unitRows(uses); return r.length ? Math.max(...r.map((x) => x.excl)) : null; }
function unitOver(uses, a) { const r = unitRows(uses); return r.length ? r.filter((x) => x.excl > a + 1e-9).reduce((s, x) => s + x.n, 0) : null; }

// 용도가 여러 개면 용도마다 따로 풀고, 출력별로 가장 엄격한 값을 고른다
// (한도(max)는 가장 작은 값, 거리(min)는 가장 큰 값). 어느 용도가 정했는지 by_use에 남긴다.
function finalsByUse(res, ctx, uses, ov) {
  if (uses.length <= 1) {
    const u = uses[0] || {};
    return res.finals({ ...ctx, "alt.use": u.use ?? null, "alt.use_area": u.area ?? null }, ov);
  }
  const per = uses.map((u) => ({ u, fin: res.finals({ ...ctx, "alt.use": u.use, "alt.use_area": u.area ?? null }, ov) }));
  const merged = {};
  for (const out of new Set(per.flatMap((p) => Object.keys(p.fin)))) {
    let pick = null;
    const byUse = [];
    for (const { u, fin } of per) {
      const f = fin[out];
      if (!f) continue;
      byUse.push({ use: u.use, area: u.area ?? null, value: f.value, rule: f.by?.rid ?? null });
      if (f.value == null) continue;
      const dir = f.items[0].rule.calc.direction;
      if (!pick || (dir === "max" ? f.value < pick.f.value : f.value > pick.f.value)) pick = { u, f };
    }
    const base = pick?.f || per.map((p) => p.fin[out]).find(Boolean);
    const manual = per.flatMap((p) => p.fin[out]?.manual || []).filter((m, i, a) => a.findIndex((x) => x.rid === m.rid) === i);
    merged[out] = { ...base, manual, by_use: byUse, governing_use: pick?.u.use ?? null };
  }
  return merged;
}

function stepFrom(label, fin, unit) {
  const by = fin?.by;
  return {
    by_use: fin?.by_use,
    governing_use: fin?.governing_use,
    label,
    value: fin?.value ?? null,
    unit,
    rule: by?.rid ?? null,
    verification: by?.version?.verification?.status ?? null,
    sources: sourcesOf(by),
    manual: (fin?.manual || []).map((m) => ({ rule: m.rid, prompt: m.prompt })),
    others: (fin?.items || []).filter((i) => i !== by).map((i) => ({ rule: i.rid, status: i.status, value: i.value ?? null })),
  };
}

// input = {
//   on: "YYYY-MM-DD" 검토 기준일(허가·심의 신청 또는 신고 예정일),
//   site: { points:[{X,Y,no}], edges:[{type:"road"|"adjacent", road:{width, dead_end, dead_end_length, ...}}],
//           (변 P3: sun:"auto"|"boundary"|"opposite"|"manual"|"none", ref_offset(수동 기준선 거리), neighbor_zone(정북 인접·도로 건너편 용도지역),
//            window(채광창), between:[시설 코드], between_width(사이 시설 폭))
//           zone, urban_area:"yes"|"no", north_neighbor_zone, flags:[], plan_areas, plan_block, street_block,
//           deduct_area (도시계획시설 등 수동 제외면적), ledger_area (토지대장 면적: 있으면 대지면적의 바탕, 도형은 모양에만) },
//   alt: { use, use_area, multi_use, options:[] },
//   mass: { gl, h1, ht, parapet, max_floors, min_plate, pilotis, height_caps:[{label, value, memo}] }  (P3)
//   extras: { parking_region, golf_holes, golf_bays, capacity, other_floor_area, ls_ground, ls_roof, ls_half }  (P4 조경·주차)
//   alt.uses[i].units: [{excl, n}] 세대(호실) 구성, alt.uses[i].auto: 면적을 비워 자동 배분한 용도
//   ctx_extra: { "site.in_district_unit_plan": true, "site.other_height_limit": true, "alt.complex_housing": true, ... },
//   overrides: { rid: [value, memo] },
//   edge_overrides: { [edgeIndex]: { building_line_setback, open_space } }  // 변별 수동 값
//   relax: { open_space:{area}, green:{cert,zeb,pilot,recycled,energy}, rental:{period}, small_housing:{on, rental_ratio} }  (P4.7, relax.js)
//   basement: { on, spaces, ground_spaces, floors, loss_factor, site_use_ratio, floor_height, foundation }  (P4.7, basement.js)
//   permits: { site:{edu_zone, heritage, heritage_base, heritage_dist, near_airport, in_landscape_district, in_key_landscape_area},
//              alt:{for_sale, public_builder, dev_project, units, officetel_rooms} }  (P4.7, permits.js)
// }
// 지하주차 배치 결과를 지하주차 어림과 같은 모양으로(인허가·피난·요약이 같은 필드를 읽는다)
function fromLayout(L, total, trace) {
  const r = {
    layout: true, spaces_total: total, spaces_under: L.under, placed: L.placed, floors: L.floors_n, area: L.area, plate_area: L.plate_area,
    capacity: L.per_floor * L.floors_n, depth: L.depth, ok: !L.short, access: L.access,
    ramp: L.ramp ? { lanes: L.ramp.lanes, width: L.ramp.width, length: L.ramp.length, area_per_floor: r2(L.ramp.width * L.ramp.length) } : { lanes: 0, width: 0, length: 0, area_per_floor: 0 },
    params: { floor_height: L.height, foundation: L.foundation, loss_factor: null }, stall: [2.5, 5.0], aisle: 6.0, per_space_gross: L.placed ? r2(L.area / L.placed) : null,
  };
  trace.push({ label: "지하주차 배치: 층수", value: r.floors, unit: "층", key: "bsmt_floors", sources: ["주차장법 시행규칙 제6조제1항, 제11조제1항"],
    note: `지하 ${L.under}대 중 ${L.placed}대 배치 (층당 ${L.per_floor}대, ${L.access === "lift" ? "자동차용 승강기" : `경사로 ${L.ramp?.length}m`})` });
  trace.push({ label: "지하주차 배치: 굴착깊이", value: r.depth, unit: "m", key: "bsmt_depth", note: `층수 × 층고 ${L.height}m + 기초 ${L.foundation}m (집수정·EV피트 제외)` });
  return r;
}

export function runReview(packs, input) {
  const trace = [];
  const warnings = [];
  const ov = input.overrides || {};
  // 용도 목록: alt.uses = [{use, area}] (예전 형식 alt.use/alt.use_area도 받는다)
  const uses = input.alt.uses?.length ? input.alt.uses : [{ use: input.alt.use, area: input.alt.use_area ?? null }];
  const n0 = input.site.points.length;
  const pl = (k) => input.site.points[k].no ?? k + 1;
  const tagged = input.site.edges.map((e, k) => ({ ...e, _i: k, label: e.label ?? `${pl(k)}–${pl((k + 1) % n0)}` }));
  const { pts, edges, labels } = G.fromSurvey(input.site.points, tagged);
  const rawArea = G.area(pts);
  trace.push({ label: "대지 수평투영면적(경계점 기준)", value: r2(rawArea), unit: "㎡", sources: ["건축법 시행령 제119조제1항제1호 본문"] });

  const baseCtx = {
    "site.zone": input.site.zone,
    "site.urban_area": input.site.urban_area ?? "yes",
    "site.north_neighbor_zone": input.site.north_neighbor_zone ?? null,
    "site.flags": input.site.flags || [],
    "site.plan_areas": input.site.plan_areas || [],
    "site.plan_block": input.site.plan_block ?? null,
    "site.street_block": input.site.street_block ?? null,
    "site.designated_building_line": !!input.site.designated_building_line,
    "site.in_industrial_complex": !!input.site.in_industrial_complex,
    "alt.uses": uses.map((u) => u.use),
    "alt.multi_use": !!input.alt.multi_use,
    "alt.options": input.alt.options || [],
    // 세대 구성(용도 줄의 units: 전용 × 세대 수)에서: 가장 큰 세대 전용면적, 85㎡ 초과 세대 수(소규모 용적률 완화 운영기준 4-2 등)
    "alt.unit_area_max": unitMax(uses),
    "alt.unit_area_over85_count": unitOver(uses, 85),
    // 화면에서 켜는 대지·대안 표시(지구단위계획구역, 다른 법령 높이 제한, 단지형 다세대 등). 키는 codes.json inputs
    ...(input.ctx_extra || {}),
  };
  const roadWidths = edges.filter((e) => e.type === "road").map((e) => e.road?.width ?? 0);
  baseCtx["site.road_width_max"] = roadWidths.length ? Math.max(...roadWidths) : 0;

  // 1) 도로별 건축선 후퇴
  const res = new Resolver(packs, input.on);
  const setbacks = edges.map((e, i) => {
    if (e.type !== "road") return 0;
    const manual = input.edge_overrides?.[e._i]?.building_line_setback;
    const rd = e.road || {};
    const ctx = { ...baseCtx };
    for (const [k, v] of Object.entries(rd)) ctx[`road.${k}`] = v;
    let req = rd.required_width;
    let reqFin = null;
    if (req == null) {
      reqFin = finalsByUse(res, ctx, uses, ov).road_required_width;
      req = reqFin?.value;
      ctx["road.required_width"] = req;
    }
    const fin = finalsByUse(res, ctx, uses, ov).building_line_setback;
    const s = manual ?? fin?.value ?? 0;
    trace.push({
      ...stepFrom(`변 ${e.label} 도로(폭 ${rd.width ?? "?"}m) 소요너비`, reqFin, "m"),
      value: req ?? null,
    });
    trace.push({ ...stepFrom(`변 ${e.label} 건축선 후퇴`, fin, "m"), value: r2(s), manual_input: manual != null });
    if (rd.width == null) warnings.push(`변 ${e.label}: 도로 폭이 없어 건축선 후퇴를 0으로 봤습니다`);
    return s;
  });

  let geo = G.offsetEdges(pts, edges, setbacks);

  // 2) 가각전제: 도로 두 변이 만나는 꼭짓점
  const corners = [];
  for (let i = 0; i < geo.pts.length; i++) {
    const n = geo.pts.length;
    const ea = geo.edges[(i - 1 + n) % n], eb = geo.edges[i];
    if (ea.type !== "road" || eb.type !== "road" || ea.kind || eb.kind) continue;
    corners.push({ i, interior: G.interiorAngle(geo.pts, i), a: ea, b: eb });
  }
  for (const c of corners.reverse()) {
    // 도로 교차각은 두 도로 중심선이 만나는 각. 모퉁이 대지의 내각과 같다고 본다(직각 모퉁이 = 90°).
    const ctx = { ...baseCtx, "corner.angle": r2(c.interior), "corner.road_a_width": c.a.road?.width, "corner.road_b_width": c.b.road?.width };
    const fin = finalsByUse(res, ctx, uses, ov).corner_cut_length;
    trace.push({ ...stepFrom(`모퉁이 가각전제 (교차각 ${r2(c.interior)}°, 도로 ${c.a.road?.width}m·${c.b.road?.width}m)`, fin, "m") });
    if (fin?.value > 0) geo = G.cutCorner(geo.pts, geo.edges, c.i, fin.value);
  }

  const lineArea = G.area(geo.pts);
  const deduct = input.site.deduct_area || 0;
  // 대장 면적: 연속지적도(도해) 도형 면적은 토지대장 면적과 몇 % 다를 수 있다. 넣으면 대장 면적에서 건축선 후퇴·가각 부분(도형으로 잰 값)과
  // 수동 제외를 뺀 값을 대지면적으로 쓴다(건폐율·용적률 한도). 사선·공지·매스는 도형 그대로.
  const ledger = Number(input.site.ledger_area) > 0 ? Number(input.site.ledger_area) : null;
  const siteArea = (ledger ?? rawArea) - (rawArea - lineArea) - deduct;
  if (ledger != null) {
    const diff = (rawArea - ledger) / ledger * 100;
    trace.push({ label: "대지면적 바탕: 토지대장 면적", value: r2(ledger), unit: "㎡", manual_input: true, sources: ["건축법 시행령 제119조제1항제1호"],
      note: `도형 면적 ${r2(rawArea)}㎡와 ${r2(rawArea - ledger)}㎡(${r2(diff)}%) 차이 — 건폐율·용적률은 대장 면적, 모양(사선·공지·매스)은 도형으로 계산. 측량 전 검토용 가정(측량 성과가 나오면 그 면적으로)` });
    if (Math.abs(diff) > 3) warnings.push(`대지 도형 면적 ${r2(rawArea)}㎡가 대장 면적 ${r2(ledger)}㎡와 ${r2(diff)}% 다릅니다. 필지·경계를 확인하세요`);
  }
  trace.push({ label: "건축선 후퇴·가각전제 부분 제외", value: r2(lineArea - rawArea), unit: "㎡", sources: ["건축법 시행령 제119조제1항제1호가목", "건축법 제46조제1항"] });
  if (deduct) trace.push({ label: "도시·군계획시설 등 제외(수동)", value: -deduct, unit: "㎡", sources: ["건축법 시행령 제119조제1항제1호나목"], manual_input: true });
  trace.push({ label: "대지면적", value: r2(siteArea), unit: "㎡", key: "site_area" });

  // 3) 건폐율·용적률·대지안의 공지
  const ctx = { ...baseCtx, "site.area": siteArea };
  const fin = finalsByUse(res, ctx, uses, ov);
  let bcr = fin.bcr_max, far = fin.far_max;
  // 둘 이상 용도지역에 걸친 대지(국토계획법 제84조, 시행령 제94조): 건폐율·용적률은 부분 면적으로 가중평균,
  // 그 밖의 건축 제한은 가장 넓은 부분의 용도지역(input.site.zone을 그것으로 넘긴다)
  const zp = (input.site.zone_parts || []).filter((p) => p.zone && Number(p.area) > 0);
  let zoneSplit = null;
  if (zp.length >= 2 && new Set(zp.map((p) => p.zone)).size >= 2) {
    const tot = zp.reduce((t, p) => t + Number(p.area), 0);
    const parts = zp.map((p) => {
      const f = finalsByUse(res, { ...ctx, "site.zone": p.zone }, uses, ov);
      return { zone: p.zone, area: Number(p.area), bcr: f.bcr_max?.value ?? null, far: f.far_max?.value ?? null };
    });
    const minA = Math.min(...parts.map((p) => p.area)), small = minA <= 330;
    const green = parts.some((p) => /^green/.test(p.zone)), greenSmall = green && parts.find((p) => p.area === minA)?.zone?.startsWith("green");
    const wavg = (k) => (parts.every((p) => p[k] != null) ? parts.reduce((t, p) => t + p.area * p[k], 0) / tot : null);
    const wb = wavg("bcr"), wf = wavg("far");
    zoneSplit = { parts, total: r2(tot), small, bcr: wb != null ? r2(wb) : null, far: wf != null ? r2(wf) : null, main: parts.reduce((a, b) => (b.area > a.area ? b : a)).zone };
    for (const p of parts) trace.push({ label: `용도지역 부분: ${p.zone} ${r2(p.area)}㎡`, value: null, note: `건폐율 ${p.bcr ?? "?"}% · 용적률 ${p.far ?? "?"}%`, manual_input: true, sources: ["국토의 계획 및 이용에 관한 법률 제84조제1항"] });
    if (wb != null) bcr = { ...bcr, value: r2(wb) };
    if (wf != null) far = { ...far, value: r2(wf) };
    trace.push({ label: "건폐율·용적률 가중평균 (Σ 부분면적 × 비율 / 전체)", value: null, note: `건폐율 ${zoneSplit.bcr}% · 용적률 ${zoneSplit.far}% · 그 밖의 제한은 가장 넓은 부분(${zoneSplit.main}) 기준`, sources: ["국토의 계획 및 이용에 관한 법률 제84조제1항제1호·제2호"] });
    if (!small) warnings.push(`가장 작은 용도지역 부분이 ${r2(minA)}㎡로 330㎡를 넘어 가중평균 대상이 아닙니다(국토계획법 제84조①, 시행령 제94조). 각 부분에 그 용도지역 규정을 따로 적용해야 하므로 확인 필요(이 계산은 합계를 가중평균으로 봄)`);
    if (green && !greenSmall) warnings.push("녹지지역에 걸친 대지: 녹지지역이 가장 작은 부분이면서 330㎡ 이하가 아니면 각 용도지역 규정을 따로 적용합니다(국토계획법 제84조③) — 확인 필요");
    if (zp.some((p) => /^com_/.test(p.zone))) warnings.push("도로변 띠 모양 상업지역에 걸친 경우 기준 규모는 660㎡입니다(시행령 제94조 단서) — 해당 여부 확인 필요");
  }
  // 지구단위계획(input.district): AI·사용자가 결정조서·고시에서 옮겨 넣는 값. 각 값은 숫자 또는 {value, memo}(근거: 고시번호·조항).
  // 룰셋에 넣지 않고 이 대안의 입력으로만 쓴다. 넣은 값은 근거 표에 "수동 값"과 메모로 남는다.
  const D = input.district || null;
  const dv = (x) => (x == null || x === "" ? null : typeof x === "object" ? (x.value == null || x.value === "" ? null : { value: Number(x.value), memo: x.memo || "" }) : { value: Number(x), memo: "" });
  const dSrc = (m) => [`지구단위계획${D?.name ? " " + D.name : ""}${m ? " · " + m : D?.memo ? " · " + D.memo : ""}`];
  const district = D ? { name: D.name || "", applied: [], checks: [] } : null;
  const dBcr = D && dv(D.bcr);
  if (dBcr) {
    bcr = { ...(bcr || {}), value: dBcr.value };
    trace.push({ label: "건폐율 (지구단위계획)", value: dBcr.value, unit: "%", manual_input: true, sources: dSrc(dBcr.memo) });
    district.applied.push({ item: "건폐율", value: dBcr.value, unit: "%", memo: dBcr.memo });
  }
  trace.push({ ...stepFrom("건폐율 상한", bcr, "%"), key: "bcr" });
  trace.push({ ...stepFrom("용적률 상한", far, "%"), key: "far" });

  // 3-1) 완화(P4.7): 공개공지·녹색·임대·가로주택. 용적률을 바꾸고 높이 배수를 매스 단계로 넘긴다.
  const decreeMax = res.slots["ord.far.by_zone"]?.bounds?.max?.[input.site.zone] ?? null;
  const relax = computeRelax({ relax: input.relax, siteArea, zone: input.site.zone, baseFar: far?.value ?? null, decreeMax,
    constantFull: (id) => res.constantVersion(id), trace, warnings });
  let farUsed = relax.items.length ? relax.far : far?.value ?? null;
  // 지구단위계획 용적률: 기준·허용·상한 중 apply(기본 허용, 없으면 기준). temporary면 +50%p(한시 완화), 시행령 용도지역 상한 이내
  if (D?.far) {
    const F = D.far, base = dv(F.base), allowed = dv(F.allowed), cap = dv(F.cap), apply = F.apply || (allowed ? "allowed" : "base");
    const pick = apply === "cap" ? cap : apply === "base" ? base : allowed || base;
    if (!pick) warnings.push("지구단위계획 용적률: 기준·허용·상한 값이 없어 적용하지 않았습니다");
    else {
      let v = pick.value, note = `${{ allowed: "허용", base: "기준", cap: "상한" }[apply] || apply}용적률 ${pick.value}%`;
      if (F.temporary) {
        const lim = decreeMax ?? Infinity; v = Math.min(pick.value + 50, lim);
        note += ` + 50%p 한시 완화${pick.value + 50 > lim ? ` → 시행령 상한 ${lim}%` : ""}`;
        const mx = unitMax(uses), over = unitOver(uses, 85);
        if (over > 0) { warnings.push(`한시 용적률 완화: 전용 85㎡ 초과 세대 ${over}세대(최대 ${mx}㎡) — 완화 조건 확인 필요`); district.checks.push({ item: "한시 완화 85㎡", status: "fail" }); }
        if (input.on && input.on >= "2028-05-19") { warnings.push(`한시 용적률 완화: 검토 기준일 ${input.on}이 완화 기한(2028.5.18 신청분까지) 뒤 — 적용 불가 확인`); district.checks.push({ item: "한시 완화 기한", status: "fail" }); }
        if (D.landDevCompletedOn) {
          const y5 = new Date(D.landDevCompletedOn); y5.setFullYear(y5.getFullYear() + 5);
          if (input.on && new Date(input.on) < y5) { warnings.push(`택지개발지구 준공(${D.landDevCompletedOn}) 5년 경과 전 — 한시 완화 대상 여부 확인`); district.checks.push({ item: "택지개발 준공 5년", status: "fail" }); }
        }
        if ((input.alt.options || []).includes("seoul.far.small_bldg_temp")) warnings.push("지구단위계획 용적률(한시 완화 포함)을 적용해 '소규모 건축물 한시 용적률 완화' 선택은 따로 더하지 않았습니다");
      }
      farUsed = v;
      trace.push({ label: "용적률 (지구단위계획)", value: r2(v), unit: "%", key: "far_district", manual_input: true, note, sources: dSrc(F.memo || pick.memo) });
      district.applied.push({ item: "용적률", value: r2(v), unit: "%", memo: F.memo || pick.memo || "", note, base: base?.value ?? null, allowed: allowed?.value ?? null, cap: cap?.value ?? null });
    }
  }
  const slBL = fin.setback_building_line, slBD = fin.setback_boundary;
  trace.push({ ...stepFrom("대지안의 공지: 건축선에서", slBL, "m") });
  trace.push({ ...stepFrom("대지안의 공지: 인접 대지경계선에서", slBD, "m") });

  // 별표2 비고2: 20m 이상 도로를 포함해 2개 이상 도로에 접하면 20m 도로면은 건축선 공지 제외(단독·공동주택 등 제외)
  const excludedUses = ["detached_house", "multi_household", "apartment_all", "apartment", "row_house", "multi_family", "dormitory", "urban_lifestyle_apt"];
  const roadCount = edges.filter((e) => e.type === "road").length;
  const wideRoadRule = roadCount >= 2 && roadWidths.some((w) => w >= 20) && !uses.some((u) => excludedUses.includes(u.use));
  if (wideRoadRule) warnings.push("별표2 비고2: 20m 이상 도로면은 건축선 공지를 적용하지 않았습니다(제17~19호 용도 여부는 직접 확인)");

  const dBL = (slBL?.value ?? 0) * relax.open_space_factor, dBD = (slBD?.value ?? 0) * relax.open_space_factor;
  if (relax.open_space_factor !== 1) trace.push({ label: "대지안의 공지 완화 (가로주택정비 특례)", value: relax.open_space_factor, unit: "배", verification: "unverified", sources: ["빈집 및 소규모주택 정비에 관한 특례법 시행령 제40조제1항제3호"] });
  const openDist = geo.edges.map((e, k) => {
    const src = e.kind === "corner_cut" ? e.from_edges[0] : e;
    const man = input.edge_overrides?.[src._i]?.open_space;
    const base = man != null ? man : e.type === "road" ? (wideRoadRule && (e.road?.width ?? 0) >= 20 ? 0 : dBL) : dBD;
    // 건축한계선·벽면한계선(지구단위계획): 공지와 겹치면 큰 값
    const ln = input.edge_overrides?.[src._i]?.district_line;
    return ln != null && ln > base ? ln : base;
  });
  for (const [i, o] of Object.entries(input.edge_overrides || {})) if (o.district_line != null) {
    const lab = `${i * 1 + 1}–${(i * 1 + 1) % pts.length + 1}`;
    trace.push({ label: `변 ${lab} ${o.district_line_kind || "건축한계선"} (지구단위계획)`, value: o.district_line, unit: "m", manual_input: true, note: "대지안의 공지와 겹치면 큰 값", sources: dSrc(o.district_line_memo) });
    district?.applied.push({ item: `변 ${lab} ${o.district_line_kind || "건축한계선"}`, value: o.district_line, unit: "m", memo: o.district_line_memo || "" });
  }
  const bld = G.buildable(geo.pts, openDist);
  trace.push({ label: "대지안의 공지 반영 건축 가능 영역", value: r2(bld.area), unit: "㎡", sources: ["건축법 제58조", "건축법 시행령 제80조의2"] });

  // 4) 최대 규모
  const bcrArea = bcr?.value != null ? siteArea * bcr.value / 100 : null;
  const maxFootprint = bcrArea != null ? Math.min(bcrArea, bld.area) : null;
  const maxGfa = farUsed != null ? siteArea * farUsed / 100 : null;
  trace.push({ label: "건폐율 한도 건축면적", value: bcrArea != null ? r2(bcrArea) : null, unit: "㎡" });
  trace.push({ label: "최대 건축면적 (건폐율 한도와 건축 가능 영역 중 작은 값)", value: maxFootprint != null ? r2(maxFootprint) : null, unit: "㎡", key: "max_footprint",
    governed_by: maxFootprint == null ? null : bcrArea <= bld.area ? "건폐율" : "대지안의 공지" });
  trace.push({ label: "최대 용적률 산정용 연면적", value: maxGfa != null ? r2(maxGfa) : null, unit: "㎡", key: "max_gfa", note: relax.items.length ? `완화 적용 용적률 ${farUsed}%` : "" });
  const floors = maxFootprint && maxGfa ? maxGfa / maxFootprint : null;
  trace.push({ label: "참고: 최대 건축면적으로 쌓을 때 층수", value: floors != null ? r2(floors) : null, unit: "층", note: "사선·높이 미반영" });

  // 5) 높이·매스(P3). 국가유산 주변 높이(서울 조례 별표2, 앙각 27° = 거리:높이 2:1)는 높이 한도로 더한다.
  const massIn = { ...(input.mass || {}), height_caps: [...(input.mass?.height_caps || [])] };
  const dFl = D && dv(D.floorsMax), dH = D && dv(D.heightMax);
  if (dFl) { massIn.floors_cap = massIn.floors_cap != null ? Math.min(massIn.floors_cap, dFl.value) : dFl.value; massIn.floors_cap_memo = dSrc(dFl.memo)[0]; district.applied.push({ item: "층수", value: dFl.value, unit: "층", memo: dFl.memo }); }
  if (dH) { massIn.height_caps.push({ label: "지구단위계획 높이", value: dH.value, memo: dSrc(dH.memo)[0] }); district.applied.push({ item: "높이", value: dH.value, unit: "m", memo: dH.memo }); }
  const pS = input.permits?.site || {};
  const herC = res.constantVersion("seoul.heritage.height");
  if (pS.heritage && pS.heritage_base != null && pS.heritage_dist != null && herC) {
    const hv = r2(Number(pS.heritage_base) + Number(pS.heritage_dist) * herC.value.slope);
    massIn.height_caps.push({ label: "국가유산 주변 높이 기준", value: hv, memo: `기준높이 ${pS.heritage_base}m + 보호구역 경계에서 ${pS.heritage_dist}m × ${herC.value.slope} (서울 국가유산 조례 별표2)` });
  }
  const mass = buildMass({
    relaxF: { street: relax.street_factor, sun: relax.sun_factor, daylight: relax.daylight_factor },
    pts, edges, buildable: bld.multipolygon, bcrArea: maxFootprint, maxGfa, ctx, uses, mass: massIn,
    solve: (c) => finalsByUse(res, c, uses, ov), constant: (id) => res.constant(id), siteNorthZone: input.site.north_neighbor_zone ?? null, warnings, trace,
  });

  // 6) 조경·주차(P4, extras.js)
  const extras = computeExtras({
    siteArea, uses, massGfa: input.extras_gfa ?? mass.gfa ?? maxGfa, ctx, solve: (c) => finalsByUse(res, c, [{ use: c["alt.use"] ?? uses[0]?.use, area: c["alt.use_area"] ?? null }], ov),
    multiSolve: (c) => finalsByUse(res, c, uses, ov), constant: (id) => res.constant(id), stepFrom, input, trace, warnings,
  });

  // 지구단위계획 주차: 세대당 N대(조례·주택건설기준 산정보다 우선, 소형 완화 등 무시). 세대수 상한·불허용도 검사
  if (D) {
    const nUnits = uses.reduce((t, u) => t + (u.units || []).reduce((q, x) => q + (Number(x.n) || 0), 0), 0);
    const pp = dv(D.parkingPerUnit);
    if (pp && nUnits > 0) {
      const tot = Math.ceil(nUnits * pp.value - 1e-9);
      extras.parking.total_before_district = extras.parking.total; extras.parking.total = tot;
      trace.push({ label: "법정 부설주차대수 (지구단위계획 세대당 기준)", value: tot, unit: "대", key: "parking_total_district", manual_input: true, note: `${nUnits}세대 × ${pp.value}대 (조례 산정 ${extras.parking.total_before_district}대 대신)`, sources: dSrc(pp.memo) });
      district.applied.push({ item: "주차", value: tot, unit: "대", memo: pp.memo, note: `세대당 ${pp.value}대` });
    } else if (pp) warnings.push("지구단위계획 세대당 주차: 세대 구성(전용·세대수)이 없어 적용하지 않았습니다");
    const mu = dv(D.maxUnits), per = dv(D.maxUnitsPerParcel), parcels = Number(D.parcels) || 1;
    const cap = mu ? mu.value : per ? per.value * parcels : null;
    if (cap != null) {
      const okU = nUnits <= cap;
      district.checks.push({ item: "세대수 상한", status: okU ? "ok" : "fail", value: nUnits, limit: cap, memo: (mu || per).memo });
      trace.push({ label: "세대수 상한 (지구단위계획)", value: cap, unit: "세대", manual_input: true, note: `계획 ${nUnits}세대 ${okU ? "≤" : "> 초과"}${per && !mu ? ` (필지 ${parcels} × ${per.value})` : ""}`, sources: dSrc((mu || per).memo) });
      if (!okU) warnings.push(`지구단위계획 세대수 상한 ${cap}세대 초과: 계획 ${nUnits}세대`);
    }
    const bad = (D.prohibitedUses || []).map(String);
    for (const u of uses) if (bad.includes(u.use)) { warnings.push(`지구단위계획 불허용도: ${u.use}`); district.checks.push({ item: "불허용도", status: "fail", value: u.use }); }
    if (D.frontYardNoParking) district.checks.push({ item: "전면공지 안 주차·담장·계단 불가", status: "check", memo: typeof D.frontYardNoParking === "object" ? D.frontYardNoParking.memo || "" : "" });
  }

  if (relax.landscape_factor !== 1 && extras.landscape.required != null) {
    extras.landscape.required_before_relax = extras.landscape.required;
    extras.landscape.required = r2(extras.landscape.required * relax.landscape_factor);
    trace.push({ label: "필요 조경면적 (가로주택정비 특례 완화)", value: extras.landscape.required, unit: "㎡", key: "landscape_required_relaxed", verification: "unverified",
      sources: ["빈집 및 소규모주택 정비에 관한 특례법 시행령 제40조제1항제1호"], note: `× ${relax.landscape_factor} (지방건축위원회 심의)` });
  }

  // 7) 지하주차·인허가(P4.7)
  const bOpts = input.basement || {};
  // 지하주차 배치(P7, basement_layout.js)를 화면에서 계산해 넘기면 그 층수·면적·굴착깊이를 쓴다. 없으면 면적 어림(P4.7)
  const basement = !bOpts.on ? null : bOpts.layout ? fromLayout(bOpts.layout, extras.parking.total, trace)
    : estimateBasement({ spaces: extras.parking.total, siteArea, opts: bOpts,
      layout: res.constant("law.parking.layout"), defaults: res.constant("law.parking.basement_estimate"), trace });
  const aboveGfa = input.extras_gfa ?? mass.total_floor_area ?? mass.gfa ?? maxGfa;
  const gfaTotal = aboveGfa != null ? aboveGfa + (basement?.area || 0) : null;
  const permits = computePermits({ res, ctx, uses, gfa: gfaTotal, floors: input.permits_floors ?? mass.floors_used, height: input.permits_height ?? mass.height,
    bcr: maxFootprint != null && siteArea ? r2(maxFootprint / siteArea * 100) : null, basement,
    site: input.permits?.site, alt: input.permits?.alt, constantFull: (id) => res.constantVersion(id), trace });

  // 8) 코어·피난(P4.6): 최대 매스(또는 고른 형태 input.egress_floors)의 층별 바닥면적으로 계단·승강기·코어 크기
  const egFloors = input.egress_floors ?? mass.floors.slice(0, mass.floors_used).map((f) => ({ k: f.k, area: f.floor_area ?? f.used_area, top: f.top, bottom: f.bottom }));
  const egBs = basement?.floors ? Array.from({ length: basement.floors }, (_, i) => ({ k: -(i + 1), area: basement.plate_area })) : [];
  // 장애인 편의·소방(P4.6)을 먼저 판정해 코어에 넘긴다: 장애인용 승강기·계단 치수, 스프링클러(두 계단 이격 1/3)
  const cf = (id) => res.constantVersion(id);
  const egOpt = { ...(input.egress || {}) };
  const egGfa = egFloors.reduce((s, f) => s + f.area, 0) + egBs.reduce((s, b) => s + b.area, 0);
  // 바닥면적을 비운 용도는 층에 나눈 면적을 쓴다(편의 대상 면적 기준)
  // 층별 계획(input.program_alloc)이 있으면 층마다 정한 용도를 그대로 쓴다
  const egAlloc = input.program_alloc ?? (egFloors.length ? allocateUses(egFloors, uses) : []);
  const useTot = {};
  for (const f of egAlloc) for (const p of f.uses) useTot[p.use] = (useTot[p.use] || 0) + p.area;
  const accUses = uses.map((u) => ({ ...u, area: u.area ?? (useTot[u.use] != null ? Math.round(useTot[u.use] * 100) / 100 : null) }));
  const access = computeAccess({ uses: accUses, floorsN: egFloors.length, gfa: egGfa, parking: extras.parking?.total ?? null,
    // 장애인전용주차 비율: 입력이 없으면 조례 상수(서울 3% 등, ord.parking.accessible)
    opts: { parking_ratio: egOpt.access_parking_ratio ?? (res.constant("ord.parking.accessible")?.ratio != null ? res.constant("ord.parking.accessible").ratio * 100 : null),
      parking_ratio_src: egOpt.access_parking_ratio != null ? "input" : res.constant("ord.parking.accessible") ? "ordinance" : null, means: egOpt.access_means || "elevator" }, constantFull: cf, trace, warnings });
  const accDims = res.constant("law.access.dims");
  const accDimsLobby = () => accDims?.elevator_lobby || [1.4, 1.4];
  egOpt.access_target = access.ok && access.target === "yes";
  const kX = res.constantVersion("law.area.access_elevator_exclusion");
  if (kX?.value?.floor_area) egOpt.exclude = { scope: egOpt.exclude_scope || kX.value.scope_default, lobby: accDimsLobby(), k: kX };
  // 장애인용 승강기 선택(access_mode): auto = 편의법 의무일 때만, on = 대상이 아니어도 넣음, off = 넣지 않음(의무면 경고)
  const accMode = egOpt.access_mode || "auto";
  const accRequired = access.ok && access.stair?.level === "의무" && egFloors.length >= 2;
  if (accMode === "on" && egFloors.length >= 1) egOpt.access_elevator = true;
  else if (accMode !== "off" && accRequired) {
    if (access.elevator) egOpt.access_elevator = true;
    else if (accDims) egOpt.access_stair = { width: accDims.stair_width, tread: accDims.stair_tread_min, riser: accDims.stair_riser_max };
  }
  if (accMode === "off" && accRequired && access.elevator) warnings.push("장애인 편의: 승강기 설치 의무 대상(편의법 별표2)인데 장애인용 승강기를 뺐습니다");
  const fireIn = { floors: egAlloc, basement: egBs, parkingInside: basement?.area ?? 0, units: uses.reduce((s, u) => s + (u.units || []).reduce((t, x) => t + (Number(x.n) || 0), 0), 0) || null,
    opts: { open_corridor: !!egOpt.open_corridor }, constantFull: cf };
  const fire0 = computeFire({ ...fireIn, trace: [], warnings: [] });
  if (egOpt.sprinkler == null) { egOpt.sprinkler = fire0.sprinkler; egOpt.sprinkler_auto = true; }
  const egress = computeEgress({ floors: egFloors, basement: egBs, uses, opts: egOpt, constantFull: cf,
    floorHeights: { h1: mass.params?.h1, ht: mass.params?.ht }, trace, warnings });
  const fire = computeFire({ ...fireIn, egress, trace, warnings });
  const top = egFloors.length ? Math.max(...egFloors.map((f) => f.top ?? 0)) : null;
  fire.window = windowTargets({ floorsN: egFloors.length, height: top, uses: accUses, zone: input.site.zone, pilotisParking: !!input.mass?.pilotis, constantFull: cf, trace });
  if (fire.window) fire.window.check = checkWindows(input.egress_floors ? null : mass.floors.slice(0, mass.floors_used), pts, edges, fire.window);

  // 이 대지·기준일에 켤 수 있는 대안 선택(option) 규칙
  const options = res.rules.filter((r) => {
    if (r.calc.mode !== "option") return false;
    const v = pickVersion(r.versions, input.on);
    const cond = v && ("applies_to" in v ? v.applies_to : r.applies_to);
    return v && uses.some((u) => evalCond(cond, { ...ctx, "alt.use": u.use, "alt.use_area": u.area ?? null }, res));
  }).map((r) => ({ id: r.id, title: r.title, on: (input.alt.options || []).includes(r.id) }));
  // 켰지만 조건이 안 맞는 용도가 있으면 알린다(용도마다 가장 엄격한 값을 쓰므로 그 용도 때문에 완화가 안 될 수 있음)
  for (const o of options) {
    if (!o.on) continue;
    const r = res.rules.find((x) => x.id === o.id), v = pickVersion(r.versions, input.on);
    const cond = "applies_to" in v ? v.applies_to : r.applies_to;
    const bad = uses.filter((u) => !evalCond(cond, { ...ctx, "alt.use": u.use, "alt.use_area": u.area ?? null }, res));
    if (bad.length) warnings.push(`${o.title}: 켰지만 ${bad.map((u) => u.use).join("·")} 용도는 조건에 맞지 않아 적용되지 않았습니다` +
      (ctx["alt.unit_area_max"] == null ? " (세대 구성을 넣어야 세대 면적 조건을 판단합니다)" : ` (가장 큰 세대 ${ctx["alt.unit_area_max"]}㎡, 85㎡ 초과 ${ctx["alt.unit_area_over85_count"]}세대)`));
  }

  // 수동 입력이 필요한 규칙 모음(화면에서 값을 받아 overrides로 다시 넣는다)
  const manualNeeded = [];
  for (const t of trace) for (const m of t.manual || []) if (!manualNeeded.some((x) => x.rule === m.rule)) manualNeeded.push({ ...m, step: t.label });

  return {
    on: input.on,
    options,
    manual: manualNeeded,
    origin: input.site.points[0],
    geometry: { raw: pts, labels, edgesMeta: edges, line: geo.pts, lineEdges: geo.edges, buildable: bld.multipolygon, setbacks, openDist },
    summary: {
      raw_area: r2(rawArea), site_area: r2(siteArea), ledger_area: ledger, zone_split: zoneSplit, district,
      bcr: bcr?.value ?? null, far: far?.value ?? null,
      buildable_area: r2(bld.area), max_footprint: maxFootprint != null ? r2(maxFootprint) : null,
      max_gfa: maxGfa != null ? r2(maxGfa) : null,
      mass_floors: mass.floors_used, mass_height: mass.height, mass_gfa: mass.gfa, mass_governing: mass.governing,
      landscape_required: extras.landscape.required, parking_total: extras.parking.total,
      far_base: far?.value ?? null, far_relaxed: farUsed != null && farUsed !== (far?.value ?? null) ? farUsed : null,
      basement_floors: basement?.floors ?? null, basement_area: basement?.area ?? null, excavation_depth: basement?.depth ?? null,
      gfa_total: gfaTotal != null ? r2(gfaTotal) : null,
      permits_yes: permits.rows.filter((r) => r.status === "yes").map((r) => r.id),
      permits_check: permits.rows.filter((r) => r.status === "check").map((r) => r.id),
      stairs: egress.ok ? egress.stairs.count : null, stair_kind: egress.ok ? egress.stairs.kind : null, stair_width: egress.ok ? egress.stairs.width : null,
      elevators: egress.ok ? egress.elevators.cars : null, emergency_elevators: egress.ok ? egress.elevators.emergency : null, core_area: egress.ok ? egress.core.area : null, core_exclude: egress.ok ? egress.core.exclude : null,
      fire_yes: fire.ok ? fire.rows.filter((r) => r.status === "yes").map((r) => r.id) : null, access_target: access.ok ? access.target : null,
    },
    relax, basement, permits, egress, fire, access,
    extras,
    mass,
    trace,
    warnings: [...new Set([...warnings, ...res.warnings])],
  };
}
