// 조경·주차 산정(P4). 룰셋 출력(law-common 0.6.x)을 읽어 대지 조경면적과 법정 부설주차대수를 낸다.
//   조경: landscape_ratio(%) × 대지면적. 옥상(영 제27조③)·필로티/온실(서울 조례 제24조②) 인정분은 상수에서 읽는다.
//   주차: 용도별로 따로 풀어 합산(주차장법 시행령 별표1 비고4).
//     parking_area_per_space(㎡/대) → 시설면적 ÷ 값, parking_spaces(대) → 그대로
//     주택(제5호) → max(Σ전용 ÷ parking_exclusive_area_per_space, Σ세대수 × parking_min_per_unit), 끝수 올림(주택건설기준 제27조①)
//     제5호 외 합계: 용도별 소수 첫째자리까지(버림) 합산 → 0.5 이상 올림 → 총 1대 미만이면 0(비고6)

const r2 = (x) => Math.round(x * 100) / 100;
const r1down = (x) => Math.floor(x * 10 + 1e-9) / 10;
export const HOUSING_USES = ["multi_household", "apartment_all", "apartment", "row_house", "multi_family", "officetel", "urban_lifestyle_apt"];

// 용도별 시설면적: 입력한 면적은 그대로, 비운 용도(auto)는 매스 연면적에서 입력분을 뺀 나머지를 나눈다
export function facilityAreas(uses, massGfa) {
  const fixed = uses.filter((u) => !u.auto).reduce((s, u) => s + (u.area || 0), 0);
  const nAuto = uses.filter((u) => u.auto).length;
  const share = nAuto ? Math.max(0, (massGfa ?? 0) - fixed) / nAuto : 0;
  return uses.map((u) => (u.auto ? r2(share) : u.area || 0));
}

