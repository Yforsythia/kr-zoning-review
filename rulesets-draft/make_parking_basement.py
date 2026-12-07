"""P7 지하주차·램프 초안 팩 (law-common 0.9.1에 합침. 완화구간은 0.9.2에서 별표1 원문으로 law-common을 직접 고침): law-parking-basement.json. 원문 대조 후 law-common constants로 옮긴다.
사용: python3 -I make_parking_basement.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
TODAY = "2026-10-22"
RULE = "p1/sources/주차장법시행규칙_제1604호_20260727.pdf"
SRC = "주차장법 시행규칙"

C = [{
    "id": "law.parking.ramp", "title": "지하식·건축물식 주차장 경사로", "topic": "parking_layout",
    "versions": [{
        "effective_from": "2026-07-27", "effective_to": None, "status": "in_force",
        "value": {
            "width": {"straight_1lane": 3.3, "straight_2lane": 6.0, "curve_1lane": 3.6, "curve_2lane": 6.5},
            "curb": {"from_wall": 0.3, "height": [0.10, 0.15], "note": "연석은 차로 너비에 포함"},
            "inner_radius": 6.0, "inner_radius_small": 5.0, "inner_radius_small_max_spaces": 50,
            "slope_max": {"straight": 0.17, "curve": 0.14},
            "near_road": {"length": 3.0, "straight": 0.085, "curve": 0.07, "note": "오르막 경사로로서 도로와 접하는 부분부터 3m 이내"},
            "two_lane_from_spaces": 50, "two_lane_note": "50대 이상은 너비 6m 이상 2차로 또는 진입·진출 차로 분리",
            "transition_from_spaces": 50,
            "transition_note": "50대 이상은 별표1 완화구간(종단경사도가 최대의 1/2 이하인 구간) 설치. 별표1 원문 미수령 — 길이는 화면 설정값",
            "clear_height_aisle": 2.3, "clear_height_parking": 2.1,
            "small_lot_note": "8대 이하 자주식은 제11조⑤가 제1항 본문을 대신하므로 경사로 조문 적용은 확인 필요(엔진은 제6조 값으로 검사)",
        },
        "sources": [{"law": SRC, "article": "제11조제1항, 제6조제1항제5호·제7호"}],
        "verification": {"status": "primary", "checked_at": TODAY, "refs": [RULE + " 7쪽"],
                         "note": "제6조①5가~사, ①7 원문 대조. 별표1(완화구간)만 미수령"},
    }],
}, {
    "id": "law.parking.ramp_transition", "title": "경사로 완화구간 (별표1)", "topic": "parking_layout",
    "versions": [{
        "effective_from": "2026-07-27", "effective_to": None, "status": "in_force",
        "value": {"length_each_end": 3.6, "slope_ratio": 0.5,
                  "note": "가정: 경사로 위·아래 끝에 최대 경사의 1/2로 3.6m씩. 별표1 원문을 받으면 교체"},
        "sources": [{"law": SRC, "article": "제6조제1항제5호사목2), 별표1"}],
        "verification": {"status": "unverified", "checked_at": TODAY, "refs": [],
                         "note": "별표1 원문 미수령. 길이 3.6m는 P4.7 지하주차 어림의 가정값을 그대로 씀"},
    }],
}, {
    "id": "law.parking.car_lift", "title": "자동차용 승강기 (자주식 연결)", "topic": "parking_layout",
    "versions": [{
        "effective_from": "2026-07-27", "effective_to": None, "status": "in_force",
        "value": {
            "per_spaces": 30,
            "front_space": {"medium": [8.1, 9.5], "large": [10.0, 11.0]},
            "turntable": {"medium": 4.0, "large": 4.5, "margin": 1.0},
            "waiting": {"from_spaces": 20, "every": 20, "medium": [5.2, 2.0], "large": [5.45, 2.15],
                        "aisle6_note": "출입구·입구가 따로 있거나 진입로 너비 6m 이상이면 경사 6% 이하 진입로 6m마다 1대분으로 봄"},
            "omit_front_note": "승강기 출구·입구가 따로 있거나 주차장 안에서 방향전환이 가능하면 진입로만 두고 전면공지·방향전환장치는 생략 가능",
            "shaft_default": [3.2, 6.2], "shaft_note": "승강로 크기는 법정값이 아님 — 제조사 카탈로그 값(화면 설정)",
        },
        "sources": [{"law": SRC, "article": "제6조제1항제6호, 제16조의2제1항제1호·제3호"}],
        "verification": {"status": "primary", "checked_at": TODAY, "refs": [RULE + " 7·12쪽"],
                         "note": "대수·전면공지·방향전환장치·정류장 원문 대조. 승강로 크기는 가정"},
    }],
}]

pack = {"$schema": "../schema/ruleset.schema.json", "schema_version": "1.0",
        "pack": {"id": "law.kr.parking-basement-draft", "layer": "law", "name": "P7 지하주차·램프 초안 (법령)", "version": "0.1.0", "updated_at": TODAY,
                 "notes": "P7 지하주차·램프 초안(constants만). 정식 반영 시 law-common constants로 옮긴다."},
        "rules": [], "constants": C}

if __name__ == "__main__":
    (HERE / "law-parking-basement.json").write_text(json.dumps(pack, ensure_ascii=False, indent=1), encoding="utf-8")
    print("law-parking-basement.json", len(C))
