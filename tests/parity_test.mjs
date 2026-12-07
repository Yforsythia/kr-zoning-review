// JS 해석기가 p1 resolve.py와 같은 결과를 내는지 대조. 사용: node parity_test.mjs
import { readFileSync } from "node:fs";
import { Resolver } from "../engine/resolver.js";

const P1 = new URL("../rulesets/", import.meta.url);
const load = (f) => JSON.parse(readFileSync(new URL(f, P1), "utf8"));
const label = (i) =>
  i.status === "value" ? i.value
  : i.status === "exempt" ? "적용 배제"
  : i.status === "replaced" ? "대체됨"
  : `수동 입력 필요: ${i.prompt}`;

const expected = JSON.parse(readFileSync(new URL("parity_expected.json", import.meta.url), "utf8"));
let fail = 0;
for (const sc of expected) {
  const r = new Resolver(sc.files.map(load), sc.on);
  const got = Object.fromEntries(Object.entries(r.outputs(sc.ctx)).map(([k, v]) => [k, v.map((i) => [i.rid, label(i)])]));
  // 수동 사유 문구의 값 표기만 다르다(Python None ↔ JS null)
  const a = JSON.stringify(got), b = JSON.stringify(sc.outputs).replace(/\bNone\b/g, "null");
  const wa = JSON.stringify(r.warnings), wb = JSON.stringify(sc.warnings);
  if (a !== b || wa !== wb) { fail++; console.log("✗", sc.name, "\n  js:", a, wa, "\n  py:", b, wb); }
}
console.log(`${expected.length - fail}/${expected.length} 시나리오 일치`);
process.exit(fail ? 1 : 0);
