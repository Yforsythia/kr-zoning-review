"""P1 룰셋 검증 + 기준일별 적용 결과 확인용 스크립트.

사용: python3 resolve.py            (팩 검증 + 테스트 대지 결과 출력)
P2 엔진은 이 해석 규칙(우선순위·기준일 선택·슬롯 치환)을 그대로 옮긴다.
"""
import json
import sys
from datetime import date
from pathlib import Path

import jsonschema

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = json.loads((ROOT / "schema/ruleset.schema.json").read_text(encoding="utf-8"))
PACK_FILES = ["law-common.json", "ordinance-seoul.json", "use-apartment.json",
              "plan/_template-district-unit-plan.json", "plan/_template-street-height.json"]


def load_packs():
    packs = {f: json.loads((ROOT / "rulesets" / f).read_text(encoding="utf-8")) for f in PACK_FILES}
    # 초안 팩 검증용: python3 resolve.py 경로1.json 경로2.json ...
    for extra in sys.argv[1:]:
        packs[extra] = json.loads(Path(extra).read_text(encoding="utf-8"))
    return packs


# ---------- 검증 ----------

def periods_overlap(versions):
    spans = sorted((v["effective_from"], v.get("effective_to") or "9999-12-31") for v in versions)
    return any(spans[i][1] >= spans[i + 1][0] for i in range(len(spans) - 1))


def validate(packs):
    errors = []
    for name, pack in packs.items():
        try:
            jsonschema.validate(pack, SCHEMA)
        except jsonschema.ValidationError as e:
            errors.append(f"{name}: 스키마 오류 {list(e.absolute_path)}: {e.message}")
        for rule in pack.get("rules", []):
            if periods_overlap(rule["versions"]):
                errors.append(f"{name}: {rule['id']} 버전 기간이 겹침")
        for sv in pack.get("slot_values", []):
            if periods_overlap(sv["versions"]):
                errors.append(f"{name}: 슬롯 {sv['slot']} 버전 기간이 겹침")
        for k in pack.get("constants", []):
            if periods_overlap(k["versions"]):
                errors.append(f"{name}: 상수 {k['id']} 버전 기간이 겹침")

    slots = {s["id"]: s for p in packs.values() for s in p.get("slots", [])}
    for name, pack in packs.items():
        if pack["pack"]["layer"] != "ordinance" and pack.get("slot_values"):
            errors.append(f"{name}: 조례팩이 아닌 팩에 slot_values가 있음")
        for sv in pack.get("slot_values", []):
            slot = slots.get(sv["slot"])
            if not slot:
                errors.append(f"{name}: 법령 팩에 없는 슬롯 {sv['slot']}")
                continue
            for v in sv["versions"]:
                errors += check_bounds(name, slot, v["value"])
    return errors


def check_bounds(name, slot, value):
    out = []
    if slot.get("shape") == "cases":
        law_cases = {c["id"]: c for c in slot.get("cases", [])}
        for c in value.get("cases", []):
            lc = law_cases.get(c.get("within"))
            if not lc:
                out.append(f"{name}: 슬롯 {slot['id']} 갈래 {c['id']}의 within={c.get('within')} 가 법령 갈래에 없음")
                continue
            if c["value"] < lc.get("min", float("-inf")) or c["value"] > lc.get("max", float("inf")):
                out.append(f"{name}: 슬롯 {slot['id']} 갈래 {c['id']}={c['value']} 가 법 범위 {lc.get('min')}~{lc.get('max')} 밖")
        return out
    b = slot.get("bounds", {})
    items = value.items() if slot.get("shape") == "table" else [("-", value)]
    for key, val in items:
        if not isinstance(val, (int, float)):
            continue
        hi = b.get("max")
        lo = b.get("min")
        hi = hi.get(key) if isinstance(hi, dict) else hi
        lo = lo.get(key) if isinstance(lo, dict) else lo
        if hi is not None and val > hi:
            out.append(f"{name}: 슬롯 {slot['id']}[{key}]={val} 가 법 상한 {hi} 초과")
        if lo is not None and val < lo:
            out.append(f"{name}: 슬롯 {slot['id']}[{key}]={val} 가 법 하한 {lo} 미만")
    return out


# ---------- 해석 ----------

def pick_version(versions, on):
    d = on.isoformat()
    for v in versions:
        if v["effective_from"] <= d <= (v.get("effective_to") or "9999-12-31"):
            return v
    return None


