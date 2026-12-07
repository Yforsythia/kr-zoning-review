// P4.6 코어·피난: 층별 바닥면적과 용도로 직통계단 개수, 피난계단·특별피난계단, 계단 폭·단 치수, 승강기 대수를 정하고
// 그 결과로 코어(계단실·승강기·부속실·승강장) 크기를 잡는다. 법 기준값은 초안 팩 constants(law.egress.*, law.elevator.rules)에서 읽는다.
// 법에 없는 치수(단높이·단너비, 승강로 크기, 벽 두께)는 설계 가정값이며 opts로 바꿀 수 있다.
//
// floors: [{k, area, top, bottom}] 지상층(1층부터), basement: [{k:-1, area}, ...]
// opts = { fireproof(주요구조부 내화, 기본 true), sprinkler, units_per_floor, open_corridor(갓복도), passenger(승용 대수, null=자동),
//          stair_width(수동), riser, tread, wall, car_w, car_d, living_ratio(거실 비율, 기본 = 1 − 코어/바닥) }

const r2 = (x) => Math.round(x * 100) / 100;
const srcOf = (k) => (k?.sources || []).map((s) => `${s.law} ${s.article}`);
const HOUSING = ["apartment_all", "apartment", "row_house", "multi_family", "dormitory", "urban_lifestyle_apt", "student_dormitory", "multi_household", "detached_house"];
const APT = ["apartment_all", "apartment"];

export const EGRESS_DEFAULT = { fireproof: true, sprinkler: false, units_per_floor: null, open_corridor: false, passenger: null,
  stair_width: null, riser: 0.18, tread: 0.26, wall: 0.2, rail: 0, gap: 0.1, landing: null, grid: null, car_w: 2.3, car_d: 2.4, access_elevator: false, access_stair: null, access_target: false, access_cars: null, exclude: null, stair_type: "u",
  elevator_mode: "auto", access_mode: "auto" };
export const STAIR_TYPES = { u: "ㄷ자(되돌아)", straight: "일자", l: "ㄱ자(꺾음)" };
const flips = (fl) => fl + 1;  // 일자: 아래·위 계단참 + 중간(fl−1)

// 용도를 층에 나눈다: 비주거 용도를 아래층부터, 주거는 위층. 바닥면적을 안 준 용도는 남은 면적을 고르게 나눈다.
export function allocateUses(floors, uses) {
  const total = floors.reduce((s, f) => s + f.area, 0);
  const given = uses.reduce((s, u) => s + (u.area || 0), 0);
  const blanks = uses.filter((u) => !(u.area > 0)).length;
  const share = blanks ? Math.max(0, total - given) / blanks : 0;
  const order = [...uses].sort((a, b) => HOUSING.includes(a.use) - HOUSING.includes(b.use));
  const queue = order.map((u) => ({ use: u.use, left: u.area > 0 ? u.area : share }));
  return floors.map((f) => {
    let room = f.area; const parts = [];
    while (room > 1e-6 && queue.length) {
      const q = queue[0], a = Math.min(room, q.left);
      if (a > 1e-6) parts.push({ use: q.use, area: a });
      q.left -= a; room -= a;
      if (q.left <= 1e-6) queue.shift();
    }
    if (room > 1e-6) { const last = parts[parts.length - 1] || { use: order[order.length - 1]?.use, area: 0 }; if (!parts.length) parts.push(last); last.area += room; }
    return { ...f, uses: parts };
  });
}

