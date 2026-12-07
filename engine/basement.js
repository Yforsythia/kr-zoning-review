// P4.7 지하주차 추정: 법정 주차대수 → 지하 주차 면적·층수·경사로·굴착깊이.
// 치수는 law.parking.layout(주차장법 시행규칙 제3조·제6조), 추정 기본값은 law.parking.basement_estimate(가정)에서 읽는다.
//
// input.basement = { on, spaces, ground_spaces, floors, loss_factor, site_use_ratio, floor_height, foundation, stall:"general"|"extended" }
//   spaces: 주차대수 직접 입력(없으면 법정 대수), ground_spaces: 지상(옥외·필로티)에 두는 대수, floors: 층수 직접 지정

const r2 = (x) => Math.round(x * 100) / 100;

export function estimateBasement({ spaces, siteArea, opts = {}, layout, defaults, trace }) {
  const L = layout || {
    stall: { general: [2.5, 5.0], extended: [2.6, 5.2] }, aisle: { perpendicular: 6.0 },
    ramp: { straight_1lane: 3.3, straight_2lane: 6.0, slope_straight: 0.17, two_lane_from_spaces: 50 },
  };
  const D = { loss_factor: 1.6, site_use_ratio: 0.8, floor_height: 3.5, foundation: 1.0, ramp_transition: 3.6, ...(defaults || {}) };
  const p = {
    loss_factor: opts.loss_factor ?? D.loss_factor, site_use_ratio: opts.site_use_ratio ?? D.site_use_ratio,
    floor_height: opts.floor_height ?? D.floor_height, foundation: opts.foundation ?? D.foundation, stall: opts.stall || "general",
  };
  const total = opts.spaces ?? spaces ?? 0;
  const under = Math.max(0, total - (opts.ground_spaces || 0));
  const [w, l] = L.stall[p.stall] || L.stall.general;
  const aisle = L.aisle.perpendicular;
  const net = w * (l + aisle / 2);
  const gross = net * p.loss_factor;
  const plate = siteArea * p.site_use_ratio;
  const twoLane = under >= (L.ramp.two_lane_from_spaces ?? 50);
  const rampW = twoLane ? L.ramp.straight_2lane : L.ramp.straight_1lane;
  const rampLen = p.floor_height / L.ramp.slope_straight + D.ramp_transition;
  const rampArea = rampW * rampLen;

  let floors = 0;
  if (opts.floors != null && opts.floors !== "") floors = Number(opts.floors);
  else if (under > 0) {
    // 층마다 경사로 면적을 빼고 남는 면적에 주차를 채운다
    const perFloorPark = plate - rampArea;
    floors = perFloorPark > gross ? Math.ceil(under * gross / perFloorPark) : null;
  }
  const capacity = floors ? Math.floor(floors * Math.max(0, plate - rampArea) / gross) : 0;
  const depth = floors ? r2(floors * p.floor_height + p.foundation) : 0;
  const area = floors ? r2(floors * plate) : 0;
  const res = {
    spaces_total: total, spaces_under: under, stall: [w, l], aisle, per_space_net: r2(net), per_space_gross: r2(gross),
    plate_area: r2(plate), ramp: { lanes: twoLane ? 2 : 1, width: rampW, length: r2(rampLen), area_per_floor: r2(rampArea) },
    floors, area, capacity, depth, params: p,
    ok: floors == null ? false : capacity >= under,
  };
  if (trace) {
    const src = ["주차장법 시행규칙 제3조·제6조제1항·제11조제1항"];
    trace.push({ label: "지하주차: 대당 면적", value: res.per_space_gross, unit: "㎡/대", sources: src, verification: "unverified",
      note: `구획 ${w}×${l}m + 차로 ${aisle}m의 절반 = ${res.per_space_net}㎡ × 손실계수 ${p.loss_factor} (가정)`, key: "bsmt_per_space" });
    trace.push({ label: "지하주차: 경사로", value: res.ramp.area_per_floor, unit: "㎡/층", sources: src,
      note: `${res.ramp.lanes}차로 폭 ${rampW}m × (층고 ${p.floor_height}m ÷ 17% + 완화구간 ${D.ramp_transition}m)${twoLane ? " — 50대 이상 2차로" : ""}` });
    trace.push({ label: "지하주차: 층수", value: floors, unit: "층", key: "bsmt_floors", manual_input: opts.floors != null && opts.floors !== "",
      note: floors == null ? "지하 1개층 면적이 경사로보다 작아 추정 불가" : `지하 ${under}대 ÷ 층당 약 ${Math.floor(Math.max(0, plate - rampArea) / gross)}대 (지하 1개층 = 대지 × ${p.site_use_ratio})${res.ok ? "" : " — 지정 층수로 부족"}` });
    trace.push({ label: "지하주차: 굴착깊이(추정)", value: depth, unit: "m", key: "bsmt_depth", note: `층수 × 층고 ${p.floor_height}m + 기초 ${p.foundation}m (집수정·EV피트 제외)` });
  }
  return res;
}