def get_var(ctx, name):
    return ctx.get(name)


def eval_cond(c, ctx, res=None):
    if c is None:
        return True
    if "all" in c:
        return all(eval_cond(x, ctx, res) for x in c["all"])
    if "any" in c:
        return any(eval_cond(x, ctx, res) for x in c["any"])
    if "not" in c:
        return not eval_cond(c["not"], ctx, res)
    if "in" in c:
        v = get_var(ctx, c["in"][0])
        vals = v if isinstance(v, list) else [v]
        return any(x in c["in"][1] for x in vals)
    if "eq" in c:
        return get_var(ctx, c["eq"][0]) == c["eq"][1]
    if "gte" in c:
        v = get_var(ctx, c["gte"][0])
        return v is not None and v >= c["gte"][1]
    if "lte" in c:
        v = get_var(ctx, c["lte"][0])
        return v is not None and v <= c["lte"][1]
    if "flag" in c:
        return bool(get_var(ctx, c["flag"]))
    if "slot" in c:
        try:
            return bool(res.slot(c["slot"], ctx))
        except Manual:
            return False
    raise ValueError(c)


class Manual(Exception):
    pass


def eval_expr(e, ctx, res):
    if isinstance(e, (int, float)):
        return e
    if "var" in e:
        v = get_var(ctx, e["var"])
        if v is None:
            raise Manual(f"입력값 {e['var']} 없음")
        return v
    if "slot" in e:
        return res.slot(e["slot"], ctx)
    if "mul" in e:
        r = 1
        for x in e["mul"]:
            r *= eval_expr(x, ctx, res)
        return r
    if "add" in e:
        return sum(eval_expr(x, ctx, res) for x in e["add"])
    if "min" in e:
        return min(eval_expr(x, ctx, res) for x in e["min"])
    if "max" in e:
        return max(eval_expr(x, ctx, res) for x in e["max"])
    if "table" in e:
        rows = e["table"]["rows"]
        key = get_var(ctx, e["table"]["key"])
        row = rows.get(key, rows.get("*"))
        if row is None:
            raise Manual(f"표에 {key} 값 없음")
        return eval_expr(row, ctx, res)
    if "piecewise" in e:
        x = eval_expr({"var": e["piecewise"]["var"]}, ctx, res)
        for band in e["piecewise"]["bands"]:
            if (("gt" not in band or x > band["gt"]) and ("le" not in band or x <= band["le"])
                    and ("ge" not in band or x >= band["ge"]) and ("lt" not in band or x < band["lt"])):
                return eval_expr(band["value"], ctx, res)
        raise Manual("구간 밖")
    if "manual" in e:
        raise Manual(e["manual"]["prompt"])
    raise ValueError(e)