// 계단 한 개소의 계단실 크기. type: "u" ㄷ자(되돌아 올라가는 2개 단, 가운데 틈 0.1m, 기본), "straight" 일자(한 방향, 높이 landingEvery마다 계단참),
// "l" ㄱ자(두 단을 직각으로 꺾음, 꺾인 곳 계단참). 계단실은 직사각형으로 보고 ㄱ자의 안쪽 빈 곳도 계단실에 넣는다(가정).
// width = 계단 유효너비(난간 안쪽), rail = 난간 두께(한쪽, 계단 한 줄 양옆), gap = 계단과 계단 사이 여유(시공, ㄷ자),
// landing = 계단참 깊이(없으면 유효너비와 1.2m 중 큰 값), wall = 계단실 벽 두께
export function stairBox({ width, floorHeight, riser, tread, wall, landingEvery = 3, special = false, vestibule = 3, type = "u", rail = 0, gap = 0.1, landing: landingIn = null }) {
  const n = Math.ceil(floorHeight / riser - 1e-9);
  const rise = floorHeight / n;
  const landingMin = Math.max(width, 1.2);
  const landing = landingIn != null && landingIn > 0 ? landingIn : landingMin;
  const fw = width + 2 * rail; // 계단 한 줄이 차지하는 폭(유효너비 + 양옆 난간)
  let perFlight, run, run2 = null, innerW, d0, extraLanding = false, flights;
  if (type === "straight") {
    // 일자: 층 사이에 높이 landingEvery마다 중간 계단참, 아래·위 계단참 포함
    flights = Math.max(1, Math.ceil(floorHeight / landingEvery - 1e-9));
    perFlight = Math.ceil(n / flights);
    run = (n - flights) * tread;
    innerW = fw; d0 = run + (flights - 1) * landing + 2 * landing;
  } else if (type === "l") {
    flights = 2;
    perFlight = Math.ceil(n / 2);
    run = (perFlight - 1) * tread; run2 = (n - perFlight - 1) * tread;
    extraLanding = rise * perFlight > landingEvery + 1e-9;
    innerW = fw + run2 + landing; d0 = landing + run + fw + (extraLanding ? landing : 0);
  } else {
    flights = 2;
    perFlight = Math.ceil(n / 2);
    run = (perFlight - 1) * tread;
    innerW = 2 * fw + gap;
    // 한 단(flight) 높이가 계단참 간격을 넘으면 중간 계단참을 한 번 더 둔다(가정)
    extraLanding = rise * perFlight > landingEvery + 1e-9;
    d0 = run + 2 * landing + (extraLanding ? landing : 0);
  }
  let w = innerW + 2 * wall, d = d0 + 2 * wall, vest = null;
  if (special) {
    const vd = Math.max(1.2, vestibule / innerW);
    vest = { w: r2(innerW), d: r2(vd), area: r2(innerW * vd) };
    d += vd + wall;
  }
  const formula = type === "straight" ? `가로 = 유효 ${r2(width)} + 난간 ${r2(rail)}×2 + 벽 ${r2(wall)}×2`
    : type === "l" ? `가로 = 계단 한 줄 ${r2(fw)} + 둘째 단 길이 ${r2(run2)} + 계단참 ${r2(landing)} + 벽 ${r2(wall)}×2`
    : `가로 = (유효 ${r2(width)} + 난간 ${r2(rail)}×2)×2 + 계단 사이 ${r2(gap)} + 벽 ${r2(wall)}×2`;
  const formulaD = type === "straight" ? `세로 = 디딤 ${r2(run)} + 계단참 ${r2(landing)}×${flips(flights)} + 벽 ${r2(wall)}×2`
    : type === "l" ? `세로 = 계단참 ${r2(landing)} + 디딤 ${r2(run)} + 계단 한 줄 ${r2(fw)}${extraLanding ? ` + 중간 계단참 ${r2(landing)}` : ""} + 벽 ${r2(wall)}×2`
    : `세로 = 디딤 ${r2(run)}(${perFlight - 1}단×${r2(tread)}) + 계단참 ${r2(landing)}×${extraLanding ? 3 : 2} + 벽 ${r2(wall)}×2`;
  return { type: STAIR_TYPES[type] ? type : "u", width, rail, gap, wall, landing_min: r2(landingMin), landing_short: landing < landingMin - 1e-9, formula, formula_d: formulaD, flights, risers: n, rise: Math.round(rise * 1000) / 1000, tread, per_flight: perFlight, run: r2(run), run2: run2 != null ? r2(run2) : null, landing: r2(landing), extra_landing: extraLanding,
    inner: { w: r2(innerW), d: r2(d0) }, w: r2(w), d: r2(d), area: r2(w * d), vestibule: vest };
}

