"""P4.7 초안 팩 생성: law-relax-permits.json(layer law), seoul-relax-permits.json(layer ordinance).
P1 스레드가 검토 후 law-common / ordinance-seoul 로 옮긴다. 사용: python3 -I make_drafts.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
TODAY = "2026-10-21"
S = "p1/sources/"


def ver(frm, value, sources, refs, status="primary", note=None, to=None):
    v = {"effective_from": frm, "effective_to": to, "status": "in_force", "value": value,
         "sources": [{"law": l, "article": a} for l, a in sources],
         "verification": {"status": status, "checked_at": TODAY, "refs": [S + r for r in refs]}}
    if note:
        v["verification"]["note"] = note
    return v


def assume(note):
    return "가정: " + note


def trig(rid, title, cond, sources, refs, frm, mode="auto", status="primary", note=None, value=1):
    r = {"id": rid, "title": title, "topic": "permit", "kind": "trigger", "applies_to": cond,
         "calc": {"mode": mode, "output": rid.replace("law.permit.", "permit.").replace("seoul.permit.", "permit.seoul_"), "direction": "max"},
         "versions": [ver(frm, value if mode == "auto" else {"manual": {"prompt": note or title}}, sources, refs, status, note)]}
    return r


BLDG_DECREE = "건축법시행령_제36746호_20261006시행.pdf"
BLDG_ACT = "건축법_제21035호_20260227시행.pdf"
GREEN_ACT = "녹색건축물조성지원법_제21467호_20260918.pdf"
GREEN_DEC = "녹색건축물조성지원법시행령_제36231호_20260331.pdf"
ENERGY = "건축물의에너지절약설계기준_고시2026-360_20260708.pdf"
ENERGY9 = "에너지절약설계기준_별표9_세부완화기준.pdf"
NLPA_DEC = "국토계획법시행령_제36587호_20260918시행.pdf"
SH_ACT = "빈집소규모주택정비법_제21447호_20260701.pdf"
SH_DEC = "빈집소규모주택정비법시행령_제36586호_20260918.pdf"
UG_DEC = "지하안전관리특별법시행령_제36055호_20260201.pdf"
TR_DEC = "도시교통정비촉진법시행령_제36683호_20260915.pdf"
TR_A1 = "도시교통정비법시행령_별표1_교통영향평가대상.pdf"
EDU_ACT = "교육환경보호법_제21148호_20260603.pdf"
PARK_RULE = "주차장법시행규칙_제1604호_20260727.pdf"
AIR_ACT = "공항시설법_제21037호_20260227.pdf"
AIR_A2 = "공항시설법시행규칙_별표2_장애물제한표면.pdf"
LS_A = "경관법시행령_별표_경관심의대상개발사업.pdf"

SEOUL_BLDG = "서울특별시_건축조례_제10170호_20261112시행.pdf"
SEOUL_BLDG_OLD = "서울특별시_건축조례_제10083호_20260330시행.pdf"
SEOUL_URBAN = "서울특별시_도시계획조례_제10139호_20260713시행.pdf"
SEOUL_GREEN = "서울특별시녹색건축물설계기준_고시2025-7_20250102.pdf"
SEOUL_EIA_A1 = "서울시_환경영향평가조례_별표1_대상사업.hwp"
SEOUL_LS = "서울특별시경관조례_제9818호_20250929.pdf"
SEOUL_HER = "서울특별시국가유산보존활용조례_제10042호_20260330.pdf"
SEOUL_HER_A2 = "서울시_국가유산조례_별표2_국가유산주변높이기준.hwp"

MULTIUSE_USES = ["culture_assembly", "exhibition", "religious", "sales", "transport", "medical", "lodging"]

# ---------------------------------------------------------------- 법령 팩
law = {
    "$schema": "../schema/ruleset.schema.json",
    "schema_version": "1.0",
    "pack": {"id": "law.kr.relax-permits-draft", "layer": "law", "name": "P4.7 완화·인허가 초안 (법령)", "version": "0.1.0",
             "updated_at": TODAY,
             "notes": "P4.7 스레드 초안. 정식 반영 시 law-common에 합친다. 판정용 ctx 변수: alt.total_floor_area(연면적), alt.floors(지상층수), alt.height(m), alt.excavation_depth(m), alt.basement_floors, alt.multiuse_area(다중이용 용도 바닥면적 합), site.edu_zone('absolute'|'relative'|null), site.near_airport, alt.uses(용도 목록)."},
    "rules": [],
    "constants": [],
}
R, K = law["rules"], law["constants"]

R.append(trig("law.permit.underground_safety", "지하안전평가 (굴착깊이 20m 이상)",
              {"gte": ["alt.excavation_depth", 20]}, [("지하안전관리에 관한 특별법 시행령", "제13조제1항제1호")], [UG_DEC], "2022-01-25",
              note="굴착깊이에서 집수정·엘리베이터 피트·정화조 굴착부분 제외"))
R.append(trig("law.permit.underground_safety_small", "소규모 지하안전평가 (굴착깊이 10m 이상 20m 미만)",
              {"all": [{"gte": ["alt.excavation_depth", 10]}, {"not": {"gte": ["alt.excavation_depth", 20]}}]},
              [("지하안전관리에 관한 특별법 시행령", "제23조")], [UG_DEC], "2022-01-25",
              note="대상 사업 범위 별표1은 원문 없음 — 건축물 설치사업은 포함으로 봄"))
R.append(trig("law.permit.city_permit", "특별시장 허가 (21층 이상 또는 연면적 10만㎡ 이상)",
              {"all": [{"any": [{"gte": ["alt.floors", 21]}, {"gte": ["alt.total_floor_area", 100000]}]},
                       {"not": {"in": ["alt.uses", ["factory", "warehouse"]]}}]},
              [("건축법", "제11조제1항 단서"), ("건축법 시행령", "제8조제1항")], [BLDG_ACT, BLDG_DECREE], "2014-11-28",
              note="공장·창고 등 단서 제외 용도는 원문 확인. 증축 3/10 조건은 신축만 다룸"))
R.append(trig("law.permit.multi_use_building", "다중이용 건축물 (16층 이상 또는 지정 용도 5천㎡ 이상)",
              {"any": [{"gte": ["alt.floors", 16]}, {"gte": ["alt.multiuse_area", 5000]}]},
              [("건축법 시행령", "제2조제17호")], [BLDG_DECREE], "2014-11-28",
              note="지정 용도: 문화집회(동식물원 제외)·종교·판매·여객용 운수·종합병원·관광숙박. 엔진은 의료 전체·숙박 전체를 합산하므로 종합병원·관광숙박 여부는 확인"))
R.append(trig("law.permit.high_rise", "고층(준초고층) 건축물 (30층 이상 또는 120m 이상)",
              {"any": [{"gte": ["alt.floors", 30]}, {"gte": ["alt.height", 120]}]},
              [("건축법", "제2조제1항제19호")], [BLDG_ACT], "2014-11-28"))
R.append(trig("law.permit.super_high_rise", "초고층 건축물 (50층 이상 또는 200m 이상)",
              {"any": [{"gte": ["alt.floors", 50]}, {"gte": ["alt.height", 200]}]},
              [("건축법 시행령", "제2조제15호")], [BLDG_DECREE], "2014-11-28"))
R.append(trig("law.permit.structural_confirm", "구조안전 확인서류 제출 (2층 이상 또는 200㎡ 이상)",
              {"any": [{"gte": ["alt.floors", 2]}, {"gte": ["alt.total_floor_area", 200]}]},
              [("건축법 시행령", "제32조제2항")], [BLDG_DECREE], "2017-10-24", note="목구조는 3층·500㎡, 창고·축사 제외는 직접 확인"))
R.append(trig("law.permit.energy_plan", "에너지 절약계획서 제출 (연면적 500㎡ 이상)",
              {"all": [{"gte": ["alt.total_floor_area", 500]}, {"not": {"in": ["alt.uses", ["detached_house"]]}}]},
              [("녹색건축물 조성 지원법", "제14조제1항"), ("녹색건축물 조성 지원법 시행령", "제10조제1항")], [GREEN_ACT, GREEN_DEC], "2023-05-15",
              note="단독주택만 있는 경우 제외로 단순화. 냉난방 없는 공장·창고 등 제외는 직접 확인"))
R.append(trig("law.permit.edu_env_assessment", "교육환경평가 (교육환경보호구역 안 21층 이상 또는 10만㎡ 이상)",
              {"all": [{"in": ["site.edu_zone", ["absolute", "relative"]]},
                       {"any": [{"gte": ["alt.floors", 21]}, {"gte": ["alt.total_floor_area", 100000]}]}]},
              [("교육환경 보호에 관한 법률", "제6조제1항제5호"), ("건축법 시행령", "제8조제1항")], [EDU_ACT, BLDG_DECREE], "2017-02-04"))
R.append(trig("law.permit.edu_env_prohibited", "교육환경보호구역 금지시설 해당 가능 용도",
              {"all": [{"in": ["site.edu_zone", ["absolute", "relative"]]},
                       {"in": ["alt.uses", ["lodging", "lodging_general", "entertainment", "funeral", "hazardous"]]}]},
              [("교육환경 보호에 관한 법률", "제9조")], [EDU_ACT], "2025-10-01",
              note="숙박업·위락(단란주점 등)·장례(화장·봉안)·위험물 등. 상대보호구역은 지역위원회 심의로 일부 허용. 노래연습장·PC방 등 근린생활시설 업종은 용도 코드로 못 가려 직접 확인"))
R.append(trig("law.permit.airport_surface", "공항 장애물 제한표면 (공항 주변)",
              {"flag": "site.near_airport"},
              [("공항시설법", "제34조"), ("공항시설법 시행규칙", "별표2")], [AIR_ACT, AIR_A2], "2026-02-27", mode="manual",
              note="제한표면 높이(해발)를 공항 기준점 거리로 구해 높이 상한에 수동 입력"))
R.append(trig("law.permit.landscape_dev_project", "경관법 개발사업 경관심의 (정비사업·도시개발 등)",
              {"flag": "alt.dev_project"},
              [("경관법 시행령", "제19조제1항 별표")], [LS_A], "2025-10-01", mode="manual",
              note="개발사업 종류·규모는 별표에서 직접 확인"))
R.append({
    "id": "law.permit.traffic_impact", "title": "교통영향평가 지수 (도시교통정비지역, 1 이상이면 대상)", "topic": "permit", "kind": "trigger",
    "calc": {"mode": "auto", "output": "permit.traffic_impact_index", "direction": "max"},
    "versions": [ver("2026-06-23", {"var": "alt.traffic_index"}, [("도시교통정비 촉진법 시행령", "제13조의2·별표1 제2호")], [TR_DEC, TR_A1],
                     note="지수 = Σ(용도별 연면적 ÷ 기준), 1 이상이면 대상(단일용도는 기준 이상, 복합은 Σ×10,000 ≥ 10,000). 시·도 조례로 50%까지 달리 정할 수 있음(영 13조의2⑦) — 서울 조례 원문 없음")],
})

K.append({"id": "law.permit.traffic_thresholds", "title": "교통영향평가 대상 규모 (건축물, 도시교통정비지역 기준 ㎡)", "topic": "permit",
          "versions": [ver("2026-06-23", {
              "region": "urban_transport_area",
              "by_use": {"apartment": 60000, "apartment_all": 60000, "urban_lifestyle_apt": 60000,
                         "neighborhood_1": 12000, "neighborhood_2": 15000, "culture_assembly": 15000, "exhibition": 15000,
                         "religious": 15000, "sales": 11000, "transport": 11000, "medical": 25000, "school": 100000,
                         "sports": 10000, "office": 25000, "officetel": 25000, "office_public": 7000,
                         "lodging": 40000, "lodging_general": 40000, "entertainment": 11000, "factory": 75000,
                         "warehouse": 55000, "logistics": 55000, "auto_related": 13000, "broadcasting": 43000, "data_center": 43000,
                         "tourism_rest": 10000, "funeral": 6000},
              "not_listed": ["detached_house", "multi_household", "row_house", "multi_family", "dormitory", "student_dormitory"],
              "complex_index_threshold": 1.0,
              "notes": "판매는 상점 기준(도매 13,000·소매시장 6,000), 의료는 병원 기준(의원은 제1종근생 25,000), 교육연구는 대학 100,000·그 밖 37,000, 위락 마·바목 6,000, 예식장 3,000 — 세부 용도는 직접 확인"},
              [("도시교통정비 촉진법 시행령", "별표1 제2호")], [TR_A1])]})

K.append({"id": "law.relax.open_space", "title": "공개공지 완화 상한 (영 제27조의2④)", "topic": "relaxation",
          "versions": [ver("2014-11-11", {"far_factor_max": 1.2, "height_factor_max": 1.2, "height_applies_to": ["건축법 제60조"],
                                          "mandatory_uses": MULTIUSE_USES[:-1] + ["office", "lodging", "lodging_general"],
                                          "mandatory_area_min_law": 5000, "area_ratio_max_law": 0.10},
                           [("건축법", "제43조"), ("건축법 시행령", "제27조의2제1항·제2항·제4항·제5항")], [BLDG_DECREE],
                           note="법령 의무 대상(제1호): 문화집회·종교·판매·여객운수·업무·숙박 5천㎡ 이상. 비대상이 자발 설치하면 제5항으로 같은 완화")]})
K.append({"id": "law.relax.green", "title": "녹색건축 완화 (녹색법 제15조②, 에너지절약설계기준 제17조·별표9)", "topic": "relaxation",
          "versions": [ver("2026-07-08", {"far_cap": 0.15, "height_cap": 0.15, "height_applies_to": ["건축법 제60조", "건축법 제61조"],
                                          "rates": {"green_best": 0.06, "green_excellent": 0.03, "zeb_1": 0.15, "zeb_plus": 0.15, "zeb_2": 0.14,
                                                    "zeb_3": 0.13, "zeb_4": 0.12, "zeb_5": 0.11, "pilot": 0.10},
                                          "formula": "기준 용적률 × (1 + 완화), 최고높이 × (1 + 완화)",
                                          "procedure": "건축심의·허가 신청 때 신청 → 지방건축위원회 심의, 예비인증 필수, 사용승인 전 본인증(예비 등급 이상)"},
                           [("녹색건축물 조성 지원법", "제15조제2항"), ("녹색건축물 조성 지원법 시행령", "제11조"),
                            ("건축물의 에너지절약설계기준", "제16조~제19조, 별표9")], [GREEN_ACT, GREEN_DEC, ENERGY, ENERGY9],
                           note="별표9 시행일은 고시 시행일로 둠. 재활용 건축자재(영 11조①5)는 「재활용 건축자재의 활용기준」 위임 — 서울 설계기준 값 사용")]})
K.append({"id": "law.relax.rental_far", "title": "임대주택 건설 용적률 완화 상한 (영 제85조③1)", "topic": "relaxation",
          "versions": [ver("2024-03-19", {"zones": ["res_excl_1", "res_excl_2", "res_gen_1", "res_gen_2", "res_gen_3", "res_semi"],
                                          "cap_factor_of_decree_max": 1.2},
                           [("국토의 계획 및 이용에 관한 법률 시행령", "제85조제3항제1호")], [NLPA_DEC],
                           note="공공임대 또는 임대의무 8년 이상 민간임대. 상한 = 용도지역별 시행령 최대한도 × 120%")]})
K.append({"id": "law.relax.stacking", "title": "용적률 완화 중첩 상한", "topic": "relaxation",
          "versions": [ver("2021-01-05", {"method": "additive_on_base", "cap_factor_of_decree_max": 1.2},
                           [("국토의 계획 및 이용에 관한 법률", "제78조제7항 (원문 없음)")], [NLPA_DEC], status="unverified",
                           note=assume("완화별 증가분을 기준 용적률에 더하고 합계를 시행령 용도지역 최대한도×120%로 자름. 법 제78조⑦ 원문 미보유 — 서울 소규모 완화 운영기준 메모의 120%를 따름"))]})
K.append({"id": "law.relax.small_housing", "title": "가로주택정비사업 건축규제 완화·임대 특례", "topic": "relaxation",
          "versions": [ver("2026-06-30", {
              "requirements": {"area_max": 10000, "area_max_ordinance": 13000, "area_max_public_rental": 20000, "area_max_mgmt_public": 40000,
                               "old_ratio_min": 0.6, "old_ratio_min_mgmt": 0.5,
                               "existing_min": {"detached": 10, "apartment": 20, "mixed": 20}},
              "landscape_factor": 0.5, "open_space_factor": 0.5, "bcr_excludes_parking": True,
              "street_height_factor": 1.5, "daylight_height_factor": 1.5, "daylight_floors_max": 7,
              "rental": {"full_ratio_min": 0.20, "partial_ratio_min": 0.10, "full_target": "decree_max", "partial_method": "linear"},
              "infra_far_factor_max": 1.2, "parking_right_max_ratio": 0.5},
              [("빈집 및 소규모주택 정비에 관한 특례법", "제48조·제49조·제49조의3"),
               ("빈집 및 소규모주택 정비에 관한 특례법 시행령", "제3조제1항제2호·제29조·제40조")], [SH_ACT, SH_DEC], status="unverified",
              note=assume("영 40조 '2분의 1 범위'를 조경·공지는 기준×0.5, 높이(법 60조·61조②1)는 상한×1.5로 해석. 임대 10~20%는 법적상한까지 직선 비례(서울 조례 미보유). 법 48·49조 개정본 시행 2027.9.9 — 내용 같아 한 버전으로 둠"))]})
K.append({"id": "law.parking.layout", "title": "주차단위구획·차로 치수", "topic": "parking_layout",
          "versions": [ver("2018-03-21", {
              "stall": {"light": [2.0, 3.6], "general": [2.5, 5.0], "extended": [2.6, 5.2], "disabled": [3.3, 5.0], "parallel_general": [2.0, 6.0]},
              "aisle": {"perpendicular": 6.0, "angle60": 5.5, "angle45": 5.0, "parallel": 5.0, "note": "출입구 1개 기준. 2개 이상이면 직각 6.0, 60° 4.5, 45° 3.5, 평행 3.3"},
              "ramp": {"straight_1lane": 3.3, "straight_2lane": 6.0, "curve_1lane": 3.6, "curve_2lane": 6.5, "slope_straight": 0.17, "slope_curve": 0.14,
                       "two_lane_from_spaces": 50, "inner_radius": 6.0, "inner_radius_small": 5.0},
              "clear_height_aisle": 2.3, "clear_height_parking": 2.1, "car_lift_per_spaces": 30},
              [("주차장법 시행규칙", "제3조·제6조제1항·제11조제1항")], [PARK_RULE],
              note="부설주차장은 제11조①로 제6조①1~8호 등 준용. 경사로 50대 이상 2차로(6m) 또는 진입·진출 분리")]})
K.append({"id": "law.parking.basement_estimate", "title": "지하주차 추정 기본값", "topic": "parking_layout",
          "versions": [ver("2018-03-21", {"loss_factor": 1.6, "site_use_ratio": 0.8, "floor_height": 3.5, "foundation": 1.0, "ramp_transition": 3.6},
                           [("주차장법 시행규칙", "제3조·제6조 (치수 근거)")], [PARK_RULE], status="unverified",
                           note=assume("대당 순면적 2.5×(5.0+6.0/2)=20㎡에 손실계수 1.6(기둥·코어·램프 진입) → 약 32㎡/대. 지하 1개층 = 대지×0.8. 굴착깊이 = 층수×층고 + 기초 1.0m. 모두 화면에서 조정"))]})

# ---------------------------------------------------------------- 서울 팩
seoul = {
    "$schema": "../schema/ruleset.schema.json",
    "schema_version": "1.0",
    "pack": {"id": "ord.kr.11.relax-permits-draft", "layer": "ordinance", "name": "P4.7 완화·인허가 초안 (서울)", "version": "0.1.0", "updated_at": TODAY,
             "jurisdiction": {"code": "11", "name": "서울특별시", "level": "sido"},
             "requires": [{"id": "law.kr.relax-permits-draft", "min_version": "0.1.0"}],
             "notes": "P4.7 스레드 초안. 정식 반영 시 ordinance-seoul에 합친다. ctx 변수: site.in_landscape_district, site.in_key_landscape_area, alt.public_builder, alt.for_sale, alt.units, alt.officetel_rooms, alt.bcr_actual(%), site.heritage('national'|'seoul'|null)."},
    "rules": [],
    "constants": [],
}
R2, K2 = seoul["rules"], seoul["constants"]
R2.append(trig("seoul.permit.eia", "서울 환경영향평가 (건축 연면적 10만㎡ 이상)", {"gte": ["alt.total_floor_area", 100000]},
               [("서울특별시 환경영향평가 조례", "제4조·별표1 제1호자목")], [SEOUL_EIA_A1], "2024-09-30",
               note="주택건설·정비사업은 사업면적 9만~30만㎡ 기준(별표1 제1호나·라목) — 사업면적은 직접 확인"))
R2.append(trig("seoul.permit.excavation_review", "굴토 심의 (굴착 10m 이상 또는 지하 2층 이상)",
               {"any": [{"gte": ["alt.excavation_depth", 10]}, {"gte": ["alt.basement_floors", 2]}]},
               [("서울특별시 건축 조례", "제7조제1항제1호사목·제2호라목")], [SEOUL_BLDG], "2026-01-05",
               note="옹벽 5m 이상, 굴착 영향범위 내 노후건축물·옹벽 등은 직접 확인. 다중이용 등이면 시, 그 밖은 구 위원회"))
R2.append(trig("seoul.permit.city_committee", "서울시 건축위원회 심의 (다중이용 등 + 10만㎡ 또는 21층 이상)",
               {"all": [{"any": [{"gte": ["alt.floors", 16]}, {"gte": ["alt.multiuse_area", 5000]}, {"flag": "alt.for_sale"}, {"flag": "site.in_landscape_district"}]},
                        {"any": [{"gte": ["alt.floors", 21]}, {"gte": ["alt.total_floor_area", 100000]}]}]},
               [("서울특별시 건축 조례", "제7조제1항제1호다목")], [SEOUL_BLDG], "2025-05-19",
               note="심의대상: 다중이용건축물, 시가지·특화경관지구 내 건축물, 분양 목적 건축물"))
R2.append(trig("seoul.permit.district_committee_sale", "구 건축위원회 심의 (분양 목적: 3천㎡·공동주택 30세대·오피스텔 50실 이상)",
               {"all": [{"flag": "alt.for_sale"},
                        {"any": [{"gte": ["alt.total_floor_area", 3000]}, {"gte": ["alt.units", 30]}, {"gte": ["alt.officetel_rooms", 50]}]}]},
               [("서울특별시 건축 조례", "제7조제1항제2호다목")], [SEOUL_BLDG], "2025-05-19",
               note="주택법 시행령 제27조①2가 해당 공동주택은 50세대. 시 위원회 대상이면 그쪽"))
R2.append(trig("seoul.permit.landscape_review", "서울 경관심의 (건축물)",
               {"any": [
                   {"all": [{"flag": "site.in_landscape_district"},
                            {"any": [{"gte": ["alt.floors", 5]}, {"gte": ["alt.height_over16", 1]}, {"gte": ["alt.bcr_over40", 1]}]}]},
                   {"flag": "site.in_key_landscape_area"},
                   {"flag": "alt.public_builder"},
                   {"gte": ["alt.floors", 16]}, {"gte": ["alt.multiuse_area", 5000]}]},
               [("서울특별시 경관 조례", "제24조제1항")], [SEOUL_LS], "2025-09-29",
               note="1호 경관지구는 시가지·특화경관지구 제외, '4층 또는 16m 초과, 건폐율 40% 초과'를 어느 하나 초과로 읽음(가정). 2호 중점경관관리구역은 경관계획이 정한 대상만 — 직접 확인"))
R2.append(trig("seoul.permit.heritage_zone", "역사문화환경 보존지역 (국가지정 100m·시지정 50m 이내) 검토",
               {"in": ["site.heritage", ["national", "seoul"]]},
               [("서울특별시 국가유산 보존 및 활용에 관한 조례", "제18조")], [SEOUL_HER], "2026-03-30",
               note="허가 전 국가유산 보존 영향 검토(전문가 의견). 높이는 seoul.heritage.height 앙각 기준으로 계산"))
R2.append(trig("seoul.permit.open_space_required", "공개공지 설치 의무 (지정 용도 5천㎡ 이상)",
               {"gte": ["alt.open_space_use_area", 5000]},
               [("서울특별시 건축 조례", "제26조제1항")], [SEOUL_BLDG], "2024-05-20",
               note="대상 용도 합계: 문화집회·판매(농수산물유통 제외)·업무·숙박·의료·운동·위락·종교·운수·장례"))

K2.append({"id": "seoul.relax.open_space", "title": "서울 공개공지 완화 산식·설치 기준", "topic": "relaxation",
           "versions": [ver("2025-05-19", {
               "mandatory_uses": ["culture_assembly", "exhibition", "sales", "office", "officetel", "office_public", "lodging", "lodging_general",
                                  "medical", "sports", "entertainment", "religious", "transport", "funeral"],
               "mandatory_area_min": 5000, "mandatory_ratio": 0.10,
               "far_formula": "[1 + 공개공지면적/대지면적] × 도시계획조례 제48조 용적률",
               "height_formula": "[1 + 공개공지면적/대지면적] × 법 제60조 높이",
               "area_excludes_landscape": True, "piloti_or_underground_factor": 0.5, "setback_area_excluded": True,
               "min_each": 90, "max_places": 2, "min_width": 9, "piloti_clear_height": 8},
               [("서울특별시 건축 조례", "제26조")], [SEOUL_BLDG, SEOUL_BLDG_OLD],
               note="제26조③ 개정 2025.5.19. 의무 면적 초과분만 완화하는지 원문에 없음 — 설치 면적 전체로 계산")]})
K2.append({"id": "seoul.relax.green", "title": "서울 녹색건축물 인센티브 (설계기준 제3조)", "topic": "relaxation",
           "versions": [ver("2025-01-02", {
               "sum_cap": 0.15,
               "rates": {"green_best": 0.06, "green_excellent": 0.03, "zeb_1": 0.15, "zeb_plus": 0.15, "zeb_2": 0.14, "zeb_3": 0.13, "zeb_4": 0.12, "zeb_5": 0.11,
                         "recycled_25": 0.15, "recycled_20": 0.10, "recycled_15": 0.05},
               "deprecated": {"energy_1pp": 0.06, "energy_1p": 0.03,
                              "note": "서울 기준에는 있으나 국가 별표9(2026-360)에서 빠짐 — 기본 끔, 확인 필요"},
               "mandatory": {
                   "grade_by_nonres_gfa": [[100000, "가"], [10000, "나"], [3000, "다"], [0, "라"]],
                   "grade_by_units": [[1000, "가"], [300, "나"], [30, "다"], [0, "라"]],
                   "green_cert": {"가": "우수(그린2등급) 이상", "나": "우량(그린3등급) 이상", "다": "일반(그린4등급) 이상"},
                   "energy_cert": {"가": "1++등급 이상", "나": "1+등급 이상", "다": "1등급 이상"},
                   "renewable_2026_private": {"res": {"가": 0.115, "나": 0.11, "다": 0.105}, "nonres": {"가": 0.155, "나": 0.145, "다": 0.135}},
                   "zeb_note": "ZEB 인증 취득 시 에너지 성능·관리·신재생 평가 제외"}},
               [("서울특별시 녹색건축물 설계기준", "제1조·제2조·제3조")], [SEOUL_GREEN],
               note="의무 등급 이상으로 받은 인증이 완화 대상인지(의무 초과분만인지) 원문에 없음 — 확인 필요 표시")]})
K2.append({"id": "seoul.relax.rental_far", "title": "서울 임대주택 추가 용적률 (도시계획조례 제51조①1)", "topic": "relaxation",
           "versions": [ver("2025-01-03", {"by_period": {"20": 0.20, "10": 0.15, "5": 0.10}, "base": "조례 제48조 용적률",
                                           "res_semi_rental_half_to": 500},
                            [("서울특별시 도시계획 조례", "제51조제1항제1호·제2항제3호")], [SEOUL_URBAN],
                            note="임대의무기간 20년 이상(또는 20년 이상 운영 계획) 20%, 10년 15%, 5년 10%. 추가 용적률만큼 임대주택 건설")]})
K2.append({"id": "seoul.heritage.height", "title": "국가유산 주변 건축물 높이 기준 (앙각 27°)", "topic": "height_other",
           "versions": [ver("2026-03-30", {
               "slope": 0.5,
               "base_height": {"inside_4gates": {"숭례문": 19, "흥인지문": 20, "우정총국": 6.5, "경복궁·창덕궁·창경궁·덕수궁·종묘": 3.2, "경희궁": 12,
                                                  "운현궁": 7, "서울문묘": 7, "탑골공원": 12, "서울사직단": 6, "정동교회(담장)": 2, "기타 국가유산": 3.6},
                               "outside_4gates": 7.5, "seoul_wall": 3.6},
               "rule": "높이 ≤ 기준높이 + 보호구역 경계에서 거리 × 0.5 (거리:높이 = 2:1)",
               "whole_building": True},
               [("서울특별시 국가유산 보존 및 활용에 관한 조례", "제18조·별표2")], [SEOUL_HER, SEOUL_HER_A2],
               note="건축물 일부가 기준 적용 대상이면 건물 전체에 적용. 서울성곽은 4대문 안팎 구분 없이 3.6m")]})

for name, pack in [("law-relax-permits.json", law), ("seoul-relax-permits.json", seoul)]:
    (HERE / name).write_text(json.dumps(pack, ensure_ascii=False, indent=1), encoding="utf-8")
    print(name, len(pack["rules"]), "rules", len(pack["constants"]), "constants")