class Resolver:
    """우선순위: 법령 → 조례 슬롯 → 용도 룰셋 → 대안 option → 수동 오버라이드."""

    def __init__(self, packs, on):
        self.on = on
        self.packs = packs
        self.slots = {s["id"]: s for p in packs for s in p.get("slots", [])}
        self.slot_values = {sv["slot"]: sv for p in packs for sv in p.get("slot_values", [])}
        self.rules = [r for p in packs for r in p.get("rules", [])]
        self.constants = {k["id"]: k for p in packs for k in p.get("constants", [])}
        self.warnings = []

    def slot(self, sid, ctx):
        slot = self.slots[sid]
        sv = self.slot_values.get(sid)
        v = pick_version(sv["versions"], self.on) if sv else None
        if v:
            val = v["value"]
            if slot.get("shape") == "cases":
                hits = [c for c in val["cases"] if eval_cond(c["when"], ctx, self)]
                if not hits:
                    return val.get("default", 0)
                pick = max if slot.get("combine_cases", "max") == "max" else min
                return pick(c["value"] for c in hits)
            if slot.get("shape") == "table":
                val = val.get(get_var(ctx, slot["key"]), val.get("*"))
                if val is None:
                    raise Manual(f"조례 표에 {get_var(ctx, slot['key'])} 없음")
            return eval_expr(val, ctx, self)
        policy = slot.get("if_missing", "manual")
        if policy.startswith("use_bound"):
            b = slot["bounds"]["max" if policy.endswith("max") else "min"]
            self.warnings.append(f"{sid}: 조례 값 없음 → 법 범위 값 사용")
            return b.get(get_var(ctx, slot["key"])) if isinstance(b, dict) else b
        if policy == "fallback":
            return eval_expr(slot["fallback"], ctx, self)
        raise Manual(f"{slot['title']} 조례 값 없음 → 수동 입력")

    def constant(self, cid):
        v = pick_version(self.constants[cid]["versions"], self.on)
        return v["value"] if v else None

    def outputs(self, ctx, overrides=None):
        overrides = overrides or {}
        active = {}
        for r in self.rules:
            v = pick_version(r["versions"], self.on)
            if not v or not eval_cond(v.get("applies_to", r.get("applies_to")), ctx, self):
                continue
            if r["calc"]["mode"] == "option" and r["id"] not in ctx.get("alt.options", []):
                continue
            active[r["id"]] = (r, v)

        exempted = {t for rid, (r, _) in active.items() if r.get("kind") == "exemption" and r["calc"]["mode"] == "auto"
                    for t in r.get("targets", [])}
        # combine=replace인 규칙(완화, 지구단위계획 값)은 targets 규칙을 대체한다. 수동 규칙은 값이 들어올 때만 대체.
        replaced = {t for rid, (r, _) in active.items()
                    if r.get("combine") == "replace" and r.get("kind") != "exemption" and r["calc"]["mode"] in ("auto", "option")
                    for t in r.get("targets", [])}

        result = {}
        for rid, (r, v) in active.items():
            out = r["calc"].get("output")
            if not out or "value" not in v:
                continue
            if rid in exempted:
                result.setdefault(out, []).append((rid, "적용 배제", v))
                continue
            if rid in replaced:
                result.setdefault(out, []).append((rid, "대체됨", v))
                continue
            if rid in overrides:
                val, memo = overrides[rid]
                result.setdefault(out, []).append((rid, f"{val} (수동: {memo})", v))
                continue
            try:
                val = eval_expr(v["value"], ctx, self)
                bm = r.get("bound_max")
                bm = bm.get(get_var(ctx, v["value"].get("table", {}).get("key", ""))) if isinstance(bm, dict) and isinstance(v["value"], dict) else bm
                if isinstance(bm, (int, float)) and val > bm:
                    self.warnings.append(f"{rid}: {val} 가 법적 최대 {bm} 초과")
                result.setdefault(out, []).append((rid, round(val, 2), v))
            except Manual as m:
                result.setdefault(out, []).append((rid, f"수동 입력 필요: {m}", v))
        return result


def show(title, packs, on, ctx, heights=()):
    print(f"\n=== {title} | 검토 기준일 {on} ===")
    for h in heights or [None]:
        c = dict(ctx, h=h) if h is not None else ctx
        res = Resolver(packs, on)
        for out, items in res.outputs(c).items():
            if heights and out != "setback_north":
                continue
            for rid, val, v in items:
                src = "; ".join(f"{s['law']} {s['article']}" for s in v["sources"])
                hh = f"h={h}m " if h is not None else ""
                print(f"  {hh}{out:16} = {val}  ← {rid} [{v['verification']['status']}] {src}")
        for w in res.warnings:
            print(f"  ⚠ {w}")


