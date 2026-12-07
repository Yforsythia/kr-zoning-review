// 토지이용계획확인서(토지이음 출력 PDF·복사한 글)에서 용도지역과 지역·지구등을 읽어 화면 체크 항목으로 바꾼다.
// 확인도면 범례에는 주변 필지의 지역도 나오므로 "확인도면" 앞(지역지구등 지정여부 칸)만 본다.
// PDF 글은 줄바꿈이 단어 중간에 끼므로 공백을 모두 지우고 찾는다.

// [찾을 글(공백 없이), 켤 항목, 표시 이름, 메모]
const RULES = [
  [/지구단위계획구역/, "site.in_district_unit_plan", "지구단위계획구역", "획지별 건폐율·용적률·높이는 결정도서로 확인"],
  [/경관지구/, "site.in_landscape_district", "경관지구"],
  [/중점경관관리구역/, "site.in_key_landscape_area", "중점경관관리구역"],
  [/특별가로구역/, "site.in_special_street_zone", "특별가로구역"],
  [/건축협정구역/, "site.in_building_agreement", "건축협정구역", "협정에 이격 내용이 있는지 확인"],
  [/대공방어협조구역|비행안전(제\d+)?구역|비행제한구역|장애물제한표면|고도지구|역사문화환경보존지역|문화재보호구역|국가유산보호구역|고도제한/, "site.other_height_limit", "다른 법령 높이 제한", "높이 값은 수동 입력"],
  [/택지개발지구|대지조성사업지구|지역개발사업구역|산업단지|도시개발구역|정비구역/, "site.south_sunlight_area", "정남방향 일조 적용 가능 지역", "적용하려면 고시된 정남방향 높이 확인"],
  [/제2종일반주거지역\(7층이하\)|7층이하/, "flag:seoul_res2_7f", "서울 2종일주 7층 이하 구역"],
];
// 체크로 바꾸지 않고 알려만 주는 것
const NOTES = [
  [/가로구역/, "가로구역별 최고높이 지정 대상일 수 있음 → 고시 팩 필요"],
  [/과밀억제권역/, "과밀억제권역(수도권정비계획법)"],
  [/상대보호구역|절대보호구역/, "교육환경보호구역(용도 제한 확인)"],
  [/토지거래계약에관한허가구역/, "토지거래허가구역"],
];

const squash = (s) => s.replace(/\s+/g, "");

// zones: { code: "제1종일반주거지역", ... }
export function parseLandUse(text, zones) {
  const raw = text || "";
  const all = squash(raw);
  const cut = all.search(/확인도면|범례/);
  const body = cut > 0 ? all.slice(0, cut) : all;
  const nlpaStart = body.search(/국토의계획및이용에관한법률」?에따른지역/);
  const otherStart = body.search(/다른법령등에따른지역/);
  const nlpa = nlpaStart >= 0 ? body.slice(nlpaStart, otherStart > nlpaStart ? otherStart : undefined) : body;
  const other = otherStart >= 0 ? body.slice(otherStart) : "";

  const out = { address: null, area: null, zones: [], urban: null, flags: {}, found: [], notes: [], matched: !!body.match(/지역ㆍ?지구|용도지역|지목/) };
  const addr = raw.match(/소재지\s*([^\n]+?)(?:\n|지목)/);
  if (addr) out.address = addr[1].trim();
  const area = all.match(/면적([\d,.]+)㎡/);
  if (area) out.area = Number(area[1].replace(/,/g, ""));

  // 용도지역: 이름이 긴 것부터(일반상업 ⊂ 중심상업 같은 겹침 없음, 보전관리·보전녹지 구분)
  const names = Object.entries(zones).sort((a, b) => b[1].length - a[1].length);
  let rest = nlpa;
  for (const [code, name] of names) {
    const n = squash(name);
    if (rest.includes(n)) { out.zones.push(code); rest = rest.split(n).join("|"); }
  }
  out.urban = /도시지역/.test(nlpa) ? true : (/관리지역|농림지역|자연환경보전지역/.test(nlpa) ? false : null);
  if (out.zones.length > 1) out.notes.push(`용도지역이 ${out.zones.length}개입니다(필지가 걸쳐 있음). 면적이 큰 쪽을 확인해 고르세요`);

  const scan = nlpa + other;
  for (const [re, key, label, memo] of RULES) {
    const m = scan.match(re);
    out.flags[key] = !!m;
    if (m) {
      // 괄호 안 설명(위탁고도 등)을 근거로 같이 보여 준다
      const i = scan.indexOf(m[0]);
      const tail = scan.slice(i, i + m[0].length + 30).match(/^[^,<]*(\([^)]*\))?/)[0];
      out.found.push({ key, label, text: tail, memo: memo || "" });
    }
  }
  for (const [re, msg] of NOTES) if (re.test(scan)) out.notes.push(msg);
  return out;
}
