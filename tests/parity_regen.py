# parity_expected.json을 tools/resolve.py로 다시 만든다(룰셋 버전이 바뀌었을 때). 사용: python3 -I parity_regen.py
import json, pathlib, sys
HERE = pathlib.Path(__file__).resolve().parent
P1 = HERE.parent
sys.path.insert(0, str(P1 / "tools"))
import datetime  # noqa: E402
from resolve import Resolver  # noqa: E402

exp_path = HERE / "parity_expected.json"
expected = json.loads(exp_path.read_text(encoding="utf-8"))
for sc in expected:
    packs = [json.loads((P1 / "rulesets" / f).read_text(encoding="utf-8")) for f in sc["files"]]
    r = Resolver(packs, datetime.date.fromisoformat(sc["on"]))
    sc["outputs"] = {out: [[rid, val] for rid, val, _ in items] for out, items in r.outputs(sc["ctx"]).items()}
    sc["warnings"] = r.warnings
exp_path.write_text(json.dumps(expected, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"{len(expected)}개 시나리오 갱신")