export function computeExtras({ siteArea, uses, massGfa, ctx, solve, multiSolve, constant, stepFrom, input, trace, warnings }) {
  const ex = input.extras || {};
  const areas = facilityAreas(uses, massGfa);
  const totalFloor = r2(areas.reduce((s, a) => s + a, 0) + (Number(ex.other_floor_area) || 0));
  const base = { ...ctx, "alt.total_floor_area": totalFloor, "site.parking_region": ex.parking_region || "seoul_special",
    "alt.golf_holes": ex.golf_holes ?? null, "alt.golf_bays": ex.golf_bays ?? null, "alt.capacity": ex.capacity ?? null };

  // ---- 조경 ----
  const landscape = { site_area: r2(siteArea), total_floor_area: totalFloor, ratio: null, required: null, applies: siteArea >= 200 };
  if (landscape.applies) {
    const fin = (multiSolve || solve)(base).landscape_ratio;
    const st = stepFrom("조경면적 비율 (대지면적 대비 최소)", fin, "%");
    st.note = `연면적 합계 ${totalFloor}㎡ 기준`;
    trace.push(st);
    landscape.ratio = fin?.value ?? null;
    landscape.manual = (fin?.manual || []).length > 0;
    landscape.rule = fin?.by?.rid ?? null;
    if (fin == null) landscape.exempt = true;
    landscape.required = landscape.ratio != null ? r2(siteArea * landscape.ratio / 100) : (fin == null ? 0 : null);
    // 계획 조경 인정 면적(입력이 있을 때)
    const roofC = constant("law.landscape.rooftop")?.value || { credit_ratio: 2 / 3, cap_of_required: 0.5 };
    const halfC = constant("seoul.landscape.area_calc")?.value;
    const g = Number(ex.ls_ground) || 0, roof = Number(ex.ls_roof) || 0, half = Number(ex.ls_half) || 0;
    if (g || roof || half) {
      const req = landscape.required || 0;
      const roofCr = Math.min(roof * roofC.credit_ratio, req * roofC.cap_of_required);
      const halfCr = halfC ? Math.min(half * halfC.half_credit_ratio, req * halfC.half_credit_cap_of_required) : 0;
      landscape.plan = { ground: g, roof, roof_credit: r2(roofCr), half, half_credit: r2(halfCr), total: r2(g + roofCr + halfCr) };
      landscape.plan.ok = landscape.plan.total + 1e-6 >= req;
      if (half && !halfC) warnings.push("필로티·온실 조경 1/2 산입 기준이 없는 조례팩입니다. 그 면적은 넣지 않았습니다");
    }
    trace.push({ label: "필요 조경면적", value: landscape.required, unit: "㎡", key: "landscape_required",
      sources: landscape.exempt ? ["조경 면제 규칙 적용"] : [], note: landscape.ratio != null ? `대지면적 ${r2(siteArea)}㎡ × ${landscape.ratio}%` : "" });
  } else {
    trace.push({ label: "필요 조경면적", value: 0, unit: "㎡", key: "landscape_required", sources: ["건축법 제42조제1항"], note: "대지 200㎡ 미만" });
  }

  // ---- 주차 ----
  const rows = [];
  let general = 0, housingRaw = 0, housingAny = false, missingUnits = false;
  uses.forEach((u, i) => {
    const area = areas[i];
    const ctxU = { ...base, "alt.use": u.use, "alt.use_area": area };
    const fin = solve(ctxU);
    const row = { use: u.use, area, auto: !!u.auto, method: null, value: null, note: "", rule: null, sources: [], verification: null, manual: [] };
    const take = (f) => { if (!f) return; row.rule = f.by?.rid ?? row.rule; row.verification = f.by?.version?.verification?.status ?? row.verification;
      const s = stepFrom("", f, ""); row.sources.push(...s.sources); row.manual.push(...s.manual); };
    const isHousing = HOUSING_USES.includes(u.use) || ctx["alt.urban_lifestyle"];
    if (fin.parking_area_per_space?.value != null && !isHousing) {
      take(fin.parking_area_per_space);
      row.method = "per_area"; row.rate = fin.parking_area_per_space.value;
      row.raw = area / row.rate; row.value = r1down(row.raw); general += row.value;
      row.note = `시설면적 ${r2(area)}㎡ ÷ ${row.rate}㎡`;
    } else if (fin.parking_spaces && !isHousing) {
      take(fin.parking_spaces);
      row.method = "count";
      row.raw = fin.parking_spaces.value; row.value = row.raw != null ? r1down(row.raw) : null;
      if (row.value != null) general += row.value; else row.note = "홀·타석·정원 수 입력 필요";
      if (u.use === "detached_house") row.note = `단독주택 시설면적 ${r2(area)}㎡`;
    } else if (isHousing && (fin.parking_min_per_unit || fin.parking_exclusive_area_per_space || fin.parking_per_exclusive_area)) {
      row.method = "housing"; housingAny = true;
      const units = (u.units || []).filter((x) => x.n > 0 && x.excl > 0);
      if (!units.length) { missingUnits = true; row.note = "세대(호실) 구성을 넣으면 계산합니다"; }
      else {
        let ratioSum = 0, minSum = 0, nSum = 0;
        const parts = [];
        for (const x of units) {
          const fu = solve({ ...ctxU, "unit.exclusive_area": x.excl });
          const per = fu.parking_exclusive_area_per_space?.value;
          const k = per ? 1 / per : fu.parking_per_exclusive_area?.value;
          const mn = fu.parking_min_per_unit?.value ?? 0;
          take(fu.parking_exclusive_area_per_space || fu.parking_per_exclusive_area); take(fu.parking_min_per_unit);
          if (k) ratioSum += x.excl * x.n * k;
          minSum += x.n * mn; nSum += x.n;
          parts.push(`${x.excl}㎡×${x.n}세대${per ? ` ÷${per}` : ""}${mn ? ` · 최소 ${mn}대` : ""}`);
        }
        row.ratio_sum = r2(ratioSum); row.min_sum = r2(minSum); row.units_n = nSum;
        row.raw = Math.max(ratioSum, minSum);
        row.value = Math.ceil(row.raw - 1e-9);
        housingRaw += row.value;
        row.note = `${parts.join(", ")} → 전용 비율 ${r2(ratioSum)}대, 세대당 최소 합 ${r2(minSum)}대 중 큰 값 올림`;
      }
    } else {
      row.method = "exempt"; row.value = 0; row.note = "적용 규칙 없음(면제 또는 룰셋 미수록)";
    }
    row.sources = [...new Set(row.sources)];
    row.manual = row.manual.filter((m, j, a) => a.findIndex((y) => y.rule === m.rule) === j);
    rows.push(row);
    trace.push({ label: `주차: ${u.use}${row.method === "housing" ? "" : ` (시설면적 ${r2(area)}㎡${u.auto ? ", 매스 연면적 배분" : ""})`}`, value: row.value, unit: "대",
      rule: row.rule, verification: row.verification, sources: row.sources, manual: row.manual, note: row.note, parking_use: u.use });
  });
  const genSum = r2(general);
  let genRounded = Math.floor(genSum) + (genSum - Math.floor(genSum) >= 0.5 - 1e-9 ? 1 : 0);
  if (genSum < 1 && !housingRaw) genRounded = 0;
  const total = missingUnits ? null : genRounded + housingRaw;
  if (missingUnits) warnings.push("주차: 주택 용도의 세대(호실) 구성(전용면적·세대 수)을 넣어야 법정 주차대수가 나옵니다");
  if (uses.some((u) => u.auto)) warnings.push("주차·조경: 바닥면적을 비운 용도는 최대 매스 연면적(용적률 산정용)을 나눠 시설면적으로 봤습니다. 지하층 등 용적률 제외 면적은 용도별 면적에 직접 넣으세요");
  trace.push({ label: "법정 부설주차대수", value: total, unit: "대", key: "parking_total",
    sources: ["주차장법 시행령 별표1 비고4·6", ...(housingAny ? ["주택건설기준 등에 관한 규정 제27조제1항"] : [])],
    note: `제5호 외 ${genSum}대 → ${genRounded}대${housingAny ? `, 주택 ${missingUnits ? "?" : housingRaw}대` : ""}` });
  return { landscape, parking: { rows, general_sum: genSum, general: genRounded, housing: housingAny ? housingRaw : null, total, missing_units: missingUnits, region: base["site.parking_region"] } };
}
