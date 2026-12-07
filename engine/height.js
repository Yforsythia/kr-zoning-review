// P3 높이·매스: 정북일조 사선, 공동주택 채광 사선, 높이 한도를 층마다 적용해 최대 매스를 쌓는다.
// 층 k의 바닥판 = 건축 가능 영역(P2) − 정북일조 금지 영역(그 층 윗면 높이 기준) − 채광 금지 영역.
// 사선 거리는 높이에 따라 줄지 않으므로(단조 증가) 각 층은 윗면 높이로 판정하면 된다.
// 높이는 지표면 기준이고 대지는 평탄하다고 본다(지표면 ≠ 1층 바닥이면 gl로 보정).

import * as G from "./geometry.js";

const r2 = (x) => Math.round(x * 100) / 100;

// 영 제86조⑥: 대지와 다른 대지 사이에 이런 시설·부지가 있으면 반대편 대지경계선(공동주택은 중심선)이 기준.
// 시설 목록은 law-common constants law.sunlight.reference_line(between_facilities + manual_checks)에서 읽는다.
// 변 구분 road는 늘 해당하고, 그 밖의 변은 edge.between(시설 코드 목록)과 between_width(폭)로 지정한다.
const FALLBACK_FACILITIES = ["park", "road", "railway", "river", "square", "public_open_space", "green", "retention_pond", "motorway", "amusement_park"];
function betweenOf(e, facilities) {
  const codes = [...(e.between || []), ...(e.type === "road" ? ["road"] : [])];
  const hit = codes.filter((c) => facilities.includes(c));
  const width = e.type === "road" ? e.road?.width ?? e.between_width : e.between_width;
  return { hit, width: width ?? null };
}
// 별표1 공동주택. 용도 중 하나라도 해당하면 ⑥의 중심선 기준과 채광 사선을 쓴다.
export const APARTMENT_USES = ["apartment_all", "apartment", "row_house", "multi_family", "dormitory", "urban_lifestyle_apt"];
const RES_ZONES = ["res_excl_1", "res_excl_2", "res_gen_1", "res_gen_2", "res_gen_3"];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const addv = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mulv = (a, k) => [a[0] * k, a[1] * k];
const unit = (a) => mulv(a, 1 / Math.hypot(a[0], a[1]));

// 정북일조 기준선. pts·edges는 원래 경계(CCW). 북쪽을 향한 변(바깥 법선 y>0, 즉 서쪽으로 진행하는 변)만 쓴다.
// edge.sun: "auto"(기본) | "boundary"(경계선 그대로) | "opposite"(반대편) | "none"(적용 안 함)
export function sunlightRefs(pts, edges, isApt, facilities = FALLBACK_FACILITIES) {
  const n = pts.length;
  const refs = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const d = sub(b, a);
    const L = Math.hypot(d[0], d[1]);
    if (L < 1e-6) continue;
    const out = [d[1] / L, -d[0] / L];
    if (out[1] <= 1e-6) continue; // 북쪽을 향하지 않는 변
    const e = edges[i];
    const { hit, width } = betweenOf(e, facilities);
    let mode = e.sun || "auto";
    if (mode === "auto") mode = e.ref_offset != null && e.ref_offset !== "" ? "manual" : hit.length ? "opposite" : "boundary";
    if (mode === "none") { refs.push({ edge: i, label: e.label, mode, a, b, offset: 0, zone: e.neighbor_zone ?? null }); continue; }
    let offset = 0;
    if (mode === "opposite") offset = (width ?? 0) * (isApt ? 0.5 : 1);
    if (mode === "manual") offset = Number(e.ref_offset) || 0; // 심의(영 제86조⑦) 등으로 정한 기준선까지 거리
    const segs = [];
    if (offset > 0) {
      // 반대편 경계선은 변을 바깥으로 옮기고, 모서리 쪽 빈틈을 덮도록 양 끝을 offset만큼 늘린다.
      // 늘린 부분이 대지 안에 들어가면(ㄱ자 대지 등) 그 부분은 뺀다.
      const u = unit(d), sh = mulv(out, offset);
      const A = addv(a, sh), B = addv(b, sh);
      const ext = Math.max(offset, 2);
      const A0 = addv(A, mulv(u, -ext)), B1 = addv(B, mulv(u, ext));
      segs.push([A, B]);
      if (!G.inside(mulv(addv(A0, A), 0.5), pts)) segs.push([A0, A]);
      if (!G.inside(mulv(addv(B, B1), 0.5), pts)) segs.push([B, B1]);
    } else segs.push([a, b]);
    refs.push({ edge: i, label: e.label, mode, a, b, offset, width, between: hit, segs, zone: e.neighbor_zone ?? null, type: e.type });
  }
  return refs;
}

