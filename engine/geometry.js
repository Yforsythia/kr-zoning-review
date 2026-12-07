// 2D 기하: 대지 폴리곤, 건축선(후퇴·가각전제), 대지안의 공지 오프셋(P2), 정북일조·채광 금지 영역(P3).
// 좌표는 지역 좌표(m), x=동(E) y=북(N), 반시계(CCW) 방향. 지적 좌표(X=북, Y=동)는 fromSurvey로 바꾼다.
// 폴리곤 차집합에는 polygon-clipping(MIT)을 쓴다. setClipper로 넣어 준다.

let pc0 = null, pc = null;
// polygon-clipping은 거의 겹치거나 거의 일직선인 변에서 "Unable to complete output ring"으로 가끔 실패한다(라이브러리 알려진 문제).
// 실패하면 입력 좌표를 점점 굵은 격자(1µm → 1mm)에 맞추고 찌그러진 고리를 뺀 뒤 다시 하고, 그래도 안 되면 빼기를 하나씩 나눠 한다.
const snapMP = (g, q) => {
  const one = (rg) => { const out = []; for (const [x, y] of rg) { const p = [Math.round(x / q) * q, Math.round(y / q) * q]; const l = out[out.length - 1]; if (!l || l[0] !== p[0] || l[1] !== p[1]) out.push(p); }
    if (out.length && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) out.push(out[0]); return out; };
  const fix = (poly) => poly.map(one).filter((rg) => rg.length >= 4 && area(rg.slice(0, -1)) > q * q);
  const isPoly = typeof g[0]?.[0]?.[0] === "number"; // Polygon(고리 목록)인지 MultiPolygon인지
  return isPoly ? fix(g) : g.map(fix).filter((p) => p.length);
};
// 처음부터 1nm 격자로 맞춰 넣는다: 부동소수 찌꺼기가 있는 좌표에서 polygon-clipping 0.15.7이 끝나지 않고 도는 경우가 있다
// (두 필지 대장 면적·용도지역 나눔 사례, 2026-11-13 재현: 그대로는 10초 넘게 멈춤, 1nm 격자로는 10ms).
function robust(name, args) {
  try { return pc0[name](...args.map((g) => snapMP(g, 1e-9))); } catch (e0) {
    for (const q of [1e-6, 1e-5, 1e-4, 1e-3]) {
      try { return pc0[name](...args.map((g) => snapMP(g, q))); } catch {}
    }
    if (name === "difference" && args.length > 2) {
      try { let acc = args[0]; for (const c of args.slice(1)) { if (!acc.length) break; acc = robust("difference", [acc, c]); } return acc; } catch {}
    }
    if (name === "union" && args.length > 2) {
      try { return args.slice(1).reduce((acc, c) => robust("union", [acc, c]), args[0]); } catch {}
    }
    throw new Error(`도형 계산(${name}) 실패: 좌표를 1mm 격자로 맞춰도 계산되지 않았습니다. 거의 겹치거나 아주 짧은 변이 있는지 경계점을 확인하세요. (${e0.message})`);
  }
}
export const setClipper = (lib) => {
  pc0 = lib;
  pc = lib ? { intersection: (...a) => robust("intersection", a), union: (...a) => robust("union", a), difference: (...a) => robust("difference", a) } : null;
};

export function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}
export const area = (pts) => Math.abs(signedArea(pts));

