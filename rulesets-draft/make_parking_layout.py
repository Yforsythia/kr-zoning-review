"""P6 지상·필로티 주차 배치 초안 팩: law-parking-layout.json. 원문 대조 후 law-common constants로 옮긴다.
사용: python3 -I make_parking_layout.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
TODAY = "2026-10-22"
RULE = "p1/sources/주차장법시행규칙_제1604호_20260727.pdf"
SRC = "주차장법 시행규칙"

C = [{
    "id": "law.parking.small_lot", "title": "8대 이하 부설주차장 구조·설비 특례", "topic": "parking_layout",
    "versions": [{
        "effective_from": "2016-04-12", "effective_to": None, "status": "in_force",
        "value": {
            "max_spaces": 8,
            "aisle_min": 2.5,
            "aisle_by_type": {"parallel": 3.0, "perpendicular": 6.0, "angle60": 4.0, "angle45": 3.5, "cross": 3.5},
            "road_as_aisle": {
                "no_sidewalk_road_width_lt": 12,
                "aisle_incl_road": 6.0, "aisle_incl_road_parallel": 4.0,
                "road_included_to": "중앙선까지, 중앙선이 없으면 도로 반대쪽 경계선까지",
            },
            "sidewalk_road": {"road_width_ge": 12, "max_spaces": 5, "types": ["perpendicular"],
                               "note": "그 주차장의 이용에 지장이 없는 경우만"},
            "tandem": {"max_spaces": 5, "depth": 2, "note": "차로를 기준으로 세로 2대까지 접하여 배치"},
            "entrance_width": 3.0, "entrance_width_dead_end": 2.5,
            "entrance_dead_end_note": "막다른 도로에 접하고 시장·군수·구청장이 소통에 지장이 없다고 인정하는 경우",
            "walkway": 0.5, "walkway_note": "보행인의 통행로가 필요한 경우 시설물과 주차단위구획 사이",
            "no_obstacle_on_road_side": True,
            "note": "제5항 각 호는 제1항 본문(제6조 준용)에도 불구하고 적용. 제1항 단서(단독·다세대로서 구청장이 소통에 지장이 없다고 인정)는 판정하지 않음",
        },
        "sources": [{"law": SRC, "article": "제11조제5항·제6항"}],
        "verification": {"status": "primary", "checked_at": TODAY, "refs": [RULE + " 11쪽 표"],
                         "note": "제5항제1호 표는 PDF 그림(11쪽)을 읽어 대조. effective_from은 제5항 최근 개정(2016.4.12)"},
    }],
}, {
    "id": "law.parking.attached_layout", "title": "부설주차장 배치 기준 (제6조 준용)", "topic": "parking_layout",
    "versions": [{
        "effective_from": "2026-07-27", "effective_to": None, "status": "in_force",
        "value": {
            "stall_touch_aisle": True,
            "entrance_width": 3.5, "entrance_large_from_spaces": 50, "entrance_large_width": 5.5,
            "entrance_large_note": "50대 이상은 출구와 입구를 분리하거나 너비 5.5m 이상 출입구",
            "exit_sight": {"setback": 2.0, "eye_height": 1.4, "angle_each_side": 60},
            "separate_entrance_from_spaces": 400,
            "two_roads_note": "연결 도로가 둘 이상이면 교통 지장이 적은 도로에 출입구(제5조제6호) — 수동 확인",
            "extended_ratio": 0.30, "extended_from_spaces": 50,
            "extended_note": "50대 이상 부설주차장은 확장형 구획을 총수(평행 제외)의 30% 이상(제11조④ → 제6조①14). 환경친화적 자동차 전용구획 5%는 판정하지 않음",
            "curve_entrance_note": "출입구 회전이 필요하면 차로와 도로가 접하는 부분을 곡선형으로(제6조①1)",
        },
        "sources": [{"law": SRC, "article": "제11조제1항·제4항, 제6조제1항제1호~제4호·제14호, 제5조제6호·제7호"}],
        "verification": {"status": "primary", "checked_at": TODAY, "refs": [RULE + " 6~8쪽"],
                         "note": "제11조①은 제5조제6호·제7호, 제6조①1~8·10·12·13·15호와 ⑦을 준용. 출입구 금지 장소(제5조제5호)는 준용 목록에 없어 넣지 않음"},
    }],
}]

# law.parking.layout에 더할 값(평행 구획 경형·보차 구분 없는 주거지역 도로, 교차주차 차로)
LAYOUT_ADD = {
    "stall": {"parallel_light": [1.7, 4.5], "parallel_residential_road": [2.0, 5.0]},
    "aisle": {"cross": 5.0},
    "aisle_two_entrances": {"perpendicular": 6.0, "angle60": 4.5, "angle45": 3.5, "parallel": 3.3, "cross": 3.5},
}

pack = {"$schema": "../schema/ruleset.schema.json", "schema_version": "1.0",
        "pack": {"id": "law.kr.parking-layout-draft", "layer": "law", "name": "P6 주차 배치 초안 (법령)", "version": "0.1.0", "updated_at": TODAY,
                 "notes": "P6 지상·필로티 주차 배치 초안(constants만). 정식 반영 시 law-common constants로 옮긴다. law.parking.layout 보완값은 LAYOUT_ADD."},
        "rules": [], "constants": C}

if __name__ == "__main__":
    (HERE / "law-parking-layout.json").write_text(json.dumps(pack, ensure_ascii=False, indent=1), encoding="utf-8")
    print("law-parking-layout.json", len(C))