// input.mass = { gl, h1, ht, parapet, max_floors, min_plate, pilotis, height_caps:[{label, value, memo}], floors_cap, floors_cap_memo }
// relaxF = { street, sun, daylight } (P4.7 완화): 가로구역 높이(법 60조) 한도 배수, 정북일조·채광 사선 높이 배수.
//   사선 높이를 f배로 완화하면 높이 h에서 필요한 거리는 원래 규칙의 h/f 높이 거리와 같다.
// ctx: 대지 맥락(엔진 baseCtx + site.area). solve(ctx) → 출력별 최종값(용도별 가장 엄격한 값).
export function buildMass({ pts, edges, buildable, bcrArea, maxGfa, ctx, solve, constant = () => null, uses, mass = {}, siteNorthZone, warnings, trace, relaxF = {} }) {
  const fStreet = relaxF.street || 1, fSun = relaxF.sun || 1, fDay = relaxF.daylight || 1;
  const p = {
    gl: mass.gl ?? 0, h1: mass.h1 ?? 3.3, ht: mass.ht ?? 3.0, parapet: mass.parapet ?? 0,
    max_floors: mass.max_floors ?? 40, min_plate: mass.min_plate ?? 10, pilotis: !!mass.pilotis,
    floor_heights: Array.isArray(mass.floor_heights) ? mass.floor_heights.map((h) => (h === "" || h == null || isNaN(Number(h)) || Number(h) <= 0 ? null : Number(h))) : null,
  };
  // 층별 층고(층별 계획): 지정한 층은 그 값, 나머지는 1층 h1·기준층 ht
  const hOf = (k) => p.floor_heights?.[k - 1] ?? (k === 1 ? p.h1 : p.ht);
  const topOf = (k) => { let t = p.gl; for (let i = 1; i <= k; i++) t += hOf(i); return t; };
  const isApt = uses.some((u) => APARTMENT_USES.includes(u.use));
  const refC = constant("law.sunlight.reference_line");
  const facilities = refC ? [...Object.keys(refC.between_facilities || {}), ...(refC.manual_checks || []).map((m) => m.id)] : FALLBACK_FACILITIES;
  const refs = sunlightRefs(pts, edges, isApt, facilities);
  const measure = constant("law.height.measurement");
  // 1층 전체 필로티면 법 제60조(가로구역 높이)·제61조②(공동주택 채광) 높이에서 필로티 층고를 뺀다. 정북일조(①)는 빼지 않는다.
  const pilotiFor = measure?.piloti_first_floor_excluded_for || ["건축법 제60조", "건축법 제61조제2항"];
  const pilotiCut = (lawKey) => (p.pilotis && pilotiFor.includes(lawKey) ? p.h1 : 0);

  // 높이 한도: 룰셋(가로구역·지구단위 등 height_max, 가장 낮은 값) + 화면 수동 입력
  const base = solve(ctx);
  const hm = base.height_max;
  const caps = [];
  if (hm?.value != null) {
    const street = hm.by?.rule?.topic === "height_street";
    const f = street ? fStreet : 1;
    caps.push({ label: f !== 1 ? `룰셋 높이 한도 ×${Math.round(f * 1000) / 1000} (완화)` : "룰셋 높이 한도", value: Math.round(hm.value * f * 100) / 100, base_value: hm.value, rule: hm.by?.rid ?? null, street,
      sources: (hm.by?.version?.sources || []).map((s) => `${s.law} ${s.article}`) });
  }
  for (const c of mass.height_caps || []) if (c.value != null && c.value !== "") caps.push({ label: c.label || "수동 높이 한도", value: Number(c.value), memo: c.memo || "", manual_input: true });
  const cap = caps.length ? caps.reduce((m, c) => (c.value < m.value ? c : m)) : null;
  for (const m of hm?.manual || []) trace.push({ label: "높이 한도 (수동 입력 필요)", value: null, unit: "m", rule: m.rid, manual: [{ rule: m.rid, prompt: m.prompt }] });

  // 층수 한도: 룰셋 floors_max(용도지역별 층수 제한 등) + 수동 입력. 필로티 층 제외 여부는 사용자가 정한다.
  const fm = base.floors_max;
  const fcaps = [];
  if (fm?.value != null) fcaps.push({ label: "룰셋 층수 한도", value: fm.value, rule: fm.by?.rid ?? null, sources: (fm.by?.version?.sources || []).map((s) => `${s.law} ${s.article}`) });
  if (mass.floors_cap != null && mass.floors_cap !== "") fcaps.push({ label: "수동 층수 한도", value: Number(mass.floors_cap), memo: mass.floors_cap_memo || "", manual_input: true });
  const fcap = fcaps.length ? fcaps.reduce((m, c) => (c.value < m.value ? c : m)) : null;
  const fx = base.floors_excluded;
  const excluded = fx?.value ?? 0; // 층수에서 빼는 아래층 수(1종일주 필로티 option 등)
  for (const m of fm?.manual || []) trace.push({ label: "층수 한도 (수동 입력 필요)", value: null, unit: "층", rule: m.rid, manual: [{ rule: m.rid, prompt: m.prompt }] });

  // 기준선 정리(근거 표)
  for (const r of refs) {
    const zoneTxt = r.zone ?? siteNorthZone ?? null;
    const what = r.mode === "none" ? "적용 안 함(수동)" : r.mode === "opposite"
      ? `${isApt ? "사이 시설 중심선(공동주택)" : "반대편 대지경계선"} +${r2(r.offset)}m (${r.between.join("·")})`
      : r.mode === "manual" ? `수동 지정 기준선 +${r2(r.offset)}m` : "인접 대지경계선";
    trace.push({ label: `정북일조 기준선: 변 ${r.label}`, value: r.offset ? r2(r.offset) : 0, unit: "m", manual_input: r.mode === "manual" || r.mode === "none",
      note: `${what}${zoneTxt ? ` · 정북 인접 ${zoneTxt}` : ""}`,
      sources: r.mode === "opposite" ? ["건축법 시행령 제86조제6항"] : r.mode === "manual" ? ["건축법 시행령 제86조제6항·제7항"] : ["건축법 제61조제1항"] });
    if (r.mode === "opposite" && r.width == null) warnings.push(`변 ${r.label}: 폭이 없어 정북일조 기준선을 경계선 그대로 썼습니다`);
  }

  // 높이 h에서 기준선별 정북 이격거리. 정북 인접 대지 용도지역은 변마다 다르게 볼 수 있다.
  const manualSeen = new Set();
  const dSun = (h, k = 99) => refs.filter((r) => r.mode !== "none").map((r) => {
    const zone = r.zone ?? siteNorthZone ?? null;
    const hs = h / fSun;
    const f = solve({ ...ctx, h: hs, "alt.floors": k, "alt.height": hs, "site.north_neighbor_zone": zone ?? "res_gen_1" })?.setback_north;
    if (!f || f.exempt || (f.value == null && !f.manual?.length)) return { r, d: null, exempt: !!f?.exempt };
    if (f.value == null) {
      for (const m of f.manual) if (!manualSeen.has(m.rid)) { manualSeen.add(m.rid); trace.push({ label: "정북일조 (수동 입력 필요)", value: null, unit: "m", rule: m.rid, manual: [{ rule: m.rid, prompt: m.prompt }] }); }
      return { r, d: hs / 2, assumed: true };
    }
    return { r, d: f.value, rule: f.by?.rid, ver: f.by?.version };
  });
  if (refs.some((r) => r.mode !== "none" && r.zone == null) && siteNorthZone == null)
    warnings.push("정북 인접 대지의 용도지역을 넣지 않아 주거지역으로 보고 정북일조를 적용했습니다");

  // 공동주택 채광 사선: 채광창 있는 변(window)에서 직각 거리. 도로 쪽은 중심선 기준(영 제86조③3·⑥).
  const winEdges = isApt ? edges.map((e, i) => ({ e, i })).filter(({ e }) => e.window) : [];
  const dDay = (h, k = 99) => {
    if (!winEdges.length) return null;
    const hd = h / fDay;
    const f = solve({ ...ctx, h: hd, "alt.floors": k, "alt.height": hd })?.setback_daylight;
    return f?.value ?? null;
  };

  const floors = [];
  let cum = 0, farFloors = null, stop = null;
  let prev = buildable;
  for (let k = 1; k <= p.max_floors; k++) {
    const top = topOf(k);
    const bottom = top - hOf(k);
    const hChk = top + p.parapet;
    const capH = top - (cap?.street ? pilotiCut("건축법 제60조") : 0);
    if (cap && capH > cap.value + 1e-9) { stop = { reason: "높이 한도", detail: `${cap.label} ${cap.value}m` }; break; }
    const floorNo = Math.max(0, k - excluded);
    if (fcap && floorNo > fcap.value) { stop = { reason: "층수 한도", detail: `${fcap.label} ${fcap.value}층${excluded ? `(아래 ${excluded}개 층 제외)` : ""}` }; break; }
    const sun = dSun(hChk, k);
    const cuts = [];
    for (const s of sun) if (s.d > 0) for (const [a, b] of s.r.segs) cuts.push(G.sweepSouth(a, b, s.d));
    const dd = dDay(hChk - pilotiCut("건축법 제61조제2항"), k);
    if (dd != null) for (const { e, i } of winEdges) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const bw = betweenOf(e, facilities);
      const off = bw.hit.length ? (bw.width ?? 0) / 2 : 0;
      const net = dd - off;
      if (net > 0) cuts.push(G.bufferSegment(a, b, net));
    }
    // 위층은 아래층 안에 있어야 한다(사선은 높이에 따라 커지기만 하지만 수치 오차 대비)
    const plate = G.subtract(prev, cuts);
    if (plate.area < p.min_plate) { stop = { reason: sun.some((s) => s.d > 0) ? "정북일조·사선" : "바닥 면적", detail: `${k}층 바닥 ${r2(plate.area)}㎡ < ${p.min_plate}㎡` }; break; }
    const used = bcrArea != null ? Math.min(plate.area, bcrArea) : plate.area;
    const farArea = p.pilotis && k === 1 ? 0 : used;
    let counted = farArea, within = true;
    if (maxGfa != null) {
      if (cum >= maxGfa - 1e-6) { counted = 0; within = false; }
      else if (cum + farArea > maxGfa) { counted = maxGfa - cum; farFloors = k; }
    }
    cum += counted;
    if (maxGfa != null && farFloors == null && cum >= maxGfa - 1e-6) farFloors = k;
    floors.push({
      k, bottom: r2(bottom), top: r2(top), h_check: r2(hChk),
      d_sun: sun.map((s) => ({ edge: s.r.label, d: s.d != null ? r2(s.d) : null, exempt: !!s.exempt, assumed: !!s.assumed })),
      d_day: dd != null ? r2(dd) : null,
      env_area: r2(plate.area), used_area: r2(used), far_area: r2(counted), cum_far: r2(cum), within_far: within,
      // 바닥면적(연면적·피난·소방에 씀): 1층 전체 필로티(주차 전용)는 0(영 제119조①3다), 그 밖은 용적률 안에 실제로 쌓는 면적
      floor_area: r2(p.pilotis && k === 1 ? 0 : counted), pilotis: !!(p.pilotis && k === 1),
      plate: plate.multipolygon,
    });
    prev = plate.multipolygon;
  }
  if (!stop && floors.length === p.max_floors) stop = { reason: "층수 상한(입력)", detail: `${p.max_floors}층` };

  const envFloors = floors.length;
  const useFloors = farFloors != null ? Math.min(farFloors, envFloors) : envFloors;
  const used = floors.slice(0, useFloors);
  const gfa = used.reduce((s, f) => s + f.far_area, 0);
  const total = used.reduce((s, f) => s + f.floor_area, 0);
  const height = useFloors ? used[useFloors - 1].top : 0;
  const governing = farFloors != null && farFloors <= envFloors ? "용적률" : stop?.reason ?? null;

  // 단면(남북 방향): 대지 중심을 지나는 수직선
  const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length;
  const siteIv = G.verticalIntervals([[[...pts, pts[0]]]], cx);
  const secRefs = [];
  for (const r of refs) {
    if (r.mode === "none") continue;
    for (const [a, b] of r.segs) {
      if ((a[0] - cx) * (b[0] - cx) > 0 || a[0] === b[0]) continue;
      const y = a[1] + (cx - a[0]) * (b[1] - a[1]) / (b[0] - a[0]);
      secRefs.push({ edge: r.label, y: r2(y), boundary_y: r2(r.a[1] + (cx - r.a[0]) * (r.b[1] - r.a[1]) / (r.b[0] - r.a[0])) });
    }
  }
  const hMax = Math.max(height, floors.length ? floors[floors.length - 1].top : 0, 10) + 6;
  // 단면 그림용 정북일조 곡선(0.25m마다 규정을 풀어 봄). 계산 중간 결과에서는 쓰지 않으므로 처음 읽을 때 만든다
  let curve = null;
  const makeCurve = () => {
    curve = [];
    for (let h = 0; h <= hMax + 1e-9; h += 0.25) {
      const s = dSun(h).filter((x) => x.d != null);
      curve.push([r2(h), s.length ? Math.max(...s.map((x) => x.d)) : null]);
    }
    return curve;
  };
  const section = {
    x: r2(cx), site: siteIv, refs: secRefs, get curve() { return curve || makeCurve(); },
    floors: floors.map((f) => ({ k: f.k, bottom: f.bottom, top: f.top, iv: G.verticalIntervals(f.plate, cx), within: f.k <= useFloors })),
  };

  // 근거 표
  const firstSun = floors.find((f) => f.d_sun.some((d) => d.d != null));
  const sunRule = dSun(10, 3)[0];
  trace.push({ label: "층고 가정", value: null, note: `1층 ${p.h1}m · 기준층 ${p.ht}m · 지표면→1층 바닥 ${p.gl}m · 사선 판정에 더한 난간 ${p.parapet}m${p.pilotis ? " · 1층 전체 필로티(용적률 제외, 가로구역 높이·채광 사선에서 층고 제외)" : ""} · 옥탑(건축면적 ${measure?.rooftop?.area_ratio_max ? "1/8" : "1/8"} 이하, ${measure?.rooftop?.free_height ?? 12}m 이하)은 높이·층수에 넣지 않음`, sources: ["건축법 시행령 제119조제1항제5호·제9호"] });
  if (sunRule?.rule) trace.push({ label: "정북일조 적용 기준", value: null, rule: sunRule.rule, verification: sunRule.ver?.verification?.status ?? null,
    sources: (sunRule.ver?.sources || []).map((s) => `${s.law} ${s.article}`), note: `기준일 시행 버전(${sunRule.ver?.effective_from}~)` });
  if (base.setback_south) warnings.push("정남방향 일조(법 제61조③)를 켜서 정북 사선을 빼고 계산했습니다. 고시된 정남방향 높이는 높이 한도나 수동 값으로 넣으세요");
  if (excluded) trace.push({ label: "층수 산정에서 뺀 아래층", value: excluded, unit: "개 층", rule: fx.by?.rid ?? null, sources: (fx.by?.version?.sources || []).map((s) => `${s.law} ${s.article}`) });
  if (fcap) trace.push({ label: `층수 한도 (${fcap.label})`, value: fcap.value, unit: "층", rule: fcap.rule ?? null, sources: fcap.sources || [], manual_input: !!fcap.manual_input, note: fcap.memo || "" });
  if (cap) trace.push({ label: `높이 한도 (${cap.label})`, value: cap.value, unit: "m", rule: cap.rule ?? null, sources: cap.sources || [], manual_input: !!cap.manual_input, note: cap.memo || "", key: "height_cap" });
  trace.push({ label: "사선·높이 반영 최대 층수(외피)", value: envFloors, unit: "층", note: stop ? `${stop.reason}: ${stop.detail}` : "" });
  trace.push({ label: "용적률을 채우는 층수", value: farFloors, unit: "층", note: farFloors == null && maxGfa != null ? "외피 안에서 용적률을 다 채우지 못함" : "" });
  trace.push({ label: "최대 매스 층수", value: useFloors, unit: "층", key: "mass_floors", governed_by: governing });
  trace.push({ label: "최대 매스 높이(최상층 윗면)", value: r2(height), unit: "m", key: "mass_height" });
  trace.push({ label: "최대 매스 용적률 산정 연면적", value: r2(gfa), unit: "㎡", key: "mass_gfa", note: maxGfa ? `용적률 한도의 ${r2(gfa / maxGfa * 100)}%` : "" });
  if (firstSun == null && refs.every((r) => r.mode === "none")) warnings.push("북쪽을 향한 경계 변이 없거나 모두 '적용 안 함'이라 정북일조를 적용하지 않았습니다");
  if (floors.some((f) => f.d_sun.some((d) => d.assumed))) warnings.push("정북일조 값이 수동 입력 대기라 높이의 1/2로 임시 계산했습니다");
  if (isApt && !winEdges.length && uses.some((u) => APARTMENT_USES.includes(u.use) && u.use !== "multi_family"))
    warnings.push("공동주택 채광창 방향 변을 지정하지 않아 채광 사선(영 제86조③1)을 적용하지 않았습니다. 경계 변에서 '채광창'을 켜세요");

  return {
    params: p, is_apartment: isApt, cap, caps, floors_cap: fcap, refs: refs.map(({ segs, ...r }) => ({ ...r, segs })),
    floors, env_floors: envFloors, far_floors: farFloors, floors_used: useFloors, height: r2(height),
    gfa: r2(gfa), total_floor_area: r2(total), governing, stop, section,
  };
}
