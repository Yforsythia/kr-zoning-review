// polygon-clipping이 부동소수 찌꺼기 좌표에서 끝나지 않던 사례(형태 대안 openWidth, 2026-11-13). 1nm 격자 맞춤으로 바로 끝나야 한다
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { difference, setClipper } from "../engine/geometry.js";
setClipper(createRequire(import.meta.url)("../engine/vendor/polygon-clipping.umd.min.js"));
const args = JSON.parse(readFileSync(new URL("./fixtures/clip_hang_args.json", import.meta.url), "utf8"));
const t = Date.now(); const r = difference(...args); const ms = Date.now() - t;
if (!(ms < 2000) || !r.length) { console.error("✗", ms, "ms", r.length); process.exit(1); }
console.log(`✓ clip_hang_test.mjs  ${ms}ms`);
