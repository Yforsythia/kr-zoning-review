"""P4.6 추가 초안 팩: law-area-access.json (장애인용 승강기 바닥면적·건축면적 제외). P1이 law-common constants로 옮긴다.
사용: python3 -I make_area_access.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
TODAY = "2026-10-21"
DEC = "p1/sources/건축법시행령_제36746호_20261006시행.pdf"
C = [{
    "id": "law.area.access_elevator_exclusion", "title": "장애인용 승강기 바닥면적·건축면적 제외", "topic": "area",
    "versions": [{
        "effective_from": "2026-10-06", "effective_to": None, "status": "in_force",
        "value": {
            "floor_area": True, "building_area": True, "rooftop_tower_height_le": 12,
            "scope_default": "hoistway",
            "scope_note": "법문은 '장애인용 승강기'만 듦. 기본은 승강로만 제외, 승강장(전면 1.4×1.4m)까지 빼는지는 해석이 갈림(사용자 선택, 확인 필요)",
            "condition": "편의법 시행령 별표 2의 기준에 따라 설치하는 장애인용 승강기·에스컬레이터·휠체어리프트·경사로",
            "count_note": "승용 승강기를 장애인 겸용으로 쓸 때 몇 대를 장애인용으로 볼지는 수동(기본 1대)",
        },
        "sources": [{"law": "건축법 시행령", "article": "제119조제1항제2호다목8), 제3호차목, 제5호다목"}],
        "verification": {"status": "primary", "checked_at": TODAY, "refs": [DEC],
                         "note": "제119조 2026.10.6 시행본 기준. 이전 기준일의 시행일은 확인 전"},
    }],
}]
pack = {"$schema": "../schema/ruleset.schema.json", "schema_version": "1.0",
        "pack": {"id": "law.kr.area-access-draft", "layer": "law", "name": "P4.6 장애인용 승강기 면적 제외 초안 (법령)", "version": "0.1.0", "updated_at": TODAY,
                 "notes": "P4.6 스레드 초안(constants만). 정식 반영 시 law-common constants로 옮긴다."},
        "rules": [], "constants": C}
(HERE / "law-area-access.json").write_text(json.dumps(pack, ensure_ascii=False, indent=1), encoding="utf-8")
print("law-area-access.json", len(C))
