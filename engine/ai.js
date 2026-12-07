// AI 검토 패킷: 엔진 결과(runReview 출력)를 사람이 AI에게 검토받을 글로 묶는다.
// 계산은 하지 않는다. 결과 수치·근거·확인 필요 항목·근거 조문 발췌·질문 틀을 한 덩어리로 만들어
// ① 복사해 개인 Claude·Gemini에 붙여 넣거나 ② 아티팩트 안 Claude 질문(sample)으로 보낸다.
// 조문 발췌표는 build.py가 sources/txt에서 만들어 넣는다(app/excerpts.py).

export const SCOPES = [
  { id: "all", label: "전체" },
  { id: "area", label: "대지·건폐율·용적률" },
  { id: "height", label: "높이·층수·일조" },
  { id: "extras", label: "조경·주차" },
  { id: "egress", label: "코어·피난·소방·편의" },
  { id: "permits", label: "완화·인허가·지하" },
];

export const QUESTIONS = [
  { id: "check", label: "수치 검토",
    ask: "아래 결과 수치가 근거 조문과 맞게 적용됐는지 검토해 주세요. 적용 조문·조건·계산 방식이 틀렸거나 빠진 전제가 있으면 항목별로 지적해 주세요." },
  { id: "missed", label: "놓친 법규·심의",
    ask: "이 대지·용도·규모에서 아래 결과에 반영되지 않았지만 검토해야 할 법규, 심의, 인허가 조건이 있는지 짚어 주세요. 해당 여부를 가르는 조건도 함께 적어 주세요." },
  { id: "manual", label: "확인 필요 항목",
    ask: "아래 '확인 필요' 항목마다 어떻게 판단하면 되는지, 판단에 필요한 정보나 확인처(조문, 고시, 담당 부서 등)를 알려 주세요." },
  { id: "relax", label: "완화·대안",
    ask: "규모(연면적·층수)를 늘리거나 인허가 위험을 줄일 수 있는 완화 규정이나 계획 대안이 있는지, 조건과 대략의 효과를 알려 주세요." },
  { id: "free", label: "직접 질문", ask: "" },
];

const RULES = [
  "한국어로 답하고, 항목마다 근거 조문(법령명·조·항)을 적어 주세요.",
  "아래 '근거 조문 발췌'에 없는 조문을 근거로 들 때는 '[원문 확인 필요]'를 붙여 주세요.",
  "수치를 다시 계산하지 말고, 틀렸다고 보이는 부분과 그 이유만 짚어 주세요.",
  "확실하지 않으면 추측이라고 밝혀 주세요. 결론은 실무자가 원문으로 확인합니다.",
  "답은 항목별 짧은 목록으로, 끝에 '추가로 확인할 것'을 3개 이내로 적어 주세요.",
];

// 검증용이라 발췌는 다 넣는다(사용자 결정 2026-10-22). 복사는 한도 없음.
// 아티팩트 안 Claude 질문은 한 번에 256KiB까지라 발췌를 ASK_BUDGET자(한글 약 3바이트/자)까지만 넣는다.
export const ASK_BUDGET = 60000;
// 두 버전: 간단(토큰 절약: 조문 앞부분만, 별표 빼고, 발췌 합계 8천 자) / 검증(발췌 전부)
export const DEPTHS = [
  { id: "light", label: "간단 검토 (발췌 일부, 토큰 절약)", budget: 8000, cap: 700, annex: false },
  { id: "full", label: "검증 (조문·별표 발췌 전부)", budget: Infinity, cap: Infinity, annex: true },
];
const CIRC = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";

// 산정 근거 한 줄이 어느 범위에 속하는지
export function scopeOf(t) {
  const l = t.label || "", k = t.key || "";
  if (/^(피난|소방|편의):|방화유리|코어/.test(l) || /^(fire_|access_|egress_)/.test(k)) return "egress";
  if (/^(완화|지하|인허가|굴착)/.test(l) || /^(relax_|basement_|permit)/.test(k)) return "permits";
  if (/조경|주차/.test(l)) return "extras";
  if (/일조|높이|층수|층고|매스|사선|채광/.test(l)) return "height";
  return "area";
}

const num = (v, d = 2) => (v == null || v === "" ? "–" : typeof v === "number" ? String(Math.round(v * 10 ** d) / 10 ** d) : String(v));
const VER = { primary: "원문 대조", secondary: "2차 자료", unverified: "미확인" };

