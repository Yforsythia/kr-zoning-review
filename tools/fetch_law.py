#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
법제처 국가법령정보 공동활용 OPEN API로 규모검토 룰셋이 인용하는 법령의 현행 원문을 받는다.

  사용(Windows):  python fetch_law.py --oc 내OC값
  사용(맥):       python3 fetch_law.py --oc 내OC값
  또는 환경 변수 LAW_OC에 OC 값을 넣고 --oc 없이 실행.

  --ip        이 PC의 공인 IP만 확인(API 신청 정보에 등록할 IP)
  --only 건축법,주차장법   이름에 그 글자가 들어간 것만
  --selftest  견본 응답으로 해석 시험(인터넷 안 씀)

결과: 이 파일 옆 law_api_YYYYMMDD 폴더
  manifest.json        받은 법령 목록(법령ID·일련번호·공포·시행일, 받은 시각, 실패 이유)
  <이름>.xml           API 응답 원본(그대로)
  <이름>.json          조문·별표를 정리한 것({meta, articles:[{no, branch, title, text, effective}], annexes:[...]})
폴더를 압축해 대화창에 올리면 레포 sources/law_api/에 넣고 룰셋과 대조한다.

파이썬 기본 기능만 쓴다(따로 설치할 것 없음). Python 3.8 이상.
"""
import argparse
import datetime
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

BASE = "https://www.law.go.kr/DRF"

# 받을 목록: (구분, 이름). 구분 law = 법률·시행령·시행규칙, ordin = 자치법규(조례), admrul = 행정규칙(고시·훈령)
# 이름은 룰셋 sources[].law 표기와 같게 쓴다(검색 결과에서 이름이 똑같은 현행 법령을 고른다).
LAWS = [
    ("law", "건축법"),
    ("law", "건축법 시행령"),
    ("law", "건축법 시행규칙"),
    ("law", "건축물의 피난·방화구조 등의 기준에 관한 규칙"),
    ("law", "건축물의 설비기준 등에 관한 규칙"),
    ("law", "국토의 계획 및 이용에 관한 법률"),
    ("law", "국토의 계획 및 이용에 관한 법률 시행령"),
    ("law", "주차장법"),
    ("law", "주차장법 시행령"),
    ("law", "주차장법 시행규칙"),
    ("law", "주택법"),  # 제2조제20호 도시형 생활주택(세대수·국민주택규모)
    ("law", "주택법 시행령"),
    ("law", "주택건설기준 등에 관한 규정"),
    ("law", "소방시설 설치 및 관리에 관한 법률 시행령"),
    ("law", "장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행령"),
    ("law", "장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행규칙"),
    ("law", "녹색건축물 조성 지원법"),
    ("law", "녹색건축물 조성 지원법 시행령"),
    ("law", "지하안전관리에 관한 특별법 시행령"),
    ("law", "도시교통정비 촉진법 시행령"),
    ("law", "교육환경 보호에 관한 법률"),
    ("law", "경관법 시행령"),
    ("law", "공항시설법"),
    ("law", "공항시설법 시행규칙"),
    ("law", "빈집 및 소규모주택 정비에 관한 특례법"),
    ("law", "빈집 및 소규모주택 정비에 관한 특례법 시행령"),
    ("admrul", "건축물의 에너지절약설계기준"),
    ("ordin", "서울특별시 건축 조례"),
    ("ordin", "서울특별시 도시계획 조례"),
    ("ordin", "서울특별시 주차장 설치 및 관리 조례"),
    ("ordin", "서울특별시 교통영향평가에 관한 조례"),  # 도시교통정비 촉진법 시행령 제13조의2⑦ 위임(교통영향평가)
    ("ordin", "서울특별시 국가유산 보존 및 활용에 관한 조례"),
    ("ordin", "서울특별시 환경영향평가 조례"),
    ("ordin", "서울특별시 경관 조례"),
    ("ordin", "서울특별시 빈집 및 소규모주택 정비에 관한 조례"),
]

# 검색 결과 항목의 이름·일련번호·시행일 등 칸(구분마다 이름이 다르다)
FIELDS = {
    "law": {"item": "law", "name": "법령명한글", "mst": "법령일련번호", "id": "법령ID", "eff": "시행일자", "prom": "공포일자", "promno": "공포번호", "cur": "현행연혁코드"},
    "ordin": {"item": "law", "name": "자치법규명", "mst": "자치법규일련번호", "id": "자치법규ID", "eff": "시행일자", "prom": "공포일자", "promno": "공포번호", "cur": "현행연혁코드"},
    "admrul": {"item": "admrul", "name": "행정규칙명", "mst": "행정규칙일련번호", "id": "행정규칙ID", "eff": "시행일자", "prom": "발령일자", "promno": "발령번호", "cur": "현행연혁구분"},
}


def norm(s):
    """이름 비교용: 공백·가운뎃점 표기 차이를 없앤다."""
    return re.sub(r"[\s·ㆍ・]", "", s or "")


def text_of(el):
    return "".join(el.itertext()).strip() if el is not None else ""


def child(el, name):
    for c in el:
        if c.tag == name:
            return c
    return None


def ctext(el, name):
    return text_of(child(el, name))


class ApiError(Exception):
    pass


def get(url, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "scale-review-fetch/1.0"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read()
        except Exception as e:  # 연결 끊김 등은 잠시 뒤 다시
            last = e
            time.sleep(1.5 * (i + 1))
    raise ApiError(f"연결 실패: {last}")


def check_error(root):
    """API가 돌려준 오류(사용자 검증 실패 등)를 알기 쉬운 말로."""
    res = ctext(root, "result")
    if res and ("실패" in res or "오류" in res):
        msg = ctext(root, "msg")
        hint = ""
        if "사용자" in res or "IP" in msg:
            hint = "\n  → 이 PC의 IP를 API 신청 정보(서버장비의 IP주소)에 등록하세요. 'python fetch_law.py --ip'로 IP를 볼 수 있습니다."
        if "필수" in res:
            hint = "\n  → OC 값이 비었거나 틀렸습니다. --oc 값을 확인하세요."
        raise ApiError(f"{res} {msg}{hint}")


def search(oc, target, name):
    f = FIELDS[target]
    q = urllib.parse.urlencode({"OC": oc, "target": target, "type": "XML", "query": name, "display": 100})
    raw = get(f"{BASE}/lawSearch.do?{q}")
    root = ET.fromstring(raw)
    check_error(root)
    items = [e for e in root.iter(f["item"])]
    cand = [e for e in items if norm(ctext(e, f["name"])) == norm(name)]
    if not cand:
        return None, [ctext(e, f["name"]) for e in items][:10]
    # 현행을 앞에, 그다음 시행일이 늦은 것
    def key(e):
        cur = ctext(e, f["cur"])
        return (0 if ("현행" in cur or cur == "") else 1, -int(re.sub(r"\D", "", ctext(e, f["eff"])) or 0))
    cand.sort(key=key)
    e = cand[0]
    meta = {k: ctext(e, v) for k, v in f.items() if k != "item"}
    return meta, None


def service(oc, target, mst):
    # 법령·자치법규는 MST(일련번호), 행정규칙은 ID(일련번호)로 본문을 부른다
    keyname = "ID" if target == "admrul" else "MST"
    q = urllib.parse.urlencode({"OC": oc, "target": target, "type": "XML", keyname: mst})
    raw = get(f"{BASE}/lawService.do?{q}")
    root = ET.fromstring(raw)
    check_error(root)
    return raw, root


# 조문 단위로 보이는 요소: 법령 = 조문단위, 자치법규 = 조, 행정규칙 = 조문단위(또는 조문)
ART_TAGS = ("조문단위", "조")
ANNEX_TAGS = ("별표단위",)


def flat(el, skip=()):
    """조문 안의 본문(조문내용·항·호·목 내용)을 차례대로 이어 붙인다. 번호 칸은 내용 칸에 이미 들어 있어 뺀다."""
    out = []
    for e in el.iter():
        if e is el or e.tag in skip:
            continue
        if e.tag.endswith("내용") and (e.text or "").strip():
            out.append(re.sub(r"[ \t]+", " ", e.text.strip()))
    return "\n".join(out)


HEAD = re.compile(r"^\s*제\s*(\d+)\s*조(?:\s*의\s*(\d+))?\s*(?:\(([^)]*)\))?")


def parse(root):
    arts = []
    for e in root.iter():
        if e.tag not in ART_TAGS:
            continue
        no = ctext(e, "조문번호") or ctext(e, "조번호")
        if not no:
            continue
        kind = ctext(e, "조문여부")
        if kind and kind not in ("조문", "Y"):  # 장·절 제목(법령 "전문", 자치법규 "N")은 뺀다
            continue
        br = ctext(e, "조문가지번호") or ctext(e, "조가지번호") or ""
        # 자치법규: 조문번호 6자리 = 조 4자리 + 가지 2자리(000302 = 제3조의2)
        if re.fullmatch(r"\d{6}", no):
            no, br = str(int(no[:4])), (str(int(no[4:])) if int(no[4:]) else "")
        arts.append({
            "no": no,
            "branch": br,
            "title": ctext(e, "조문제목") or ctext(e, "조제목"),
            "effective": ctext(e, "조문시행일자"),
            "changed": ctext(e, "조문변경여부"),
            "text": flat(e) or text_of(e),
        })
    # 행정규칙(고시): 조문 단위 묶음 없이 조문내용만 줄줄이 온다 → "제n조(제목)" 머리로 나눈다
    if not arts:
        for e in root.iter("조문내용"):
            t = (e.text or "").strip()
            m = HEAD.match(t)
            if not m:
                continue
            arts.append({"no": m.group(1), "branch": m.group(2) or "", "title": (m.group(3) or "").strip(), "effective": "", "changed": "", "text": re.sub(r"[ \t]+", " ", t)})
    annexes = []
    for e in root.iter():
        if e.tag not in ANNEX_TAGS:
            continue
        annexes.append({
            "no": ctext(e, "별표번호"),
            "branch": ctext(e, "별표가지번호"),
            "kind": ctext(e, "별표구분"),
            "title": ctext(e, "별표제목"),
            "text": ctext(e, "별표내용"),
            "file": ctext(e, "별표서식파일링크") or ctext(e, "별표서식PDF파일링크") or ctext(e, "별표첨부파일명"),
        })
    return arts, annexes


def reparse(d):
    """받아 둔 응답 원본(.xml)으로 .json을 다시 만든다. manifest의 meta를 그대로 쓴다."""
    man = json.load(open(os.path.join(d, "manifest.json"), encoding="utf-8"))
    n = 0
    for it in man["items"]:
        fn = it.get("file")
        if not fn or not os.path.exists(os.path.join(d, fn + ".xml")):
            continue
        root = ET.parse(os.path.join(d, fn + ".xml")).getroot()
        arts, annexes = parse(root)
        meta = {k: it[k] for k in ("name", "mst", "id", "eff", "prom", "promno", "cur") if k in it}
        with open(os.path.join(d, fn + ".json"), "w", encoding="utf-8") as fh:
            json.dump({"meta": {**meta, "target": it["target"], "query": it["name"]}, "articles": arts, "annexes": annexes}, fh, ensure_ascii=False, indent=1)
        it["articles"], it["annexes"] = len(arts), len(annexes)
        n += 1
    with open(os.path.join(d, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(man, fh, ensure_ascii=False, indent=1)
    return n


def safe(name):
    return re.sub(r"[^\w가-힣]+", "_", name).strip("_")


def my_ip():
    for u in ("https://checkip.amazonaws.com", "https://api.ipify.org"):
        try:
            return get(u, tries=1).decode().strip()
        except Exception:
            continue
    return None


def run(oc, only):
    day = datetime.date.today().strftime("%Y%m%d")
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), f"law_api_{day}")
    os.makedirs(out, exist_ok=True)
    todo = [(t, n) for t, n in LAWS if not only or any(o in n for o in only)]
    manifest = {"fetched_at": datetime.datetime.now().isoformat(timespec="seconds"), "items": []}
    ok = 0
    for t, name in todo:
        row = {"target": t, "name": name}
        try:
            meta, others = search(oc, t, name)
            if not meta:
                row["error"] = "검색 결과에 이름이 똑같은 법령이 없음"
                row["similar"] = others
                print(f"  ? {name}: 못 찾음 (비슷한 이름: {', '.join(others or []) or '없음'})")
            else:
                raw, root = service(oc, t, meta["mst"])
                arts, annexes = parse(root)
                fn = safe(name)
                with open(os.path.join(out, fn + ".xml"), "wb") as fh:
                    fh.write(raw)
                with open(os.path.join(out, fn + ".json"), "w", encoding="utf-8") as fh:
                    json.dump({"meta": {**meta, "target": t, "query": name}, "articles": arts, "annexes": annexes}, fh, ensure_ascii=False, indent=1)
                row.update(meta, file=fn, articles=len(arts), annexes=len(annexes))
                ok += 1
                print(f"  ✓ {name}  시행 {meta.get('eff')}  조문 {len(arts)}개 · 별표 {len(annexes)}개")
        except ApiError as e:
            row["error"] = str(e)
            print(f"  ✗ {name}: {e}")
            if "사용자" in str(e) or "필수" in str(e):
                manifest["items"].append(row)
                break  # 인증 문제는 나머지도 다 실패하므로 멈춤
        except ET.ParseError as e:
            row["error"] = f"응답을 읽지 못함: {e}"
            print(f"  ✗ {name}: 응답을 읽지 못함")
        manifest["items"].append(row)
        time.sleep(0.4)  # 서버에 부담 주지 않게
    with open(os.path.join(out, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    print(f"\n{ok}/{len(todo)}개 받음 → {out}")
    print("이 폴더를 압축(zip)해서 대화창에 올려 주세요.")
    return ok


SAMPLE_SEARCH = """<?xml version="1.0" encoding="UTF-8"?><LawSearch><target>law</target><totalCnt>2</totalCnt>
<law id="1"><법령일련번호>270000</법령일련번호><현행연혁코드>현행</현행연혁코드><법령명한글>건축법</법령명한글><법령ID>001823</법령ID><공포일자>20260211</공포일자><공포번호>21035</공포번호><시행일자>20260227</시행일자></law>
<law id="2"><법령일련번호>270001</법령일련번호><현행연혁코드>현행</현행연혁코드><법령명한글>건축법 시행령</법령명한글><법령ID>002118</법령ID><시행일자>20261006</시행일자></law>
</LawSearch>"""
SAMPLE_SERVICE = """<?xml version="1.0" encoding="UTF-8"?><법령 법령키="0018232026"><기본정보><법령명_한글>건축법</법령명_한글><시행일자>20260227</시행일자></기본정보>
<조문><조문단위 조문키="0000001"><조문번호>6</조문번호><조문여부>전문</조문여부><조문내용>제6장 건축물의 구조 및 재료 등</조문내용></조문단위>
<조문단위 조문키="0061000"><조문번호>61</조문번호><조문여부>조문</조문여부><조문제목>일조 등의 확보를 위한 건축물의 높이 제한</조문제목><조문시행일자>20260227</조문시행일자>
<조문내용>제61조(일조 등의 확보를 위한 건축물의 높이 제한)</조문내용>
<항><항번호>①</항번호><항내용>① 전용주거지역과 일반주거지역 안에서 건축하는 건축물의 높이는 일조 등의 확보를 위하여 정북방향의 인접 대지경계선으로부터의 거리에 따라 대통령령으로 정하는 높이 이하로 하여야 한다.</항내용></항>
<항><항번호>②</항번호><항내용>② 다음 각 호의 어느 하나에 해당하는 공동주택은 ...</항내용><호><호번호>1.</호번호><호내용>1. 인접 대지경계선 등의 방향으로 채광을 위한 창문 등을 두는 경우</호내용></호></항>
</조문단위>
<조문단위 조문키="0061020"><조문번호>61</조문번호><조문가지번호>2</조문가지번호><조문여부>조문</조문여부><조문제목>가지 조문</조문제목><조문내용>제61조의2(가지 조문) 내용</조문내용></조문단위></조문>
<별표><별표단위 별표키="000100"><별표번호>0001</별표번호><별표구분>별표</별표구분><별표제목>대지의 공지 기준</별표제목><별표내용>1. 건축선으로부터 ...</별표내용></별표단위></별표>
</법령>"""
SAMPLE_ERROR = """<?xml version="1.0" encoding="UTF-8"?><Response><result>사용자 정보 검증에 실패하였습니다.</result><msg>OPEN API 호출 시 사용자 검증을 위하여 정확한 서버장비의 IP주소 및 도메인주소를 등록해 주세요.</msg></Response>"""


def selftest():
    bad = 0
    def ok(c, m):
        nonlocal bad
        print(("✓ " if c else "✗ ") + m)
        bad += 0 if c else 1
    root = ET.fromstring(SAMPLE_SEARCH)
    f = FIELDS["law"]
    items = [e for e in root.iter(f["item"])]
    hit = [e for e in items if norm(ctext(e, f["name"])) == norm("건축법")]
    ok(len(hit) == 1 and ctext(hit[0], "법령일련번호") == "270000", "검색: 이름이 똑같은 것만(건축법 ≠ 건축법 시행령)")
    arts, annexes = parse(ET.fromstring(SAMPLE_SERVICE.encode("utf-8")))
    ok(len(arts) == 2, f"조문 2개(장 제목 뺌): {len(arts)}")
    a = arts[0]
    ok(a["no"] == "61" and a["title"].startswith("일조") and "정북방향" in a["text"] and "1. 인접" in a["text"] and a["effective"] == "20260227", "제61조: 제목·항·호·조문시행일")
    ok(arts[1]["branch"] == "2", "제61조의2: 가지번호")
    ok(len(annexes) == 1 and annexes[0]["title"] == "대지의 공지 기준", "별표 1개")
    try:
        check_error(ET.fromstring(SAMPLE_ERROR.encode("utf-8")))
        ok(False, "오류 응답 알아챔")
    except ApiError as e:
        ok("IP" in str(e), "오류 응답 알아챔(IP 등록 안내)")
    ok(norm("장애인·노인·임산부") == norm("장애인ㆍ노인ㆍ임산부"), "가운뎃점 표기 차이 무시")
    ordin = """<LawService><조문><조 조문번호="000100"><조문번호>000100</조문번호><조문여부>N</조문여부><조제목 /><조내용>제1장 총칙</조내용></조>
