"""AI 검토 패킷용 근거 조문 발췌표: 룰셋·엔진이 인용한 조문만 원문 txt(sources/txt)에서 잘라 낸다.

build.py가 불러 쓴다. 단독 실행하면 통계와 못 찾은 인용을 보여 준다: python3 excerpts.py
결과 모양: {"laws": [법령명...], "items": {"법령명|제N조[의M]|항": [{"from": 시행일|None, "src": 파일, "title": 조 제목, "text": 본문}]}}
항을 집어 인용했으면 그 항만, 아니면 조 전체를 CAP자까지 넣는다(검증용이라 넉넉히).
별표는 "법령명|별표N|" 키로 넣는다. 호를 집었으면 그 호만, 아니면 표 전체를 CAP_ANNEX자까지. 표 칸 사이 긴 공백은 " | "로 바꾼다.
"""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
TXT = HERE.parent / "sources" / "txt"
RULES = HERE.parent / "rulesets"
ENGINE = HERE.parent / "engine"
CAP = 3000
CAP_ANNEX = 20000

# 법령명 → [(시행일, 원문 txt)]. 시행일은 같은 법령 여러 판 중 기준일로 고를 때만 쓴다.
FILES = {
    "건축법": [(None, "bldg_act_21035.txt")],
    "건축법 시행령": [(None, "bldg_decree_36746.txt")],
    "서울특별시 건축 조례": [(None, "seoul_bldg_10083_20260330.txt"), ("2026-11-12", "seoul_bldg_10170_20261112.txt")],
    "국토의 계획 및 이용에 관한 법률": [(None, "landuse_act_21447.txt")],
    "국토의 계획 및 이용에 관한 법률 시행령": [(None, "nlpa_decree_36587.txt")],
    "서울특별시 도시계획 조례": [(None, "seoul_urban_10139.txt")],
    "주차장법 시행령": [(None, "parking_decree_36623.txt")],
    "주차장법 시행규칙": [(None, "parking_rule_1604.txt")],
    "주택건설기준 등에 관한 규정": [(None, "housing_std_36658.txt")],
    "건축물의 피난·방화구조 등의 기준에 관한 규칙": [(None, "fire_evac_rule_1631.txt")],
    "건축물의 설비기준 등에 관한 규칙": [(None, "bldg_equip_rule_1614.txt")],
    "지하안전관리에 관한 특별법 시행령": [(None, "underground_decree_36055.txt")],
    "녹색건축물 조성 지원법": [(None, "green_act_21467.txt")],
    "녹색건축물 조성 지원법 시행령": [(None, "green_decree_36231.txt")],
    "교육환경 보호에 관한 법률": [(None, "edu_env_act_21148.txt")],
    "교육환경 보호에 관한 법률 시행령": [(None, "edu_env_decree_36367.txt")],
    "도시교통정비 촉진법 시행령": [(None, "traffic_decree_36683.txt")],
    "소방시설 설치 및 관리에 관한 법률 시행령": [(None, "fire_facility_decree_36728.txt")],
    "서울특별시 국가유산 보존 및 활용에 관한 조례": [(None, "seoul_heritage_10042.txt")],
    "국가유산기본법 시행령": [(None, "heritage_basic_decree_34487.txt")],
    "공항시설법": [(None, "airport_act_21037.txt")],
    "경관법 시행령": [(None, "landscape_law_decree_35811.txt")],
    "서울특별시 경관 조례": [(None, "seoul_landscape_9818.txt")],
    "건축물의 에너지절약설계기준": [(None, "energy_std_2026_360.txt")],
    "빈집 및 소규모주택 정비에 관한 특례법": [(None, "smallhousing_act_21447.txt")],
    "빈집 및 소규모주택 정비에 관한 특례법 시행령": [(None, "smallhousing_decree_36586.txt")],
    "서울특별시 빈집 및 소규모주택 정비에 관한 조례": [(None, "seoul_smallhousing_10186.txt")],
    "서울특별시 도시 및 주거환경정비 조례": [(None, "seoul_urban_renewal_10117.txt")],
    "장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행령": [(None, "access_decree_35947.txt")],
    "장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행규칙": [(None, "access_rule_1166.txt")],
    "서울특별시 환경영향평가 조례": [(None, "seoul_eia_9660.txt")],
    "서울특별시 녹색건축물 설계기준": [(None, "seoul_green_std_2025_7.txt")],
}
# (법령명, 별표 번호) → 원문 txt. 번호 없는 별표(경관법 시행령 [별표])는 "".
ANNEX = {
    ("건축법 시행령", "2"): "annex2.txt",
    ("서울특별시 건축 조례", "4"): "annex4.txt",
    ("국토의 계획 및 이용에 관한 법률 시행령", "4"): "nlpa_annex4.txt",
    ("국토의 계획 및 이용에 관한 법률 시행령", "5"): "nlpa_annex5.txt",
    ("국토의 계획 및 이용에 관한 법률 시행령", "6"): "nlpa_annex6.txt",
    ("서울특별시 도시계획 조례", "4"): "seoul_urban_annex4.txt",
    ("서울특별시 도시계획 조례", "5"): "seoul_urban_annex5.txt",
    ("주차장법 시행령", "1"): "parking_decree_annex1.txt",
    ("서울특별시 주차장 설치 및 관리 조례", "2"): "seoul_parking_annex2.txt",
    ("도시교통정비 촉진법 시행령", "1"): "traffic_annex1.txt",
    ("공항시설법 시행규칙", "2"): "airport_rule_annex2.txt",
    ("경관법 시행령", ""): "landscape_law_annex.txt",
    ("건축물의 에너지절약설계기준", "9"): "energy_annex9.txt",
    ("서울특별시 환경영향평가 조례", "1"): "seoul_eia_annex1.txt",
    ("서울특별시 국가유산 보존 및 활용에 관한 조례", "2"): "seoul_heritage_annex2.txt",
    ("건축물의 설비기준 등에 관한 규칙", "1의2"): "설비기준규칙_별표1의2_승용승강기설치기준.txt",
    ("소방시설 설치 및 관리에 관한 법률 시행령", "2"): "소방시설법시행령_별표2_특정소방대상물.txt",
    ("소방시설 설치 및 관리에 관한 법률 시행령", "4"): "소방시설법시행령_별표4_소방시설종류.txt",
    ("소방시설 설치 및 관리에 관한 법률 시행령", "5"): "소방시설법시행령_별표5_설치면제기준.txt",
    ("소방시설 설치 및 관리에 관한 법률 시행령", "7"): "소방시설법시행령_별표7_수용인원산정.txt",
    ("장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행령", "1"): "장애인등편의법시행령_별표1_편의시설설치대상.txt",
    ("장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행령", "2"): "장애인등편의법시행령_별표2_편의시설종류설치기준.txt",
    ("장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행규칙", "1"): "장애인등편의법시행규칙_별표1_구조재질세부기준.txt",
}
LAWS = sorted(set(FILES) | {law for law, _ in ANNEX}, key=lambda s: (-len(s), s))
ANNEX_CITE = re.compile(r"별표\s*((?:\d+(?:의\d+)?)(?:\s*[·,]\s*\d+(?:의\d+)?)*)?((?:(?!별표|제\d+조)[^;])*)")

