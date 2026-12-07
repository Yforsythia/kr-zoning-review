"""P5 세대·실 모듈 초안 팩: law-units.json (복도 유효너비). P1이 law-common constants로 옮긴다.
사용: python3 -I make_units.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
TODAY = "2026-10-22"
RULE = "p1/sources/건축물의피난방화구조등의기준에관한규칙_제1631호_20261006.pdf"
DEC = "p1/sources/건축법시행령_제36746호_20261006시행.pdf"
C = [{
    "id": "law.corridor.width", "title": "복도의 유효너비", "topic": "egress",
    "versions": [{
        "effective_from": "2019-08-06", "effective_to": None, "status": "in_force",
        "value": {
            "applies_gfa_gt": 200,
            "rows": [
                {"uses": ["school"], "double": 2.4, "single": 1.8, "label": "유치원·초등학교·중학교·고등학교"},
                {"uses": ["apartment_all", "apartment", "row_house", "multi_family", "multi_household", "dormitory", "urban_lifestyle_apt", "officetel"],
                 "double": 1.8, "single": 1.2, "label": "공동주택·오피스텔"},
                {"floor_living_ge": 200, "double": 1.5, "double_medical": 1.8, "single": 1.2, "label": "해당 층 거실 바닥면적 합계 200㎡ 이상"},
            ],
            "note": "double = 양옆에 거실이 있는 복도, single = 기타 복도. 표에 해당하지 않는 경우(거실 200㎡ 미만 층 등)는 법정 최소 없음 → 화면 설정값. 다가구주택(단독주택)은 공동주택 줄에 넣지 않는 것이 문언에 맞으나 실무상 같은 값을 쓰는 경우가 많아 화면에서 고친다. 제2항(집회·관람실 접하는 복도 1.5~2.4m), 제4항(준주택 용도변경 특례)은 판정하지 않음",
        },
        "sources": [{"law": "건축법 시행령", "article": "제48조제1항"},
                    {"law": "건축물의 피난·방화구조 등의 기준에 관한 규칙", "article": "제15조의2제1항"}],
        "verification": {"status": "primary", "checked_at": TODAY, "refs": [RULE + " 10쪽 표", DEC],
                         "note": "표는 PDF 그림으로만 있어 txt에 없음(10쪽 그림을 읽어 대조). effective_from은 제15조의2 최근 개정(2019.8.6)으로 둠, 표 자체 개정일은 원문에 표시 없음"},
    }],
}]
pack = {"$schema": "../schema/ruleset.schema.json", "schema_version": "1.0",
        "pack": {"id": "law.kr.units-draft", "layer": "law", "name": "P5 세대·실 모듈 초안 (법령)", "version": "0.1.0", "updated_at": TODAY,
                 "notes": "P5 세대·실 스레드 초안(constants만). 정식 반영 시 law-common constants로 옮긴다."},
        "rules": [], "constants": C}
(HERE / "law-units.json").write_text(json.dumps(pack, ensure_ascii=False, indent=1), encoding="utf-8")
print("law-units.json", len(C))
