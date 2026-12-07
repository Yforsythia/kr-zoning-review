// 정북일조 층별 바닥판 손계산 대조(합성 대지). 사용: node sunlight_test.mjs
// 15m(동서) × 12m(남북) 직사각형, 남쪽 6m 도로, 북쪽 인접대지(주거). 제3종일반주거, 제2종근린생활시설, 용적률은 수동 1000%로 풀어 사선만 보게 한다.
// 손계산: 바닥판 = 15 × (12 − d), d = 정북 이격(층 윗면 높이 기준). 1층 3.3m, 기준층 3.0m.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runReview } from "../engine/engine.js";
import { setClipper } from "../engine/geometry.js";
setClipper(createRequire(import.meta.url)("../engine/vendor/polygon-clipping.umd.min.js"));
const P1 = new URL("../rulesets/", import.meta.url);
const load = (f) => JSON.parse(readFileSync(new URL(f, P1), "utf8"));
const packs = [load("law-common.json"), load("ordinance-seoul.json")];
const site = {
  points: [{ no: 1, X: 0, Y: 0 }, { no: 2, X: 0, Y: 15 }, { no: 3, X: 12, Y: 15 }, { no: 4, X: 12, Y: 0 }],
  edges: [{ type: "road", road: { width: 6 } }, { type: "adjacent" }, { type: "adjacent", neighbor_zone: "res_gen_3" }, { type: "adjacent" }],
  zone: "res_gen_3",
};
const tops = [3.3, 6.3, 9.3, 12.3, 15.3, 18.3, 21.3];
const dOld = (h) => (h <= 10 ? 1.5 : h / 2), dNew = (h) => (h <= 10 ? 1.5 : h <= 17 ? 5 : h / 2);
let fail = 0;
for (const [on, dfn] of [["2026-11-11", dOld], ["2026-11-12", dNew]]) {
  const out = runReview(packs, { on, site, alt: { uses: [{ use: "neighborhood_2" }] }, overrides: { "law.far.max": [1000, "시험"] } });
  const m = out.mass;
  const bld = out.summary.buildable_area;
  const exp = tops.map((h) => 15 * (12 - dfn(h))).filter((a) => a >= 10);
  const got = m.floors.map((f) => f.env_area);
  // 공지가 0이면 그대로, 아니면 공지 반영 영역이 더 작은 층은 그 값
  const exp2 = exp.map((a) => Math.min(a, bld));
  const ok = got.length === exp2.length && got.every((g, i) => Math.abs(g - exp2[i]) < 0.05);
  if (!ok) fail++;
  console.log(`${ok ? "✓" : "✗"} ${on}  공지 반영 ${bld}㎡  기대 ${exp2.map((x) => x.toFixed(2)).join(", ")}\n   엔진 ${got.join(", ")}  (외피 ${m.env_floors}층, ${m.stop?.reason})`);
}
process.exit(fail ? 1 : 0);
