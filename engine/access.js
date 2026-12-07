// P4.6 장애인 편의시설: 편의법 시행령 별표 1(대상시설)·별표 2(종류)와 시행규칙 별표 1(치수)로
// 대상 여부, 계단·승강기·주차구역 의무 여부, 코어에 넣을 장애인용 승강기·계단 치수를 정한다.
// 값은 초안 팩 constants(law.access.targets, law.access.dims)에서 읽는다.
//
// uses: [{use, area, units:[{n}]}], floorsN: 지상 층수, gfa: 연면적, parking: 법정 주차대수, opts: { parking_ratio(%), means: "elevator"|"stair" }

const r2 = (x) => Math.round(x * 100) / 100;
const srcOf = (k) => (k?.sources || []).map((s) => `${s.law} ${s.article}`);

export function computeAccess({ uses, floorsN, gfa, parking = null, opts = {}, constantFull, trace = [], warnings = [] }) {
  const kT = constantFull("law.access.targets"), kD = constantFull("law.access.dims");
  const out = { ok: false, rows: [], target: "no", elevator: false, stair: null, parking: null, facilities: [], notes: [] };
  if (!kT || !kD) { warnings.push("장애인 편의시설: 룰셋(law.access.*)이 없어 판정하지 않았습니다"); return out; }
  const T = kT.value, D = kD.value;
  const rank = { no: 0, check: 1, yes: 2 };
  let housingOnly = true, publicTarget = false;
  for (const u of uses) {
    const t = T.uses[u.use];
    const units = (u.units || []).reduce((s, x) => s + (Number(x.n) || 0), 0) || null;
    let st = "no", why = "편의시설 설치 대상 아님(별표 1에 없는 용도)";
    if (t) {
      st = t.status; why = t.note || "";
      if (t.area_ge && u.area != null) { st = u.area >= t.area_ge ? "yes" : "no"; why = `해당 용도 ${r2(u.area)}㎡ ${u.area >= t.area_ge ? "≥" : "<"} ${t.area_ge}㎡`; }
      if (t.units_ge) { st = units == null ? "check" : units >= t.units_ge ? "yes" : "no"; why = units == null ? `${t.units_ge}세대 이상만 대상(세대수 입력 필요)` : `${units}세대 ${units >= t.units_ge ? "≥" : "<"} ${t.units_ge}세대`; }
    }
    out.rows.push({ use: u.use, status: st, why, stair: st !== "no" ? t?.stair : null, parking: st !== "no" ? t?.parking : null });
    if (rank[st] > rank[out.target]) out.target = st;
    if (st !== "no" && !t.housing) { housingOnly = false; publicTarget = true; }
  }
  // 여러 용도: 대상인 용도 중 의무가 하나라도 있으면 의무, 확인 필요한 용도만 의무면 "확인"
  const lvl = (k) => { const on = out.rows.filter((r) => r.status !== "no"); return on.some((r) => r.status === "yes" && r[k] === "의무") ? "의무" : on.some((r) => r[k] === "의무") ? "확인" : on.length ? "권장" : null; };
  let stairLvl = lvl("stair");
  const parkLvl = lvl("parking");
  if (out.target === "no") {
    out.ok = true;
    trace.push({ label: "편의: 설치 대상", value: null, note: "해당 없음", sources: srcOf(kT), verification: kT.verification?.status ?? null, key: "access_target" });
    return out;
  }
  // 계단·승강기(별표 2 제3호가목(6)): 공공건물·공중이용시설 6층 이상·연면적 2천㎡ 이상이면 장애인용 승강기 등 의무
  const PE = T.public_elevator;
  const big = publicTarget && floorsN >= PE.floors_ge && gfa >= PE.gfa_ge;
  if (big) stairLvl = "의무";
  const multi = floorsN >= 2;
  const means = opts.means || "elevator";
  out.stair = { level: multi ? stairLvl : null, big, means };
  out.elevator = multi && stairLvl === "의무" && (big || means === "elevator");
  // 주차구역
  if (parking != null) {
    const ratio = opts.parking_ratio != null ? opts.parking_ratio / 100 : null;
    const need = parking >= T.parking_min_total;
    out.parking = { level: parkLvl, total: parking, required: need, ratio, ratio_src: opts.parking_ratio_src ?? null, count: need && ratio != null ? Math.ceil(parking * ratio - 1e-9) : null };
  }
  const F = (id, title, level, detail) => out.facilities.push({ id, title, level, detail });
  F("approach", "주출입구 접근로", "의무", `유효폭 ${D.approach_width}m 이상, 기울기 ${D.approach_slope}`);
  F("entrance", "주출입구 높이차이 제거·출입문", "의무", `출입문 유효폭 ${D.door_width_new}m(신축)`);
  F("corridor", "복도", housingOnly ? "권장" : "의무·권장(용도별)", `유효폭 ${D.corridor_width}m 이상(양옆 거실 ${D.corridor_width_double}m)`);
  if (multi) F("vertical", "계단 또는 장애인용 승강기", stairLvl + (big ? " (6층·2천㎡ 이상: 승강기·리프트·경사로)" : ""),
    out.elevator || means === "elevator" ? `승강기 내부 ${D.elevator_cabin_new.join("×")}m(신축), 승강장 전면 ${D.elevator_lobby.join("×")}m, 문 ${D.elevator_door_new}m`
      : `계단 유효폭 ${D.stair_width}m, 디딤판 ${D.stair_tread_min}m 이상, 챌면 ${D.stair_riser_max}m 이하`);
  if (out.parking) F("parking", "장애인전용주차구역", out.parking.required ? out.parking.level : "해당 없음(10대 미만)",
    out.parking.required ? `${out.parking.count != null ? `${out.parking.count}면 (${parking}대 × ${r2(out.parking.ratio * 100)}%)` : "비율 입력 필요(주차장법령·조례)"}, 1면 ${D.parking_stall.join("×")}m, 통로 ${D.parking_path_width}m` : `법정 ${parking}대`);
  if (!housingOnly) F("toilet", "장애인용 화장실", "의무·권장(용도별)", `대변기 칸 ${D.toilet_stall_new.join("×")}m(신축), 전면 ${D.toilet_turn.join("×")}m`);
  if (uses.some((u) => ["lodging", "lodging_general", "dormitory", "student_dormitory"].includes(u.use))) F("rooms", "장애인용 객실·침실", "의무", `전체의 ${T.rooms_ratio * 100}% 이상(관광숙박 ${T.rooms_ratio_tourism * 100}%)`);

  const TXT = { yes: "대상", check: "확인 필요", no: "아님" };
  trace.push({ label: "편의: 설치 대상", value: null, note: out.rows.map((r) => `${r.use} ${TXT[r.status]}${r.why ? " (" + r.why + ")" : ""}`).join(" · "),
    sources: srcOf(kT), verification: kT.verification?.status ?? null, key: "access_target" });
  for (const f of out.facilities) trace.push({ label: `편의: ${f.title}`, value: null, note: `${f.level} · ${f.detail}`,
    sources: f.id === "vertical" || f.id === "parking" ? [...srcOf(kT), ...srcOf(kD)] : srcOf(kD), verification: kD.verification?.status ?? null, key: `access_${f.id}` });
  if (out.elevator) out.notes.push("코어에 장애인용 승강기 1대 이상을 넣었습니다(승강로 크기 가정 안에 내부 1.6×1.35m가 들어감)");
  if (multi && stairLvl === "의무" && means === "stair" && !big) out.notes.push(`승강기 대신 계단으로 하면 계단 폭 ${D.stair_width}m·디딤판 ${D.stair_tread_min}m를 피난 계단에 씁니다`);
  if (out.parking?.required && out.parking.ratio == null) out.notes.push("장애인전용주차구역 비율(주차장법 시행령·조례 2~4%)은 원문을 받지 않아 직접 입력합니다");
  out.ok = true;
  return out;
}