<조 조문번호="000302"><조문번호>000302</조문번호><조문여부>Y</조문여부><조제목>대지 안의 공지</조제목><조내용>제3조의2(대지 안의 공지) ① 내용</조내용></조></조문></LawService>"""
    oa, _ = parse(ET.fromstring(ordin.encode("utf-8")))
    ok(len(oa) == 1 and oa[0]["no"] == "3" and oa[0]["branch"] == "2" and oa[0]["title"] == "대지 안의 공지", "자치법규: 000302 = 제3조의2, 장 제목(N) 뺌")
    adm = """<AdmRulService><조문내용>제1조(목적) 이 기준은 ...</조문내용><조문내용>제2조의3(정의) ...</조문내용><조문내용>제1장 총칙</조문내용></AdmRulService>"""
    aa, _ = parse(ET.fromstring(adm.encode("utf-8")))
    ok(len(aa) == 2 and aa[1]["no"] == "2" and aa[1]["branch"] == "3" and aa[1]["title"] == "정의", "행정규칙: 조문내용 머리로 나눔")
    print("모두 통과" if not bad else f"{bad} 실패")
    return bad


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔 한글
    except Exception:
        pass
    ap = argparse.ArgumentParser(description="법제처 OPEN API로 규모검토 인용 법령 원문 받기")
    ap.add_argument("--oc", default=os.environ.get("LAW_OC"), help="OPEN API 신청 때 받은 OC 값(또는 환경 변수 LAW_OC)")
    ap.add_argument("--only", default="", help="쉼표로: 이름에 이 글자가 들어간 것만")
    ap.add_argument("--ip", action="store_true", help="이 PC의 공인 IP 확인")
    ap.add_argument("--selftest", action="store_true", help="견본 응답으로 해석 시험")
    ap.add_argument("--reparse", metavar="폴더", help="받아 둔 .xml로 .json만 다시 만들기(인터넷 안 씀)")
    a = ap.parse_args()
    if a.reparse:
        n = reparse(a.reparse)
        print(f"{n}개 다시 정리함 → {a.reparse}")
        return
    if a.selftest:
        sys.exit(1 if selftest() else 0)
    if a.ip:
        ip = my_ip()
        print(f"이 PC의 공인 IP: {ip}" if ip else "IP를 확인하지 못했습니다. 네이버에서 '내 IP'를 검색해 보세요.")
        return
    if not a.oc:
        print("OC 값이 필요합니다:  python fetch_law.py --oc 내OC값")
        sys.exit(2)
    only = [x.strip() for x in a.only.split(",") if x.strip()]
    print(f"법제처 OPEN API에서 {len(LAWS) if not only else '골라서'} 받는 중…")
    sys.exit(0 if run(a.oc, only) else 1)


if __name__ == "__main__":
    main()
