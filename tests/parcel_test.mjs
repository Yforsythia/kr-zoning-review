// 연속지적도 속성에서 지번·지목·동 읽기, 지번 검색(필드 이름이 자료마다 다름)
import { parcelInfo, matchParcel, isRoadParcel } from "../engine/importers.js";
const fail = (m) => { console.error("✗", m); process.exit(1); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) fail(`${m}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); };
// 국가공간정보포털 연속지적도형정보(A0~A6): A2 지역코드 숫자를 지번으로 잘못 읽으면 검색이 안 됨
const nsdi = { A0: 1, A1: "1121510100109120003", A2: "1121510100", A3: "서울특별시 광진구 구의동", A4: "912-3", A5: "912-3대", A6: "2026-09-01" };
eq(parcelInfo(nsdi), { jibun: "912-3", jimok: "대", dong: "구의동", area: "서울특별시 광진구 구의동", pnu: "1121510100109120003", label: "912-3대" }, "NSDI");
// 브이월드·LSMD
eq(parcelInfo({ PNU: "1121510100109120003", JIBUN: "912-3 대" }).label, "912-3대", "JIBUN");
eq(parcelInfo({ JIBUN: "279-99도" }).jimok, "도", "도로");
if (!isRoadParcel({ JIBUN: "279-99도" }) || isRoadParcel(nsdi)) fail("isRoadParcel");
// 지번 칸이 없으면 PNU로(산 포함)
eq(parcelInfo({ PNU: "1121510100209120000" }).jibun, "산912", "PNU 산");
// 검색
const other = { ...nsdi, A3: "서울특별시 광진구 자양동", A1: "1121510500109120003" }, near = { ...nsdi, A4: "912-30", A5: "912-30대" };
eq([nsdi, other, near].map((p) => matchParcel(p, "912-3")), [3, 3, 2], "지번만");
eq([nsdi, other, near].map((p) => matchParcel(p, "구의동 912-3")), [3, 0, 2], "동 + 지번");
eq(matchParcel(nsdi, "912"), 2, "본번만");
eq(matchParcel(nsdi, "63"), 0, "본번 일부는 아님");
eq(matchParcel(nsdi, "구의동"), 1, "동만");
console.log("✓ parcel_test.mjs  NSDI A0~A6·JIBUN·PNU 지번, 동 + 지번 검색");
eq(["구의동 912-3번지", "912-3번지", "서울특별시 광진구 구의동 912-3", "구의동912-3"].map((q) => matchParcel(nsdi, q)), [3, 3, 3, 3], "번지·전체 주소·붙여 씀");
console.log("✓ parcel_test.mjs  번지·주소 꼴");
// LSMD(브이월드·국가공간정보포털 연속지적도): 동 이름 칸 없음 → PNU 법정동 코드로
const lsmd = (pnu, jb) => ({ SGG_OID: 1, JIBUN: jb, BCHK: "1", PNU: pnu, COL_ADM_SE: "11215" });
const g = lsmd("1121510300109120003", "912-3대"), j = lsmd("1121510500109120003", "912-3도"), u = lsmd("1199910100109120003", "912-3대");
eq(parcelInfo(g).dong, "구의동", "LSMD 구의동");
eq([g, j, u].map((p) => matchParcel(p, "구의동 912-3번지")), [3, 0, 3], "LSMD 동 + 지번(코드표에 없는 동은 거르지 않음)");
console.log("✓ parcel_test.mjs  LSMD 법정동 코드");
