// P4.7 완화: 공개공지·녹색건축·임대주택·가로주택정비 특례를 켜면 용적률과 높이 한도를 바꾼다.
// 값은 초안 팩 constants(law.relax.*, seoul.relax.*)에서 읽는다. 팩이 없으면 완화를 적용하지 않고 경고한다.
// 중첩: 완화마다 증가분을 기준 용적률에 더하고(실무 관행, 사용자 확인 2026-10-21), 합계를 시행령 용도지역 최대한도 × 120%로 자른다(국토계획법 제78조⑦).
//
// input.relax = {
//   open_space: { area },                     // 공개공지 면적(조경면적 제외, ㎡)
//   green: { cert, zeb, pilot, recycled, energy },  // cert: green_best|green_excellent, zeb: zeb_plus|zeb_1..zeb_5, recycled: 15|20|25, energy: 1pp|1p(국가 별표9에서 빠짐)
//   rental: { period },                       // 임대의무기간 20|10|5 (년)
//   small_housing: { on, rental_ratio, beta, b, c, by_units },  // 가로주택정비사업, 공공임대 비율(0~1), 조례 제50조 계산식 β·b·c
// }

const r2 = (x) => Math.round(x * 100) / 100;
const pct = (x) => r2(x * 100);

const srcOf = (k) => (k?.sources || []).map((s) => `${s.law} ${s.article}`);

