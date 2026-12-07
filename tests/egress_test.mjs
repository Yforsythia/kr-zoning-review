// P4.6 코어·피난 시험. 사용: node egress_test.mjs
// 1) 손계산: 계단실 치수, 승용승강기 대수(별표 1의2), 비상용승강기, 피난계단 면제·특별피난계단, 직통계단 2개소
// 2) 엔진·형태 연결: 합성 40×30m 3종일주 근생 → 직통계단 2개소 → 형태에 두 번째 계단, 보행거리·이격 확인
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runReview } from "../engine/engine.js";
import { setClipper } from "../engine/geometry.js";
import { makeForms } from "../engine/forms.js";
import { computeEgress, stairBox, checkPlan } from "../engine/egress.js";
setClipper(createRequire(import.meta.url)("../engine/vendor/polygon-clipping.umd.min.js"));
const P1 = new URL("../rulesets/", import.meta.url);
const load = (f) => JSON.parse(readFileSync(new URL(f, P1), "utf8"));
// 기준값: law-common 0.8.0 constants(P4.6 초안 팩을 P1이 합침)
const draft = JSON.parse(readFileSync(new URL("../rulesets/law-common.json", import.meta.url), "utf8"));
const K = Object.fromEntries(draft.constants.map((c) => [c.id, c.versions[0]]));
const cf = (id) => K[id] || null;
let fail = 0;
const ok = (c, msg) => { console.log(`${c ? "✓" : "✗"} ${msg}`); if (!c) fail++; };
const mk = (n, a, h1 = 4, ht = 3.3) => Array.from({ length: n }, (_, i) => ({ k: i + 1, area: a, bottom: i ? h1 + (i - 1) * ht : 0, top: h1 + i * ht }));
const eg = (floors, uses, opts = {}) => computeEgress({ floors, uses, opts, constantFull: cf });

// 1) 손계산
const r2t = (x) => Math.round(x * 100) / 100;
const b = stairBox({ width: 1.2, floorHeight: 3.0, riser: 0.18, tread: 0.26, wall: 0.2 });
ok(b.risers === 17 && b.per_flight === 9 && b.run === 2.08 && b.inner.w === 2.5 && b.inner.d === 4.48 && b.w === 2.9 && b.d === 4.88,
  `계단실 1.2m·층고 3.0m: 17단(9단씩), 단 길이 8×0.26=2.08, 안 2.5×4.48 → 벽 포함 2.9×4.88 / 엔진 ${b.risers}단 ${b.run} ${b.w}×${b.d}`);
const bs = stairBox({ width: 1.2, floorHeight: 3.0, riser: 0.18, tread: 0.26, wall: 0.2, special: true, vestibule: 3 });
ok(bs.vestibule.area >= 3 && bs.d === 2.9 ? false : bs.vestibule.area >= 3 && Math.abs(bs.d - (4.88 + 1.2 + 0.2)) < 0.01, `특별피난계단 부속실 ≥3㎡(2.5×1.2) 더함: ${bs.vestibule.area}㎡, 깊이 ${bs.d}`);

const bi = stairBox({ width: 1.2, floorHeight: 3.0, riser: 0.18, tread: 0.26, wall: 0.2, type: "straight" });
ok(bi.flights === 1 && bi.run === 4.16 && bi.inner.w === 1.2 && bi.inner.d === 6.56 && bi.w === 1.6 && bi.d === 6.96, `일자 1.2m·3.0m: 한 단 17단, 단 길이 16×0.26=4.16 + 계단참 1.2×2 → 1.6×6.96 / 엔진 ${bi.w}×${bi.d}`);
const bi4 = stairBox({ width: 1.2, floorHeight: 4.5, riser: 0.18, tread: 0.26, wall: 0.2, type: "straight" });
ok(bi4.flights === 2 && bi4.risers === 25 && bi4.run === r2t((25 - 2) * 0.26) && bi4.inner.d === r2t(bi4.run + 3 * 1.2), `일자 층고 4.5m: 3m마다 계단참 → 2단, 중간 계단참 1개 / 엔진 ${bi4.flights}단 ${bi4.inner.d}`);
const bl = stairBox({ width: 1.2, floorHeight: 3.0, riser: 0.18, tread: 0.26, wall: 0.2, type: "l" });
ok(bl.run === 2.08 && bl.run2 === 1.82 && bl.inner.w === 4.22 && bl.inner.d === 4.48 && bl.w === 4.62 && bl.d === 4.88, `ㄱ자 1.2m·3.0m: 9단 2.08m + 8단 1.82m, 안 (1.2+1.82+1.2)×(1.2+2.08+1.2) → ${bl.w}×${bl.d}`);