export function computeEgress({ floors, basement = [], uses, opts = {}, constantFull, trace = [], warnings = [], floorHeights = {} }) {
  const o = { ...EGRESS_DEFAULT, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== "" && v != null)) };
  const kD = constantFull("law.egress.direct_stair"), kE = constantFull("law.egress.escape_stair"), kS = constantFull("law.egress.stair_dims"), kL = constantFull("law.elevator.rules");
  const out = { ok: false, opts: o, floors: [], direct: null, stairs: null, elevators: null, core: null, rows: [], notes: [] };
  if (!kD || !kE || !kS || !kL) { warnings.push("코어·피난: 룰셋(law.egress.*, law.elevator.rules)이 없어 계산하지 않았습니다"); return out; }
  if (!floors.length) return out;
  const D = kD.value, E = kE.value, SD = kS.value, L = kL.value;
  const row = (id, label, value, k, note, extra = {}) => {
    out.rows.push({ id, label, value, note, sources: srcOf(k), verification: k?.verification?.status ?? null, ...extra });
    trace.push({ label: `피난: ${label}`, value: typeof value === "number" ? value : null, note: [typeof value === "number" ? "" : value, note].filter(Boolean).join(" · "),
      sources: srcOf(k), verification: k?.verification?.status ?? null, key: `egress_${id}`, ...(extra.manual_input ? { manual_input: true } : {}) });
  };

  const isApt = uses.some((u) => APT.includes(u.use));
  const fl = allocateUses(floors, uses);
  const bs = basement.map((b) => ({ ...b, uses: [{ use: "parking", area: b.area }] }));
  const nTop = fl.length;
  const height = fl[nTop - 1].top;

  // 거실 면적: 바닥면적 − 코어(1차는 코어 없이, 2차에 코어를 빼고 다시 판정)
  const judge = (coreArea) => {
    const living = (f) => Math.max(0, f.area - coreArea);
    const useLiving = (f, list) => f.uses.filter((p) => list === "*" || list.includes(p.use)).reduce((s, p) => s + p.area * living(f) / Math.max(f.area, 1e-9), 0);
    // 직통계단 2개소 (영 제34조②)
    let two = null;
    const covered = D.two_stairs.filter((t) => Array.isArray(t.uses)).flatMap((t) => t.uses);
    for (const t of D.two_stairs) {
      if (t.basement) { for (const b of bs) if (b.area >= t.area_ge) { two ||= { item: t.item, floor: b.k, area: r2(b.area), note: "지하층 바닥면적을 거실로 봄(가정, 주차장이면 직접 확인)" }; } continue; }
      for (const f of fl) {
        if (f.k < t.min_floor) continue;
        const a = t.uses === "*" ? f.uses.filter((p) => !covered.includes(p.use)).reduce((s, p) => s + p.area * living(f) / Math.max(f.area, 1e-9), 0) : useLiving(f, t.uses);
        if (a < t.area_ge) continue;
        if (t.except_units_per_floor_le && o.units_per_floor != null && o.units_per_floor <= t.except_units_per_floor_le &&
          f.uses.every((p) => !["officetel"].includes(p.use))) continue;
        two ||= { item: t.item, floor: f.k, area: r2(a) };
      }
    }
    return { two, living };
  };

  // 피난계단·특별피난계단 (영 제35조)
  const upper5 = fl.filter((f) => f.k >= E.escape_from_floor);
  const upper5Area = upper5.reduce((s, f) => s + f.area, 0);
  const specialFrom = isApt ? E.special_from_floor_apt : E.special_from_floor;
  let kind = "normal", kindWhy = "4층 이하";
  if (upper5.length || bs.some((b) => b.k <= E.escape_basement_le)) {
    kind = "escape"; kindWhy = upper5.length ? `${E.escape_from_floor}층 이상 층` : `지하 ${-E.escape_basement_le}층 이하 층`;
    if (o.fireproof && upper5.length && !bs.some((b) => b.k <= E.escape_basement_le) && upper5Area <= E.escape_exempt_fireproof_area_le) {
      kind = "normal"; kindWhy = `내화구조, ${E.escape_from_floor}층 이상 바닥면적 합계 ${r2(upper5Area)}㎡ ≤ ${E.escape_exempt_fireproof_area_le}㎡`;
    }
  }
  const specialFloors = fl.filter((f) => f.k >= specialFrom && f.area >= E.special_floor_area_ge);
  const specialBs = bs.filter((b) => b.k <= E.special_basement_le && b.area >= E.special_floor_area_ge);
  let special = (specialFloors.length || specialBs.length) && !(isApt && o.open_corridor);
  if (special) { kind = "special"; kindWhy = specialFloors.length ? `${specialFrom}층 이상 층(바닥면적 ${E.special_floor_area_ge}㎡ 이상)` : `지하 ${-E.special_basement_le}층 이하 층`; }
  else if ((specialFloors.length || specialBs.length) && isApt && o.open_corridor) kindWhy += " · 갓복도식 공동주택이라 특별피난계단 제외";
  const salesSpecial = E.special_sales_one && upper5.some((f) => f.uses.some((p) => p.use === "sales"));

  // 추가 피난계단 (영 제35조⑤)
  const extraArea = upper5.reduce((s, f) => s + f.uses.filter((p) => E.extra_uses.includes(p.use)).reduce((t, p) => t + p.area, 0), 0);
  const extra = extraArea > E.extra_per_area ? Math.ceil((extraArea - E.extra_per_area) / E.extra_per_area) : 0;

  // 계단 폭 (규칙 제15조②)
  const widthOf = (living) => {
    const uses2 = fl.flatMap((f) => f.uses.map((p) => p.use));
    if (uses2.includes("school")) return { w: SD.school_mid.width, why: "학교(중·고등학교 기준)" };
    if (uses2.some((u) => SD.assembly_sales_uses.includes(u))) return { w: SD.assembly_sales_width, why: "문화·집회·관람·판매시설" };
    const upperMax = Math.max(0, ...fl.filter((f) => f.k >= 2).map(living));
    const bMax = Math.max(0, ...bs.map((b) => b.area));
    if (upperMax >= SD.upper_living_area_ge) return { w: SD.wide_width, why: `윗층 거실 ${r2(upperMax)}㎡ ≥ ${SD.upper_living_area_ge}㎡` };
    if (bMax >= SD.basement_living_area_ge) return { w: SD.wide_width, why: `지하층 거실 ${r2(bMax)}㎡ ≥ ${SD.basement_living_area_ge}㎡` };
    return { w: SD.other_width, why: "그 밖의 계단" };
  };

  // 승강기 (법 제64조, 영 제89~91조, 설비규칙 제9·10조)
  const gfa = fl.reduce((s, f) => s + f.area, 0);
  const passReq = nTop >= L.passenger_floors_ge && gfa >= L.passenger_gfa_ge;
  // 대수(설비규칙 별표 1의2): 6층 이상 거실면적 합계를 호별로 모아 계산, 여러 호면 비고2 두 방법 중 적은 대수
  const kP = constantFull("law.elevator.passenger_count");
  const above31 = fl.filter((f) => f.top > L.emergency_height_gt);
  const a31max = Math.max(0, ...above31.map((f) => f.area)), a31sum = above31.reduce((s, f) => s + f.area, 0);
  let emergency = 0, emWhy = `높이 ${r2(height)}m ≤ ${L.emergency_height_gt}m`;
  if (height > L.emergency_height_gt) {
    if (a31sum <= L.emergency_exempt_upper_area_le) emWhy = `${L.emergency_height_gt}m 넘는 층 바닥면적 합계 ${r2(a31sum)}㎡ ≤ ${L.emergency_exempt_upper_area_le}㎡ → 면제`;
    else { emergency = a31max <= L.emergency_base_area ? 1 : 1 + Math.ceil((a31max - L.emergency_base_area) / L.emergency_step_area); emWhy = `${L.emergency_height_gt}m 넘는 층 최대 바닥면적 ${r2(a31max)}㎡`; }
  }
  const evac = nTop >= L.evacuation_highrise_floors_ge || height >= L.evacuation_highrise_height_ge ? 1 : 0;
  // 승용 대수는 코어를 뺀 6층 이상 층의 거실 바닥면적 합계로 센다(별표 1의2, area_basis). 코어 크기와 함께 되풀이해 맞춘다.
  const passOf = (coreA) => {
  let passCalc = null, passWhy = "";
  if (passReq && kP) {
    const P = kP.value;
    const grpOf = (use) => P.groups.find((g) => Array.isArray(g.uses) && g.uses.includes(use)) || P.groups.find((g) => g.uses === "*");
    const cnt = (g, a) => a <= 0 ? 0 : g.base + (a > P.base_area ? Math.ceil((a - P.base_area) / g.step - 1e-9) : 0);
    const byG = new Map();
    for (const f of fl) if (f.k >= 6) for (const p of f.uses) {
      const g = grpOf(p.use); byG.set(g, (byG.get(g) || 0) + p.area * Math.max(0, f.area - coreA) / Math.max(f.area, 1e-9));
    }
    const sumA = [...byG.values()].reduce((s, a) => s + a, 0);
    const a1 = [...byG].reduce((s, [g, a]) => s + cnt(g, a), 0);
    const strong = [...byG.keys()].sort((x, y) => x.item - y.item)[0];
    passCalc = byG.size > 1 ? Math.min(a1, cnt(strong, sumA)) : a1;
    passWhy = `6층 이상 거실 ${r2(sumA)}㎡ → ${[...byG].map(([g, a]) => `제${g.item}호 ${r2(a)}㎡ ${cnt(g, a)}대`).join(", ")}${byG.size > 1 ? ` (비고2: 합 ${a1}대, 가장 강한 제${strong.item}호로 ${cnt(strong, sumA)}대 중 적은 값)` : ""}. 8~15인승 1대 기준`;
  } else if (passReq) passWhy = "별표 1의2 룰셋이 없어 1대로 가정";
  let passenger = o.passenger != null ? Number(o.passenger) : passReq ? Math.max(1, passCalc ?? 1) : nTop >= 6 ? 1 : 0;
  // 일반(승용) 승강기 선택: on = 대상이 아니어도 1대 이상, off = 넣지 않음(법정 대상이면 경고)
  if (o.elevator_mode === "on" && passenger < 1) { passenger = 1; passWhy += " · 일반 승강기 1대(선택해서 넣음)"; }
  if (o.elevator_mode === "off") { passenger = 0; passWhy += passReq ? " · 법정 설치 대상인데 뺌(확인 필요)" : " · 일반 승강기 뺌(선택)"; }
  // 장애인 편의(별표 2): 계단·승강기 의무 대상이고 승강기로 해결하면(또는 선택해서 넣으면) 1대 이상
  if ((o.passenger == null || o.elevator_mode === "off") && o.access_elevator && passenger < 1) { passenger = 1; passWhy += o.access_mode === "on" ? " · 장애인용 승강기 1대(선택해서 넣음)" : " · 장애인용 승강기 1대(편의법)"; }
    return { passenger, passCalc, passWhy };
  };
  let passenger = 0, passCalc = null, passWhy = "", cars = 0;

  // 코어 크기: 1차(코어 0)로 계단 수·폭을 정하고, 코어를 뺀 거실 면적으로 다시 판정
  const H = Math.max(floorHeights.h1 ?? 0, floorHeights.ht ?? 0, ...fl.map((f) => f.top - f.bottom));
  const landingEvery = fl.some((f) => f.uses.some((p) => HOUSING.includes(p.use))) ? SD.housing_landing_every_height : SD.landing_every_height;
  let res = null, coreArea = 0;
  const seen = [];
  for (let it = 0; it < 6; it++) {
    const { two, living } = judge(coreArea);
    const pq = passOf(coreArea);
    // 대수에 따라 코어가 바뀌어 경계에서 왔다 갔다 하면(이미 나온 값으로 돌아오면) 많은 쪽을 쓴다
    if (seen.includes(pq.passenger) && pq.passenger !== passenger && it > 0) {
      passenger = Math.max(passenger, pq.passenger); pq.passWhy += ` → 코어 크기와 맞물려 경계값이라 ${passenger}대(많은 쪽)로 둠`;
    } else passenger = pq.passenger;
    seen.push(pq.passenger);
    ({ passCalc, passWhy } = pq);
    // 비상용승강기는 승용승강기로 겸할 수 있다(가정: 승용 대수 중 비상용 대수를 겸용, 모자라면 더함)
    cars = Math.max(passenger, emergency, evac);
    const legal = widthOf(living);
    let wd = o.stair_width != null ? { w: Number(o.stair_width), why: "수동 입력", legal: legal.w } : legal;
    if (o.access_stair && o.stair_width == null && wd.w < o.access_stair.width) wd = { w: o.access_stair.width, why: `${wd.why} → 장애인 편의 계단 ${o.access_stair.width}m(편의법)` };
    const count = (two ? 2 : 1) + extra;
    const box = stairBox({ width: wd.w, floorHeight: H, riser: o.access_stair ? Math.min(o.riser, o.access_stair.riser) : o.riser, tread: o.access_stair ? Math.max(o.tread, o.access_stair.tread) : o.tread, wall: o.wall, landingEvery, special: kind === "special", vestibule: E.structure.special_vestibule_min_area, type: o.stair_type,
      rail: Number(o.rail) || 0, gap: o.gap != null ? Number(o.gap) : 0.1, landing: o.landing != null ? Number(o.landing) : null });
    // 계단실과 승강기(승강로+승강장)를 따로 둔다. 계단1 = 계단 1개소(3개소 이상이면 나머지를 옆에 붙임, 가정), 계단2 = 두 번째 계단(2개소일 때),
    // 승강기 = 승강로 대수 × 2.3m + 벽, 깊이 = 승강로 + 벽 + 승강장. 형태에서는 계단1 옆에 붙여 두고 따로 옮길 수 있다.
    const inMain = Math.max(1, count - (count >= 2 ? 1 : 0));
    res = { two, wd, count, box, cars, bank: null, elev: null };
    if (cars) {
      const bankW = cars * o.car_w + o.wall;
      const lobbyArea = Math.max(emergency ? L.emergency_lobby_area : 0, evac ? L.evacuation_lobby_area : 0);
      const hall = Math.max(1.8, lobbyArea ? lobbyArea / Math.max(bankW, 1e-9) : 0);
      res.bank = { w: r2(bankW), d: r2(o.car_d + o.wall), hall: r2(hall), lobby: lobbyArea };
      res.elev = { w: r2(bankW), d: r2(o.car_d + o.wall + hall), cars };
    }
    // 치수 단위(grid, 예: 0.05m)가 있으면 계단실·승강기 크기를 그 단위로 올림(피난 최소 크기를 지킴)
    const up = (v) => (o.grid > 0 ? Math.ceil(v / o.grid - 1e-6) * o.grid : v);
    res.main = { w: r2(up(box.w * inMain)), d: r2(up(box.d)) };
    res.second = count >= 2 ? { w: r2(up(box.w)), d: r2(up(box.d)) } : null;
    if (res.elev && o.grid > 0) res.elev = { ...res.elev, w: r2(up(res.elev.w)), d: r2(up(res.elev.d)) };
    const next = res.main.w * res.main.d + (res.second ? res.second.w * res.second.d : 0) + (res.elev ? res.elev.w * res.elev.d : 0);
    if (Math.abs(next - coreArea) < 0.01) break;
    coreArea = next;
  }
  const { two, wd, count, box } = res;

  out.ok = true;
  out.floors = fl.map((f) => ({ k: f.k, area: r2(f.area), living: r2(res ? Math.max(0, f.area - coreArea) : f.area), uses: f.uses.map((p) => ({ use: p.use, area: r2(p.area) })) }));
  out.direct = {
    count: two ? 2 : 1, item: two?.item ?? null, by_floor: two?.floor ?? null, area: two?.area ?? null,
    walk_max: o.fireproof ? (isApt && nTop >= 16 ? D.walk_max_apt_16f : D.walk_max_fireproof) : D.walk_max,
    separation_ratio: two ? (o.sprinkler ? D.separation_ratio_sprinkler : D.separation_ratio) : null,
  };
  out.stairs = { count, kind, kind_why: kindWhy, extra, extra_area: r2(extraArea), sales_special: salesSpecial, width: wd.w, width_why: wd.why, landing_every: landingEvery, floor_height: r2(H), box };
  out.elevators = { passenger, passenger_required: passReq, passenger_calc: passCalc, emergency, emergency_why: emWhy, evacuation: evac, cars, bank: res.bank };
  const stairArea = res.main.w * res.main.d + (res.second ? res.second.w * res.second.d : 0), elevArea = res.elev ? res.elev.w * res.elev.d : 0;
  out.core = { main: res.main, second: res.second, elev: res.elev, area: r2(coreArea), stair_area: r2(stairArea), elev_area: r2(elevArea), exclude: 0 };
  // 장애인용 승강기 바닥면적·건축면적 제외(건축법 시행령 제119조①2다8)·3차): 승강로(선택하면 승강장까지) × 장애인용 대수
  const X = o.exclude;
  const accOn = o.access_mode === "on" || (o.access_mode !== "off" && (o.access_cars != null || o.access_target));
  if (o.elevator_mode === "off" && passReq) warnings.push("승강기: 승용승강기 설치 대상(6층 이상·연면적 2,000㎡ 이상)인데 일반 승강기를 뺐습니다");
  if (X && X.scope !== "none" && cars > 0 && accOn) {
    const n = Math.min(cars, o.access_cars != null ? Number(o.access_cars) : 1);
    const per = o.car_w * o.car_d + (X.scope === "hoistway_lobby" ? X.lobby[0] * X.lobby[1] : 0);
    out.core.exclude = r2(n * per);
    out.elevators.access_cars = n;
    row("exclude", "장애인용 승강기 면적 제외", `${n}대 × ${r2(per)}㎡ = ${out.core.exclude}㎡/층`, X.k,
      `${X.scope === "hoistway_lobby" ? `승강로 ${o.car_w}×${o.car_d}m + 승강장 ${X.lobby.join("×")}m(해석 갈림, 확인 필요)` : `승강로 ${o.car_w}×${o.car_d}m(가정)`}만큼 각 층 바닥면적·건축면적에서 뺌${o.access_cars != null ? " · 대수 수동" : ""}`, { manual_input: o.access_cars != null });
  }

  const KIND = { normal: "일반 직통계단", escape: "피난계단", special: "특별피난계단" };
  row("direct", "직통계단 개소", out.direct.count, kD, two ? `제34조②${two.item}호 (${two.floor}층 거실 ${two.area}㎡)${two.note ? " · " + two.note : ""}` : "2개소 대상 층 없음");
  row("walk", "보행거리 한도", out.direct.walk_max, kD, o.fireproof ? "주요구조부 내화·불연" : "내화 아님");
  if (two) row("separation", "두 계단 이격(대각선 대비)", r2(out.direct.separation_ratio), kD, o.sprinkler ? `스프링클러${o.sprinkler_auto ? "(소방 판정)" : ""} 1/3` : "1/2");
  row("kind", "계단 종류", KIND[kind], kE, kindWhy + (salesSpecial ? " · 5층 이상 판매시설: 1개소 이상 특별피난계단" : ""));
  if (extra) row("extra", "추가 피난계단", extra, kE, `5층 이상 해당 용도 ${r2(extraArea)}㎡`);
  row("count", "계단 개소 합계", count, kE, "");
  row("width", "계단·계단참 유효너비", wd.w, kS, wd.why + (wd.legal != null ? ` (법정 ${wd.legal}m)` : "") + (fl.some((f) => f.uses.some((p) => HOUSING.includes(p.use))) ? " · 주택단지 안 공동 계단은 유효폭 1.2m 이상(주택건설기준 제16조①)" : ""), { manual_input: o.stair_width != null });
  if (wd.legal != null && wd.w < wd.legal - 1e-9) warnings.push(`계단 유효너비 ${wd.w}m가 법정 ${wd.legal}m보다 좁습니다(피난방화규칙 제15조②) — 저촉`);
  if (box.landing_short) warnings.push(`계단참 깊이 ${box.landing}m가 유효너비·1.2m 기준 ${box.landing_min}m보다 짧습니다(피난방화규칙 제15조①) — 저촉`);
  row("riser", "단높이 × 단너비", `${box.rise} × ${box.tread}m`, kS, `${box.risers}단, 층고 ${r2(H)}m · 설계 가정: 단높이 ${o.riser}m 이하, 단너비 ${o.tread}m (학교 외 기준 없음)`);
  const boxWhy = box.type === "straight" ? `일자 ${box.flights}단(높이 ${landingEvery}m마다 계단참), 단 길이 합 ${box.run}m, 계단참 ${box.landing}m × ${box.flights + 1}`
    : box.type === "l" ? `ㄱ자 2단, 단 길이 ${box.run}m + ${box.run2}m, 계단참 ${box.landing}m, 안쪽 빈 곳 포함 직사각형(가정)`
    : `ㄷ자 2단(계단 ${box.inner.w}m 폭), 단 길이 ${box.run}m, 계단참 ${box.landing}m`;
  row("box", "계단실 크기(1개소)", `${box.w} × ${box.d}m`, kS, `${boxWhy}${box.extra_landing ? ", 중간 계단참 추가" : ""}, 벽 ${o.wall}m${box.vestibule ? `, 부속실 ${box.vestibule.area}㎡` : ""}`);
  row("passenger", "승용승강기", passenger, passReq && kP ? { sources: [...kL.sources, ...kP.sources], verification: kP.verification } : kL, (passReq ? `${L.passenger_floors_ge}층 이상·연면적 ${L.passenger_gfa_ge}㎡ 이상 → 설치 대상. ${passWhy}` : `설치 의무 없음${passenger ? (o.access_elevator ? passWhy : " (6층 이상이라 1대 가정)") : ""}`) + (o.passenger != null ? " · 대수 수동 입력" : ""), { manual_input: o.passenger != null });
  row("emergency", "비상용승강기", emergency, kL, emWhy + (emergency ? ` · 승강장 ${L.emergency_lobby_area}㎡ 이상` : ""));
  if (evac) row("evacuation", "피난용승강기", evac, kL, `${L.evacuation_highrise_floors_ge}층 이상 또는 ${L.evacuation_highrise_height_ge}m 이상 고층건축물`);
  row("core_stair", "계단실", `${res.main.w} × ${res.main.d}m${res.second ? ` + ${res.second.w} × ${res.second.d}m` : ""}`, null, `${r2(stairArea)}㎡/층 · 계단 ${count}개소 · ${STAIR_TYPES[box.type]}`);
  if (res.elev) row("core_elev", "승강기(승강로+승강장)", `${res.elev.w} × ${res.elev.d}m`, null, `${r2(elevArea)}㎡/층 · ${res.cars}대(승강로 ${o.car_w}×${o.car_d}m 가정, 비상용 겸용), 승강장 깊이 ${res.bank.hall}m`);
  row("core", "코어 합계", r2(coreArea), null, `계단 ${r2(stairArea)}㎡ + 승강기 ${r2(elevArea)}㎡ /층. 화장실·PS·EPS는 넣지 않음`);
  if (fl.some((f) => f.uses.length > 1) || uses.length > 1) out.notes.push("용도를 비주거 아래층부터 층에 나눠 넣었습니다(가정)");
  out.notes.push("거실 바닥면적 = 층 바닥면적 − 코어 면적으로 봤습니다(복도·화장실 등은 거실에 포함, 가정)");
  if (o.units_per_floor == null && isApt) out.notes.push("공동주택 층당 세대수를 넣지 않아 '4세대 이하 제외'를 적용하지 않았습니다");
  return out;
}

