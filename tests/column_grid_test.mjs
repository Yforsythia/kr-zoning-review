// 도로 기준 기둥 격자: 가까운 줄 합치기(타협)·긴 칸 나누기·직접 정한 줄. 사용: node column_grid_test.mjs
import { createRequire } from "node:module";
import { setClipper } from "../engine/geometry.js";
import { roadGridColumns } from "../engine/parking_layout.js";
setClipper(createRequire(import.meta.url)("../engine/vendor/polygon-clipping.umd.min.js"));
let fail = 0;
const ok = (c, msg) => { console.log(`${c ? "✓" : "✗"} ${msg}`); if (!c) fail++; };
const f = { a: [0, 0], u: [1, 0], v: [0, 1] };
const foot = [[[[0, 0], [11, 0], [11, 12], [0, 12], [0, 0]]]];
const eq = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 0.011);

// 1) 구획 경계 줄(1.0)이 건물 끝 줄(0.25)과 0.75m → 끝 줄로 합침. 0.25~6.5 6.25m > 5.5 → 가운데 3.38에 한 줄
const a = roadGridColumns(f, [1.0, 6.5], foot, [], { size: 0.5, span: 5.5, span_y: 6 });
ok(eq(a.xs, [0.25, 3.38, 6.5, 10.75]) && a.merged === 1, `x줄 ${a.xs.join(", ")} · 합침 ${a.merged}`);
ok(a.min_x >= a.min_gap && a.max_x <= 5.5, `x 간격 ${a.min_x}~${a.max_x}m (최소 ${a.min_gap}m)`);
// 2) 안쪽 두 줄이 가까우면 가운데로
const b = roadGridColumns(f, [4.0, 5.0], foot, [], { size: 0.5, span: 5.5, span_y: 6 });
ok(b.xs.includes(4.5) && !b.xs.includes(4) && !b.xs.includes(5), `안쪽 줄 4.0·5.0 → ${b.xs.join(", ")}`);
// 3) 직접 정한 줄(건물 끝에서 m): 끝 줄은 기둥 반 폭만큼 안으로, 기둥은 모두 바닥 안
const c = roadGridColumns(f, [1.0, 6.5], foot, [], { size: 0.5, span: 5.5, span_y: 6, xs: [0, 5.5, 11], ys: [0, 12] });
ok(c.manual && eq(c.xs_rel, [0.25, 5.5, 10.75]) && eq(c.ys_rel, [0.25, 11.75]) && c.columns.length === 6, `직접: x ${c.xs_rel.join(", ")} · y ${c.ys_rel.join(", ")} · 기둥 ${c.columns.length}개`);
// 4) 막힌 곳(구획)과 겹친 기둥은 빼고 센다
const blk = [[[[5, 0], [6, 0], [6, 12], [5, 12], [5, 0]]]];
const d = roadGridColumns(f, [], foot, blk, { size: 0.5, span: 5.5, span_y: 6, xs: [0, 5.5, 11], ys: [0, 6, 12] });
ok(d.blocked === 3 && d.columns.length === 6 && d.cells.every((x) => x.ix !== 1), `구획과 겹친 기둥 ${d.blocked}개 뺌, 남은 ${d.columns.length}개`);

console.log(fail ? `${fail} 실패` : "모두 통과");
process.exit(fail ? 1 : 0);