// 지적 좌표 → 지역 좌표. 원점은 첫 점. 시계 방향이면 뒤집고, 변 속성 순서도 함께 맞춘다.
// edges[i]는 점 i → i+1 변.
export function fromSurvey(points, edges) {
  const X0 = points[0].X, Y0 = points[0].Y;
  let pts = points.map((p) => [p.Y - Y0, p.X - X0]);
  let eds = edges.slice();
  let labels = points.map((p) => p.no ?? null);
  if (signedArea(pts) < 0) {
    pts = pts.slice().reverse();
    labels = labels.slice().reverse();
    // 뒤집은 뒤 변 j는 (n-1-j) → (n-2-j) 순서의 원래 변을 가리킨다.
    const n = pts.length;
    eds = pts.map((_, j) => edges[(2 * n - 2 - j) % n]);
  }
  return { origin: { X: X0, Y: Y0 }, pts, edges: eds, labels };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const addv = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mulv = (a, k) => [a[0] * k, a[1] * k];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => mulv(a, 1 / len(a));
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
// CCW 폴리곤에서 변의 안쪽 법선 = 진행 방향을 왼쪽으로 90° 돌린 것
const inward = (d) => [-d[1], d[0]];

export function edgeLengths(pts) {
  return pts.map((p, i) => len(sub(pts[(i + 1) % pts.length], p)));
}

// 꼭짓점 i의 내각(도)
export function interiorAngle(pts, i) {
  const n = pts.length;
  const a = unit(sub(pts[(i - 1 + n) % n], pts[i]));
  const b = unit(sub(pts[(i + 1) % n], pts[i]));
  let ang = Math.atan2(cross(b, a), dot(a, b)) * 180 / Math.PI; // CCW에서 b→a 회전
  if (ang < 0) ang += 360;
  return ang;
}

function lineIntersect(p, d, q, e) {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(q, p), e) / den;
  return addv(p, mulv(d, t));
}

// 변마다 안쪽으로 dist[i]만큼 평행 이동한 선으로 새 폴리곤을 만든다(건축선 후퇴용).
// 이웃한 두 변이 평행(일직선)하면 두 점을 모두 넣고, 그 사이를 잇는 짧은 변(kind:"step")을 만든다.
export function offsetEdges(pts, edges, dist) {
  const n = pts.length;
  const lines = pts.map((p, i) => {
    const d = unit(sub(pts[(i + 1) % n], p));
    return { p: addv(p, mulv(inward(d), dist[i])), d };
  });
  const out = [], eds = [];
  for (let i = 0; i < n; i++) {
    const prev = lines[(i - 1 + n) % n], cur = lines[i];
    const x = lineIntersect(prev.p, prev.d, cur.p, cur.d);
    if (x) out.push(x);
    else {
      out.push(addv(pts[i], mulv(inward(prev.d), dist[(i - 1 + n) % n])));
      eds.push({ ...edges[(i - 1 + n) % n], kind: "step" });
      out.push(addv(pts[i], mulv(inward(cur.d), dist[i])));
    }
    eds.push(edges[i]);
  }
  return { pts: out, edges: eds };
}

// 꼭짓점 i에서 두 변을 따라 cut만큼 떨어진 두 점을 잇는 선으로 모서리를 자른다(가각전제).
// 반환: 새 점 목록과 새 변 메타(자른 변은 kind:"corner_cut").
export function cutCorner(pts, edges, i, cut) {
  const n = pts.length;
  const v = pts[i];
  const a = addv(v, mulv(unit(sub(pts[(i - 1 + n) % n], v)), cut));
  const b = addv(v, mulv(unit(sub(pts[(i + 1) % n], v)), cut));
  const np = [...pts.slice(0, i), a, b, ...pts.slice(i + 1)];
  // 새 변 i는 a→b, 그 뒤로 원래 변 i(b→다음 점)가 이어진다. i=0이어도 마지막 변이 a에서 끝나므로 같은 식이 맞다.
  const cutEdge = { type: "road", kind: "corner_cut", from_edges: [edges[(i - 1 + n) % n], edges[i]] };
  return { pts: np, edges: [...edges.slice(0, i), cutEdge, ...edges.slice(i)] };
}

