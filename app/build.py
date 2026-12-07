"""아티팩트 HTML 만들기: 엔진 JS(geometry·resolver·height·extras·relax·basement·permits·egress·fire·access·units·parking_layout·basement_layout·forms·engine·importers)를 묶고 기본 룰셋을 넣어 scale-review.html을 만든다.

사용: python3 app/build.py   (app/scale-review.html 생성)
엔진 원본은 engine/, 룰셋 원본은 rulesets/. 고친 뒤 다시 빌드한다.
"""
import json
import re
from pathlib import Path

import excerpts

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parent / "engine"
RULES = HERE.parent / "rulesets"

PACKS = [
    ("law-common.json", True),
    ("ordinance-seoul.json", True),
    ("use-apartment.json", True),
    ("plan/_template-district-unit-plan.json", False),
    ("plan/_template-street-height.json", False),
]
# P4.6 초안 팩(rulesets-draft/). P1 검토 후 law-common으로 옮기면 뺀다.
DRAFTS = []  # law-egress 0.3.0 → law-common 0.8.0, law-area-access → 0.8.1, law-fire-window → 0.8.2, law-units → 0.8.3 (2026-10-22)  # law-egress 0.3.0 → law-common 0.8.0, law-area-access → 0.8.1, law-fire-window → 0.8.2 (2026-10-21)


def strip_module(src):
    src = re.sub(r'^import .*?;\n', "", src, flags=re.M)
    return re.sub(r'^export (?=(const|function|class|let|async) )', "", src, flags=re.M)