# 인용문에서 판 번호로 집어 고를 때(예: "제35조제1항제3호 (제10083호, …)")
EDITION = {"제10083호": "seoul_bldg_10083_20260330.txt", "제10170호": "seoul_bldg_10170_20261112.txt"}

CIRC = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
ART_HEAD = re.compile(r"^\s*제(\d+)조(?:의(\d+))?\s*\(([^)]*)\)")
NOISE = re.compile(r"^\s*(법제처\s+\d+\s+국가법령정보센터|법제처.*국가법령정보센터)\s*$")
TAGS = re.compile(r"<(?:개정|신설|본조신설|전문개정|제목개정|단서신설)[^>]*>|\[(?:전문개정|본조신설|제목개정|종전[^\]]*)[^\]]*\]")
CITE = re.compile(r"제(\d+)조(?:의(\d+))?((?:(?!제\d+조).)*)")
PARA = re.compile(r"제(\d+)항|([①-⑳])")
CAP_ITEM = 1500


def para_nums(tail):
    return [int(m[1]) if m[1] else CIRC.index(m[2]) + 1 for m in PARA.finditer(tail or "")]


def parse_cites(article):
    """'제86조제6항·제7항, 제3조' → [('86', None, [6, 7]), ('3', None, [])]"""
    article = re.sub(r"\([^)]*\)", "", article or "")  # "(법 제61조제4항 배제 규정 없음)" 같은 설명은 빼고
    tails = [(m, m[3].split("별표")[0]) for m in CITE.finditer(article)]  # "별표4 제1호"의 호는 조문 호가 아님
    # "제1호~제16호" 같은 범위는 호를 집지 않은 것으로 본다
    return [(m[1], m[2], para_nums(t), [] if "~" in t else [int(h) for h in re.findall(r"제(\d+)호", t)]) for m, t in tails]


