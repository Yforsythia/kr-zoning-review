"""P4.6 추가 초안 팩: law-fire-window.json (인접대지경계선 1.5m 이내 창호 방화유리). P1이 law-common constants로 옮긴다.
사용: python3 -I make_fire_window.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
TODAY = "2026-10-21"
RULE = "p1/sources/건축물의피난방화구조등의기준에관한규칙_제1631호_20261006.pdf"
DEC = "p1/sources/건축법시행령_제36746호_20261006시행.pdf"
C = [{
    "id": "law.fire.window_boundary", "title": "인접대지경계선 가까운 창호의 방화유리창호", "topic": "fire",
    "versions": [{
        "effective_from": "2024-11-15", "effective_to": None, "status": "in_force",
        "value": {
            "distance": 1.5,
            "sprinkler_head": 0.6,
            "glazing": "KS F 2845 유리구획 비차열 20분 이상",
            "boundary": "adjacent",
            "targets": {
                "floors_ge": 3, "height_ge": 9,
                "uses": ["medical", "school", "training", "factory", "warehouse", "hazardous", "auto_related", "auto_parking"],
                "uses_note": "영 제61조②2호 의료·교육연구·노유자·수련, 5호 공장·창고·위험물(자가 목적)·자동차 관련. 노유자시설은 용도 코드가 없어 직접 확인",
                "pilotis_parking": True,
                "commercial": {"zones": ["com_central", "com_general", "com_distrib"],
                               "uses": ["neighborhood_1", "neighborhood_2", "culture_assembly", "exhibition", "zoo_botanical", "religious", "sales", "sports", "entertainment"],
                               "area_ge": 2000},
            },
            "note": "도로에 접한 변은 인접대지경계선이 아니므로 보지 않음. 공장에서 6m 이내 건축물(영 제61조②1호나목)은 판정하지 않음",
        },
        "sources": [{"law": "건축법", "article": "제52조제4항"},
                    {"law": "건축법 시행령", "article": "제61조제2항·제3항"},
                    {"law": "건축물의 피난·방화구조 등의 기준에 관한 규칙", "article": "제24조제12항"}],
        "verification": {"status": "primary", "checked_at": TODAY, "refs": [RULE, DEC],
                         "note": "규칙 제24조⑫ 최종 개정 2024.11.15. 영 제61조②은 2026.10.6 개정분이 2027.4.7 시행(5호 문구 변경, 6호 위험물 신설) — 기준일이 그 뒤면 확인"},
    }],
}]
pack = {"$schema": "../schema/ruleset.schema.json", "schema_version": "1.0",
        "pack": {"id": "law.kr.fire-window-draft", "layer": "law", "name": "P4.6 방화유리창호 이격 초안 (법령)", "version": "0.1.0", "updated_at": TODAY,
                 "notes": "P4.6 스레드 초안(constants만). 정식 반영 시 law-common constants로 옮긴다."},
        "rules": [], "constants": C}
(HERE / "law-fire-window.json").write_text(json.dumps(pack, ensure_ascii=False, indent=1), encoding="utf-8")
print("law-fire-window.json", len(C))
