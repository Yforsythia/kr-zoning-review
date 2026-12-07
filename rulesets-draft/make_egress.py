"""P4.6 초안 팩: law-egress.json (layer law, constants만). 피난계단·계단 치수·승강기 기준.
P1 스레드가 검토 후 law-common constants로 옮긴다. 사용: python3 -I make_egress.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
TODAY = "2026-10-21"
S = "p1/sources/"
DEC = "건축법시행령_제36746호_20261006시행.pdf"
ACT = "건축법_제21035호_20260227시행.pdf"
FIRE = "건축물의피난방화구조등의기준에관한규칙_제1631호_20261006.pdf"
EQUIP = "건축물의설비기준등에관한규칙_제1614호_20260824.pdf"
HOUSE = "주택건설기준등에관한규정_제36658호_20260908.pdf"


def const(cid, title, frm, value, sources, refs, note=None, status="primary"):
    v = {"effective_from": frm, "effective_to": None, "status": "in_force", "value": value,
         "sources": [{"law": l, "article": a} for l, a in sources],
         "verification": {"status": status, "checked_at": TODAY, "refs": [S + r for r in refs]}}
    if note:
        v["verification"]["note"] = note
    return {"id": cid, "title": title, "topic": "egress", "versions": [v]}


C = [
    const("law.egress.direct_stair", "직통계단 보행거리·2개소 설치 대상·이격", "2025-09-19", {
        "walk_max": 30, "walk_max_fireproof": 50, "walk_max_apt_16f": 40,
        "walk_note": "거실 각 부분에서 가장 가까운 직통계단까지 보행거리. 주요구조부 내화·불연이면 50m(16층 이상 공동주택의 16층 이상 층은 40m). 지하 300㎡ 이상 공연장 등은 50m 제외.",
        "two_stairs": [
            {"item": 1, "uses": ["culture_assembly", "religious", "entertainment", "funeral"], "min_floor": 2, "area_ge": 200,
             "note": "제2종근생 공연장·종교집회장은 300㎡(용도 코드 구분 없음 → 수동). 위락시설은 주점영업만 해당하나 전체로 봄(가정)"},
            {"item": 2, "uses": ["multi_household", "sales", "transport", "medical", "lodging", "lodging_general", "training"], "min_floor": 3, "area_ge": 200,
             "note": "다중주택·학원·독서실·노유자시설 등은 용도 코드 없음. 수련시설은 유스호스텔만 해당하나 전체로 봄(가정). 거실 바닥면적 기준"},
            {"item": 3, "uses": ["apartment_all", "apartment", "row_house", "multi_family", "dormitory", "urban_lifestyle_apt", "student_dormitory", "officetel"], "min_floor": 2, "area_ge": 300,
             "except_units_per_floor_le": 4, "note": "공동주택은 층당 4세대 이하면 제외(오피스텔은 제외 규정 없음)"},
            {"item": 4, "uses": "*", "min_floor": 3, "area_ge": 400, "note": "제1~3호 용도로 쓰지 않는 3층 이상 층"},
            {"item": 5, "basement": True, "area_ge": 200, "note": "지하층 거실 200㎡ 이상"},
        ],
        "separation_ratio": 0.5, "separation_ratio_sprinkler": 0.3333,
        "separation_note": "가장 먼 직통계단 2개소 출입구 사이 직선거리 ≥ 평면 최대 대각선의 1/2(스프링클러 등 자동식 소화설비면 1/3)",
    }, [("건축법 시행령", "제34조제1항·제2항"), ("건축물의 피난·방화구조 등의 기준에 관한 규칙", "제8조제2항")], [DEC, FIRE],
        note="영 제34조 최종 개정 2020.10.8, 규칙 제8조 최종 개정 2025.9.19"),
    const("law.egress.escape_stair", "피난계단·특별피난계단 설치 대상", "2009-07-16", {
        "escape_from_floor": 5, "escape_basement_le": -2,
        "escape_exempt_fireproof_area_le": 200,
        "escape_exempt_note": "주요구조부 내화·불연이고 5층 이상 층 바닥면적 합계 200㎡ 이하(또는 200㎡마다 방화구획)면 피난계단 아니어도 됨",
        "special_from_floor": 11, "special_from_floor_apt": 16, "special_floor_area_ge": 400, "special_basement_le": -3,
        "special_except": "갓복도식 공동주택",
        "special_sales_one": True,
        "extra_uses": ["exhibition", "zoo_botanical", "sales", "transport", "sports", "entertainment", "tourism_rest", "training"],
        "extra_per_area": 2000, "extra_from_floor": 5,
        "extra_note": "5층 이상 층의 해당 용도 바닥면적 2,000㎡ 넘는 2,000㎡ 이내마다 피난계단 1개소 추가(영 제35조⑤)",
        "structure": {"special_vestibule_min_area": 3, "door_width_min": 0.9, "no_winder": True},
    }, [("건축법 시행령", "제35조"), ("건축물의 피난·방화구조 등의 기준에 관한 규칙", "제9조")], [DEC, FIRE]),
    const("law.egress.stair_dims", "계단·계단참 유효너비, 계단참 간격", "2026-10-06", {
        "school_elem": {"width": 1.5, "riser_max": 0.16, "tread_min": 0.26},
        "school_mid": {"width": 1.5, "riser_max": 0.18, "tread_min": 0.26},
        "assembly_sales_uses": ["culture_assembly", "spectator", "sales"], "assembly_sales_width": 1.2,
        "upper_living_area_ge": 200, "basement_living_area_ge": 100, "wide_width": 1.2, "other_width": 0.6,
        "landing_every_height": 3.0, "landing_width_min": 1.2, "headroom_min": 2.1,
        "housing_landing_every_height": 2.0,
        "housing_note": "주택단지 안 계단은 주택건설기준 제16조① 표(치수)와 ②1(높이 2m마다 계단참)을 따른다. 제16조① 표는 원문 PDF에서 그림이라 값 미확인",
        "riser_tread_note": "학교 외 건축물의 단높이·단너비 기준은 이 규칙(2026.10.6 개정)에 없음 → 설계 가정값 사용",
    }, [("건축물의 피난·방화구조 등의 기준에 관한 규칙", "제15조"), ("주택건설기준 등에 관한 규정", "제16조")], [FIRE, HOUSE],
        note="규칙 제15조 2026.10.6 개정본 기준. 그 이전 기준일은 확인 전"),
    const("law.elevator.rules", "승용·비상용·피난용 승강기 설치 기준", "2024-08-07", {
        "passenger_floors_ge": 6, "passenger_gfa_ge": 2000,
        "passenger_exempt_note": "6층으로서 각 층 거실 300㎡ 이내마다 직통계단을 둔 건축물은 제외(영 제89조)",
        "passenger_count_note": "대수는 law.elevator.passenger_count(별표 1의2)",
        "emergency_height_gt": 31, "emergency_base_area": 1500, "emergency_step_area": 3000,
        "emergency_exempt_upper_area_le": 500,
        "emergency_exempt_note": "31m 넘는 층을 거실 외 용도로 쓰거나, 31m 넘는 층 바닥면적 합계 500㎡ 이하, 4개 층 이하로 200(500)㎡마다 방화구획이면 면제(설비규칙 제9조)",
        "emergency_lobby_area": 6, "emergency_shared_with_vestibule_apt": True,
        "evacuation_highrise_floors_ge": 30, "evacuation_highrise_height_ge": 120, "evacuation_lobby_area": 6,
    }, [("건축법", "제64조"), ("건축법 시행령", "제89조·제90조·제91조"), ("건축물의 설비기준 등에 관한 규칙", "제9조·제10조")], [ACT, DEC, EQUIP],
        note="설비규칙 제10조 최종 개정 2024.8.7"),
    const("law.elevator.passenger_count", "승용승강기 설치 대수(6층 이상 거실면적 합계 기준)", "2026-08-24", {
        "base_area": 3000,
        "groups": [
            {"item": 1, "uses": ["culture_assembly", "spectator", "sales", "medical"], "base": 2, "step": 2000,
             "note": "문화·집회시설은 공연장·집회장·관람장만"},
            {"item": 2, "uses": ["exhibition", "zoo_botanical", "office", "officetel", "office_public", "lodging", "lodging_general", "entertainment"], "base": 1, "step": 2000},
            {"item": 3, "uses": "*", "base": 1, "step": 3000, "note": "공동주택·교육연구·노유자·그 밖의 시설"},
        ],
        "car_8_15": 1, "car_16_plus": 2,
        "mixed_note": "같은 호끼리는 면적 합산. 다른 호가 섞이면 ①호별 대수 합 ②전체 면적에 가장 강한 기준 중 적은 대수(비고 2)",
        "data_center_note": "데이터센터는 서버실·전산실 면적 제외(비고 3, 수동)",
    }, [("건축물의 설비기준 등에 관한 규칙", "제5조, 별표 1의2")], ["설비기준규칙_별표1의2_승용승강기설치기준.pdf"],
        note="별표 1의2 2026.8.24 개정본. 그 이전 기준일의 값은 확인 전"),
]

FA2 = "소방시설법시행령_별표2_특정소방대상물.pdf"
FA4 = "소방시설법시행령_별표4_소방시설종류.pdf"
FA5 = "소방시설법시행령_별표5_설치면제기준.pdf"
FA7 = "소방시설법시행령_별표7_수용인원산정.pdf"
AC1 = "장애인등편의법시행령_별표1_편의시설설치대상.pdf"
AC2 = "장애인등편의법시행령_별표2_편의시설종류설치기준.pdf"
AR1 = "장애인등편의법시행규칙_별표1_구조재질세부기준.pdf"

C += [
    const("law.fire.capacity", "수용인원 산정(1인당 바닥면적)", "2026-09-29", {
        "lecture": 1.9, "assembly": 4.6, "other": 3.0, "lodging_no_bed": 3.0,
        "assembly_uses": ["culture_assembly", "spectator", "exhibition", "zoo_botanical", "sports", "religious"],
        "exclude_note": "복도(준불연 이상 벽 구획)·계단·화장실 바닥면적 제외, 소수점 반올림. 침대 있는 숙박시설은 종사자 + 침대 수(수동)",
    }, [("소방시설 설치 및 관리에 관한 법률 시행령", "제17조, 별표 7")], [FA7], status="primary",
        note="별표 7 개정일 표기 없음 → 시행령(제36728호) 기준으로 둠"),
    const("law.fire.systems", "소방시설 설치 대상(주요 설비)", "2026-09-29", {
        "extinguisher_gfa": 33,
        "hydrant": {"gfa": 3000, "bsmt_floor": 600, "upper_floor_from": 4, "upper_floor": 600,
                    "list_uses": ["neighborhood_1", "neighborhood_2", "sales", "transport", "medical", "office", "officetel", "office_public", "lodging", "lodging_general",
                                  "entertainment", "factory", "warehouse", "logistics", "auto_related", "auto_parking", "auto_driving_school", "auto_repair_school",
                                  "broadcasting", "data_center", "power_plant", "funeral"],
                    "list_gfa": 1500, "list_bsmt_floor": 300, "list_upper_floor": 300, "roof_parking": 200},
        "sprinkler": {"floors_ge": 6, "complex_gfa": 5000, "assembly_uses": ["culture_assembly", "spectator", "exhibition", "religious", "sports"], "assembly_capacity": 100,
                      "sales_uses": ["sales", "transport", "logistics"], "sales_area": 5000, "sales_capacity": 500,
                      "care_uses": ["medical", "lodging", "lodging_general"], "care_area": 600,
                      "floor_area": 1000, "floor_from": 4, "warehouse_area": 5000},
        "simple_sprinkler": {"housing_uses": ["row_house", "multi_family"], "neighborhood_area": 1000, "lodging_min": 300, "lodging_max": 600,
                             "complex_b_gfa": 1000, "complex_b_uses": ["neighborhood_1", "neighborhood_2", "sales", "office", "officetel", "lodging", "lodging_general", "entertainment"]},
        "water_spray": {"parking_area": 200, "except_housing_units_lt": 50, "parking_bldg_gfa": 800, "mech_parking": 20},
        "outdoor_hydrant": {"floors12_area": 9000},
        "single_detector_uses": ["row_house", "multi_family"],
        "alarm": {"gfa": 400, "bsmt_floor": 150},
        "detection": {"floors_ge": 6, "all_uses": ["apartment_all", "apartment", "dormitory", "student_dormitory", "lodging", "lodging_general"],
                      "g600_uses": ["neighborhood_1", "neighborhood_2", "medical", "entertainment", "funeral"], "g600": 600,
                      "g1000_uses": ["culture_assembly", "spectator", "exhibition", "zoo_botanical", "religious", "sales", "transport", "sports", "office", "officetel", "office_public",
                                     "factory", "warehouse", "logistics", "auto_related", "auto_parking", "auto_driving_school", "auto_repair_school", "broadcasting", "data_center", "power_plant", "tourism_rest"], "g1000": 1000,
                      "g2000_uses": ["school", "training"], "g2000": 2000, "bsmt_parking": 200},
        "visual_alarm_uses": ["neighborhood_1", "neighborhood_2", "culture_assembly", "spectator", "exhibition", "zoo_botanical", "religious", "sales", "transport", "medical",
                              "sports", "office", "officetel", "office_public", "lodging", "lodging_general", "entertainment", "funeral", "broadcasting"],
        "broadcast": {"gfa": 3500, "floors_ge": 11, "bsmt_floors_ge": 3},
        "evac_device": {"from_floor": 3, "to_floor": 10},
        "emergency_light": {"floors_incl_bsmt": 5, "gfa": 3000, "bsmt_floor": 450},
        "water_supply": {"gfa": 5000},
        "smoke": {"special_stair": True, "except_open_corridor_apt": True, "bsmt_uses_area": 1000,
                  "bsmt_uses": ["neighborhood_1", "neighborhood_2", "sales", "transport", "lodging", "lodging_general", "entertainment", "medical", "logistics"]},
        "standpipe": {"floors_ge": 5, "gfa": 6000, "floors_incl_bsmt": 7, "bsmt_floors_ge": 3, "bsmt_area": 1000},
        "sprinkler_conn": {"sales_area": 1000, "bsmt_area": 150},
        "outlet": {"floors_ge": 11, "bsmt_floors_ge": 3, "bsmt_area": 1000},
        "radio": {"bsmt_area": 3000, "bsmt_floors_ge": 3, "bsmt_area2": 1000, "floors_ge": 30, "from_floor": 16},
        "apartments_floors_ge": 5,
        "complex_note": "복합건축물: 하나의 건축물이 둘 이상 용도(주된 용도의 부수 용도 제외) 또는 근생·판매·업무·숙박·위락 + 주택(별표 2 제30호)",
        "exempt_note": "별표 5: 스프링클러를 두면 간이스프링클러·주차장 물분무등 면제, 자동화재탐지설비를 두면 비상경보·단독경보형 면제 등",
    }, [("소방시설 설치 및 관리에 관한 법률 시행령", "제11조, 별표 2·4·5")], [FA2, FA4, FA5],
        note="별표 4 2026.9.29 개정본. 터널·지하구·가스시설·특수가연물·전통시장 등 이 도구 범위 밖 항목은 넣지 않음"),
    const("law.access.targets", "장애인 편의시설 설치 대상과 계단·승강기·주차구역", "2024-09-19", {
        # status: yes(대상), check(세부 용도·규모 확인), area_ge: 같은 건축물 안 해당 용도 바닥면적 합계, units_ge: 세대수
        "uses": {
            "neighborhood_1": {"status": "check", "stair": "권장", "parking": "권장", "note": "소매점·휴게음식점·이용원 50㎡ 이상, 목욕장 300㎡ 이상, 의원·조산원 등(500㎡ 이상이면 계단·승강기 의무), 지역자치센터 등 공공은 의무"},
            "neighborhood_2": {"status": "check", "stair": "권장", "parking": "권장", "note": "일반음식점 50㎡ 이상(300㎡ 이상 주차 의무), 학원·독서실 등. 공연장(500㎡ 미만)은 계단·승강기 의무"},
            "culture_assembly": {"status": "yes", "stair": "의무", "parking": "의무", "note": "공연장은 면적 무관, 집회장은 500㎡ 이상"},
            "spectator": {"status": "yes", "stair": "의무", "parking": "의무"},
            "exhibition": {"status": "yes", "area_ge": 500, "stair": "의무", "parking": "의무"},
            "zoo_botanical": {"status": "yes", "area_ge": 300, "stair": "의무", "parking": "의무"},
            "religious": {"status": "yes", "area_ge": 500, "stair": "권장", "parking": "의무"},
            "sales": {"status": "yes", "area_ge": 1000, "stair": "의무", "parking": "의무"},
            "medical": {"status": "yes", "stair": "의무", "parking": "의무"},
            "school": {"status": "yes", "stair": "의무", "parking": "의무"},
            "training": {"status": "yes", "stair": "의무", "parking": "의무"},
            "sports": {"status": "yes", "area_ge": 500, "stair": "권장", "parking": "의무"},
            "office_public": {"status": "yes", "stair": "의무", "parking": "의무"},
            "office": {"status": "yes", "area_ge": 500, "stair": "의무", "parking": "의무"},
            "officetel": {"status": "yes", "area_ge": 500, "stair": "의무", "parking": "의무"},
            "lodging_general": {"status": "check", "stair": "권장", "parking": "권장", "note": "일반·생활숙박은 객실 30실 이상만, 장애인 객실 1% 이상"},
            "lodging": {"status": "check", "stair": "의무", "parking": "의무", "note": "관광숙박시설은 면적 무관 대상(장애인 객실 3% 이상), 생활숙박은 30실 이상"},
            "factory": {"status": "check", "stair": "권장", "parking": "의무", "note": "장애인 고용의무 사업주가 운영하는 공장만"},
            "auto_parking": {"status": "yes", "stair": "권장", "parking": "의무"},
            "auto_driving_school": {"status": "yes", "stair": "의무", "parking": "의무"},
            "broadcasting": {"status": "yes", "area_ge": 1000, "stair": "의무", "parking": "의무"},
            "funeral": {"status": "yes", "area_ge": 500, "stair": "의무", "parking": "의무"},
            "tourism_rest": {"status": "check", "stair": "권장", "parking": "의무", "note": "휴게소 300㎡ 이상, 야외음악당 등 1,000㎡ 이상"},
            "apartment_all": {"status": "yes", "stair": "의무", "parking": "의무", "housing": True},
            "apartment": {"status": "yes", "stair": "의무", "parking": "의무", "housing": True},
            "urban_lifestyle_apt": {"status": "yes", "stair": "의무", "parking": "의무", "housing": True},
            "row_house": {"status": "yes", "units_ge": 10, "stair": "권장", "parking": "의무", "housing": True},
            "multi_family": {"status": "yes", "units_ge": 10, "stair": "권장", "parking": "의무", "housing": True},
            "dormitory": {"status": "check", "stair": "권장", "parking": "의무", "housing": True, "note": "30인 이상 기숙. 장애인 침실 1% 이상"},
            "student_dormitory": {"status": "check", "stair": "권장", "parking": "의무", "housing": True, "note": "30인 이상 기숙. 장애인 침실 1% 이상"},
        },
        "public_elevator": {"floors_ge": 6, "gfa_ge": 2000,
                            "note": "공공건물·공중이용시설 중 6층 이상·연면적 2천㎡ 이상이면 장애인용 승강기·에스컬레이터·수직형 휠체어리프트·경사로 1대(곳) 이상(별표 2 제3호가목(6)(나))"},
        "parking_min_total": 10,
        "parking_note": "부설주차장 10대 이상이면 주차장법령 비율로 장애인전용주차구역(끝수 올림). 비율은 주차장법 시행령·지자체 조례(원문 미수령)",
        "rooms_ratio": 0.01, "rooms_ratio_tourism": 0.03, "seats_ratio": 0.01,
    }, [("장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행령", "제3조·제4조, 별표 1·2")], [AC1, AC2],
        note="별표 2 표의 의무/권장은 PDF 좌표로 열을 맞춰 읽음(계단·승강기, 주차구역 열)"),
    const("law.access.dims", "장애인 편의시설 세부 치수", "2023-12-11", {
        "approach_width": 1.2, "approach_slope": "1/18 (지형상 1/12)",
        "parking_stall": [3.3, 5.0], "parking_path_width": 1.2,
        "door_width_new": 0.9, "door_width": 0.8,
        "corridor_width": 1.2, "corridor_width_double": 1.5,
        "stair_width": 1.2, "stair_tread_min": 0.28, "stair_riser_max": 0.18,
        "elevator_cabin_new": [1.6, 1.35], "elevator_cabin": [1.1, 1.35], "elevator_lobby": [1.4, 1.4], "elevator_door_new": 0.9,
        "toilet_stall_new": [1.6, 2.0], "toilet_turn": [1.4, 1.4],
    }, [("장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행규칙", "제2조제1항, 별표 1")], [AR1]),
]

pack = {"$schema": "../schema/ruleset.schema.json", "schema_version": "1.0",
        "pack": {"id": "law.kr.egress-draft", "layer": "law", "name": "P4.6 피난·승강기·소방·편의 초안 (법령)", "version": "0.3.0", "updated_at": TODAY,
                 "notes": "P4.6 스레드 초안(constants만). 정식 반영 시 law-common constants로 옮긴다. 키 설명은 각 value의 *_note."},
        "rules": [], "constants": C}
(HERE / "law-egress.json").write_text(json.dumps(pack, ensure_ascii=False, indent=1), encoding="utf-8")
print("law-egress.json", len(C))
