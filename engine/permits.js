// P4.7 인허가 체크리스트: 룰셋의 trigger 규칙(topic permit)을 대안 규모로 판정한다.
// 판정: yes(해당) / no(비해당) / check(확인 필요: 수동 규칙이 조건을 만족하거나 판정 입력이 비어 있음).
// 교통영향평가는 law.permit.traffic_thresholds로 Σ(용도별 연면적 ÷ 기준)을 구해 1 이상이면 해당.

import { pickVersion, evalCond } from "./resolver.js";

const r2 = (x) => Math.round(x * 100) / 100;

// 다중이용 건축물(영 제2조제17호가목) 용도
const MULTIUSE = ["culture_assembly", "exhibition", "religious", "sales", "transport", "medical", "lodging"];
const HOUSING = ["apartment_all", "apartment", "row_house", "multi_family", "multi_household", "urban_lifestyle_apt", "dormitory"];

// 용도별 면적: 입력 면적이 있으면 그대로, 없는 용도는 남은 연면적을 똑같이 나눈다
export function useAreas(uses, gfa) {
  const given = uses.reduce((s, u) => s + (u.area || 0), 0);
  const free = uses.filter((u) => !u.area);
  const rest = Math.max(0, (gfa || 0) - given);
  return uses.map((u) => ({ use: u.use, area: u.area || (free.length ? rest / free.length : 0), units: u.units }));
}

export function computePermits({ res, ctx, uses, gfa, floors, height, bcr, basement, site = {}, alt = {}, constantFull, trace }) {
  const areas = useAreas(uses, gfa);
  const sumOf = (list) => areas.filter((a) => list.includes(a.use)).reduce((s, a) => s + a.area, 0);
  const units = areas.filter((a) => HOUSING.includes(a.use)).reduce((s, a) => s + (a.units || []).reduce((t, x) => t + (x.n || 0), 0), 0);
  const osUses = constantFull("seoul.relax.open_space")?.value.mandatory_uses || [];

  // 교통영향평가 지수
  const tt = constantFull("law.permit.traffic_thresholds");
  let tIndex = null;
  const tRows = [];
  if (tt) {
    tIndex = 0;
    for (const a of areas) {
      const m = tt.value.by_use[a.use];
      if (!m || !a.area) continue;
      tRows.push({ use: a.use, area: r2(a.area), threshold: m, ratio: r2(a.area / m) });
      tIndex += a.area / m;
    }
    tIndex = r2(tIndex);
  }

  const c = {
    ...ctx,
    "alt.use": ctx["alt.use"] ?? uses[0]?.use ?? null, // 주용도 = 첫 번째 용도
    "alt.total_floor_area": gfa ?? null,
    "alt.floors": floors ?? null,
    "alt.height": height ?? null,
    "alt.height_over16": height != null ? (height > 16 ? 1 : 0) : null,
    "alt.bcr_actual": bcr ?? null,
    "alt.bcr_over40": bcr != null ? (bcr > 40 ? 1 : 0) : null,
    "alt.excavation_depth": basement?.depth ?? site.excavation_depth ?? 0,
    "alt.basement_floors": basement?.floors ?? 0,
    "alt.multiuse_area": sumOf(MULTIUSE),
    "alt.open_space_use_area": sumOf(osUses),
    "alt.units": alt.units ?? units,
    "alt.officetel_rooms": alt.officetel_rooms ?? null,
    "alt.for_sale": !!alt.for_sale,
    "alt.public_builder": !!alt.public_builder,
    "alt.dev_project": !!alt.dev_project,
    "alt.traffic_index": tIndex,
    "site.edu_zone": site.edu_zone || null,
    "site.heritage": site.heritage || null,
    "site.near_airport": !!site.near_airport,
    "site.in_landscape_district": !!(site.in_landscape_district ?? ctx["site.in_landscape_district"]),
    "site.in_key_landscape_area": !!(site.in_key_landscape_area ?? ctx["site.in_key_landscape_area"]),
  };

  const rows = [];
  for (const r of res.rules) {
    if (r.kind !== "trigger") continue;
    const v = pickVersion(r.versions, res.on);
    if (!v) continue;
    const cond = "applies_to" in v ? v.applies_to : r.applies_to;
    const src = (v.sources || []).map((s) => `${s.law} ${s.article}`);
    const note = v.verification?.note || "";
    let status, detail = "";
    if (r.calc.output === "permit.traffic_impact_index") {
      status = tIndex == null ? "check" : tIndex >= (tt.value.complex_index_threshold ?? 1) - 1e-9 ? "yes" : "no";
      detail = tIndex == null ? "기준표 없음" : `지수 ${tIndex}${tRows.length ? ` (${tRows.map((t) => `${t.use} ${Math.round(t.area).toLocaleString()}÷${t.threshold.toLocaleString()}`).join(" + ")})` : " — 해당 용도 없음"}`;
    } else {
      const hit = evalCond(cond, c, res);
      status = hit ? (r.calc.mode === "manual" ? "check" : "yes") : "no";
    }
    rows.push({ id: r.id, title: r.title, status, detail, sources: src, verification: v.verification?.status ?? null, note });
  }

  // 서울 녹색건축 의무 등급(정보)
  const gS = constantFull("seoul.relax.green");
  let green = null;
  if (gS) {
    const m = gS.value.mandatory;
    const nonres = areas.filter((a) => !HOUSING.includes(a.use)).reduce((s, a) => s + a.area, 0);
    const grade = (tbl, x) => (tbl.find(([min]) => x >= min) || [0, "라"])[1];
    const gN = nonres > 0 ? grade(m.grade_by_nonres_gfa, nonres) : null;
    const gR = units > 0 ? grade(m.grade_by_units, units) : null;
    green = { nonres: gN, res: gR, nonres_area: r2(nonres), units,
      text: [gN && `비주거 [${gN}] 녹색 ${m.green_cert[gN] || "—"}, 에너지효율 ${m.energy_cert[gN] || "—"}`,
             gR && `주거 [${gR}] 녹색 ${m.green_cert[gR] || "—"}, 에너지효율 ${m.energy_cert[gR] || "—"}`].filter(Boolean).join(" / ") };
    rows.push({ id: "seoul.green.mandatory", title: "서울 녹색건축물 설계기준 의무 등급", status: (gN && gN !== "라") || (gR && gR !== "라") ? "yes" : "no",
      detail: green.text || "해당 없음", sources: (gS.sources || []).map((s) => `${s.law} ${s.article}`), verification: "primary", note: "[라] 등급은 별도 기준(제2조③)" });
  }

  const cnt = { yes: rows.filter((r) => r.status === "yes").length, check: rows.filter((r) => r.status === "check").length };
  trace?.push({ label: "인허가·심의 해당", value: cnt.yes, unit: "건", key: "permits_yes", note: `확인 필요 ${cnt.check}건` });
  return { rows, traffic: { index: tIndex, rows: tRows }, green, ctx: { multiuse_area: r2(c["alt.multiuse_area"]), open_space_use_area: r2(c["alt.open_space_use_area"]), units } };
}