def main():
    packs = load_packs()
    errors = validate(packs)
    print("검증:", "통과" if not errors else "")
    for e in errors:
        print("  ✗", e)

    law, seoul, apt = packs["law-common.json"], packs["ordinance-seoul.json"], packs["use-apartment.json"]
    site = {
        "site.zone": "res_gen_2", "site.area": 300, "site.road_width_max": 8,
        "site.north_neighbor_zone": "res_gen_2", "site.flags": [],
        "alt.use": "multi_family", "alt.unit_area_max": 60, "alt.options": [],
    }
    before, after = date(2026, 11, 11), date(2026, 11, 12)

    show("법령만 (조례팩 없음)", [law], before, site)
    show("법령 + 서울 조례팩", [law, seoul, apt], before, site)
    show("법령 + 서울 + 한시 완화 option 켬", [law, seoul, apt], before,
         dict(site, **{"alt.options": ["seoul.far.small_bldg_temp"]}))
    for use, area in (("multi_family", 300), ("apartment", 5000), ("sales", 1200), ("funeral", 600)):
        show(f"대지안의 공지: {use} {area}㎡", [law, seoul], before,
             dict(site, **{"alt.use": use, "alt.use_area": area}))
    dup = packs["plan/_template-district-unit-plan.json"]
    street = packs["plan/_template-street-height.json"]
    plan_site = dict(site, **{"site.plan_areas": ["plan.kr.11.example-district", "plan.kr.11.example-street"],
                              "site.plan_block": "A1", "site.street_block": "B-02"})
    show("지구단위계획(예시) A1 획지 + 가로구역(예시) B-02", [law, seoul, dup, street, apt], before, plan_site)
    show("같은 대지 + 허용용적률 option 켬", [law, seoul, dup, street, apt], before,
         dict(plan_site, **{"alt.options": ["plan.kr.11.example_district.far_allowed"]}))
    def road(width, **kw):
        r = Resolver([law], before)
        ctx = dict(site, **{"road.width": width}, **kw)
        req = [v for _, v, _ in r.outputs(ctx).get("road_required_width", []) if isinstance(v, (int, float))]
        ctx["road.required_width"] = req[0]
        sb = [v for _, v, _ in r.outputs(ctx)["building_line_setback"]]
        print(f"  도로 {width}m {kw or ''} → 소요너비 {req[0]}m, 건축선 후퇴 {sb}")
    print("\n=== 건축선 ===")
    road(3); road(4); road(2.5, **{"road.opposite_obstacle": True})
    road(2.5, **{"road.dead_end": True, "road.dead_end_length": 20})
    road(2.5, **{"road.dead_end": True, "road.dead_end_length": 40})
    for ang, a, b in ((80, 6, 6), (80, 5, 6), (80, 5, 5), (100, 7, 7), (100, 7, 5), (130, 6, 6), (80, 8, 6)):
        out = Resolver([law], before).outputs(dict(site, **{"corner.angle": ang, "corner.road_a_width": a, "corner.road_b_width": b}))
        print(f"  가각 {ang}° 해당 {a}m 교차 {b}m → {[v for _, v, _ in out.get('corner_cut_length', [])] or '해당 없음'}")
    show("서울도심 일반상업", [law, seoul], before,
         dict(site, **{"site.zone": "com_general", "site.flags": ["seoul_downtown"], "alt.use": "office"}))
    for on in (before, after):
        show("정북일조 이격거리 (서울)", [law, seoul], on, site, heights=(9, 12, 16, 20))
    show("정북일조 (조례팩 없음, 개정 후)", [law], after, site, heights=(12,))
    show("정북 인접 대지가 일반상업", [law, seoul], after,
         dict(site, **{"site.north_neighbor_zone": "com_general"}), heights=(16,))
    low = dict(site, **{"site.zone": "res_gen_1", "alt.use": "detached_house", "alt.floors": 2, "alt.height": 7.5})
    show("2층·7.5m 단독주택 (서울: 저층 배제 규정 없음)", [law, seoul], after, low, heights=(7.5,))
    show("같은 건물, 조례팩 없음 (슬롯 기본값 0)", [law], after, low, heights=(7.5,))
    sv = {"slot": "ord.sunlight.low_rise_exempt", "versions": [dict(seoul["slot_values"][-1]["versions"][0], value=1)]}
    show("같은 건물, 배제 규정 둔 가상 조례", [law, dict(seoul, slot_values=seoul["slot_values"][:-1] + [sv])], after, low, heights=(7.5,))
    south = dict(site, **{"site.south_sunlight_area": True, "alt.options": ["law.sunlight.south"]})
    show("정남방향 일조 option 켬 (택지개발지구 등)", [law, seoul], after, south, heights=(12,))
    r = Resolver([law], after)
    print("\n=== 높이 산정 상수 ===")
    m = r.constant("law.height.measurement")
    print("  옥탑 비율", m["rooftop"]["area_ratio_max"], "/ 85㎡ 이하 사업승인", m["rooftop"]["area_ratio_max_apt85"], "/ 산입 기준", m["rooftop"]["free_height"], "m")
    print("  필로티 제외 대상", m["piloti_first_floor_excluded_for"])
    print("  기준선 대체 시설", list(r.constant("law.sunlight.reference_line")["between_facilities"]))
    show("다른 법령 높이 제한(수동) + 가로구역 B-02", [law, seoul, street], after,
         dict(plan_site, **{"site.other_height_limit": True}))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