// 고른 형태 평면에서 보행거리(직선 근사)와 두 계단 이격을 확인한다.
// form: buildForm 결과(core, core2, floors[].plate), eg: computeEgress 결과
export function checkPlan(form, eg) {
  if (!eg?.ok || !form?.core) return null;
  const stairs = [form.core, form.core2].filter(Boolean).map((c) => [c.cx, c.cy]);
  let walk = 0, at = null, diag = 0;
  for (const f of form.floors) {
    const ps = f.plate.flatMap((p) => p.flatMap((rg) => rg));
    for (const p of ps) {
      const d = Math.min(...stairs.map((s) => Math.hypot(p[0] - s[0], p[1] - s[1])));
      if (d > walk) { walk = d; at = f.k; }
    }
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) diag = Math.max(diag, Math.hypot(ps[i][0] - ps[j][0], ps[i][1] - ps[j][1]));
  }
  const res = { walk: r2(walk), walk_floor: at, walk_max: eg.direct.walk_max, walk_ok: walk <= eg.direct.walk_max, diag: r2(diag), notes: [] };
  res.notes.push("보행거리는 평면 꼭짓점에서 가장 가까운 계단 중심까지 직선거리(실제 보행 경로는 더 깁니다)");
  if (eg.direct.count >= 2) {
    if (!form.core2) { res.sep = null; res.sep_ok = false; res.notes.push("직통계단 2개소 대상인데 두 번째 계단이 평면에 없습니다"); }
    else {
      res.sep = r2(Math.hypot(form.core.cx - form.core2.cx, form.core.cy - form.core2.cy));
      res.sep_min = r2(diag * eg.direct.separation_ratio);
      res.sep_ok = res.sep >= res.sep_min;
      res.notes.push("이격은 두 계단 중심 사이 직선거리로 봤습니다(법은 출입구 사이)");
    }
  }
  res.ok = res.walk_ok && (eg.direct.count < 2 || res.sep_ok);
  return res;
}
