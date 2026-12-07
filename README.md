# kr-zoning-review

**Building-envelope and zoning capacity checker for Korean building codes.**

Enter a site boundary (cadastral boundary coordinates, DXF, or SHP) and the tool applies Korean building and planning law — the Building Act, the National Land Planning Act, the Parking Act, and Seoul ordinances — to estimate the maximum buildable volume: building coverage, floor area ratio, height limits, due-north sunlight setbacks, road-related setbacks, parking, landscaping, egress and fire requirements. It then lets you edit the massing and compare design alternatives.

Small architecture offices in Korea usually do this early feasibility check by hand, cross-referencing several laws and local ordinances for every site. There is no open tool that encodes Korean regulations as data. This project tries to fill that gap.

> 대지 형상(경계점좌표·DXF·SHP)을 넣으면 건축법·국토계획법·주차장법·서울시 조례를 적용해 건축 가능 규모(건폐율·용적률·높이·정북일조·사선·주차·조경·피난·소방)를 산정하고 대안을 비교하는 초기 규모검토 도구입니다.

**Status:** early stage, actively developed. Seoul is covered first; other regions are added as ordinance rulesets.

## How it works

- **Rulesets as data** (`rulesets/`): every rule is JSON with its legal basis (article) and effective date. Packs override in order: national law → local ordinance → district plan / public notice → building use → alternative → manual input. Ordinances only fill the slots that the national law delegates to them.
- **Engine** (`engine/`, ES modules): ruleset resolver, polygon geometry and setbacks, height / sunlight envelope, seven massing forms, parking and basement layout, egress, fire, accessibility, unit modules, and importers for SHP, DXF and land-use plan text.
- **App** (`app/`): the engine, rulesets and law excerpts are bundled into a single self-contained HTML file (`app/scale-review.html`) that runs in the browser with no server.
- **Cross-check** (`tools/resolve.py`): an independent Python implementation of the resolver. `parity_test` checks that the JS and Python resolvers agree on 31 scenarios.
- **Sources** (`sources/`): statute and ordinance texts used to write and verify the rules (public legal texts from the Korean Ministry of Government Legislation).

```
engine/        engine (engine.js is the entry point; vendor/ has polygon-clipping)
app/           template.html, report.js (PDF report), excerpts.py, build.py
rulesets/      law-common · ordinance-seoul · use-apartment · plan/ (templates)
rulesets-draft/ draft packs and generators, merged after checking against source texts
schema/        ruleset.schema.json, codes.json (zoning and use codes)
tools/         resolve.py (reference resolver), fetch_law.py / law_diff.py (law API fetch and diff)
sources/       law and ordinance source texts
test-sites/    example site (fictional coordinates) and hand calculations
tests/         test scripts and fixtures
```

## Requirements

- Node.js 20+
- Python 3.10+ (standard library only)
- `npm install` (jszip, used by tests)

## Build

```bash
python3 app/build.py   # or: npm run build
```

Rebuilds `app/scale-review.html`. Open it in a browser.

## Test

```bash
npm test                  # runs tests/*_test.mjs
python3 tools/resolve.py  # validate and resolve rulesets
python3 -I tests/parity_regen.py  # regenerate parity_expected.json after ruleset changes
```

The example site in `test-sites/sample-site.json` uses fictional coordinates and is not a real parcel.

## Fetching law texts

`tools/fetch_law.py` downloads current statute texts through the Korean law Open API (law.go.kr). You need your own API key (OC):

```bash
python3 tools/fetch_law.py --oc YOUR_OC   # or set LAW_OC
```

## Roadmap

- Ordinance rulesets for regions outside Seoul
- More building uses (offices, neighborhood facilities, mixed use)
- Better DXF / SHP import and SketchUp export
- English documentation of the ruleset schema

## Disclaimer

This is a feasibility aid for early design review, not a substitute for a licensed architect's code review or a permit authority's decision. Always verify results against the current law.

## License

MIT
