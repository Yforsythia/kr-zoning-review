// tests/*_test.mjs를 모두 돌려 종료 코드로 성패를 본다. 사용: npm test (또는 node tests/run_all.mjs)
// import_test·multiuse_test는 출력만 하는 점검용이라 실행 오류만 잡는다.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const dir = new URL(".", import.meta.url).pathname;
const failed = [];
for (const f of readdirSync(dir).filter((n) => n.endsWith("_test.mjs")).sort()) {
  const r = spawnSync(process.execPath, [dir + f], { encoding: "utf8", maxBuffer: 1 << 26 });
  const last = (r.stdout || "").trim().split("\n").pop();
  console.log(`${r.status === 0 ? "✓" : "✗"} ${f}  ${r.status === 0 ? last.slice(0, 80) : (r.stderr || "").trim().split("\n").slice(-3).join(" / ")}`);
  if (r.status !== 0) failed.push(f);
}
console.log(failed.length ? `실패 ${failed.length}개: ${failed.join(", ")}` : "모두 통과");
process.exit(failed.length ? 1 : 0);