def load_articles(fname, _cache={}):
    """조 번호 → (제목, 정리한 본문). 부칙 앞까지만 본다."""
    if fname in _cache:
        return _cache[fname]
    lines = (TXT / fname).read_text(encoding="utf-8", errors="replace").splitlines()
    # 쪽마다 되풀이되는 머리글(법령명 등)은 본문이 아니다
    cnt = {}
    for ln in lines:
        cnt[ln.strip()] = cnt.get(ln.strip(), 0) + 1
    header = {k for k, n in cnt.items() if n >= 4 and 0 < len(k) < 60 and re.search(r"(법|시행령|시행규칙|조례|규칙|기준|규정)$", k)}
    arts, cur = {}, None
    for ln in lines:
        if re.match(r"^\s*부\s*칙", ln):
            break
        if NOISE.match(ln) or ln.strip() in header:
            continue
        m = ART_HEAD.match(ln)
        if m:
            key = m[1] + (f"의{m[2]}" if m[2] else "")
            # 목차(제목만 있는 줄)는 본문이 나오면 덮어쓰고, 본문이 있는 조는 처음 것만 쓴다
            have = key in arts and len("".join(arts[key][1]).strip()) > 30
            cur = None if have else key
            if cur:
                arts[cur] = [m[3].strip(), [ln[m.end():]]]
            continue
        if cur:
            arts[cur][1].append(ln)
    out = {}
    for k, (title, body) in arts.items():
        text = TAGS.sub("", join_lines(body))
        text = re.sub(r"\s+", " ", text).strip()
        if text:
            out[k] = (title, text)
    _cache[fname] = out
    return out


HANGUL = re.compile(r"[가-힣]")
# 줄바꿈이 낱말 가운데를 끊은 경우("높이 |는 일조")를 붙인다. 다음 줄 첫 낱말이 1~2자 조사·어미일 때만.
WRAP_NEXT = re.compile(r"^([가-힣]{1,2})(?=[\s.,)」]|$)|^[ㆍ)」]")
STANDALONE = {"및", "등", "또는", "각", "그", "수", "것", "때", "중", "외", "후", "전", "안", "위", "해당", "다음", "모든", "어느", "하나", "따로", "같은", "관한", "따른", "의한", "이하", "이상", "미만", "초과", "경우", "다만", "별표"}


def join_lines(body):
    out = ""
    for ln in (x.strip() for x in body):
        if not ln:
            continue
        m = WRAP_NEXT.match(ln)
        glue = out and HANGUL.match(out[-1]) and m and (m.group(1) or "") not in STANDALONE
        out += ("" if glue else " ") + ln if out else ln
    return out


def split_items(text):
    """항(또는 항 없는 조) 본문을 머리말과 1. 2. … 호로 나눈다. 번호가 1부터 이어지는 것만 호 머리로 본다."""
    heads, want = [], 1
    for m in re.finditer(r"(?:^|\s)(\d+)\. ", text):
        if int(m[1]) == want:
            heads.append((m.start(), want))
            want += 1
    if not heads:
        return text, {}
    items = {n: text[i: (heads[j + 1][0] if j + 1 < len(heads) else len(text))].strip() for j, (i, n) in enumerate(heads)}
    return text[: heads[0][0]].strip(), items


def split_paras(text):
    """본문을 ①②… 항으로 나눈다. 항이 없으면 {}."""
    idx = [(i, CIRC.index(ch) + 1) for i, ch in enumerate(text) if ch in CIRC]
    # 순서대로 1,2,3…으로 이어지는 것만 항 머리로 본다(본문 속 인용 ①은 건너뜀)
    heads, want = [], 1
    for i, n in idx:
        if n == want:
            heads.append((i, n))
            want += 1
    return {n: text[i: (heads[j + 1][0] if j + 1 < len(heads) else len(text))].strip() for j, (i, n) in enumerate(heads)}


def cut(s, cap=CAP):
    return s if len(s) <= cap else s[:cap].rstrip() + " …(생략)"


def parse_annexes(article):
    """'별표4 제1호·제2호' → [('4', [1, 2])], '별표 2·4·5·7' → [('2', []), ('4', []), …], '별표' → [('', [])]"""
    article = re.sub(r"\([^)]*\)", "", article or "")
    out = []
    for m in ANNEX_CITE.finditer(article):
        nums = re.split(r"\s*[·,]\s*", m[1]) if m[1] else [""]
        hos = [int(h) for h in re.findall(r"제(\d+)호", m[2] or "")] if len(nums) == 1 and "~" not in (m[2] or "") else []
        out += [(n, hos) for n in nums]
    return out