// 선분 버퍼(캡슐) 폴리곤
function capsule(p, q, r, seg = 24) {
  const d = unit(sub(q, p));
  const nrm = inward(d);
  const out = [];
  const base = Math.atan2(nrm[1], nrm[0]);
  for (let k = 0; k <= seg; k++) {
    const t = base + Math.PI * k / seg; // q 쪽 반원
    out.push(addv(q, [r * Math.cos(t - Math.PI), r * Math.sin(t - Math.PI)]));
  }
  for (let k = 0; k <= seg; k++) {
    const t = base + Math.PI * k / seg; // p 쪽 반원
    out.push(addv(p, [r * Math.cos(t), r * Math.sin(t)]));
  }
  out.push(out[0]);
  return [out];
}

// 대지(건축선 반영)에서 변마다 dist[i] 이내 영역을 빼서 건축 가능 영역을 구한다.
// 반환: MultiPolygon 좌표 배열과 면적.
export function buildable(pts, dist) {
  if (!pc) throw new Error("polygon-clipping이 로드되지 않았습니다");
  const site = [[...pts, pts[0]]];
  const cuts = [];
  pts.forEach((p, i) => {
    if (dist[i] > 0) cuts.push(capsule(p, pts[(i + 1) % pts.length], dist[i]));
  });
  const mp = cuts.length ? pc.difference(site, ...cuts) : [site];
  let a = 0;
  for (const poly of mp) {
    a += area(poly[0].slice(0, -1));
    for (const hole of poly.slice(1)) a -= area(hole.slice(0, -1));
  }
  return { multipolygon: mp, area: a };
}

// 선분 a→b를 dist만큼 감싼 캡슐 폴리곤(채광 사선 이격용).
export function bufferSegment(a, b, dist) { return capsule(a, b, dist); }

// 선분 a→b를 남쪽(−y)으로 d만큼 쓸어 만든 평행사변형. 정북일조: 이 안의 점은 북쪽 d 안에 기준선이 있다.
export function sweepSouth(a, b, d) {
  return [[a, b, [b[0], b[1] - d], [a[0], a[1] - d], a]];
}

// MultiPolygon에서 여러 폴리곤을 뺀다. 반환: { multipolygon, area }
export function subtract(mp, cuts) {
  if (!pc) throw new Error("polygon-clipping이 로드되지 않았습니다");
  const out = cuts.length && mp.length ? pc.difference(mp, ...cuts) : mp;
  return { multipolygon: out, area: mpArea(out) };
}

export function mpArea(mp) {
  let a = 0;
  for (const poly of mp) {
    a += area(poly[0].slice(0, -1));
    for (const hole of poly.slice(1)) a -= area(hole.slice(0, -1));
  }
  return a;
}

// 점이 폴리곤(닫히지 않은 점 목록) 안에 있는지
export function inside(p, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// MultiPolygon과 수직선 x=cx가 겹치는 y 구간들(단면용)
export function verticalIntervals(mp, cx) {
  const ys = [];
  for (const poly of mp) for (const ring of poly) {
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[i + 1];
      if ((x1 <= cx) !== (x2 <= cx)) ys.push(y1 + (cx - x1) * (y2 - y1) / (x2 - x1));
    }
  }
  ys.sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < ys.length; i += 2) out.push([ys[i], ys[i + 1]]);
  return out;
}

// P4.5 형태용 불리언 연산(MultiPolygon 끼리). 빈 입력은 빈 배열로 돌려준다.
export function intersect(a, b) {
  if (!pc) throw new Error("polygon-clipping이 로드되지 않았습니다");
  return a.length && b.length ? pc.intersection(a, b) : [];
}
export function union(...ms) {
  if (!pc) throw new Error("polygon-clipping이 로드되지 않았습니다");
  const xs = ms.filter((m) => m.length);
  return xs.length ? pc.union(...xs) : [];
}
export function difference(a, ...bs) {
  if (!pc) throw new Error("polygon-clipping이 로드되지 않았습니다");
  const xs = bs.filter((m) => m.length);
  return a.length && xs.length ? pc.difference(a, ...xs) : a;
}