// 근거 문자열 "법령명 제N조제M항…, 별표N 제K호"에서 법령명과 (조, 항, 호)·(별표, 호) 목록을 뽑는다
export function parseSource(src, laws) {
  const s = String(src || "").replace(/[「」]/g, "").replace(/ㆍ/g, "·").replace(/\([^)]*\)/g, "");
  const law = laws.find((n) => s.startsWith(n + " ") || s.startsWith(n + "제") || s.startsWith(n + "별표"));
  if (!law) return null;
  const rest = s.slice(law.length);
  const out = [];
  // 조마다 뒤따르는 글(다음 "제N조" 앞까지)에서 항·호를 읽는다(excerpts.py parse_cites와 같은 규칙)
  const re = /제(\d+)조(?:의(\d+))?((?:(?!제\d+조)[\s\S])*)/g;
  for (let m; (m = re.exec(rest));) {
    const art = `제${m[1]}조` + (m[2] ? `의${m[2]}` : "");
    const tail = (m[3] || "").split("별표")[0]; // "별표4 제1호"의 호는 조문 호가 아님
    const paras = [...tail.matchAll(/제(\d+)항|([①-⑳])/g)].map((p) => (p[1] ? Number(p[1]) : CIRC.indexOf(p[2]) + 1));
    const hos = tail.includes("~") ? [] : [...tail.matchAll(/제(\d+)호/g)].map((h) => Number(h[1])); // 범위(제1호~제16호)는 호를 집지 않음
    out.push({ art, paras, hos });
  }
  // 별표(excerpts.py parse_annexes와 같은 규칙): "별표4 제1호·제2호", "별표 2·4·5·7", 번호 없는 "별표"
  const ra = /별표\s*((?:\d+(?:의\d+)?)(?:\s*[·,]\s*\d+(?:의\d+)?)*)?((?:(?!별표|제\d+조)[^;])*)/g;
  for (let m; (m = ra.exec(rest));) {
    if (!m[0]) { ra.lastIndex++; continue; }
    const nums = m[1] ? m[1].split(/\s*[·,]\s*/) : [""];
    const hos = nums.length === 1 && !(m[2] || "").includes("~") ? [...(m[2] || "").matchAll(/제(\d+)호/g)].map((h) => Number(h[1])) : [];
    for (const n of nums) out.push({ annex: n, hos });
  }
  return out.length ? { law, cites: out } : null;
}

// 기준일에 맞는 판(시행일 from이 기준일 이하인 것 중 가장 늦은 것)
function pickEdition(list, on) {
  const ok = list.filter((e) => !e.from || !on || e.from <= on);
  return (ok.length ? ok : list).reduce((a, b) => ((b.from || "") > (a.from || "") ? b : a));
}

// 근거 문자열 목록 → 발췌(중복 제거, 예산 안) + 발췌 못 한 근거
export function pickExcerpts(sources, EX, on, budget, { cap = Infinity, annex = true } = {}) {
  const clip = (t) => (t.length > cap ? t.slice(0, cap).trimEnd() + " …(생략, 검증 버전에서 전체)" : t);
  const got = [], miss = [], seen = new Set();
  let used = 0;
  for (const src of sources) {
    const p = EX ? parseSource(src, EX.laws) : null;
    let any = false;
    for (const c of p?.cites || []) {
      if (c.annex != null) {
        if (!annex) continue;
        let k = `${p.law}|별표${c.annex}|`;
        if (c.hos.length && EX.items[`${k}|${c.hos.join(",")}`]) k = `${k}|${c.hos.join(",")}`;
        if (!EX.items[k]) continue;
        any = true;
        if (seen.has(k)) continue;
        const e0 = pickEdition(EX.items[k], on), e = { ...e0, text: clip(e0.text) };
        if (used + e.text.length > budget) { miss.push(src); continue; }
        seen.add(k); used += e.text.length;
        const ho = k.split("|")[3];
        got.push({ key: k, head: `${p.law} 별표${c.annex}${ho ? " " + ho.split(",").map((h) => `제${h}호`).join("·") : ""}`, text: e.text, src: e.src });
        continue;
      }
      const keys = c.paras.length ? c.paras.map((n) => `${p.law}|${c.art}|${n}`) : [`${p.law}|${c.art}|`];
      for (let k of keys) {
        // 항 하나에 호를 집었으면 그 호만 자른 발췌가 먼저
        if (c.hos.length && keys.length === 1 && EX.items[`${k}|${c.hos.join(",")}`]) k = `${k}|${c.hos.join(",")}`;
        if (!EX.items[k]) k = `${p.law}|${c.art}|`;
        if (!EX.items[k]) {
          // 항을 집지 않은 인용인데 발췌표에는 항별로만 있을 때: 첫 항
          const k1 = Object.keys(EX.items).find((x) => x.startsWith(`${p.law}|${c.art}|`));
          if (!k1) continue;
          k = k1;
        }
        any = true;
        if (seen.has(k)) continue;
        const e0 = pickEdition(EX.items[k], on), e = { ...e0, text: clip(e0.text) };
        if (used + e.text.length > budget) { miss.push(src); continue; }
        seen.add(k); used += e.text.length;
        const [, , para, ho] = k.split("|");
        got.push({ key: k, head: `${p.law} ${c.art}${para ? "제" + para + "항" : ""}${ho ? ho.split(",").map((h) => `제${h}호`).join("·") : ""}(${e.title})`, text: e.text, src: e.src });
      }
    }
    if (!any) miss.push(src);
  }
  return { got, miss: [...new Set(miss)] };
}

