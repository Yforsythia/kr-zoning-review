// P4.6 소방시설: 소방시설법 시행령 별표 4의 주요 설비를 층수·연면적·층별 바닥면적·용도·수용인원으로 판정한다.
// 값은 초안 팩 constants(law.fire.systems, law.fire.capacity)에서 읽는다. 무창층·특수가연물·터널 등 이 도구 범위 밖 조건은 판정하지 않는다.
// 결과 status: yes(설치), no(해당 없음), check(확인 필요). 스프링클러 결과는 피난(두 계단 이격 1/3)에 넘긴다.
//
// floors: [{k, area, top, uses:[{use, area}]}] (egress.allocateUses 결과), basement: [{k:-1, area}], parkingInside: 건물 안 주차 면적(지하주차 추정)
// units: 공동주택 세대수(없으면 null), egress: computeEgress 결과(제연설비 판정에 씀, 없어도 됨)

const r2 = (x) => Math.round(x * 100) / 100;
const srcOf = (k) => (k?.sources || []).map((s) => `${s.law} ${s.article}`);
const HOUSING = ["apartment_all", "apartment", "row_house", "multi_family", "urban_lifestyle_apt", "multi_household", "detached_house"];

export function computeFire({ floors, basement = [], parkingInside = 0, units = null, opts = {}, egress = null, constantFull, trace = [], warnings = [] }) {
  const kS = constantFull("law.fire.systems"), kC = constantFull("law.fire.capacity");
  const out = { ok: false, rows: [], sprinkler: false, capacity: null, notes: [], complex: false };
  if (!kS || !kC) { warnings.push("소방시설: 룰셋(law.fire.*)이 없어 판정하지 않았습니다"); return out; }
  if (!floors.length) return out;
  const F = kS.value, CP = kC.value;
  const nTop = floors.length, nB = basement.length;
  const upperA = floors.reduce((s, f) => s + f.area, 0), bA = basement.reduce((s, b) => s + b.area, 0);
  const gfa = upperA + bA;
  const byUse = {};
  for (const f of floors) for (const p of f.uses) byUse[p.use] = (byUse[p.use] || 0) + p.area;
  const has = (list) => Object.keys(byUse).some((u) => list.includes(u));
  const areaOf = (list) => Object.entries(byUse).filter(([u]) => list.includes(u)).reduce((s, [, a]) => s + a, 0);
  const maxB = Math.max(0, ...basement.map((b) => b.area));
  const upperFrom = (k, a) => floors.some((f) => f.k >= k && f.area >= a);
  // 아파트등: 주택으로 쓰는 층수 5층 이상(별표 2 제1호가목)
  const housingFloors = floors.filter((f) => f.uses.some((p) => HOUSING.includes(p.use))).length;
  const aptLike = housingFloors >= F.apartments_floors_ge || has(["apartment_all", "apartment"]);
  const rowLike = !aptLike && has(F.single_detector_uses);
  const kinds = Object.keys(byUse);
  const housingMix = kinds.some((u) => HOUSING.includes(u)) && kinds.some((u) => F.simple_sprinkler.complex_b_uses.includes(u));
  out.complex = kinds.length >= 2;
  // 수용인원(별표 7): 바닥면적 × (1 − 공용 비율) ÷ 1인당 면적
  const net = 1 - (opts.common_ratio ?? 0.15);
  const cap = (list) => Math.round(Object.entries(byUse).filter(([u]) => !list || list.includes(u))
    .reduce((s, [u, a]) => s + a * net / (CP.assembly_uses.includes(u) ? CP.assembly : CP.other), 0));
  out.capacity = cap(null);
  const capAssembly = cap(F.sprinkler.assembly_uses), capSales = cap(F.sprinkler.sales_uses);

  const row = (id, title, status, why, scope = "모든 층") => out.rows.push({ id, title, status, why, scope: status === "no" ? "" : scope });
  // 1. 소화설비
  row("extinguisher", "소화기구", gfa >= F.extinguisher_gfa ? "yes" : "no", `연면적 ${r2(gfa)}㎡ ${gfa >= F.extinguisher_gfa ? "≥" : "<"} ${F.extinguisher_gfa}㎡`);
  if (aptLike || has(["officetel"])) row("kitchen", "주거용 주방자동소화장치", "yes", aptLike ? "아파트등(주택 5층 이상)" : "오피스텔", "모든 층 주방");
  const H = F.hydrant;
  const h1 = gfa >= H.gfa ? `연면적 ${r2(gfa)}㎡ ≥ ${H.gfa}㎡` : maxB >= H.bsmt_floor ? `지하층 ${r2(maxB)}㎡ ≥ ${H.bsmt_floor}㎡` : upperFrom(H.upper_floor_from, H.upper_floor) ? `${H.upper_floor_from}층 이상 층 ${H.upper_floor}㎡ 이상` : null;
  const listU = has(H.list_uses) || out.complex;
  const h2 = !h1 && listU ? (gfa >= H.list_gfa ? `연면적 ${r2(gfa)}㎡ ≥ ${H.list_gfa}㎡` : maxB >= H.list_bsmt_floor ? `지하층 ${r2(maxB)}㎡ ≥ ${H.list_bsmt_floor}㎡` : upperFrom(H.upper_floor_from, H.list_upper_floor) ? `${H.upper_floor_from}층 이상 층 ${H.list_upper_floor}㎡ 이상` : null) : null;
  row("hydrant", "옥내소화전설비", h1 || h2 ? "yes" : "no", h1 || (h2 ? `${h2} (근생·판매·업무·숙박 등 또는 복합건축물)` : `연면적 ${r2(gfa)}㎡, 4층 이상·지하층 바닥면적 기준 미만`));
  const S = F.sprinkler;
  let sp = null, spScope = "모든 층";
  if (nTop >= S.floors_ge) sp = `${nTop}층 ≥ ${S.floors_ge}층`;
  else if (out.complex && gfa >= S.complex_gfa) sp = `복합건축물 연면적 ${r2(gfa)}㎡ ≥ ${S.complex_gfa}㎡`;
  else if (has(S.assembly_uses) && capAssembly >= S.assembly_capacity) sp = `문화·집회·종교·운동시설 수용인원 약 ${capAssembly}명 ≥ ${S.assembly_capacity}명`;
  else if (has(S.sales_uses) && (areaOf(S.sales_uses) >= S.sales_area || capSales >= S.sales_capacity)) sp = `판매·운수시설 ${r2(areaOf(S.sales_uses))}㎡ / 수용인원 약 ${capSales}명`;
  else if (has(S.care_uses) && areaOf(S.care_uses) >= S.care_area) sp = `의료·숙박시설 ${r2(areaOf(S.care_uses))}㎡ ≥ ${S.care_area}㎡`;
  else if (maxB >= S.floor_area || upperFrom(S.floor_from, S.floor_area)) { sp = `지하층 또는 ${S.floor_from}층 이상 층 바닥면적 ${S.floor_area}㎡ 이상`; spScope = "해당 층"; }
  row("sprinkler", "스프링클러설비", sp ? "yes" : "no", sp || `${nTop}층, 용도·면적 기준 미만`, spScope);
  out.sprinkler = !!sp && spScope === "모든 층";
  const SS = F.simple_sprinkler;
  let ssp = null;
  if (rowLike) ssp = "연립·다세대주택(주택전용 간이스프링클러)";
  else if (areaOf(["neighborhood_1", "neighborhood_2"]) >= SS.neighborhood_area) ssp = `근린생활시설 ${r2(areaOf(["neighborhood_1", "neighborhood_2"]))}㎡ ≥ ${SS.neighborhood_area}㎡`;
  else if (has(["lodging", "lodging_general"]) && areaOf(["lodging", "lodging_general"]) >= SS.lodging_min && areaOf(["lodging", "lodging_general"]) < SS.lodging_max) ssp = "숙박시설 300㎡ 이상 600㎡ 미만";
  else if (housingMix && gfa >= SS.complex_b_gfa) ssp = `근생·판매·업무·숙박·위락 + 주택 복합건축물 연면적 ${r2(gfa)}㎡ ≥ ${SS.complex_b_gfa}㎡`;
  if (ssp) row("simple_sprinkler", "간이스프링클러설비", out.sprinkler ? "no" : "yes", out.sprinkler ? `${ssp} → 스프링클러를 두므로 면제(별표 5)` : ssp + (has(["neighborhood_1"]) ? " · 의원 입원실·산후조리원 등은 직접 확인" : ""));
  const WS = F.water_spray;
  if (parkingInside >= WS.parking_area) {
    const exc = rowLike && units != null && units < WS.except_housing_units_lt;
    row("water_spray", "물분무등소화설비(주차장)", exc ? "no" : sp ? "no" : "yes", exc ? `50세대 미만 연립·다세대 제외` : `건물 안 주차 ${r2(parkingInside)}㎡ ≥ ${WS.parking_area}㎡${sp ? " → 스프링클러를 두면 면제(별표 5)" : ""}`, "주차장 부분");
  }
  const g12 = floors.filter((f) => f.k <= 2).reduce((s, f) => s + f.area, 0);
  if (g12 >= F.outdoor_hydrant.floors12_area && !aptLike) row("outdoor_hydrant", "옥외소화전설비", "yes", `지상 1·2층 합계 ${r2(g12)}㎡`);
  // 2. 경보설비
  const D = F.detection;
  let det = null;
  if (has(D.all_uses) || aptLike) det = "아파트등·기숙사·숙박시설";
  else if (nTop >= D.floors_ge) det = `${nTop}층 ≥ ${D.floors_ge}층`;
  else if ((has(D.g600_uses) || out.complex) && gfa >= D.g600) det = `근생·의료·위락·장례·복합건축물 연면적 ${r2(gfa)}㎡ ≥ ${D.g600}㎡`;
  else if (has(D.g1000_uses) && gfa >= D.g1000) det = `연면적 ${r2(gfa)}㎡ ≥ ${D.g1000}㎡`;
  else if (has(D.g2000_uses) && gfa >= D.g2000) det = `교육연구·수련시설 연면적 ${r2(gfa)}㎡ ≥ ${D.g2000}㎡`;
  else if (parkingInside >= D.bsmt_parking && bA > 0) det = `지하 주차 ${r2(parkingInside)}㎡ ≥ ${D.bsmt_parking}㎡`;
  row("detection", "자동화재탐지설비", det ? "yes" : "no", det || "용도·연면적 기준 미만");
  if (det && has(F.visual_alarm_uses)) row("visual", "시각경보기", "yes", "자동화재탐지설비 대상 중 근생·판매·업무·숙박 등");
  if (!det) {
    const al = gfa >= F.alarm.gfa ? `연면적 ${r2(gfa)}㎡ ≥ ${F.alarm.gfa}㎡` : maxB >= F.alarm.bsmt_floor ? `지하층 ${r2(maxB)}㎡ ≥ ${F.alarm.bsmt_floor}㎡` : null;
    if (al) row("alarm", "비상경보설비", rowLike ? "no" : "yes", rowLike ? `${al} → 연동형 단독경보형 감지기로 면제(별표 5)` : al);
    if (rowLike) row("single_detector", "단독경보형 감지기(연동형)", "yes", "연립·다세대주택");
  }
  const B = F.broadcast;
  const bc = gfa >= B.gfa ? `연면적 ${r2(gfa)}㎡ ≥ ${B.gfa}㎡` : nTop >= B.floors_ge ? `${nTop}층 ≥ ${B.floors_ge}층` : nB >= B.bsmt_floors_ge ? `지하 ${nB}층` : null;
  row("broadcast", "비상방송설비", bc ? "yes" : "no", bc || `연면적 ${r2(gfa)}㎡, ${nTop}층`);
  // 3. 피난구조설비
  const ev = F.evac_device;
  const evR = Math.min(nTop, ev.to_floor) > ev.from_floor ? `${ev.from_floor}~${Math.min(nTop, ev.to_floor)}층` : `${ev.from_floor}층`;
  row("evac_device", "피난기구(완강기 등)", nTop >= ev.from_floor ? "yes" : "no", nTop >= ev.from_floor ? `${evR} (1·2층, 11층 이상 층은 제외)` : `${ev.from_floor}층 미만`, evR);
  row("exit_light", "유도등·유도표지", "yes", "모든 특정소방대상물");
  const EL = F.emergency_light;
  const el = nTop + nB >= EL.floors_incl_bsmt && gfa >= EL.gfa ? `지하 포함 ${nTop + nB}층, 연면적 ${r2(gfa)}㎡` : maxB >= EL.bsmt_floor ? `지하층 ${r2(maxB)}㎡ ≥ ${EL.bsmt_floor}㎡` : null;
  row("emergency_light", "비상조명등", el ? "yes" : "no", el || "기준 미만", el && el.startsWith("지하층") ? "지하층" : "모든 층");
  // 4. 소화용수
  row("water_supply", "상수도소화용수설비", gfa >= F.water_supply.gfa ? "yes" : "no", `연면적 ${r2(gfa)}㎡ ${gfa >= F.water_supply.gfa ? "≥" : "<"} ${F.water_supply.gfa}㎡`);
  // 5. 소화활동설비
  const SM = F.smoke;
  let smk = null;
  if (egress?.ok && (egress.stairs.kind === "special" || egress.elevators.emergency || egress.elevators.evacuation))
    smk = `${egress.stairs.kind === "special" ? "특별피난계단 부속실" : ""}${egress.elevators.emergency ? `${egress.stairs.kind === "special" ? "·" : ""}비상용승강기 승강장` : ""}${egress.elevators.evacuation ? "·피난용승강기 승강장" : ""}`;
  if (smk && aptLike && opts.open_corridor) smk = null;
  row("smoke", "제연설비", smk ? "yes" : "no", smk || `특별피난계단·비상용승강기 없음 (지하층에 근생·판매 등 ${SM.bsmt_uses_area}㎡ 이상이면 해당, 지하는 주차로 봄)`, smk ? "부속실·승강장" : "");
  const SP = F.standpipe;
  const stp = nTop >= SP.floors_ge && gfa >= SP.gfa ? `${nTop}층, 연면적 ${r2(gfa)}㎡ ≥ ${SP.gfa}㎡` : nTop + nB >= SP.floors_incl_bsmt ? `지하 포함 ${nTop + nB}층 ≥ ${SP.floors_incl_bsmt}층` : nB >= SP.bsmt_floors_ge && bA >= SP.bsmt_area ? `지하 ${nB}층, 지하 ${r2(bA)}㎡` : null;
  row("standpipe", "연결송수관설비", stp ? "yes" : "no", stp || `지하 포함 ${nTop + nB}층, 연면적 ${r2(gfa)}㎡`);
  const SC = F.sprinkler_conn;
  const scn = areaOf(["sales", "transport", "logistics"]) >= SC.sales_area ? "판매·운수시설 1,000㎡ 이상" : bA >= SC.bsmt_area && !sp ? `지하층 합계 ${r2(bA)}㎡ ≥ ${SC.bsmt_area}㎡ (피난층 지하 제외)` : null;
  if (scn) row("sprinkler_conn", "연결살수설비", "yes", scn, "해당 부분");
  const O = F.outlet;
  const out11 = nTop >= O.floors_ge ? `${O.floors_ge}층 이상 층` : nB >= O.bsmt_floors_ge && bA >= O.bsmt_area ? "지하층" : null;
  row("outlet", "비상콘센트설비", out11 ? "yes" : "no", out11 ? `${nTop}층${nB ? `, 지하 ${nB}층` : ""}` : `${nTop}층 < ${O.floors_ge}층`, out11 || "");
  const R = F.radio;
  const rd = nTop >= R.floors_ge ? `${R.from_floor}층 이상 층` : bA >= R.bsmt_area || (nB >= R.bsmt_floors_ge && bA >= R.bsmt_area2) ? "지하층" : null;
  if (rd) row("radio", "무선통신보조설비", "yes", rd, rd);

  for (const r of out.rows) trace.push({ label: `소방: ${r.title}`, value: null, note: `${r.status === "yes" ? "설치" : r.status === "check" ? "확인" : "해당 없음"}${r.scope ? " (" + r.scope + ")" : ""} · ${r.why}`,
    sources: srcOf(kS), verification: kS.verification?.status ?? null, key: `fire_${r.id}` });
  out.notes.push(`수용인원은 바닥면적에서 복도·계단·화장실 ${Math.round((1 - net) * 100)}%를 빼고 1인당 ${CP.other}㎡(집회·운동·종교 ${CP.assembly}㎡)로 어림(별표 7, 가정)`);
  out.notes.push("무창층·특수가연물·전기실 크기·주방 후드 등은 판정하지 않았습니다");
  if (out.complex) out.notes.push("용도가 둘 이상이라 복합건축물로 봤습니다. 주된 용도의 부수 용도면 복합건축물이 아닙니다(별표 2 제30호)");
  out.ok = true;
  return out;
}