export function computeRelax({ relax = {}, siteArea, zone, baseFar, decreeMax, constantFull, trace, warnings }) {
  const out = {
    base_far: baseFar, far: baseFar, items: [],
    street_factor: 1, sun_factor: 1, daylight_factor: 1,
    landscape_factor: 1, open_space_factor: 1, notes: [],
  };
  if (baseFar == null) return out;
  const any = relax.open_space?.area > 0 || relax.green && Object.values(relax.green).some(Boolean) || relax.rental?.period || relax.small_housing?.on;
  if (!any) return out;

  const K = (id) => constantFull(id);
  const add = (item) => { out.items.push(item); trace.push({ label: `완화: ${item.label}`, value: item.far_delta != null ? r2(item.far_delta) : null, unit: "%p",
    sources: item.sources, verification: item.verification, note: item.note, key: `relax_${item.id}` }); };

  // 1) 공개공지
  const osL = K("law.relax.open_space"), osS = K("seoul.relax.open_space");
  if (relax.open_space?.area > 0) {
    if (!osL) warnings.push("공개공지 완화: 룰셋(law.relax.open_space)이 없어 적용하지 않았습니다");
    else {
      const ratio = relax.open_space.area / siteArea;
      const fMax = osL.value.far_factor_max;
      const f = Math.min(1 + ratio, fMax);
      const hf = Math.min(1 + ratio, osL.value.height_factor_max);
      out.street_factor *= hf;
      add({ id: "open_space", label: `공개공지 ${r2(relax.open_space.area)}㎡ (대지의 ${pct(ratio)}%)`, far_delta: baseFar * (f - 1), far_factor: r2(f), street_factor: r2(hf),
        sources: [...srcOf(osS), ...srcOf(osL)], verification: osS ? "primary" : osL.verification?.status,
        note: `[1 + ${r2(relax.open_space.area)}/${r2(siteArea)}] = ${r2(1 + ratio)}${1 + ratio > fMax ? ` → 상한 ${fMax}배` : ""}. 높이는 가로구역 높이(법 제60조)만 ×${r2(hf)}. 조경면적은 빼고 넣으세요` });
      if (ratio < (osS?.value.mandatory_ratio ?? 0.1)) out.notes.push("공개공지 의무 대상이면 대지면적의 10% 이상이어야 합니다");
    }
  }

  // 2) 녹색건축
  const gL = K("law.relax.green"), gS = K("seoul.relax.green");
  const g = relax.green || {};
  if (Object.values(g).some(Boolean)) {
    if (!gL) warnings.push("녹색건축 완화: 룰셋(law.relax.green)이 없어 적용하지 않았습니다");
    else {
      const rates = { ...gL.value.rates, ...(gS?.value.rates || {}) };
      const parts = [];
      if (g.cert) parts.push([g.cert === "green_best" ? "녹색건축 최우수" : "녹색건축 우수", rates[g.cert]]);
      if (g.zeb) parts.push([`제로에너지 ${g.zeb === "zeb_plus" ? "플러스" : g.zeb.replace("zeb_", "") + "등급"}`, rates[g.zeb]]);
      if (g.pilot) parts.push(["녹색건축물 조성 시범사업", rates.pilot]);
      if (g.recycled) parts.push([`재활용 건축자재 ${g.recycled}% 이상`, rates[`recycled_${g.recycled}`] ?? null]);
      if (g.energy) {
        const dep = gS?.value.deprecated || {};
        parts.push([`건축물 에너지효율 ${g.energy === "1pp" ? "1++" : "1+"} (확인 필요)`, dep[`energy_${g.energy}`] ?? null]);
        warnings.push("녹색 완화: 에너지효율등급 완화는 서울 설계기준(2025.1)에만 있고 국가 별표9(2026-360)에는 없습니다 — 허가권자 확인 필요");
      }
      const valid = parts.filter(([, v]) => v != null);
      const sum = valid.reduce((s, [, v]) => s + v, 0);
      const cap = Math.min(gL.value.far_cap, gS?.value.sum_cap ?? gL.value.far_cap);
      const rate = Math.min(sum, cap);
      out.street_factor = r2(out.street_factor * (1 + rate));
      out.sun_factor = r2(out.sun_factor * (1 + rate));
      out.daylight_factor = r2(out.daylight_factor * (1 + rate));
      add({ id: "green", label: `녹색건축 ${pct(rate)}%`, far_delta: baseFar * rate, rate: r2(rate), street_factor: r2(1 + rate),
        sources: [...srcOf(gL), ...srcOf(gS)], verification: g.energy ? "unverified" : "primary",
        note: `${valid.map(([n, v]) => `${n} ${pct(v)}%`).join(" + ")}${sum > cap ? ` = ${pct(sum)}% → 상한 ${pct(cap)}%` : ""}. 높이는 법 제60조·제61조(정북일조·채광) 모두 ×${r2(1 + rate)}. 지방건축위원회 심의, 예비인증 필요` });
      if (gS) out.notes.push("서울 녹색 의무 등급 이상으로 받은 인증만 완화되는지(의무 초과분만 인정하는지)는 원문에 없어 확인이 필요합니다");
    }
  }

  // 3) 임대주택 (국토계획법 영 85조③1, 서울 도시계획조례 51조①1)
  const rL = K("law.relax.rental_far"), rS = K("seoul.relax.rental_far");
  if (relax.rental?.period) {
    if (!rL || !rS) warnings.push("임대주택 완화: 룰셋(law.relax.rental_far·seoul.relax.rental_far)이 없어 적용하지 않았습니다");
    else if (!rL.value.zones.includes(zone)) warnings.push("임대주택 완화: 이 용도지역에는 영 제85조③1이 적용되지 않습니다");
    else {
      const rate = rS.value.by_period[String(relax.rental.period)] ?? 0;
      const capFar = decreeMax != null ? decreeMax * rL.value.cap_factor_of_decree_max : null;
      let delta = baseFar * rate;
      if (capFar != null && baseFar + delta > capFar) delta = capFar - baseFar;
      add({ id: "rental", label: `임대주택(임대의무 ${relax.rental.period}년 이상) +${pct(rate)}%`, far_delta: delta, rate,
        sources: [...srcOf(rS), ...srcOf(rL)], verification: "primary",
        note: `조례 용적률 ${baseFar}% × ${pct(rate)}% = +${r2(baseFar * rate)}%p. 추가분만큼 임대주택으로 건설. 상한 시행령 최대한도 ${decreeMax}% × 120%` });
    }
  }

  // 4) 가로주택정비사업 (소규모주택정비법 제48조·제49조, 서울 소규모주택정비 조례 제50조①)
  const sL = K("law.relax.small_housing"), sS = K("seoul.relax.small_housing");
  if (relax.small_housing?.on) {
    if (!sL) warnings.push("가로주택정비 특례: 룰셋(law.relax.small_housing)이 없어 적용하지 않았습니다");
    else {
      const v = sL.value;
      out.landscape_factor *= v.landscape_factor;
      out.open_space_factor *= v.open_space_factor;
      out.street_factor *= v.street_height_factor;
      out.daylight_factor *= v.daylight_height_factor;
      const rr = relax.small_housing.rental_ratio ?? 0;
      const sh = relax.small_housing;
      let delta = 0, how = "공공임대 10% 미만 — 용적률 특례 없음";
      if (decreeMax != null && rr >= v.rental.full_ratio_min) { delta = Math.max(0, decreeMax - baseFar); how = `공공임대 ${pct(rr)}% ≥ 20% → 법적상한용적률 ${decreeMax}% (조례 제50조①1)`; }
      else if (rr >= v.rental.partial_ratio_min && sS) {
        // 조례 제50조①2: 상한 = a + b + c + (공공임대 비율×100 × α × β)
        const f = sS.value.partial_formula;
        const alpha = zone === "res_semi" ? f.alpha_semi_residential : f.alpha;
        const beta = sh.beta ?? f.beta_default;
        const b = sh.b ?? 0, c = Math.min(sh.c ?? 0, f.c_max);
        let up = baseFar + b + c + rr * 100 * alpha * beta;
        if (decreeMax != null) up = Math.min(up, decreeMax);
        delta = Math.max(0, up - baseFar);
        how = `공공임대 ${pct(rr)}% → ${baseFar}${b ? ` + ${b}` : ""}${c ? ` + ${c}` : ""} + ${pct(rr)}×α ${alpha}×β ${beta} = ${r2(baseFar + b + c + rr * 100 * alpha * beta)}%${decreeMax != null && baseFar + b + c + rr * 100 * alpha * beta > decreeMax ? ` → 법적상한 ${decreeMax}%` : ""} (조례 제50조①2, β 사업성 보정계수는 시장이 정함)`;
      } else if (decreeMax != null && rr >= v.rental.partial_ratio_min) {
        delta = Math.max(0, (decreeMax - baseFar) * (rr - v.rental.partial_ratio_min) / (v.rental.full_ratio_min - v.rental.partial_ratio_min));
        how = `공공임대 ${pct(rr)}% → 10~20% 직선 비례(가정, 조례 계산식 룰셋 없음)`;
      }
      add({ id: "small_housing", label: "가로주택정비사업 특례", far_delta: delta, street_factor: v.street_height_factor,
        sources: [...srcOf(sS), ...srcOf(sL)], verification: sS ? "primary" : "unverified",
        note: `${how}. 심의로 조경 ×${v.landscape_factor}, 대지 안의 공지 ×${v.open_space_factor}, 가로구역 높이·채광 높이 ×${v.street_height_factor}(가정: '½ 범위' 해석, 채광은 ${v.daylight_floors_max}층 이하만), 건폐율 산정 때 주차장 면적 제외(수동)` });
      out.notes.push(`가로주택정비 요건(면적 ${v.requirements.area_max.toLocaleString()}㎡ 미만, 노후·불량 ${pct(v.requirements.old_ratio_min)}% 이상, 기존주택 수)은 직접 확인. 노후·불량 기준은 서울 도시정비조례 제4조(철근콘크리트 등 공동주택 별표1, 그 밖의 건축물 30년·20년)`);
      if (zone === "res_gen_2" && sS?.value.floors_max_res_gen_2) out.notes.push(`제2종일반주거지역 가로주택정비는 ${sS.value.floors_max_res_gen_2}층 이하(서울 소규모주택정비 조례 제34조, 시통합심의로 완화 가능)`);
      if (rr > 0 && sh.by_units) out.notes.push("임대주택 비율을 세대수로 따지면 임대주택 평균 전용면적이 40㎡ 이상이어야 합니다(조례 제50조②)");
    }
  }

  // 중첩 상한
  const st = K("law.relax.stacking");
  const sumDelta = out.items.reduce((s, i) => s + (i.far_delta || 0), 0);
  let far = baseFar + sumDelta;
  const capFactor = st?.value.cap_factor_of_decree_max ?? 1.2;
  const cap = decreeMax != null ? decreeMax * capFactor : null;
  const farItems = out.items.filter((i) => i.far_delta > 0);
  if (cap != null && farItems.length && far > cap) {
    trace.push({ label: "완화 합계 상한 (시행령 최대한도 × 120%)", value: r2(cap), unit: "%", verification: st?.verification?.status ?? "unverified",
      sources: srcOf(st), note: `합계 ${r2(far)}% → ${r2(cap)}% (국토계획법 제78조⑦2, 지구단위계획구역 밖)` });
    far = cap;
  }
  out.far = r2(far);
  out.cap = cap != null ? r2(cap) : null;
  if (decreeMax != null && far > decreeMax + 1e-9) out.notes.push(`완화 후 용적률이 시행령 최대한도 ${decreeMax}%를 넘으면 건축위원회·도시계획위원회 공동 심의로 기반시설이 충분하다고 인정될 때만 가능합니다(국토계획법 제78조⑦ 단서). 지구단위계획구역은 120% 대신 지구단위계획 범위를 따릅니다`);
  if (farItems.length > 1) out.notes.push("용적률 완화를 둘 이상 겹쳐 적용 — 증가분을 기준 용적률에 더하는 방식(중첩 허용은 국토계획법 제78조⑦, 더하는 방식은 실무 관행)");
  if ([out.street_factor, out.sun_factor].filter((f) => f > 1).length && out.items.filter((i) => i.street_factor > 1).length > 1)
    out.notes.push("높이 완화 중첩은 건축위원회 심의 필요(건축법 제60조④)");
  trace.push({ label: "완화 적용 용적률", value: out.far, unit: "%", key: "far_relaxed", note: `기준 ${baseFar}% + ${r2(far - baseFar)}%p` });
  return out;
}