def main():
    geo = strip_module((ENGINE / "geometry.js").read_text(encoding="utf-8"))
    res = strip_module((ENGINE / "resolver.js").read_text(encoding="utf-8"))
    eng = strip_module((ENGINE / "engine.js").read_text(encoding="utf-8"))
    hgt = strip_module((ENGINE / "height.js").read_text(encoding="utf-8"))
    imp = strip_module((ENGINE / "importers.js").read_text(encoding="utf-8"))
    lu = strip_module((ENGINE / "landuse.js").read_text(encoding="utf-8"))
    ext = strip_module((ENGINE / "extras.js").read_text(encoding="utf-8"))
    frm = strip_module((ENGINE / "forms.js").read_text(encoding="utf-8"))
    rlx = strip_module((ENGINE / "relax.js").read_text(encoding="utf-8"))
    bsm = strip_module((ENGINE / "basement.js").read_text(encoding="utf-8"))
    pmt = strip_module((ENGINE / "permits.js").read_text(encoding="utf-8"))
    egr = strip_module((ENGINE / "egress.js").read_text(encoding="utf-8"))
    fir = strip_module((ENGINE / "fire.js").read_text(encoding="utf-8"))
    acc = strip_module((ENGINE / "access.js").read_text(encoding="utf-8"))
    unt = strip_module((ENGINE / "units.js").read_text(encoding="utf-8"))
    pkl = strip_module((ENGINE / "parking_layout.js").read_text(encoding="utf-8"))
    bll = strip_module((ENGINE / "basement_layout.js").read_text(encoding="utf-8"))
    stu = strip_module((ENGINE / "studio.js").read_text(encoding="utf-8"))
    ai = strip_module((ENGINE / "ai.js").read_text(encoding="utf-8"))
    cocr = strip_module((ENGINE / "coord_ocr.js").read_text(encoding="utf-8"))
    # engine.js는 geometry를 G.* 로 부른다
    bundle = (
        "const G = (() => {\n" + geo + "\nreturn { setClipper, signedArea, area, fromSurvey, edgeLengths, interiorAngle, offsetEdges, cutCorner, buildable, bufferSegment, sweepSouth, subtract, mpArea, inside, verticalIntervals, intersect, union, difference };\n})();\n"
        + res + "\n"
        + "const X = (() => {\n" + ext + "\nreturn { computeExtras, facilityAreas, HOUSING_USES };\n})();\nconst { computeExtras } = X;\n"
        + "const RX = (() => {\n" + rlx + "\nreturn { computeRelax };\n})();\nconst { computeRelax } = RX;\n"
        + "const BS = (() => {\n" + bsm + "\nreturn { estimateBasement };\n})();\nconst { estimateBasement } = BS;\n"
        + "const PM = (() => {\n" + pmt + "\nreturn { computePermits, useAreas };\n})();\nconst { computePermits } = PM;\n"
        + "const EG = (() => {\n" + egr + "\nreturn { computeEgress, checkPlan, stairBox, allocateUses, EGRESS_DEFAULT, STAIR_TYPES };\n})();\nconst { computeEgress, allocateUses } = EG;\n"
        + "const FI = (() => {\n" + fir + "\nreturn { computeFire, windowTargets, checkWindows };\n})();\nconst { computeFire, windowTargets, checkWindows } = FI;\n"
        + "const AC = (() => {\n" + acc + "\nreturn { computeAccess };\n})();\nconst { computeAccess } = AC;\n"
        + "const H = (() => {\n" + hgt + "\nreturn { buildMass, sunlightRefs, APARTMENT_USES };\n})();\nconst { buildMass } = H;\n"
        + eng
        + "\nconst UN = (() => {\n" + unt + "\nreturn { evaluateUnits, planUnits, packFloor, coreVariants, corridorWidth, unitKind, UNIT_DEFAULT, ACCESS_TYPES };\n})();\n"
        + "\nconst PL = (() => {\n" + pkl + "\nreturn { planParking, makeColumns, fitColumns, parkingTrace, frameOf, toW, rectMP, fits };\n})();\n"
        + "\nconst BL = (() => {\n" + bll + "\nreturn { planBasement, rampLength };\n})();\n"
        + "\nconst F = (() => {\n" + frm + "\nreturn { FORM_TYPES, FORM_PARAMS, template, buildForm, makeForms, openWidth, maxRect, floorSpec };\n})();\n"
        + "\nconst STU = (() => {\n" + stu + "\nreturn { studioFloors, studioCheck, studioUses, studioAlloc, toForm, blockPlate, STUDIO_SHAPES };\n})();\n"
        + "\nconst I = (() => {\n" + imp + "\nreturn { parseShp, parseDbf, readShapefile, readZip, parcelLabel, parcelInfo, matchParcel, BJD_NAMES, isRoadParcel, parseDxf, featureArea, cleanRing, detectRoads, parseCoordText };\n})();\n"
        + "const { parseLandUse } = (() => {\n" + lu + "\nreturn { parseLandUse };\n})();\n"
        + "const CO = (() => {\n" + cocr + "\nreturn { pdfImages, toGray, readRegistry };\n})();\n"
        + "const AIP = (() => {\n" + ai + "\nreturn { SCOPES, QUESTIONS, DEPTHS, buildPacket, packetKey, ASK_BUDGET, pickExcerpts };\n})();\n"
    )
    packs = [
        {"file": f, "enabled": on, "data": json.loads((RULES / f).read_text(encoding="utf-8"))}
        for f, on in PACKS
    ] + [
        {"file": "draft/" + f, "enabled": on, "data": json.loads((HERE.parent / "rulesets-draft" / f).read_text(encoding="utf-8"))}
        for f, on in DRAFTS
    ]
    site = json.loads((HERE.parent / "test-sites" / "sample-site.json").read_text(encoding="utf-8"))
    html = (HERE / "template.html").read_text(encoding="utf-8")
    html = html.replace("/*__ENGINE__*/", bundle)
    html = html.replace("/*__PACKS__*/null", json.dumps(packs, ensure_ascii=False))
    codes = json.loads((RULES.parent / "schema" / "codes.json").read_text(encoding="utf-8"))
    html = html.replace("/*__CODES__*/null", json.dumps({"zones": codes["zones"], "uses": codes["uses"]}, ensure_ascii=False))
    html = html.replace("/*__SAMPLE__*/null", json.dumps(site, ensure_ascii=False))
    # AI 검토 패킷용 근거 조문 발췌(app/excerpts.py)
    html = html.replace("/*__EXCERPTS__*/null", json.dumps(excerpts.build()[0], ensure_ascii=False))
    # 보고서 PDF(app/report.js): 가로 A4 쪽 단위
    html = html.replace("/*__REPORT__*/", (HERE / "report.js").read_text(encoding="utf-8"))
    out = HERE / "scale-review.html"
    # 판 표시: 머리글의 빌드 시각(같은 화면인지 확인용)
    import datetime
    html = html.replace("__BUILD_DATE__", datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).strftime("%Y-%m-%d %H:%M"))
    out.write_text(html, encoding="utf-8")
    print(out, f"{len(html) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