// 인접대지경계선 1.5m 이내 창호 → 방화유리창호(피난방화규칙 제24조⑫, 영 제61조②③). 스프링클러 헤드가 창호 60cm 이내면 면제.
// 대상: 3층 이상 또는 높이 9m 이상, 의료·교육연구·노유자·수련, 1층 필로티 주차, 공장·창고·자동차 관련, 상업지역 근생 등 2천㎡ 이상.
export function windowTargets({ floorsN, height, uses, zone, pilotisParking = false, constantFull, trace = [] }) {
  const k = constantFull("law.fire.window_boundary");
  if (!k) return null;
  const V = k.value, T = V.targets, why = [];
  if (floorsN >= T.floors_ge) why.push(`${floorsN}층 ≥ ${T.floors_ge}층`);
  else if (height != null && height >= T.height_ge) why.push(`높이 ${r2(height)}m ≥ ${T.height_ge}m`);
  const hit = uses.filter((u) => T.uses.includes(u.use)).map((u) => u.use);
  if (hit.length) why.push(`용도 ${hit.join("·")}`);
  if (pilotisParking && T.pilotis_parking) why.push("1층 필로티 주차");
  const C = T.commercial;
  if (C && C.zones.includes(zone)) {
    const a = uses.filter((u) => C.uses.includes(u.use)).reduce((s, u) => s + (u.area || 0), 0);
    if (a >= C.area_ge) why.push(`상업지역 근생 등 ${r2(a)}㎡ ≥ ${C.area_ge}㎡`);
  }
  const out = { applies: why.length > 0, why, distance: V.distance, sprinkler_head: V.sprinkler_head, glazing: V.glazing,
    sources: srcOf(k), verification: k.verification?.status ?? null };
  trace.push({ label: "방화유리창호 대상(인접대지경계선 가까운 창호)", value: out.applies ? V.distance : null, unit: out.applies ? "m 이내" : "",
    note: out.applies ? `${why.join(", ")} → 인접대지경계선에서 ${V.distance}m 이내 창호는 방화유리(${V.glazing}). 스프링클러 헤드가 창호 ${V.sprinkler_head * 100}cm 이내면 일반 창호 가능`
      : "영 제61조② 대상 아님", sources: out.sources, verification: out.verification, key: "fire_window" });
  return out;
}

