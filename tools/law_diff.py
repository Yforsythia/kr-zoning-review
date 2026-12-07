#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
룰셋 출처(sources·delegated_by의 법령·조문)를 법제처 OPEN API 원문(sources/law_api/*.json)과 대조한다.

  python3 tools/law_diff.py            → docs/법령대조_결과.md, sources/law_api/diff.json

항목마다 확인하는 것:
  1. 법령: 받은 원문이 있는가(○○ 지구단위계획처럼 API에 없는 것은 "대상 아님")
  2. 조문·항·별표: 원문에 그 조(의 가지)·항·별표가 있는가
  3. 시행일: 원문 조문 시행일(조문시행일자)이 룰셋 버전 시행일(effective_from)보다 늦으면 그 뒤 개정됐을 수 있음
     (시행 예정 버전은 현행 원문이 개정 전이므로 건너뛴다)
  4. 수치: 룰셋 값에 적힌 숫자가 그 조문·별표 원문에 나오는가(슬롯 값은 조례 쪽 표에서 본다)
판정: ok = 다 맞음, check = 사람이 원문을 봐야 함, skip = 대조 대상 아님
"""
import datetime
import glob
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = os.path.join(ROOT, "sources", "law_api")
TODAY = datetime.date.today().isoformat()

norm = lambda s: re.sub(r"[\s·ㆍ・]", "", s or "")


def load_laws():
    laws = {}
    for f in glob.glob(os.path.join(API, "*.json")):
        if os.path.basename(f) in ("manifest.json", "diff.json"):
            continue
        d = json.load(open(f, encoding="utf-8"))
        name = d["meta"].get("query") or d["meta"].get("name")
        arts = {}
        for a in d["articles"]:
            arts[(int(a["no"]), int(a["branch"] or 0))] = a
        anx = {}
        for x in d["annexes"]:
            if (x.get("kind") or "별표") not in ("별표", ""):
                continue  # 서식은 뺀다
            try:
                anx[(int(x["no"]), int(x.get("branch") or 0))] = x
            except ValueError:
                continue
        laws[norm(name)] = {"name": name, "meta": d["meta"], "arts": arts, "anx": anx}
    return laws


ART = re.compile(r"제\s*(\d+)\s*조(?:\s*의\s*(\d+))?((?:\s*제\s*\d+\s*항)*)")
ANX = re.compile(r"별표\s*((?:\d+(?:\s*의\s*\d+)?\s*[·,및]?\s*)+)")


def refs_of(article):
    """'제11조제1항, 별표 2·4·5' → [('art', 11, 0, [1]), ('anx', 2, 0), ...]"""
    out = []
    s = re.sub(r"\([^)]*\)", "", article or "")  # 괄호 안(개정일, 다른 법 언급)은 뺀다
    for m in ART.finditer(s):
        hangs = [int(h) for h in re.findall(r"제\s*(\d+)\s*항", m.group(3) or "")]
        out.append(("art", int(m.group(1)), int(m.group(2) or 0), hangs))
    for m in ANX.finditer(s):
        for p in re.findall(r"(\d+)(?:\s*의\s*(\d+))?", m.group(1)):
            out.append(("anx", int(p[0]), int(p[1] or 0)))
    return out


CIRC = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"


def nums_of(v):
    """룰셋 값에서 대조할 숫자(0·1·2처럼 흔한 작은 정수는 뺀다)."""
    out = set()
    def walk(x):
        if isinstance(x, bool):
            return
        if isinstance(x, (int, float)):
            if abs(x) >= 3 or (isinstance(x, float) and x != int(x)):
                out.add(x)
        elif isinstance(x, dict):
            for k, y in x.items():
                if k in ("slot", "unit", "note", "label", "id"):
                    continue
                walk(y)
        elif isinstance(x, list):
            for y in x:
                walk(y)
    walk(v)
    return out


def text_nums(text):
    """원문의 수: 숫자, 'A분의 B'(= B/A), 'N퍼센트'·'N%'(= N, N/100)."""
    t = text.replace(",", "")
    out = set()
    for m in re.finditer(r"(?<![\d.])(\d+(?:\.\d+)?)", t):
        out.add(float(m.group(1)))
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*분의\s*(\d+(?:\.\d+)?)", t):
        out.add(float(m.group(2)) / float(m.group(1)))
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*(?:퍼센트|%)", t):
        out.add(float(m.group(1)) / 100)
    # 단위·자릿수 말: 18센티미터 = 0.18m, 2천 = 2000, 1만 = 10000, 1만5천 = 15000
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*센티미터", t):
        out.add(float(m.group(1)) / 100)
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*밀리미터", t):
        out.add(float(m.group(1)) / 1000)
    for m in re.finditer(r"(\d+)\s*만\s*(?:(\d+)\s*천)?", t):
        out.add(float(m.group(1)) * 10000 + float(m.group(2) or 0) * 1000)
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*천", t):
        out.add(float(m.group(1)) * 1000)
    for m in re.finditer(r"(\d+)\s*천\s*(\d+)\s*백", t):  # 1천5백 = 1500
        out.add(float(m.group(1)) * 1000 + float(m.group(2)) * 100)
    for m in re.finditer(r"(?<![\d:])(\d+)\s*:\s*(\d+)(?![\d:])", t):  # 거리:높이 = 2:1 → 0.5
        a_, b_ = float(m.group(1)), float(m.group(2))
        if a_:
            out.add(b_ / a_)
    return out


def num_in(x, nums):
    x = abs(x)  # 식의 상수(-150 = 150 초과분)는 크기만 본다
    return any(abs(x - n) <= max(1e-3, x * 2e-4) for n in nums)


DATE = re.compile(r"(?:개정|신설|전문개정|본조신설|일부개정)\s*((?:\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?[\s,]*)+)")


def last_amend(text):
    """원문 개정 표시(<개정 2015.7.6, 2023.9.12>, [본조신설 2009.11.11] 등)에서 가장 늦은 날(공포일)."""
    best = None
    for m in DATE.finditer(text or ""):
        for y, mo, d in re.findall(r"(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})", m.group(1)):
            v = f"{y}-{int(mo):02d}-{int(d):02d}"
            best = v if not best or v > best else best
    return best


def hang_text(text, h):
    """조문 본문에서 제h항 부분(①로 시작하는 줄부터 다음 항 앞까지)."""
    mark = CIRC[h - 1] if h <= len(CIRC) else None
    if not mark:
        return None
    lines = text.split("\n")
    out, on = [], False
    for ln in lines:
        st = ln.lstrip()[:1]
        if st in CIRC:
            on = st == mark
        if on:
            out.append(ln)
    return "\n".join(out) or None


def ymd(s):
    s = re.sub(r"\D", "", s or "")
    return f"{s[:4]}-{s[4:6]}-{s[6:8]}" if len(s) == 8 else None


def collect():
    items = []
    for f in sorted(glob.glob(os.path.join(ROOT, "rulesets", "**", "*.json"), recursive=True)):
        rel = os.path.relpath(f, ROOT)
        if "/plan/" in rel or os.path.basename(rel).startswith("_"):
            continue
        d = json.load(open(f, encoding="utf-8"))
        def walk(o, ctx):
            if isinstance(o, dict):
                if "versions" in o and isinstance(o["versions"], list):
                    for i, v in enumerate(o["versions"]):
                        for s in v.get("sources", []) or []:
                            items.append({"file": rel, "id": o.get("id"), "title": o.get("title") or o.get("label"), "ver": i,
                                          "from": v.get("effective_from"), "to": v.get("effective_to"), "status": v.get("status"),
                                          "law": s.get("law", ""), "article": s.get("article", ""), "value": v.get("value"), "kind": "sources",
                                          "verif": json.dumps(v.get("verification") or {}, ensure_ascii=False) + " " + (s.get("note") or "")})
                for k, x in o.items():
                    if k == "delegated_by" and isinstance(x, list):
                        for s in x:
                            if isinstance(s, dict) and s.get("law"):
                                items.append({"file": rel, "id": o.get("id"), "title": o.get("title") or o.get("label"), "ver": None, "from": None, "to": None,
                                              "status": None, "law": s["law"], "article": s.get("article", ""), "value": None, "kind": "delegated_by"})
                    elif k != "versions":
                        walk(x, ctx)
                if "versions" in o:
                    for v in o["versions"]:
                        walk({k: y for k, y in v.items() if k != "sources"}, ctx)
            elif isinstance(o, list):
                for x in o:
                    walk(x, ctx)
        walk(d, {})
    return items


def check(items, laws):
    for it in items:
        law = it["law"]
        it["notes"] = []
        if re.search(r"○○|개별 법령|부칙", law):
            it["result"] = "skip"; it["notes"].append("API 현행 원문 대상 아님(고시·부칙·개별 법령)"); continue
        L = laws.get(norm(law))
        if not L:
            it["result"] = "skip"; it["notes"].append("받은 원문 없음(목록에 없는 법령·기준)"); continue
        it["law_eff"] = ymd(L["meta"].get("eff"))
        it["law_promno"] = L["meta"].get("promno")
        future = it["from"] and it["from"] > TODAY
        ended = it["to"] and it["to"] < TODAY
        refs = refs_of(it["article"])
        if not refs:
            it["notes"].append(f"조문 표기를 읽지 못함: '{it['article']}'")
        texts = []
        bad = False
        for r in refs:
            if r[0] == "art":
                a = L["arts"].get((r[1], r[2]))
                lab = f"제{r[1]}조" + (f"의{r[2]}" if r[2] else "")
                if not a:
                    it["notes"].append(f"{lab}가 원문에 없음(삭제·이동?)"); bad = True; continue
                texts.append(a["text"])
                if "삭제" in a["text"][:40] and len(a["text"]) < 60:
                    it["notes"].append(f"{lab}가 원문에서 삭제됨"); bad = True
                for h in r[3]:
                    if h <= len(CIRC) and CIRC[h - 1] not in a["text"]:
                        it["notes"].append(f"{lab}제{h}항이 원문에 없음"); bad = True
                # 룰셋이 본 항(없으면 조 전체)의 개정 표시 중 가장 늦은 날(공포일) > 룰셋 시행일 → 그 뒤 개정
                segs = [hang_text(a["text"], h) for h in r[3]] if r[3] else [a["text"]]
                la = max([d for d in (last_amend(t) for t in segs if t) if d] or [None], key=lambda v: v or "")
                # 검증 기록에 현행판 공포번호(제1604호 등)가 있으면 이미 현행판으로 대조한 것
                pn = (L["meta"].get("promno") or "").lstrip("0")
                seen_cur = pn and re.search(r"(?<!\d)0*" + re.escape(pn) + r"(?!\d)", it.get("verif") or "")
                if la and seen_cur and la > (it["from"] or ""):
                    it["notes"].append(f"{lab} 개정 표시 {la}이 있으나 검증 기록이 현행판(제{pn}호)으로 대조함")
                elif la and it["from"] and not future and not ended and la > it["from"]:
                    where = "·".join(f"제{h}항" for h in r[3]) or "조 전체"
                    it["notes"].append(f"{lab} {where} 개정 표시 {la} > 룰셋 시행일 {it['from']} → 그 뒤 개정됐을 수 있음"); bad = True
            else:
                x = L["anx"].get((r[1], r[2]))
                lab = f"별표{r[1]}" + (f"의{r[2]}" if r[2] else "")
                if not x:
                    it["notes"].append(f"{lab}가 원문에 없음"); bad = True; continue
                texts.append((x.get("title") or "") + "\n" + (x.get("text") or ""))
                if not (x.get("text") or "").strip():
                    it["notes"].append(f"{lab} 내용이 API에 글로 없음(첨부 파일만) → 수치 대조 불가")
        if future:
            it["notes"].append(f"시행 예정({it['from']}) 버전: 현행 원문은 개정 전이라 조문 존재만 봄")
        it["_texts"] = texts
        it["result"] = "check" if bad or not refs else "ok"
    # 수치: 한 룰 버전의 출처들을 합친 원문에서 찾는다(값은 시행령, 위임은 법률처럼 나뉘어 있으므로)
    groups = {}
    for it in items:
        if it["kind"] == "sources" and it["result"] != "skip":
            groups.setdefault((it["file"], it["id"], it["ver"]), []).append(it)
    for g in groups.values():
        head = g[0]
        ns = nums_of(head["value"])
        if not ns or (head["from"] and head["from"] > TODAY):
            continue
        body = text_nums("\n".join(t for it in g for t in it["_texts"]))
        if not body:
            continue
        miss = sorted(n for n in ns if not num_in(n, body))
        if miss:
            head["notes"].append("출처 원문에서 못 찾은 수치: " + ", ".join(f"{m:g}" for m in miss)); head["result"] = "check"
        else:
            head["notes"].append("수치 " + ", ".join(f"{m:g}" for m in sorted(ns)) + " 원문에 있음")
    for it in items:
        it.pop("_texts", None)
    return items


def report(items):
    c = {k: sum(1 for i in items if i["result"] == k) for k in ("ok", "reviewed", "check", "skip")}
    man = json.load(open(os.path.join(API, "manifest.json"), encoding="utf-8"))
    L = [f"# 법령 대조 결과 ({TODAY})", "",
         f"룰셋 출처 {len(items)}건을 법제처 OPEN API 현행 원문(받은 날 {man['fetched_at'][:10]}, `sources/law_api/`)과 대조했다. `python3 tools/law_diff.py`로 다시 만든다.", "",
         f"- **맞음 {c['ok']}건**: 조문·항·별표가 원문에 있고, 조문 시행일이 룰셋 시행일보다 늦지 않으며, 값의 수치가 원문에 있다.",
         f"- **검토함 {c['reviewed']}건**: 경고가 났지만 원문을 보고 문제없다고 적어 둔 것(`tools/law_diff_notes.json`).",
         f"- **확인 필요 {c['check']}건**: 아래 표. 원문을 직접 보고 룰셋을 고치거나 검토 기록을 단다.",
         f"- **대상 아님 {c['skip']}건**: 지구단위계획·고시·부칙 등 API 현행 원문이 아닌 것.", "",
         "주의: 조문 시행일(조문시행일자)은 그 조문의 어느 항이 바뀌어도 바뀐다. 룰셋이 본 항과 다른 항의 개정일 수 있으니 원문 개정 이력을 확인한다. 수치는 숫자 글자 그대로 찾으므로 '100분의 60', '2분의 1'처럼 적힌 값은 못 찾을 수 있다.", "",
         "## 확인 필요", "", "| 룰 | 법령 · 조문 | 룰셋 시행일 | 원문(현행) | 내용 |", "|---|---|---|---|---|"]
    for i in items:
        if i["result"] != "check":
            continue
        L.append(f"| `{i['id']}`<br>{i['title'] or ''} | {i['law']} {i['article']} | {i['from'] or '–'} | 제{i.get('law_promno') or '?'}호 {i.get('law_eff') or ''} | {'<br>'.join(i['notes'])} |")
    L += ["", "## 검토함", "", "| 룰 | 법령 · 조문 | 룰셋 시행일 | 메모 |", "|---|---|---|---|"]
    for i in items:
        if i["result"] == "reviewed":
            L.append(f"| `{i['id']}` | {i['law']} {i['article']} | {i['from'] or '–'} | {'<br>'.join(i['notes'])} |")
    L += ["", "## 맞음", "", "| 룰 | 법령 · 조문 | 룰셋 시행일 | 메모 |", "|---|---|---|---|"]
    for i in items:
        if i["result"] == "ok":
            L.append(f"| `{i['id']}` | {i['law']} {i['article']} | {i['from'] or '–'} | {'<br>'.join(i['notes'])} |")
    L += ["", "## 대상 아님", ""]
    for i in items:
        if i["result"] == "skip":
            L.append(f"- `{i['id']}` {i['law']} {i['article']}: {'; '.join(i['notes'])}")
    open(os.path.join(ROOT, "docs", "법령대조_결과.md"), "w", encoding="utf-8").write("\n".join(L) + "\n")
    json.dump(items, open(os.path.join(API, "diff.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1, default=str)
    return c


def apply_notes(items):
    """tools/law_diff_notes.json 검토 기록을 붙인다."""
    f = os.path.join(ROOT, "tools", "law_diff_notes.json")
    if not os.path.exists(f):
        return
    notes = json.load(open(f, encoding="utf-8"))["items"]
    for it in items:
        for n in notes:
            if n["id"] == it["id"] and norm(n["law"]) == norm(it["law"]) and (not n.get("article") or it["article"].startswith(n["article"])):
                if it["result"] == "check" or n["result"] == "check":
                    it["result"] = n["result"]
                it["notes"].append("검토: " + n["note"])


if __name__ == "__main__":
    laws = load_laws()
    items = check(collect(), laws)
    apply_notes(items)
    c = report(items)
    print(f"대조 {len(items)}건: 맞음 {c['ok']} · 검토함 {c['reviewed']} · 확인 필요 {c['check']} · 대상 아님 {c['skip']} → docs/법령대조_결과.md")