const off = eg(mk(15, 800), [{ use: "office", area: null }]);
console.log("  업무 15층 승용:", off.elevators.passenger, off.rows.find((r) => r.id === "passenger").note, JSON.stringify(off.core));
ok(off.elevators.passenger === 4 && Math.abs(off.elevators.passenger_calc - 4) < 1e-9 && off.core.elev?.cars === 4,
  `업무 15층×800: 계단실·승강기를 따로 둔 코어 ${off.core.area}㎡ → 6층 이상 거실 10×(800−${off.core.area}) = ${Math.round(10 * (800 - off.core.area))}㎡ → 2호 1대+2천㎡마다 1대 = 4대, 승강기 박스 ${off.core.elev?.w}×${off.core.elev?.d}m / 엔진 ${off.elevators.passenger}`);
ok(off.elevators.emergency === 1 && off.stairs.kind === "special" && off.direct.count === 2, `업무 15층: 비상용 1대(31m 넘는 층 800㎡ ≤ 1,500), 특별피난계단, 직통계단 2개소(제4호) / ${off.elevators.emergency}, ${off.stairs.kind}, ${off.direct.count}`);
const big = eg(mk(15, 2000), [{ use: "office", area: null }]);
ok(big.elevators.emergency === 2, `업무 15층×2,000: 비상용 1 + ⌈500/3,000⌉ = 2대 / ${big.elevators.emergency}`);
const mix = eg(mk(15, 800), [{ use: "sales", area: 8000 }, { use: "office", area: null }]);
// 거실 = 바닥 − 코어(별표 1의2 area_basis): 6~10층 판매·11~15층 업무 각 5×(800 − 코어)
const liv = 5 * (800 - mix.core.area);
const c1 = 2 + Math.ceil((liv - 3000) / 2000), c2 = 1 + Math.ceil((liv - 3000) / 2000), cs = 2 + Math.ceil((2 * liv - 3000) / 2000);
ok(mix.elevators.passenger === Math.min(c1 + c2, cs), `판매 1~10층·업무 11~15층: 거실 각 ${liv.toFixed(1)}㎡ → 호별 ${c1}+${c2}, 가장 강한 제1호로 ${cs} → 적은 값 ${Math.min(c1 + c2, cs)} / ${mix.elevators.passenger}`);
ok(mix.stairs.width === 1.2 && mix.stairs.sales_special, `판매시설: 계단 폭 1.2m, 5층 이상 판매 → 특별피난계단 1개소 표시`);
const d5 = eg(mk(5, 150, 3, 3), [{ use: "multi_family", area: null }]);
ok(d5.stairs.kind === "normal" && d5.direct.count === 1, `다세대 5층×150 내화: 5층 이상 150㎡ ≤ 200 → 피난계단 면제 / ${d5.stairs.kind_why}`);
const d6 = eg(mk(6, 150, 3, 3), [{ use: "multi_family", area: null }]);
ok(d6.stairs.kind === "escape", `다세대 6층×150: 5층 이상 300㎡ → 피난계단 / ${d6.stairs.kind}`);
const d6n = eg(mk(6, 150, 3, 3), [{ use: "multi_family", area: null }], { fireproof: false });
ok(d6n.direct.walk_max === 30, `내화 아님 → 보행거리 30m`);
const apt = eg(mk(25, 600, 3, 2.9), [{ use: "apartment", area: null }], { units_per_floor: 4 });
ok(apt.direct.count === 1 && apt.stairs.kind === "special" && apt.direct.walk_max === 40, `아파트 25층 층당 4세대: 직통계단 1개소(4세대 이하 제외), 특별피난계단(16층 이상), 보행거리 40m`);
const apt6 = eg(mk(25, 600, 3, 2.9), [{ use: "apartment", area: null }], { units_per_floor: 6 });
ok(apt6.direct.count === 2 && apt6.direct.item === 3, `아파트 층당 6세대: 제34조②3호 2개소`);
const aptOpen = eg(mk(25, 600, 3, 2.9), [{ use: "apartment", area: null }], { units_per_floor: 4, open_corridor: true });
ok(aptOpen.stairs.kind === "escape", `갓복도식 아파트: 특별피난계단 제외 → 피난계단`);