// 층 평면(MultiPolygon)과 인접 대지경계선(도로가 아닌 변) 사이 최소 거리. 1.5m보다 가까운 층·변을 돌려준다.
export function checkWindows(floors, pts, edgesMeta, wt) {
  if (!wt?.applies || !floors?.length) return null;
  const n = pts.length;
  const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  const edges = [];
  for (let i = 0; i < n; i++) if (edgesMeta[i]?.type !== "road") edges.push({ i, label: edgesMeta[i]?.label ?? String(i + 1), a: pts[i], b: pts[(i + 1) % n] });
  const rows = [];
  for (const e of edges) {
    let best = null;
    for (const f of floors) {
      const rings = (f.plate || []).flat();
      if (!rings.length) continue;
      let d = Infinity;
      for (const rg of rings) for (let j = 0; j < rg.length - 1; j++) {
        d = Math.min(d, segD(rg[j], e.a, e.b), segD(e.a, rg[j], rg[j + 1]), segD(e.b, rg[j], rg[j + 1]));
      }
      if (!best || d < best.d - 1e-9) best = { d, k: f.k };
      if (d < wt.distance - 1e-6) (e.close ||= []).push(f.k);
    }
    if (best) rows.push({ edge: e.label, i: e.i, d: r2(best.d), k: best.k, close: e.close || [] });
  }
  const close = rows.filter((r) => r.close.length);
  return { rows, close, ok: !close.length, distance: wt.distance };
}
