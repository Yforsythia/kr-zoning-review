// 지구단위계획(input.district): 용적률(기준·허용·한시 +50%p, 시행령 상한), 건축한계선(공지와 큰 값), 세대당 주차, 세대수 상한, 층수, 불허용도. 사용: node district_test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runReview } from "../engine/engine.js";
import { setClipper } from "../engine/geometry.js";
setClipper(createRequire(import.meta.url)("../engine/vendor/polygon-clipping.umd.min.js"));
const load = (f) => JSON.parse(readFileSync(new URL("../rulesets/" + f, import.meta.url), "utf8"));
const packs = [load("law-common.json"), load("ordinance-seoul.json"), load("use-apartment.json")];
let fail = 0;
const ok = (c, msg) => { console.log(`${c ? "✓" : "✗"} ${msg}`); if (!c) fail++; };
const points = [[1, 452384.48, 215385.94], [2, 452394.53, 215376.19], [3, 452403.57, 215385.53], [4, 452400.13, 215388.87], [5, 452393.52, 215395.28]].map(([no, X, Y]) => ({ no, X, Y }));
const adj = { type: "adjacent", sun: "auto", neighbor_zone: "res_gen_2", between: [] };
const run = (zone, district, units = [{ excl: 60, n: 6 }], extra = {}) => runReview(packs, {
  on: "2026-12-02",
  site: { points, zone, urban_area: "yes", ledger_area: 182, edges: [{ type: "road", road: { width: 6 }, sun: "auto", between: [] }, adj, adj, adj, { type: "adjacent", sun: "auto", between: [] }] },
  alt: { uses: [{ use: "multi_family", units }], options: [] }, mass: { h1: 3.3, ht: 2.9, pilotis: true }, district, ...extra,
});
const D = { name: "2-2지구 A9", far: { base: 180, allowed: 200, temporary: true, memo: "결정조서 용적률" }, maxUnits: { value: 10, memo: "10세대 이하" }, parkingPerUnit: { value: 1, memo: "1세대 1대" }, floorsMax: 7 };
const a = run("res_gen_2", D, undefined, { edge_overrides: { 0: { district_line: 1.5, district_line_memo: "건축한계선 1.5m" } } });
ok(a.summary.far_relaxed === 250 && a.summary.max_gfa === 455, `2종 허용 200 + 50 = 250% → 최대 연면적 ${a.summary.max_gfa}`);
ok(a.extras.parking.total === 6 && a.extras.parking.total_before_district != null, `주차 6세대 × 1 = ${a.extras.parking.total}대 (조례 산정 ${a.extras.parking.total_before_district}대 대신)`);
const ri = a.geometry.lineEdges.findIndex((e) => e._i === 0);
ok(a.geometry.openDist[ri] === 1.5, `1-2변(도로) 공지 = max(공지 1, 건축한계선 1.5) = ${a.geometry.openDist[ri]}`);
ok(a.summary.district.checks.some((c) => c.item === "세대수 상한" && c.status === "ok"), "세대수 6 ≤ 10");
const b = run("res_gen_3", { far: { base: 250, allowed: 275, temporary: true } });
ok(b.summary.far_relaxed === 300, `3종 허용 275 + 50 = 325 → 시행령 상한 ${b.summary.far_relaxed}%`);
const c = run("res_gen_2", { far: { base: 180, allowed: 200, temporary: true, apply: "base" }, maxUnits: 4 }, [{ excl: 90, n: 6 }]);
ok(c.summary.far_relaxed === 230, `기준 180 + 50 = ${c.summary.far_relaxed}% (apply base)`);
ok(c.warnings.some((w) => w.includes("85㎡ 초과")) && c.warnings.some((w) => w.includes("세대수 상한 4세대 초과")), "85㎡ 초과·세대수 초과 경고");
const d = run("res_gen_2", { prohibitedUses: ["multi_family"], bcr: { value: 50, memo: "건폐율 50%" } });
ok(d.summary.bcr === 50 && d.summary.max_footprint <= 91.01 && d.warnings.some((w) => w.includes("불허용도")), `건폐율 50% → ${d.summary.max_footprint}㎡, 불허용도 경고`);
const late = runReview(packs, { on: "2028-06-01", site: { points, zone: "res_gen_2", urban_area: "yes", ledger_area: 182, edges: [{ type: "road", road: { width: 6 }, sun: "auto", between: [] }, adj, adj, adj, { type: "adjacent", sun: "auto", between: [] }] }, alt: { uses: [{ use: "multi_family", units: [{ excl: 60, n: 6 }] }] }, mass: {}, district: { far: { base: 180, allowed: 200, temporary: true } } });
ok(late.warnings.some((w) => w.includes("완화 기한")), "2028.5.19 이후 기준일 경고");
console.log(fail ? `${fail} 실패` : "모두 통과");
process.exit(fail ? 1 : 0);
