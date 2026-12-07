// P2 엔진 코어: 룰셋 해석기. tools/resolve.py의 해석 규칙을 그대로 옮긴 것.
// 우선순위: 법령 → 조례 슬롯 → 계획·고시 → 용도 → 적용 배제 → 대안 option → 수동 오버라이드.
// 브라우저(아티팩트)와 node 양쪽에서 쓴다. 외부 의존 없음.

export class Manual extends Error {}

const FAR_FUTURE = "9999-12-31";

export function pickVersion(versions, on) {
  for (const v of versions) {
    if (v.effective_from <= on && on <= (v.effective_to || FAR_FUTURE)) return v;
  }
  return null;
}

export function periodsOverlap(versions) {
  const spans = versions
    .map((v) => [v.effective_from, v.effective_to || FAR_FUTURE])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (let i = 0; i < spans.length - 1; i++) if (spans[i][1] >= spans[i + 1][0]) return true;
  return false;
}

const getVar = (ctx, name) => ctx[name] ?? null;

export function evalCond(c, ctx, res = null) {
  if (c == null) return true;
  if ("all" in c) return c.all.every((x) => evalCond(x, ctx, res));
  if ("any" in c) return c.any.some((x) => evalCond(x, ctx, res));
  if ("not" in c) return !evalCond(c.not, ctx, res);
  if ("in" in c) {
    const v = getVar(ctx, c.in[0]);
    const vals = Array.isArray(v) ? v : [v];
    return vals.some((x) => c.in[1].includes(x));
  }
  if ("eq" in c) return getVar(ctx, c.eq[0]) === c.eq[1];
  if ("gte" in c) {
    const v = getVar(ctx, c.gte[0]);
    return v != null && v >= c.gte[1];
  }
  if ("lte" in c) {
    const v = getVar(ctx, c.lte[0]);
    return v != null && v <= c.lte[1];
  }
  if ("flag" in c) return Boolean(getVar(ctx, c.flag));
  // 슬롯 값이 0이 아니면 참, 값을 못 얻으면(수동) 거짓 (law-common 0.5.0)
  if ("slot" in c) {
    try { return Boolean(res.slot(c.slot, ctx)); } catch (m) { if (m instanceof Manual) return false; throw m; }
  }
  throw new Error("알 수 없는 조건: " + JSON.stringify(c));
}

export function evalExpr(e, ctx, res) {
  if (typeof e === "number") return e;
  if ("var" in e) {
    const v = getVar(ctx, e.var);
    if (v == null) throw new Manual(`입력값 ${e.var} 없음`);
    return v;
  }
  if ("slot" in e) return res.slot(e.slot, ctx);
  if ("mul" in e) return e.mul.reduce((r, x) => r * evalExpr(x, ctx, res), 1);
  if ("add" in e) return e.add.reduce((r, x) => r + evalExpr(x, ctx, res), 0);
  if ("min" in e) return Math.min(...e.min.map((x) => evalExpr(x, ctx, res)));
  if ("max" in e) return Math.max(...e.max.map((x) => evalExpr(x, ctx, res)));
  if ("table" in e) {
    const rows = e.table.rows;
    const key = getVar(ctx, e.table.key);
    const row = key in rows ? rows[key] : rows["*"];
    if (row == null) throw new Manual(`표에 ${key} 값 없음`);
    return evalExpr(row, ctx, res);
  }
  if ("piecewise" in e) {
    const x = evalExpr({ var: e.piecewise.var }, ctx, res);
    for (const band of e.piecewise.bands) {
      if ((!("gt" in band) || x > band.gt) && (!("le" in band) || x <= band.le) &&
          (!("ge" in band) || x >= band.ge) && (!("lt" in band) || x < band.lt)) return evalExpr(band.value, ctx, res);
    }
    throw new Manual("구간 밖");
  }
  if ("manual" in e) throw new Manual(e.manual.prompt);
  throw new Error("알 수 없는 식: " + JSON.stringify(e));
}

const round2 = (x) => Math.round(x * 100) / 100;

export class Resolver {
  constructor(packs, on) {
    this.on = on; // "YYYY-MM-DD" 검토 기준일
    this.packs = packs;
    this.slots = {};
    this.slotValues = {};
    this.rules = [];
    this.constants = {};
    for (const p of packs) {
      for (const s of p.slots || []) this.slots[s.id] = s;
      for (const sv of p.slot_values || []) this.slotValues[sv.slot] = { ...sv, _pack: p.pack };
      for (const r of p.rules || []) this.rules.push({ ...r, _pack: p.pack });
      for (const k of p.constants || []) this.constants[k.id] = k;
    }
    this.warnings = [];
  }

  // 상수 항목(law-common 0.5.0 constants): 기준일 버전의 value
  constant(cid) {
    const k = this.constants[cid];
    const v = k ? pickVersion(k.versions, this.on) : null;
    return v ? v.value : null;
  }

  // 상수 버전 전체(값 + 근거). P4.7 완화·인허가가 근거 조문을 함께 보여줄 때 쓴다.
  constantVersion(cid) {
    const k = this.constants[cid];
    return k ? pickVersion(k.versions, this.on) : null;
  }

