// ---------- 보고서 PDF (가로 A4, 쪽 단위) ----------
// build.py가 template의 /*__REPORT__*/ 자리에 넣는다. EXP(라이브러리·저장·도면 그림)와 LAST·S·ALT를 그대로 쓴다.
// 쪽: 표지 → 대지 현황 → 계획 건축개요 → 층별 면적 → 대안 비교 → 첨부1 세부 법규 검토 → 첨부2 근거 법령(+조문 발췌) → 첨부3 유의사항
const REPORT = (() => {
  const PW = 1123, PH = 794; // A4 가로, 96dpi 기준 px
  const PY = 0.3025; // ㎡ → 평
  const m2 = (v, d = 2) => (v == null ? "–" : `${fmt(v, d)}㎡(${fmt(v * PY, 1)}평)`);
  const pct = (v, d = 1) => (v == null ? "–" : `${fmt(v, d)}%`);
  const useName = (u) => CODES.uses[u] || u || "";
  const CSS = `
  .rp-page{position:relative;width:${PW}px;height:${PH}px;box-sizing:border-box;padding:34px 40px 30px;background:#fff;color:#1c2321;display:flex;flex-direction:column;overflow:hidden;font:12px/1.5 var(--f-body)}
  .rp-head{display:flex;align-items:baseline;justify-content:space-between;border-bottom:2px solid #1c2321;padding-bottom:6px;margin-bottom:14px}
  .rp-head h1{font-size:19px;margin:0;font-weight:700;letter-spacing:-.01em}
  .rp-head h1 small{font-size:12px;font-weight:500;color:#1d7566;margin-right:8px}
  .rp-head span{font-size:10.5px;color:#5d6965}
  .rp-body{flex:1;min-height:0;display:flex;gap:22px}
  .rp-foot{display:flex;justify-content:space-between;font-size:9.5px;color:#8a9692;border-top:1px solid #d3dad7;padding-top:5px;margin-top:10px}
  .rp-l{flex:0 0 46%;min-width:0;display:flex;flex-direction:column;gap:10px}
  .rp-r{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px}
  .rp-fig{border:1px solid #d3dad7;border-radius:4px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#fff}
  .rp-fig img{max-width:100%;max-height:100%;object-fit:contain}
  .rp-fig img.fill{width:100%;height:100%}
  .rp-cap{font-size:10px;color:#5d6965;margin-top:-6px}
  .rp-page table{color:inherit;font-family:inherit} /* 표는 색·글꼴을 물려받지 않는 모드가 있어 직접 */
  table.rp-t{border-collapse:collapse;width:100%;font-size:11.5px}
  .rp-t td:first-child{white-space:nowrap}
  table.rp-t.tight{font-size:10px} .rp-t.tight th,.rp-t.tight td{padding:2px 5px}
  .rp-t th,.rp-t td{border-bottom:1px solid #d3dad7;padding:4px 6px;text-align:left;vertical-align:top}
  .rp-t thead th{background:#e9eeec;color:#3d4845;font-weight:600;border-bottom:1px solid #b9c3bf}
  .rp-t tbody th{width:96px;color:#3d4845;font-weight:600;background:#f6f8f7}
  .rp-t td.n,.rp-t th.n{text-align:right;font-variant-numeric:tabular-nums}
  .rp-t tr.sum td,.rp-t tr.sum th{font-weight:700;border-top:1px solid #1c2321;background:#f6f8f7}
  .rp-t .sub{color:#5d6965;font-size:10.5px}
  .rp-h3{font-size:12.5px;font-weight:700;margin:2px 0 -4px}
  .rp-notes{margin:0;padding-left:18px;font-size:11px;color:#3d4845}
  .rp-notes li{margin:2px 0}
  .rp-cols{display:grid;gap:16px}
  .rp-col{min-height:0;height:100%;overflow:hidden;display:flex;flex-direction:column;gap:10px}
  .rp-card{border:1px solid #d3dad7;border-radius:4px;padding:8px 10px;break-inside:avoid}
  .rp-card h4{margin:0 0 5px;font-size:12.5px;display:flex;justify-content:space-between;gap:8px}
  .rp-card h4 em{font-style:normal;font-size:10.5px;font-weight:600;color:#1d7566}
  .rp-card h4 em.bad{color:#c5352b} .rp-card h4 em.warn{color:#9a5f00}
  .rp-card table{border-collapse:collapse;width:100%;font-size:10.5px}
  .rp-card td{padding:2px 0;vertical-align:top;border-bottom:1px dotted #e1e6e4}
  .rp-card td.v{text-align:right;white-space:nowrap;padding-left:8px;font-weight:600}
  .rp-card .nt{color:#5d6965;font-size:9.5px}
  .rp-card .src{margin-top:4px;color:#7a8682;font-size:9px;line-height:1.35}
  .rp-pill{display:inline-block;font-size:9px;padding:0 5px;border-radius:8px;background:#e9eeec;color:#3d4845;margin-left:4px;font-weight:600}
  .rp-pill.yes{background:#e2f1ed;color:#1d7566} .rp-pill.check{background:#fbf1de;color:#9a5f00} .rp-pill.bad{background:#fbe5e2;color:#c5352b}
  .rp-law{break-inside:avoid}
  .rp-law h4{margin:0 0 3px;font-size:12px;color:#1d7566}
  .rp-law ul{margin:0;padding-left:14px;font-size:10.5px} .rp-law li{margin:1px 0}
  .rp-ex{font-size:9.5px;line-height:1.45;break-inside:avoid}
  .rp-ex b{display:block;font-size:10px;color:#1c2321;margin-bottom:1px}
  .rp-ex p{margin:0;white-space:pre-wrap;color:#3d4845}
  .rp-cover{padding:0;flex-direction:row}
  .rp-cover .band{flex:0 0 14px;background:#1d7566}
  .rp-cover .in{flex:1;padding:120px 70px 40px;display:flex;flex-direction:column}
  .rp-cover .kick{font-size:14px;color:#1d7566;font-weight:600;letter-spacing:.02em}
  .rp-cover h1{font-size:36px;margin:10px 0 6px;font-weight:700;letter-spacing:-.02em}
  .rp-cover .sub{font-size:18px;color:#3d4845}
  .rp-cover dl{margin:56px 0 0;display:grid;grid-template-columns:110px 1fr;gap:6px 14px;font-size:13px}
  .rp-cover dt{color:#5d6965} .rp-cover dd{margin:0}
  .rp-cover .bot{margin-top:auto;font-size:10.5px;color:#8a9692}
  .rp-cover .fig{flex:0 0 44%;display:flex;align-items:center;justify-content:center;padding:40px 40px 40px 0}
  .rp-cover .fig img{max-width:100%;max-height:100%;border:1px solid #d3dad7;border-radius:4px}`;

  const pill = (t, cls = "") => `<span class="rp-pill ${cls}">${esc(t)}</span>`;
  const kv = (rows) => `<table class="rp-t"><tbody>${rows.filter(Boolean).map(([k, v, sub]) => `<tr><th>${esc(k)}</th><td>${v}${sub ? `<div class="sub">${sub}</div>` : ""}</td></tr>`).join("")}</tbody></table>`;
  const grid = (head, rows, opt = {}) => `<table class="rp-t${opt.tight ? " tight" : ""}"><thead><tr>${head.map((h, i) => `<th class="${opt.num?.includes(i) ? "n" : ""}">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr class="${r.sum ? "sum" : ""}">${r.cells.map((c, i) => `<td class="${opt.num?.includes(i) ? "n" : ""}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const row = (cells, sum) => ({ cells: cells.map((c) => (typeof c === "number" ? fmt(c) : c ?? "–")), sum });

  // ---------- 보고서에 들어갈 값 모으기 ----------
  function model(ev) {
    const o = ev.out, s = o.summary, f = ev.form, u = ev.units, b = o.basement;
    const flagLabel = Object.fromEntries(FLAGS.map(([k, t]) => [k, t]));
    const flags = Object.entries(S.flags || {}).filter(([, v]) => v).map(([k]) => flagLabel[k] || k);
    const roads = S.edges.map((e, i) => (e.type === "road" ? `변 ${i + 1}–${(i + 1) % S.edges.length + 1} 도로 ${e.width === "" ? "?" : fmt(Number(e.width), 1)}m` : null)).filter(Boolean);
    const L = S.landuse || null;
    const zone = CODES.zones[S.zone] || S.zone;
    const plan = f
      ? { label: f.label + (S.form?.edited ? " (직접 조절)" : ""), floors: f.floors_n, height: f.height, ba: f.building_area, bcr: f.bcr_used, far_area: f.gfa, total: f.total_area ?? f.gfa, far: f.far_used, ok: f.ok, violations: f.violations, notes: f.notes || [] }
      : { label: "최대 매스(형태 안 고름)", floors: s.mass_floors, height: s.mass_height, ba: s.max_footprint, bcr: s.site_area ? s.max_footprint / s.site_area * 100 : null, far_area: s.mass_gfa, total: s.mass_gfa, far: s.site_area ? s.mass_gfa / s.site_area * 100 : null, ok: true, violations: [], notes: [] };
    plan.under = b?.area || 0;
    plan.under_floors = b?.floors || 0;
    const farCap = s.far_relaxed ?? s.far;
    const floorsCap = o.mass.floors_cap?.value ?? null;
    const uses = ev.uses.map((x) => ({ label: useName(x.use), area: x.area, auto: x.auto, units: (x.units || []).map((y) => `전용 ${fmt(y.excl, 1)}㎡×${y.n}`).join(", ") }));
    const manual = o.manual.filter((m) => !S.overrides?.[m.rule]);
    return { ev, o, s, f, u, b, flags, roads, L, zone, plan, farCap, floorsCap, uses, manual,
      project: (S.project || "").trim() || "규모검토", alt: (S.altName || "").trim(), on: S.on, date: new Date().toISOString().slice(0, 10) };
  }

  // 근거·항목 분류(첨부1 카드, 첨부2 목록 공통)
  const CATS = [
    ["site", "대지 · 도로 · 건축선"], ["open", "대지안의 공지"], ["area", "건폐율 · 용적률"], ["height", "높이 · 층수 · 일조"],
    ["landscape", "조경"], ["parking", "주차"], ["egress", "피난 · 계단 · 승강기"], ["fire", "소방시설 · 방화"], ["access", "장애인 편의시설"], ["permit", "인허가 · 심의 · 평가"],
  ];
  function catOf(t) {
    const l = t.label || "", k = t.key || "";
    if (/^피난:/.test(l) || /^egress_/.test(k)) return "egress";
    if (/^소방:|방화유리/.test(l) || /^fire_/.test(k)) return "fire";
    if (/^편의:/.test(l) || /^access_/.test(k)) return "access";
    if (/인허가|심의|평가|^지하|굴착/.test(l) || /^(permit|basement_)/.test(k)) return "permit";
    if (/주차/.test(l)) return "parking";
    if (/조경/.test(l)) return "landscape";
    if (/일조|높이|층수|층고|매스|사선|채광/.test(l)) return "height";
    if (/공지/.test(l)) return "open";
    if (/도로|건축선|가각|수평투영|대지면적/.test(l)) return "site";
    return "area";
  }
  const UNIT = { egress_direct: "개소", egress_count: "개소", egress_walk: "m", egress_width: "m", egress_passenger: "대", egress_emergency: "대", egress_core: "㎡/층" };
  const val = (t) => { const u = t.unit || UNIT[t.key] || ""; return t.value == null || t.value === "" ? "" : `${typeof t.value === "number" ? fmt(t.value) : esc(t.value)}${u ? " " + esc(u) : ""}`; };
  const clip = (t, n) => { t = String(t || ""); return t.length > n ? t.slice(0, n).trimEnd() + "…" : t; };
  // 엔진 메모 속 코드(neighborhood_1, res_gen_2 …)를 이름으로
  const names = (t) => String(t ?? "").replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b|\b[a-z]+\b/g, (w) => CODES.uses[w] || CODES.zones[w] || w);

  // 분야별 근거 모으기: trace + 주차 행 + 인허가 + 완화
  function sourcesByCat(m) {
    const by = Object.fromEntries(CATS.map(([k]) => [k, new Set()]));
    const add = (c, list) => { for (const x of list || []) if (x) by[c].add(String(x).trim()); };
    for (const t of m.o.trace) add(catOf(t), t.sources);
    for (const r of m.o.extras?.parking?.rows || []) add("parking", r.sources);
    for (const r of m.o.permits?.rows || []) add("permit", r.sources);
    for (const i of m.o.relax?.items || []) add("area", i.sources);
    if (m.o.fire?.window?.sources) add("fire", m.o.fire.window.sources);
    return by;
  }

  // ---------- 첨부1 카드 ----------
  function cards(m) {
    const { o, s, plan } = m;
    const by = Object.fromEntries(CATS.map(([k]) => [k, []]));
    for (const t of o.trace) by[catOf(t)].push(t);
    const src = sourcesByCat(m);
    const srcLine = (c) => { const a = [...src[c]]; return a.length ? `<div class="src">근거: ${a.slice(0, 4).map(esc).join(" · ")}${a.length > 4 ? ` 외 ${a.length - 4}건 (첨부2)` : ""}</div>` : ""; };
    const tr = (l, v, note) => `<tr><td>${esc(names(l))}${note ? `<div class="nt">${esc(clip(names(note), 110))}</div>` : ""}</td><td class="v">${v || ""}</td></tr>`;
    const card = (c, title, badge, rows, extra = "") => `<div class="rp-card"><h4><span>${esc(title)}</span>${badge || ""}</h4><table>${rows.join("")}</table>${extra}${srcLine(c)}</div>`;
    const traceRows = (list) => list.filter((t) => t.key !== "site_area" || true).map((t) => tr(t.label.replace(/^(피난|소방|편의):\s*/, ""), val(t), t.note));
    const out = [];
    const okBadge = (ok, okTxt = "적합", badTxt = "초과") => `<em class="${ok ? "" : "bad"}">${ok ? okTxt : badTxt}</em>`;

    out.push(card("site", "대지 · 도로 · 건축선", "", traceRows(by.site)));
    out.push(card("open", "대지안의 공지", "", traceRows(by.open)));
    const bcrOk = plan.bcr == null || plan.bcr <= s.bcr + 1e-6, farOk = plan.far == null || plan.far <= m.farCap + 1e-6;
    out.push(card("area", "건폐율 · 용적률", okBadge(bcrOk && farOk), [
      tr("계획 건폐율 (법정 한도)", `${pct(plan.bcr)} / ${pct(s.bcr)}`),
      tr("계획 용적률 (법정 한도)", `${pct(plan.far)} / ${pct(m.farCap)}`, s.far_relaxed != null ? `기준 용적률 ${fmt(s.far, 1)}%에 완화 반영` : ""),
      ...traceRows(by.area),
      ...(o.relax?.items || []).map((i) => tr("완화: " + i.label, `+${fmt(i.far_delta, 1)}%p`, i.note)),
    ]));
    const hOk = m.floorsCap == null || plan.floors <= m.floorsCap;
    out.push(card("height", "높이 · 층수 · 일조", okBadge(hOk && plan.ok, "한도 안", "확인"), [
      tr("계획 층수 · 높이", `${fmt(plan.floors, 0)}층 · ${fmt(plan.height, 1)}m`, plan.label),
      ...traceRows(by.height.filter((t) => !/^(mass_floors|mass_height|mass_gfa)$/.test(t.key || ""))),
    ]));
    const ls = o.extras?.landscape;
    out.push(card("landscape", "조경", ls?.manual ? `<em class="warn">확인</em>` : "", [...traceRows(by.landscape), tr("계획 조경면적", "설계 시 반영", "이 보고서는 필요 면적만 계산합니다")]));
    const pk = o.extras?.parking;
    out.push(card("parking", "주차", pk?.total != null ? `<em>법정 ${pk.total}대 이상</em>` : "",
      (pk?.rows || []).map((r) => tr(`${useName(r.use)}${r.area != null ? ` (${fmt(r.area)}㎡)` : ""}`, r.value != null ? `${fmt(r.value, 1)}대` : "–", r.note))
        .concat(by.parking.filter((t) => t.key === "parking_total").map((t) => tr("법정 부설주차대수", val(t), t.note)))));
    if (by.egress.length) out.push(card("egress", "피난 · 계단 · 승강기", o.egress?.ok === false ? `<em class="bad">확인</em>` : "", traceRows(by.egress)));
    if (o.fire?.rows?.length) {
      const yes = o.fire.rows.filter((r) => r.status !== "no"), no = o.fire.rows.filter((r) => r.status === "no");
      out.push(card("fire", "소방시설 · 방화", `<em>설치 ${yes.filter((r) => r.status === "yes").length}종</em>`, [
        ...yes.map((r) => tr(r.title, FIRE_TXT[r.status][0], [r.scope, r.why].filter(Boolean).join(" · "))),
        ...by.fire.filter((t) => !/^fire_/.test(t.key || "") || t.key === "fire_window").map((t) => tr(t.label, val(t), t.note)),
        no.length ? tr("해당 없음", "", no.map((r) => r.title).join(", ")) : "",
      ]));
    }
    if (by.access.length) out.push(card("access", "장애인 편의시설", `<em class="${o.access?.target === "yes" ? "" : "warn"}">${esc(ACC_TXT[o.access?.target] || "")}</em>`, traceRows(by.access)));
    const pr = o.permits?.rows || [];
    if (pr.length) {
      const hit = pr.filter((r) => r.status !== "no"), no = pr.filter((r) => r.status === "no");
      out.push(card("permit", "인허가 · 심의 · 평가", `<em class="${hit.some((r) => r.status === "check") ? "warn" : ""}">해당 ${hit.filter((r) => r.status === "yes").length} · 확인 ${hit.filter((r) => r.status === "check").length}</em>`, [
        ...hit.map((r) => tr(r.title, PERMIT_TXT[r.status][0], r.detail)),
        no.length ? tr(`비해당 ${no.length}건`, "", no.map((r) => r.title.replace(/\s*\(.*\)$/, "")).join(", ")) : "",
      ]));
    }
    return out;
  }

  // ---------- 쪽 만들기 ----------
  let host, pages;
  const frag = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstElementChild; };
  function page(title, kick, body, cls = "") {
    const el = frag(`<section class="rp-page ${cls}">${title ? `<div class="rp-head"><h1>${kick ? `<small>${esc(kick)}</small>` : ""}${esc(title)}</h1><span>${esc(CUR.project)}${CUR.alt ? " · " + esc(CUR.alt) : ""} · 검토 기준일 ${esc(CUR.on)}</span></div>` : ""}<div class="rp-body">${body}</div>${title ? `<div class="rp-foot"><span>초기 규모검토용 자료입니다. 최종 판단은 실무 검토로 확인하세요.</span><span class="pg"></span></div>` : ""}</section>`);
    host.appendChild(el); pages.push(el); return el;
  }
  // 항목을 n단으로 흘려 넣고, 넘치면 다음 쪽으로
  function flow(title, kick, items, n) {
    let cols = [], ci = 0;
    const start = () => {
      const pg = page(title, kick, `<div class="rp-cols" style="grid-template-columns:repeat(${n},1fr);flex:1;min-height:0">${"<div class=\"rp-col\"></div>".repeat(n)}</div>`);
      cols = [...pg.querySelectorAll(".rp-col")]; ci = 0;
    };
    start();
    for (const h of items) {
      const node = frag(h);
      cols[ci].appendChild(node);
      while (cols[ci].scrollHeight > cols[ci].clientHeight + 1 && cols[ci].children.length > 1) {
        node.remove(); ci++;
        if (ci >= n) start();
        cols[ci].appendChild(node);
      }
    }
  }
  // 표를 쪽 높이에 맞춰 나눈다(머리줄 반복)
  function tablePages(title, head, rows, opt) {
    let tb, box;
    const start = () => { const pg = page(title, "", `<div class="rp-box" style="flex:1;min-height:0;overflow:hidden">${grid(head, [], opt)}</div>`); box = pg.querySelector(".rp-box"); tb = box.querySelector("tbody"); };
    start();
    for (const r of rows) {
      const tr = frag(`<table><tbody>${grid(head, [r], opt).replace(/^.*<tbody>|<\/tbody>.*$/gs, "")}</tbody></table>`).querySelector("tr");
      tb.appendChild(tr);
      if (box.scrollHeight > box.clientHeight + 1 && tb.children.length > 1) { tr.remove(); start(); tb.appendChild(tr); }
    }
  }
  let CUR = null;
  const fitImg = (html, maxW, maxH) => html.replace(/style="width:(\d+)px;height:(\d+)px;display:block"/, (s, w, h) => { const k = Math.min(maxW / w, maxH / h, 1.6); return `style="width:${Math.round(w * k)}px;height:${Math.round(h * k)}px;display:block"`; });
  // 3D 캡처(투명 배경)를 내용만 남기고 잘라 흰 바탕에
  async function trimShot(url) {
    if (!url) return null;
    const im = new Image();
    await new Promise((ok) => { im.onload = im.onerror = ok; im.src = url; });
    if (!im.width) return url;
    const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
    const g = c.getContext("2d"); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return url;
    const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
    const o = document.createElement("canvas"); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
    const h = o.getContext("2d"); h.fillStyle = "#fff"; h.fillRect(0, 0, o.width, o.height); h.drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
    return o.toDataURL("image/png");
  }
  async function svgFit(el, maxW, maxH) { if (!el || !el.innerHTML) return ""; return fitImg(await EXP.svgImg(el, 600), maxW, maxH); }

  async function build(m, opt) {
    const { o, s, plan, f, u, b } = m;
    const shot = await trimShot(V3.snapshot());
    // 표지
    page("", "", `<div class="band"></div><div class="in"><div class="kick">기획설계 규모검토 리포트</div><h1>${esc(m.project)}</h1><div class="sub">${esc(m.zone)} · 대지 ${m2(s.site_area, 1)}</div>
      <dl><dt>대지위치</dt><dd>${esc(m.L?.address || "입력 없음")}</dd><dt>검토 대안</dt><dd>${esc(m.alt || "현재 화면")} · ${esc(plan.label)}</dd><dt>검토 기준일</dt><dd>${esc(m.on)}</dd><dt>작성일</dt><dd>${esc(m.date)}</dd></dl>
      <div class="bot">초기 규모검토용 자료입니다. 법규 해석과 최종 판단은 실무 검토로 확인하세요.</div></div>
      ${shot ? `<div class="fig"><img src="${shot}"></div>` : ""}`, "rp-cover");

    // 대지 현황
    const zoneTxt = [S.urban ? "도시지역" : "", m.zone].filter(Boolean).join(", ");
    const districts = [...m.flags, ...((m.L?.zones || []).filter((z) => !String(z).includes(m.zone)))];
    const sitePlan = await svgFit($("plan"), 560, 640);
    page("대지 현황", "", `<div class="rp-l">${kv([
      ["위치", esc(m.L?.address || "입력 없음"), m.L ? `토지이용계획 ${esc(m.L.source || "")} 기준` : ""],
      ["용도지역", esc(zoneTxt)],
      ["지역·지구·구역", esc(districts.join(", ") || "표시 없음"), m.L?.notes?.length ? esc(clip(m.L.notes.join(" · "), 160)) : ""],
      ["대지면적", m2(s.site_area), s.raw_area !== s.site_area ? `경계점 기준 ${fmt(s.raw_area)}㎡에서 건축선 후퇴·가각전제 제외` : "경계점 좌표 기준 수평투영면적"],
      ["건폐율 한도", pct(s.bcr)],
      ["용적률 한도", pct(s.far), s.far_relaxed != null ? `완화 적용 ${fmt(s.far_relaxed, 1)}%` : ""],
      ["층수 한도", m.floorsCap != null ? `${m.floorsCap}층` : "룰셋 한도 없음"],
      ["주용도", esc(m.uses.map((x) => x.label).join(", ")), m.uses.filter((x) => x.units).map((x) => `${esc(x.label)}: ${esc(x.units)}`).join(" · ")],
      ["접도", esc(m.roads.join(", ") || "도로 입력 없음")],
      ["정북 인접", esc(CODES.zones[S.nzone] || S.nzone || "–")],
      ["건축 가능 영역", m2(s.buildable_area), "대지안의 공지·건축선 반영"],
    ])}</div><div class="rp-r"><div class="rp-fig" style="flex:1">${sitePlan || "<span>평면 없음</span>"}</div><div class="rp-cap">대지 평면: 대지경계선·건축선·대지안의 공지·건축 가능 영역. 지적도 좌표 기준이며 실제 측량값과 차이가 있을 수 있습니다.</div></div>`);

    // 계획 건축개요
    const pk = o.extras?.parking, ls = o.extras?.landscape;
    const crit = [
      "본 계획에 적용한 세부 법규는 [첨부1]에, 근거 법령은 [첨부2]에 있습니다. 값은 룰셋과 사용자 입력으로 계산했습니다.",
      m.flags.some((x) => /지구단위|가로|높이/.test(x)) || m.manual.some((x) => /height/.test(x.rule)) ? "지구단위계획·가로구역별 최고높이·다른 법령 높이 제한은 고시·협의 문서로 확인이 필요합니다." : "",
      m.manual.length ? `수동 입력이 필요한 항목 ${m.manual.length}건이 남아 있습니다: ${m.manual.map((x) => x.step).join(", ")}` : "",
      ...plan.notes.map((x) => "형태: " + x),
      plan.violations.length ? "형태 위반: " + plan.violations.join(" / ") : "",
      "대지 경계는 입력한 지적 좌표 기준이며 실제 측량값과 차이가 있을 수 있습니다.",
    ].filter(Boolean);
    page("계획 건축개요", "", `<div class="rp-l">${kv([
      ["프로젝트명", esc(m.project)],
      ["대지위치", esc(m.L?.address || "입력 없음")],
      ["지역지구", esc([zoneTxt, ...districts].join(", "))],
      ["대지면적", m2(s.site_area)],
      ["용도", esc(m.uses.map((x) => x.label).join(", "))],
      ["규모", `${plan.under_floors ? `지하 ${plan.under_floors}층, ` : ""}지상 ${fmt(plan.floors, 0)}층${m.floorsCap != null ? ` (법정 ${m.floorsCap}층 이하)` : ""} · 높이 ${fmt(plan.height, 1)}m`, esc(plan.label)],
      ["건축면적", m2(plan.ba)],
      ["연면적", `지상 ${m2(plan.total)}${plan.under ? ` · 지하 ${m2(plan.under)}` : ""}<br><b>합계 ${m2(plan.total + plan.under)}</b>`, `용적률 산정용 ${m2(plan.far_area)}`],
      ["건폐율", `${pct(plan.bcr)} (${pct(s.bcr)} 이하)`],
      ["용적률", `${pct(plan.far)} (${pct(m.farCap)} 이하)`],
      ["조경면적", ls?.applies === false ? "해당 없음" : `${fmt(ls?.required)}㎡ 이상 (대지면적의 ${fmt(ls?.ratio, 1)}%)`, "법정 필요 면적"],
      ["주차계획", `${(pk?.rows || []).map((r) => `${esc(useName(r.use))} ${fmt(r.value, 1)}대`).join(" · ")}<br><b>법정 ${pk?.total ?? "?"}대 이상</b>${b ? ` (지하 ${b.spaces_under}대)` : ""}`],
      u ? ["세대 · 실", `${u.has_housing ? `세대 ${u.units}` : ""}${u.has_housing && u.has_room ? " · " : ""}${u.has_room ? `실 ${u.rooms}` : ""} · 전용률 ${pct(u.excl_ratio)}`] : null,
    ])}</div><div class="rp-r"><div class="rp-fig" style="flex:1">${shot ? `<img class="fill" src="${shot}">` : "<span>3D 없음</span>"}</div>
      <div class="rp-h3">계획기준</div><ol class="rp-notes">${crit.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div>`);

    // 층별 면적표
    const uk = Object.fromEntries((u?.rows || []).map((r) => [r.k, r]));
    const pg = Object.fromEntries((ev().program?.rows || []).map((r) => [r.k, r]));
    const fl = f ? f.floors.map((x) => ({ k: x.k, h: x.top - x.bottom, area: x.floor_area ?? x.area, far: x.far_area ?? x.area }))
      : o.mass.floors.filter((x) => x.k <= o.mass.floors_used).map((x, i, a) => ({ k: x.k, h: x.top - x.bottom, area: x.used_area, far: Math.max(0, x.cum_far - (a[i - 1]?.cum_far || 0)) }));
    const useOf = (k) => { const p = pg[k], r = uk[k]; if (p?.parts?.length) return p.parts.map((q) => useName(q.use)).join(", "); if (r?.use) return useName(r.use); return m.uses.map((x) => x.label).join(", "); };
    const rows = [];
    if (b?.floors) for (let i = b.floors; i >= 1; i--) rows.push(row([`B${i}`, "", fmt(b.plate_area), fmt(b.plate_area * PY, 1), "0", "주차장", "", ""]));
    for (const x of [...fl].reverse()) { const r = uk[x.k]; rows.push(row([`${x.k}F`, fmt(x.h, 2), fmt(x.area), fmt(x.area * PY, 1), fmt(x.far), esc(useOf(x.k)), r?.kind ? `${r.n}${r.kind === "housing" ? "세대" : "실"}` : r?.skip ? esc(r.skip) : "–", r?.excl_area != null ? fmt(r.excl_area) : "–"])); }
    const sumA = fl.reduce((t, x) => t + x.area, 0) + (b?.area || 0), sumF = fl.reduce((t, x) => t + x.far, 0);
    rows.push(row(["합계", "", fmt(sumA), fmt(sumA * PY, 1), fmt(sumF), "", u ? `${u.units ? u.units + "세대" : ""}${u.units && u.rooms ? " · " : ""}${u.rooms ? u.rooms + "실" : ""}` : "", u ? fmt((u.housing_excl || 0) + (u.room_excl || 0)) : ""], true));
    const mix = u?.mix?.length ? grid(["용도", "구분", "평균 전용 ㎡", "개수"], u.mix.map((x) => row([esc(useName(x.use)), x.kind === "housing" ? "세대" : "실", fmt(x.excl, 1), String(x.n)])), { num: [2, 3] }) : "";
    const sec = await svgFit($("section"), 560, mix ? 330 : 520);
    page("층별 면적표", "", `<div class="rp-l" style="flex-basis:54%">${grid(["층", "층고 m", "바닥면적 ㎡", "평", "용적률 산입 ㎡", "용도", "세대·실", "전용 ㎡"], rows, { num: [1, 2, 3, 4, 7], tight: rows.length > 16 })}
      <ol class="rp-notes"><li>${f ? `매스 형태 "${esc(plan.label)}" 기준입니다.` : "형태를 고르지 않아 최대 매스(사선·한도 외피) 기준입니다. 형태를 고르면 실제 층 면적으로 바뀝니다."}</li>
      ${u ? `<li>세대·실은 최소 크기(세대 ${fmt(u.opts.housing.min_area)}㎡ · 실 ${fmt(u.opts.room.min_area)}㎡)와 복도·코어를 빼고 채운 추정 개수입니다.</li>` : ""}
      ${b ? `<li>지하는 주차 추정(손실계수·층고 가정)으로, 용적률에 넣지 않습니다.</li>` : ""}</ol></div>
      <div class="rp-r"><div class="rp-fig" style="flex:1">${sec || "<span>단면 없음</span>"}</div><div class="rp-cap">남북 단면: 정북일조 사선과 층 구성</div>${mix ? `<div class="rp-h3">세대·실 구성</div>${mix}` : ""}</div>`);

    // 대안 비교 (2개 이상일 때)
    const cols = ALT.columns();
    if (cols.length >= 2) {
      const aoa = EXP.compareAoa(cols);
      const per = 5;
      for (let c0 = 0; c0 < cols.length; c0 += per) {
        const head = ["항목", ...aoa[0].slice(1 + c0, 1 + c0 + per)];
        const rs = aoa.slice(1).map((r) => row([String(r[0]).startsWith("[") ? `<b>${esc(String(r[0]).slice(1, -1))}</b>` : esc(r[0]), ...r.slice(1 + c0, 1 + c0 + per).map((v) => esc(String(v ?? "")).replace(/\n/g, "<br>"))]));
        tablePages("대안 비교", head, rs, { tight: true });
      }
    }

    // 첨부1
    flow("세부 법규 검토", "[첨부1]", cards(m), 3);

    // 첨부2
    const src = sourcesByCat(m);
    flow("건축법규 검토 근거자료", "[첨부2]", CATS.filter(([k]) => src[k].size).map(([k, t]) => `<div class="rp-law"><h4>${esc(t)}</h4><ul>${[...src[k]].map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`), 3);
    if (opt.excerpts && typeof AI_EXCERPTS !== "undefined" && AI_EXCERPTS && AIP.pickExcerpts) {
      const items = [];
      for (const [k, t] of CATS) {
        if (!src[k].size) continue;
        const { got } = AIP.pickExcerpts([...src[k]], AI_EXCERPTS, S.on, Infinity, { cap: 900, annex: false });
        if (!got.length) continue;
        got.forEach((g, i) => items.push(`<div class="rp-ex">${i ? "" : `<div class="rp-law"><h4>${esc(t)}</h4></div>`}<b>${esc(g.head)}</b><p>${esc(g.text.replace(/…\(생략, 검증 버전에서 전체\)$/, "…(이하 생략)"))}</p></div>`));
      }
      if (items.length) flow("근거 조문 발췌", "[첨부2]", items, 3);
    }

    // 첨부3
    const packs = S.packs.filter((p) => p.enabled).map((p) => `${p.data.pack.name || p.data.pack.id} ${p.data.pack.version}`);
    page("규모검토 리포트 유의사항", "[첨부3]", `<div class="rp-l" style="flex-basis:52%"><ul class="rp-notes" style="font-size:12px">
      <li>이 보고서는 입력한 대지 좌표·용도·조건과 룰셋(법령·조례 수치)으로 계산한 초기 규모검토 결과입니다. 입력값이나 룰셋이 틀리면 결과도 달라집니다.</li>
      <li>법규 해석, 인허가권자 판단, 심의 결과에 따라 실제 건축 가능 규모는 달라질 수 있습니다. 최종 판단은 실무 검토와 관계 기관 협의로 확인하세요.</li>
      <li>지구단위계획·가로구역별 최고높이·다른 법령 높이 제한 등 고시·협의 사항은 따로 확인해야 하며, 수동 입력 항목은 입력값을 그대로 썼습니다.</li>
      <li>대지 경계는 지적 좌표 기준이며 실제 측량값과 차이가 있을 수 있습니다.</li>
      <li>세대·실 개수, 코어, 지하주차는 최소 크기와 가정값으로 채운 추정입니다.</li>
      <li>보고서는 작성 시점(${esc(m.date)})의 결과이며, 룰셋 갱신 후에는 값이 바뀔 수 있습니다.</li></ul></div>
      <div class="rp-r">${m.manual.length ? `<div class="rp-h3">수동 입력이 필요한 항목</div><ul class="rp-notes">${m.manual.map((x) => `<li>${esc(x.step)}: ${esc(x.prompt)}</li>`).join("")}</ul>` : ""}
      ${o.warnings.length ? `<div class="rp-h3">계산 경고</div><ul class="rp-notes">${o.warnings.map((w) => `<li>${esc(clip(w, 220))}</li>`).join("")}</ul>` : ""}
      <div class="rp-h3">적용 룰셋</div><ul class="rp-notes">${packs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`);
  }
  const ev = () => LAST;

  async function make() {
    const opt = { excerpts: $("rpEx")?.checked };
    EXP.msg("보고서 PDF 만드는 중… (쪽마다 그림으로 바꿔 몇 초 걸립니다)");
    try {
      const [{ jsPDF }, h2c] = await Promise.all([EXP.lib("jspdf"), EXP.lib("h2c")]);
      if (!LAST) throw new Error("현재 화면 계산 결과가 없습니다");
      CUR = model(LAST);
      host = document.createElement("div"); pages = [];
      host.style.cssText = `position:fixed;left:-20000px;top:0;width:${PW}px;` + Object.entries(EXP.LIGHT).map(([k, v]) => `${k}:${v}`).join(";");
      host.innerHTML = `<style>${CSS}</style>`;
      document.body.appendChild(host);
      await build(CUR, opt);
      await Promise.all([...host.querySelectorAll("img")].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }))));
      const n = pages.length;
      pages.forEach((p, i) => { const e = p.querySelector(".pg"); if (e) e.textContent = `${i + 1} / ${n}`; });
      const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
      for (let i = 0; i < n; i++) {
        EXP.msg(`보고서 PDF 만드는 중… ${i + 1}/${n}쪽`);
        const cv = await h2c(pages[i], { scale: 1.8, width: PW, height: PH, backgroundColor: "#ffffff", logging: false });
        if (i) doc.addPage("a4", "landscape");
        doc.addImage(cv.toDataURL("image/jpeg", 0.86), "JPEG", 0, 0, 297, 210, undefined, "FAST");
      }
      await EXP.saveFile(EXP.fname("pdf").replace(/^규모검토_/, "규모검토보고서_"), doc.output("blob"));
    } catch (e) { console.error(e); EXP.msg("보고서 PDF를 만들지 못했습니다: " + e.message, true); }
    finally { host?.remove(); host = null; }
  }
  function init() {
    const old = $("pdfBtn"); if (!old) return;
    old.textContent = "간단 PDF";
    old.title = "세로 A4로 표·도면·근거를 이어 붙인 PDF";
    old.insertAdjacentHTML("beforebegin", `<button type="button" id="rpBtn" title="가로 A4 쪽 단위 보고서: 대지 현황·건축개요·층별 면적·세부 법규·근거 법령·유의사항">보고서 PDF</button> <label class="hint" style="font-size:12px;font-weight:400"><input type="checkbox" id="rpEx"> 조문 발췌 포함</label> `);
    $("rpBtn").addEventListener("click", make);
  }
  init();
  return { make, model };
})();