// 2) 엔진·형태 연결
const packs = [load("law-common.json"), load("ordinance-seoul.json"), load("use-apartment.json")];
const syn = { points: [{ no: 1, X: 0, Y: 0 }, { no: 2, X: 0, Y: 40 }, { no: 3, X: 30, Y: 40 }, { no: 4, X: 30, Y: 0 }],
  edges: [{ type: "road", road: { width: 8 } }, { type: "adjacent" }, { type: "adjacent", neighbor_zone: "res_gen_3" }, { type: "adjacent" }], zone: "res_gen_3" };
const o2 = runReview(packs, { on: "2026-11-12", site: syn, alt: { uses: [{ use: "neighborhood_2" }], options: [] }, mass: { h1: 4.5, ht: 3.5 } });
const E = o2.egress;
console.log(`합성: ${o2.mass.floors_used}층, 계단 ${E.stairs.count}개소 ${E.stairs.kind} 폭 ${E.stairs.width}, 승강기 ${E.elevators.cars}, 코어 ${JSON.stringify(E.core)}`);
ok(E.ok && E.direct.count === 2 && E.core.second, "합성 근생: 3층 이상 거실 400㎡ 이상 → 직통계단 2개소, 두 번째 계단 크기 있음");
const r = makeForms({ mass: o2.mass, bcrArea: o2.summary.max_footprint, maxGfa: o2.summary.max_gfa, siteArea: o2.summary.site_area, pts: o2.geometry.raw, edges: o2.geometry.edgesMeta,
  opt: { min_width: 4, core: E.core.main, core2: E.core.second } });
for (const f of r.forms) {
  const p = checkPlan(f, E);
  ok(f.core && f.core2 && p && p.sep != null, `${f.label}: 코어 (${f.core?.cx}, ${f.core?.cy}) · 두 번째 계단 (${f.core2?.cx}, ${f.core2?.cy}) · 이격 ${p?.sep}/${p?.sep_min}m ${p?.sep_ok ? "적합" : "부족"} · 보행 ${p?.walk}/${p?.walk_max}m${f.violations.length ? " 위반:" + f.violations.join("; ") : ""}`);
}
ok(r.forms.filter((f) => checkPlan(f, E)?.sep_ok).length >= Math.ceil(r.forms.length / 2), "형태 절반 이상에서 두 계단 이격이 대각선 1/2 이상");
const tr = o2.trace.filter((t) => t.key?.startsWith("egress_"));
ok(tr.length >= 8 && tr.every((t) => t.key.startsWith("egress_core") || t.sources.length), `산정 근거에 피난 항목 ${tr.length}개, 조문 근거 있음`);
const strip = (pk) => ({ ...pk, constants: (pk.constants || []).filter((c) => !/^law\.(egress|elevator|fire|access)\./.test(c.id)) });
const noPack = runReview([strip(packs[0]), packs[1], packs[2]], { on: "2026-11-12", site: syn, alt: { uses: [{ use: "neighborhood_2" }], options: [] }, mass: { h1: 4.5, ht: 3.5 } });
ok(!noPack.egress.ok && noPack.warnings.some((w) => w.includes("코어·피난")), "피난 팩이 없으면 계산하지 않고 경고");

console.log(fail ? `\n${fail}건 실패` : "\n모두 통과");
process.exit(fail ? 1 : 0);