  slot(sid, ctx) {
    const slot = this.slots[sid];
    if (!slot) throw new Error(`슬롯 ${sid} 없음`);
    const sv = this.slotValues[sid];
    const v = sv ? pickVersion(sv.versions, this.on) : null;
    if (v) {
      this._trail?.push({ slot: sid, pack: sv._pack?.id, sources: v.sources || [], verification: v.verification?.status ?? null });
      let val = v.value;
      if (slot.shape === "cases") {
        const hits = val.cases.filter((c) => evalCond(c.when, ctx, this));
        if (!hits.length) return val.default ?? 0;
        const vals = hits.map((c) => c.value);
        return (slot.combine_cases || "max") === "max" ? Math.max(...vals) : Math.min(...vals);
      }
      if (slot.shape === "table") {
        const key = getVar(ctx, slot.key);
        val = key in val ? val[key] : val["*"];
        if (val == null) throw new Manual(`조례 표에 ${key} 없음`);
      }
      return evalExpr(val, ctx, this);
    }
    const policy = slot.if_missing || "manual";
    if (policy.startsWith("use_bound")) {
      const b = slot.bounds[policy.endsWith("max") ? "max" : "min"];
      this.warnings.push(`${sid}: 조례 값 없음 → 법 범위 값 사용`);
      return typeof b === "object" && b !== null ? b[getVar(ctx, slot.key)] ?? null : b;
    }
    if (policy === "fallback") return evalExpr(slot.fallback, ctx, this);
    throw new Manual(`${slot.title} 조례 값 없음 → 수동 입력`);
  }

  // 반환: { output: [{rule, rid, status, value, version}] }
  // status: "value" | "manual" | "exempt" | "replaced" | "override"
  outputs(ctx, overrides = {}) {
    const active = new Map();
    for (const r of this.rules) {
      const v = pickVersion(r.versions, this.on);
      if (!v) continue;
      const cond = "applies_to" in v ? v.applies_to : r.applies_to;
      this._trail = null;
      if (!evalCond(cond, ctx, this)) continue;
      if (r.calc.mode === "option" && !(ctx["alt.options"] || []).includes(r.id)) continue;
      active.set(r.id, [r, v]);
    }

    const exempted = new Set();
    const replaced = new Set();
    for (const [, [r]] of active) {
      if (r.kind === "exemption" && r.calc.mode === "auto") (r.targets || []).forEach((t) => exempted.add(t));
      // combine=replace인 규칙(완화, 지구단위계획 값)은 targets 규칙을 대체한다. 수동 규칙은 값이 들어올 때만 대체.
      if (r.combine === "replace" && r.kind !== "exemption" && (r.calc.mode === "auto" || r.calc.mode === "option"))
        (r.targets || []).forEach((t) => replaced.add(t));
    }

    const result = {};
    const push = (out, item) => (result[out] ||= []).push(item);
    for (const [rid, [r, v]] of active) {
      const out = r.calc.output;
      if (!out || !("value" in v)) continue;
      const base = { rid, rule: r, version: v };
      if (exempted.has(rid)) { push(out, { ...base, status: "exempt" }); continue; }
      if (replaced.has(rid)) { push(out, { ...base, status: "replaced" }); continue; }
      if (rid in overrides) {
        const [val, memo] = overrides[rid];
        push(out, { ...base, status: "override", value: val, memo });
        continue;
      }
      try {
        this._trail = [];
        const val = evalExpr(v.value, ctx, this);
        base.slots = this._trail;
        let bm = r.bound_max;
        if (bm && typeof bm === "object") bm = typeof v.value === "object" ? bm[getVar(ctx, v.value.table?.key ?? "")] : undefined;
        if (typeof bm === "number" && val > bm) this.warnings.push(`${rid}: ${val} 가 법적 최대 ${bm} 초과`);
        push(out, { ...base, status: "value", value: round2(val) });
      } catch (m) {
        if (!(m instanceof Manual)) throw m;
        push(out, { ...base, status: "manual", prompt: m.message });
      }
    }
    return result;
  }

  // 출력별 최종값: 값이 있는 항목 중 direction에 따라 가장 엄격한 것. (max 한도 → 최솟값, min 거리 → 최댓값)
  // 수동 입력이 남아 있으면 final은 null이고 manual 목록을 돌려준다.
  finals(ctx, overrides = {}) {
    const outs = this.outputs(ctx, overrides);
    const fin = {};
    for (const [out, items] of Object.entries(outs)) {
      const live = items.filter((i) => i.status === "value" || i.status === "override");
      const manual = items.filter((i) => i.status === "manual");
      const dir = items[0].rule.calc.direction;
      let pick = null;
      for (const i of live) {
        if (pick == null) pick = i;
        else if (dir === "max" ? i.value < pick.value : i.value > pick.value) pick = i;
      }
      const exempt = items.every((i) => i.status === "exempt");
      fin[out] = { value: pick ? pick.value : null, by: pick, manual, exempt, items };
    }
    return fin;
  }
}

export function validatePacks(packs) {
  // 스키마 검증은 아티팩트에서 생략(P1 resolve.py가 담당). 여기서는 구조 규칙만 본다.
  const errors = [];
  const slots = {};
  for (const p of packs) for (const s of p.slots || []) slots[s.id] = s;
  for (const p of packs) {
    const name = p.pack.id;
    for (const r of p.rules || []) if (periodsOverlap(r.versions)) errors.push(`${name}: ${r.id} 버전 기간이 겹침`);
    for (const sv of p.slot_values || []) {
      if (periodsOverlap(sv.versions)) errors.push(`${name}: 슬롯 ${sv.slot} 버전 기간이 겹침`);
      if (p.pack.layer !== "ordinance") errors.push(`${name}: 조례팩이 아닌 팩에 slot_values가 있음`);
      if (!slots[sv.slot]) errors.push(`${name}: 법령 팩에 없는 슬롯 ${sv.slot}`);
    }
  }
  return errors;
}