def load_annex(fname, _cache={}):
    """별표 원문: 첫 줄의 깨진 머리(서식 코드)는 버리고, 표 칸 사이 긴 공백은 ' | '로 바꾼다."""
    if fname not in _cache:
        raw = (TXT / fname).read_text(encoding="utf-8", errors="replace")
        raw = raw[raw.find("[별표"):] if "[별표" in raw[:200] else raw
        raw = re.sub(r"[\u3400-\u4dbf\u4e00-\u9fff\u6100-\u7fff]{3,}", "", raw[:200]) + raw[200:]
        lines = [re.sub(r"\s{3,}", " | ", ln.strip()) for ln in raw.splitlines()]
        lines = [ln for ln in lines if ln and not NOISE.match(ln)]
        title = re.sub(r"<[^>]*>", "", lines[0]).replace("■", "").strip() if lines else ""
        _cache[fname] = (title, "\n".join(lines[1:]) if len(lines) > 1 else "")
    return _cache[fname]


def annex_items(text):
    """별표 본문을 줄 머리 '1.' '2.' …로 나눈다(1부터 이어지는 것만)."""
    heads, want = [], 1
    for m in re.finditer(r"(?:^|\n)\s*(\d+)\.\s", text):
        if int(m[1]) == want:
            heads.append((m.start(), want))
            want += 1
    return {n: text[i: (heads[j + 1][0] if j + 1 < len(heads) else len(text))].strip() for j, (i, n) in enumerate(heads)}


def collect_citations():
    """룰셋 {law, article}와 엔진 소스 문자열의 '법령명 제N조…'를 모은다."""
    cites = set()

    def walk(o):
        if isinstance(o, dict):
            if isinstance(o.get("law"), str) and isinstance(o.get("article"), str):
                cites.add((o["law"].strip(), o["article"]))
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    for f in ["law-common.json", "ordinance-seoul.json", "use-apartment.json"]:
        walk(json.loads((RULES / f).read_text(encoding="utf-8")))
    names = LAWS
    for js in ENGINE.glob("*.js"):
        for s in re.findall(r'"([^"\n]*(?:제\d+조|별표)[^"\n]*)"', js.read_text(encoding="utf-8")):
            for n in names:
                i = s.find(n + " ")
                if i >= 0:
                    cites.add((n, s[i + len(n):]))
                    break
    return cites


def build():
    items, missing = {}, []
    for law, article in sorted(collect_citations()):
        law = law.replace("ㆍ", "·")
        if "별표" in article:
            for no, hos in parse_annexes(article):
                fname = ANNEX.get((law, no))
                if not fname:
                    missing.append((law, f"별표{no}", "원문 없음"))
                    continue
                title, text = load_annex(fname)
                k, body = f"{law}|별표{no}|", text
                hs = annex_items(text) if hos else {}
                pick = [h for h in hos if h in hs]
                if pick:
                    k += "|" + ",".join(map(str, pick))
                    body = "\n".join(hs[h] for h in pick)
                items.setdefault(k, [{"from": None, "src": fname, "title": title, "text": cut(body, CAP_ANNEX)}])
        if law not in FILES:
            if "별표" not in article:
                missing.append((law, article, "원문 없음"))
            continue
        ed = next((f for k, f in EDITION.items() if k in article), None)
        editions = [(d, f) for d, f in FILES[law] if not ed or f == ed]
        for no, sub, paras, hos in parse_cites(article):
            key0 = f"제{no}조" + (f"의{sub}" if sub else "")
            for frm, fname in editions:
                arts = load_articles(fname)
                if key0[1:].replace("조", "", 1) not in arts:
                    missing.append((law, key0, fname))
                    continue
                title, text = arts[key0[1:].replace("조", "", 1)]
                ps = split_paras(text)
                targets = [p for p in paras if p in ps] or [None]
                for p in targets:
                    body = ps[p] if p else text
                    k = f"{law}|{key0}|{p or ''}"
                    # 항이 하나이고 호를 집었으면 머리말 + 그 호들만(예: 영 제119조제1항제5호)
                    if hos and len(targets) == 1:
                        head, hs = split_items(body)
                        pick = [h for h in hos if h in hs]
                        if pick:
                            k += "|" + ",".join(map(str, pick))
                            body = cut(head, 250) + " " + " ".join(cut(hs[h], CAP_ITEM) for h in pick)
                    ent = {"from": frm if len(FILES[law]) > 1 else None, "src": fname, "title": title,
                           "text": cut(body, CAP + CAP_ITEM if k.count("|") > 2 else CAP)}
                    lst = items.setdefault(k, [])
                    if not any(e["src"] == fname for e in lst):
                        lst.append(ent)
    return {"laws": LAWS, "items": items}, missing


if __name__ == "__main__":
    data, missing = build()
    size = len(json.dumps(data, ensure_ascii=False).encode())
    print(f"발췌 {len(data['items'])}건, {size / 1024:.0f} KB")
    for m in missing:
        print("못 찾음:", *m)
