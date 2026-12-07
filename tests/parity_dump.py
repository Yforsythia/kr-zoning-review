"""resolve.py 시나리오를 JSON으로 덤프해 JS 엔진과 대조한다. 원본 resolve.py는 수정하지 않는다."""
import json, sys
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import resolve as R

def scenarios(packs):
    law, seoul, apt = packs["law-common.json"], packs["ordinance-seoul.json"], packs["use-apartment.json"]
    dup, street = packs["plan/_template-district-unit-plan.json"], packs["plan/_template-street-height.json"]
    site = {"site.zone": "res_gen_2", "site.area": 300, "site.road_width_max": 8,
            "site.north_neighbor_zone": "res_gen_2", "site.flags": [],
            "alt.use": "multi_family", "alt.unit_area_max": 60, "alt.options": []}
    B, A = "2026-11-11", "2026-11-12"
    out = [("law_only", ["law-common.json"], B, site),
           ("law_seoul", ["law-common.json", "ordinance-seoul.json", "use-apartment.json"], B, site),
           ("temp_option", ["law-common.json", "ordinance-seoul.json", "use-apartment.json"], B, dict(site, **{"alt.options": ["seoul.far.small_bldg_temp"]}))]
    for use, area in (("multi_family", 300), ("apartment", 5000), ("sales", 1200), ("funeral", 600)):
        out.append((f"open_{use}", ["law-common.json", "ordinance-seoul.json"], B, dict(site, **{"alt.use": use, "alt.use_area": area})))
    plan_site = dict(site, **{"site.plan_areas": ["plan.kr.11.example-district", "plan.kr.11.example-street"], "site.plan_block": "A1", "site.street_block": "B-02"})
    allp = ["law-common.json", "ordinance-seoul.json", "plan/_template-district-unit-plan.json", "plan/_template-street-height.json", "use-apartment.json"]
    out.append(("plan", allp, B, plan_site))
    out.append(("plan_allowed", allp, B, dict(plan_site, **{"alt.options": ["plan.kr.11.example_district.far_allowed"]})))
    out.append(("downtown", ["law-common.json", "ordinance-seoul.json"], B, dict(site, **{"site.zone": "com_general", "site.flags": ["seoul_downtown"], "alt.use": "office"})))
    for on in (B, A):
        for h in (9, 12, 16, 20):
            out.append((f"north_{on}_{h}", ["law-common.json", "ordinance-seoul.json"], on, dict(site, h=h)))
    out.append(("north_noord", ["law-common.json"], A, dict(site, h=12)))
    out.append(("north_com", ["law-common.json", "ordinance-seoul.json"], A, dict(site, h=16, **{"site.north_neighbor_zone": "com_general"})))
    out.append(("res1_north_road", ["law-common.json", "ordinance-seoul.json", "use-apartment.json"], A, dict(site, **{"site.zone": "res_gen_1", "site.area": 343.47, "site.north_neighbor_zone": "road"})))
    for w, extra in ((3, {}), (2.5, {}), (5, {}), (2, {"road.dead_end": True, "road.dead_end_length": 20}), (2, {"road.opposite_obstacle": True}), (2.5, {"road.terrain_designated": True})):
        out.append((f"road_{w}_{'_'.join(extra) or 'plain'}", ["law-common.json", "ordinance-seoul.json"], A, dict(site, **{"road.width": w, "road.required_width": 4}, **extra)))
    for a, b, ang in ((6, 6, 80), (4, 6, 100), (5, 5, 130), (8, 6, 80)):
        out.append((f"corner_{a}_{b}_{ang}", ["law-common.json"], A, dict(site, **{"corner.road_a_width": a, "corner.road_b_width": b, "corner.angle": ang})))
    return out

packs = R.load_packs()
res_all = []
for name, files, on, ctx in scenarios(packs):
    r = R.Resolver([packs[f] for f in files], date.fromisoformat(on))
    o = r.outputs(ctx)
    res_all.append({"name": name, "files": files, "on": on, "ctx": ctx,
                    "outputs": {k: [[rid, val] for rid, val, _ in v] for k, v in o.items()},
                    "warnings": r.warnings})
print(json.dumps(res_all, ensure_ascii=False, indent=1))