// 패킷 만들기. ctx: { proj, alt, on, zone, uses:[{use,label,area,units}], roads:[{edge,width}], form, program, codes }
export function buildPacket(out, ctx, { scope = "all", question = "check", custom = "", excerpts = null, depth = "full", budget = null } = {}) {
  const D = DEPTHS.find((d) => d.id === depth) || DEPTHS[1];
  const inScope = (t) => scope === "all" || scopeOf(t) === scope;
  const L = [];
  const q = QUESTIONS.find((x) => x.id === question) || QUESTIONS[0];
  const ask = [q.ask, custom.trim()].filter(Boolean).join("\n\n") || "아래 결과를 검토해 주세요.";
  const sc = SCOPES.find((x) => x.id === scope)?.label || scope;
  L.push(`# 건축 규모검토 결과 검토 요청 (${sc})`, "", "## 요청", ask, "", "## 답변 방식", ...RULES.map((r) => "- " + r), "");

  // 대지·조건
  const s = out.summary || {};
  L.push("## 대지·조건");
  if (ctx.proj || ctx.alt) L.push(`- 검토 건: ${[ctx.proj, ctx.alt].filter(Boolean).join(" / ")}`);
  L.push(`- 검토 기준일: ${out.on || ctx.on || "–"} (허가·심의 신청 예정일)`);
  if (ctx.zone) L.push(`- 용도지역: ${ctx.zone}`);
  L.push(`- 대지면적: ${num(s.site_area)}㎡ (경계점 수평투영 ${num(s.raw_area)}㎡)`);
  for (const r of ctx.roads || []) L.push(`- 접도: 변 ${r.edge} 도로 폭 ${num(r.width)}m`);
  for (const u of ctx.uses || []) L.push(`- 용도: ${u.label}${u.area != null ? ` ${num(u.area)}㎡` : ""}${u.units ? ` · ${u.units}` : ""}`);
  if (ctx.flags?.length) L.push(`- 켠 조건: ${ctx.flags.join(", ")}`);
  L.push("");

  // 핵심 수치
  L.push("## 주요 결과");
  const kv = [];
  if (scope === "all" || scope === "area") kv.push(["건폐율 상한", s.bcr, "%"], ["용적률 상한", s.far_relaxed ?? s.far, "%"], ["최대 건축면적", s.max_footprint, "㎡"], ["최대 연면적(용적률 산정)", s.max_gfa, "㎡"]);
  if (scope === "all" || scope === "height") kv.push(["최대 매스 층수", s.mass_floors, "층"], ["최대 매스 높이", s.mass_height, "m"], ["층수를 정한 조건", s.mass_governing, ""]);
  if (scope === "all" || scope === "extras") kv.push(["필요 조경면적", s.landscape_required, "㎡"], ["법정 주차대수", s.parking_total, "대"]);
  if (scope === "all" || scope === "egress") kv.push(["직통계단", s.stairs, "개소"], ["계단 종류", s.stair_kind, ""], ["승용승강기", s.elevators, "대"], ["비상용승강기", s.emergency_elevators, "대"], ["코어 면적", s.core_area, "㎡"]);
  if (scope === "all" || scope === "permits") kv.push(["지하 층수", s.basement_floors, "층"], ["굴착 깊이", s.excavation_depth, "m"], ["지상+지하 연면적", s.gfa_total, "㎡"]);
  for (const [k, v, u] of kv) if (v != null && v !== "") L.push(`- ${k}: ${num(v)}${u}`);
  const f = ctx.form;
  if (f && (scope === "all" || scope === "height" || scope === "area")) {
    L.push(`- 고른 매스 형태: ${f.label || f.type || "-"} · ${num(f.floors_n ?? f.floors?.length, 0)}층 · 높이 ${num(f.height, 1)}m · 연면적 ${num(f.gfa)}㎡${f.ok === false ? " · 한도 위반 있음" : ""}`);
    for (const v of f.violations || []) L.push(`  - 위반: ${v}`);
  }
  L.push("");

  // 산정 근거(범위 안)
  const rows = (out.trace || []).filter(inScope);
  const sources = [];
  if (rows.length) {
    L.push("## 산정 근거");
    for (const t of rows) {
      const v = t.value != null ? `${num(t.value)}${t.unit ? " " + t.unit : ""}` : t.note ? "" : "–";
      const note = t.value != null && t.note ? ` (${t.note})` : t.value == null && t.note ? t.note : "";
      const src = (t.sources || []).join("; ");
      const ver = t.verification ? ` [${VER[t.verification] || t.verification}]` : "";
      L.push(`- ${t.label}: ${v}${note}${ver}${src ? ` ← ${src}` : ""}`);
      sources.push(...(t.sources || []));
    }
    L.push("");
  }
  if (scope === "all" || scope === "permits") {
    const P = (out.permits?.rows || []).filter((r) => r.status !== "no");
    if (P.length) {
      L.push("## 인허가·심의 판정");
      for (const r of P) {
        L.push(`- ${r.title}: ${r.status === "yes" ? "해당" : "확인 필요"}${r.detail ? ` (${r.detail})` : ""}${r.verification ? ` [${VER[r.verification] || r.verification}]` : ""}${r.sources?.length ? ` ← ${r.sources.join("; ")}` : ""}`);
        sources.push(...(r.sources || []));
      }
      L.push("");
    }
  }

  // 확인 필요
  const need = [];
  for (const m of out.manual || []) need.push(`수동 입력 필요: ${m.step ? m.step + " - " : ""}${m.prompt || m.rule}`);
  for (const w of out.warnings || []) need.push(`경고: ${w}`);
  for (const t of rows) if (t.verification === "unverified") need.push(`미확인 근거: ${t.label}`);
  if (scope === "all" || scope === "egress") for (const r of out.fire?.rows || []) if (r.status === "check") need.push(`소방 확인: ${r.title}${r.why ? ` (${r.why})` : ""}`);
  if (need.length) L.push("## 확인 필요 항목", ...[...new Set(need)].map((x) => "- " + x), "");

  // 근거 조문 발췌
  const uniq = [...new Set(sources.filter(Boolean))];
  const { got, miss } = pickExcerpts(uniq, excerpts, out.on || ctx.on, Math.min(budget ?? Infinity, D.budget), { cap: D.cap, annex: D.annex });
  if (got.length) {
    L.push("## 근거 조문 발췌", "(법제처 원문에서 인용된 조·항·호와 별표를 잘라 넣음. 별표는 표를 글로 옮겨 칸 사이를 ' | '로 표시)", "");
    for (const e of got) L.push(`### ${e.head}`, e.text, "");
  }
  if (miss.length) L.push(`## 발췌를 넣지 못한 근거 (${D.id === "light" ? "간단 검토라 별표·분량 초과분 생략" : "원문 파일이 없거나 분량 초과"})`, ...miss.map((x) => "- " + x), "");
  L.push("---", "이 글은 규모검토 도구가 자동으로 만든 초기 검토 결과입니다. 최종 판단은 원문과 관계 기관 확인으로 합니다.");
  const text = L.join("\n");
  return { text, chars: text.length, excerpts: got.length, sources: uniq.length, missed: miss.length };
}

// 같은 입력이면 같은 키(답 캐시용)
export function packetKey(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return "ai:" + (h >>> 0).toString(36) + ":" + text.length;
}
