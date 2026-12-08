// 圆头笔迹（round-cap capsule）与并集轮廓提取。
// 所有坐标均为图纸坐标（y 向下），算法在普通 (x,y) 代数坐标中进行。
// 并集结果以闭合环表示：外环 + 内孔；重叠笔迹只保留一条边界。

export const UNION_EPS = 1e-7;

export const lerpPoint = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export function distance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// 点到线段距离，返回 { distance, t, point }。
export function pointSegment(p, a, b) {
    const ux = b[0] - a[0], uy = b[1] - a[1];
    const d2 = ux * ux + uy * uy;
    const t = d2 <= 1e-18 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / d2));
    const point = [a[0] + ux * t, a[1] + uy * t];
    return { distance: Math.hypot(p[0] - point[0], p[1] - point[1]), t, point };
}

// 两条线段的最短距离（圆头笔迹外缘净空 = 中心线距离 - 两侧半径）。
export function segmentDistance(a, b, c, d) {
    return segmentClosest(a, b, c, d).distance;
}

// 两条线段的最近点对（相交时距离 0，两点同为交点）。
export function segmentClosest(a, b, c, d) {
    const hit = segmentIntersection(a, b, c, d);
    if (hit)
        return { distance: 0, p1: hit.point, p2: hit.point };
    const candidates = [
        { distance: pointSegment(a, c, d).distance, p1: a, p2: pointSegment(a, c, d).point },
        { distance: pointSegment(b, c, d).distance, p1: b, p2: pointSegment(b, c, d).point },
        { distance: pointSegment(c, a, b).distance, p1: pointSegment(c, a, b).point, p2: c },
        { distance: pointSegment(d, a, b).distance, p1: pointSegment(d, a, b).point, p2: d },
    ];
    candidates.sort((u, v) => u.distance - v.distance);
    return candidates[0];
}

// 线段相交：返回交点参数（沿 a->b 的 t）；共线重叠时返回重叠区间内的一个代表点。
export function segmentIntersection(a, b, c, d) {
    const rx = b[0] - a[0], ry = b[1] - a[1];
    const sx = d[0] - c[0], sy = d[1] - c[1];
    const den = rx * sy - ry * sx;
    const qpx = c[0] - a[0], qpy = c[1] - a[1];
    if (Math.abs(den) > 1e-15) {
        const t = (qpx * sy - qpy * sx) / den;
        const u = (qpx * ry - qpy * rx) / den;
        if (t >= -1e-10 && t <= 1 + 1e-10 && u >= -1e-10 && u <= 1 + 1e-10) {
            const tc = Math.max(0, Math.min(1, t));
            return { t: tc, u: Math.max(0, Math.min(1, u)), point: lerpPoint(a, b, tc) };
        }
        return null;
    }
    // 共线：检查端点是否落在对方线段上。
    const on = [];
    for (const [p, e1, e2] of [[c, a, b], [d, a, b], [a, c, d], [b, c, d]]) {
        const hit = pointSegment(p, e1, e2);
        if (hit.distance <= 1e-9)
            on.push(hit.t);
    }
    if (on.length)
        return { t: Math.max(0, Math.min(1, on[0])), u: 0, point: lerpPoint(a, b, Math.max(0, Math.min(1, on[0]))), collinear: true };
    return null;
}

// 圆头胶囊多边形：线段 a->b 以半径 r 扫掠，两端半圆帽。capSteps 为每个半圆的分段数。
export function capsulePolygon(a, b, r, capSteps = 24) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len <= 1e-12)
        return circlePolygon(a, r, capSteps * 2);
    const alpha = Math.atan2(dy, dx);
    const ring = [];
    // B 端圆帽：从 B + r*n（alpha+90°）经 B + r*u（端点外）到 B - r*n（alpha-90°），角度递减。
    for (let k = 0; k <= capSteps; k++) {
        const ang = alpha + Math.PI / 2 - (Math.PI * k) / capSteps;
        ring.push([b[0] + r * Math.cos(ang), b[1] + r * Math.sin(ang)]);
    }
    // 直边 S2：B - r*n -> A - r*n（n=(-sinα, cosα)）。
    ring.push([a[0] + r * Math.sin(alpha), a[1] - r * Math.cos(alpha)]);
    // A 端圆帽：从 A - r*n（alpha-90°）经 A - r*u（alpha-180°）回到 A + r*n（alpha-270°≡alpha+90°），角度继续递减。
    for (let k = 1; k <= capSteps; k++) {
        const ang = alpha - Math.PI / 2 - (Math.PI * k) / capSteps;
        ring.push([a[0] + r * Math.cos(ang), a[1] + r * Math.sin(ang)]);
    }
    // 环首尾相接：最后一点 A + r*n 到首点 B + r*n 即直边 S1。
    return ring;
}

export function circlePolygon(center, r, steps = 48) {
    const ring = [];
    for (let k = 0; k < steps; k++) {
        const ang = (2 * Math.PI * k) / steps;
        ring.push([center[0] + r * Math.cos(ang), center[1] + r * Math.sin(ang)]);
    }
    return ring;
}

// 射线法点在多边形内（边界计为内）。
export function pointInPolygon(p, poly) {
    const [x, y] = p;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        const crosses = yi > y !== yj > y;
        if (crosses) {
            const xint = xi + ((y - yi) * (xj - xi)) / (yj - yi);
            if (x < xint)
                inside = !inside;
        }
        if (Math.abs((x - xi) * (yj - yi) - (y - yi) * (xj - xi)) <= 1e-9 &&
            x >= Math.min(xi, xj) - 1e-9 && x <= Math.max(xi, xj) + 1e-9 &&
            y >= Math.min(yi, yj) - 1e-9 && y <= Math.max(yi, yj) + 1e-9)
            return true;
    }
    return inside;
}

const vertexKey = p => `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)}`;

function bboxOf(ring) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of ring) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return { x0, y0, x1, y1 };
}

function bboxOverlap(a, b, pad = 0) {
    return !(a.x1 + pad < b.x0 || b.x1 + pad < a.x0 || a.y1 + pad < b.y0 || b.y1 + pad < a.y0);
}

export function signedArea(ring) {
    let area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
        area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    return area / 2;
}

function roundRing(ring) {
    const out = [];
    for (const p of ring) {
        const q = [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6];
        const last = out[out.length - 1];
        if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-7)
            out.push(q);
    }
    if (out.length > 1 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) <= 1e-7)
        out.pop();
    return out;
}

// 把若干闭合多边形（胶囊近似环）求并，返回 { regions:[{outer, holes:[]}], cycles:[{points,depth,role}] }。
// 轮廓追踪基于“每条分裂子边两侧的覆盖计数”，重叠接缝边被丢弃，因此重叠处不产生重复边界。
export function unionContours(polygons, options = {}) {
    const sideEps = options.sideEps ?? 0.02;
    const rawEdges = [];
    const boxes = polygons.map(bboxOf);
    polygons.forEach((poly, pi) => {
        for (let i = 0; i < poly.length; i++)
            rawEdges.push({ a: poly[i], b: poly[(i + 1) % poly.length], pi, box: bboxOf([poly[i], poly[(i + 1) % poly.length]]) });
    });

    // 1) 在所有交点处分裂边。
    const pieces = [];
    for (let e = 0; e < rawEdges.length; e++) {
        const E = rawEdges[e];
        const ts = [0, 1];
        for (let f = 0; f < rawEdges.length; f++) {
            if (e === f)
                continue;
            const F = rawEdges[f];
            if (!bboxOverlap(E.box, F.box, 1e-9))
                continue;
            const hit = segmentIntersection(E.a, E.b, F.a, F.b);
            if (hit && hit.t > 1e-11 && hit.t < 1 - 1e-11)
                ts.push(hit.t);
        }
        ts.sort((x, y) => x - y);
        const unique = [];
        for (const t of ts)
            if (!unique.length || Math.abs(t - unique.at(-1)) > 1e-9)
                unique.push(t);
        for (let k = 0; k + 1 < unique.length; k++) {
            const t0 = unique[k], t1 = unique[k + 1];
            if (t1 - t0 < 1e-12)
                continue;
            pieces.push({ a: lerpPoint(E.a, E.b, t0), b: lerpPoint(E.a, E.b, t1) });
        }
    }

    // 2) 顶点规范化、几何去重。
    const verts = new Map();
    const canon = p => {
        const k = vertexKey(p);
        if (!verts.has(k))
            verts.set(k, [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6]);
        return verts.get(k);
    };
    const seenPair = new Set();
    const sub = [];
    for (const piece of pieces) {
        const a = canon(piece.a), b = canon(piece.b);
        if (distance(a, b) < 1e-8)
            continue;
        const ka = vertexKey(a), kb = vertexKey(b);
        const pairKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        if (seenPair.has(pairKey))
            continue;
        seenPair.add(pairKey);
        sub.push({ a, b });
    }

    // 3) 分类有向半边：并集材料必须恒在左侧。
    const half = [];
    const insideAny = p => polygons.some(poly => pointInPolygon(p, poly));
    for (const s of sub) {
        const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1];
        const len = Math.hypot(dx, dy);
        const ux = dx / len, uy = dy / len;
        const mx = (s.a[0] + s.b[0]) / 2, my = (s.a[1] + s.b[1]) / 2;
        const delta = Math.max(1e-6, Math.min(len * 0.2, sideEps));
        const lx = -uy, ly = ux;
        const left = [mx + lx * delta, my + ly * delta];
        const right = [mx - lx * delta, my - ly * delta];
        const inL = insideAny(left), inR = insideAny(right);
        if (inL && !inR)
            half.push({ from: s.a, to: s.b });
        else if (inR && !inL)
            half.push({ from: s.b, to: s.a });
    }

    // 4) 沿半边追踪闭合环（交点处按最直延续配对；普通交叉点度数为 2，配对唯一）。
    const outgoing = new Map();
    half.forEach((h, id) => {
        h.id = id;
        const k = vertexKey(h.from);
        if (!outgoing.has(k))
            outgoing.set(k, []);
        outgoing.get(k).push(id);
    });
    const visited = new Set();
    const cycles = [];
    for (const start of half) {
        if (visited.has(start.id))
            continue;
        const points = [];
        let cur = start;
        let guard = 0;
        while (cur && !visited.has(cur.id) && guard++ < half.length + 16) {
            visited.add(cur.id);
            points.push(cur.from);
            const dx = cur.to[0] - cur.from[0], dy = cur.to[1] - cur.from[1];
            const len = Math.hypot(dx, dy) || 1;
            const din = [dx / len, dy / len];
            const ids = (outgoing.get(vertexKey(cur.to)) || []).filter(id => !visited.has(id));
            if (!ids.length)
                break;
            let best = ids[0], bestDot = -Infinity;
            for (const id of ids) {
                const h = half[id];
                const ex = h.to[0] - h.from[0], ey = h.to[1] - h.from[1];
                const el = Math.hypot(ex, ey) || 1;
                const dot = din[0] * (ex / el) + din[1] * (ey / el);
                if (dot > bestDot + 1e-12) {
                    bestDot = dot;
                    best = id;
                }
            }
            cur = half[best];
        }
        if (points.length >= 3)
            cycles.push(roundRing(points));
    }

    // 5) 按嵌套深度区分外环与内孔。
    const enriched = cycles.map(points => {
        const area = signedArea(points);
        // 取第一条边中点向环内偏移得到“该环有界内部”的探针。
        const a = points[0], b = points[1];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const nL = [-dy / len, dx / len];
        const probeL = [mid[0] + nL[0] * 0.01, mid[1] + nL[1] * 0.01];
        const probeR = [mid[0] - nL[0] * 0.01, mid[1] - nL[1] * 0.01];
        const probe = pointInPolygon(probeL, points) ? probeL : pointInPolygon(probeR, points) ? probeR : mid;
        const containers = [];
        cycles.forEach((other, oi) => {
            if (other === points)
                return;
            if (pointInPolygon(probe, other))
                containers.push(oi);
        });
        return { points, area, depth: containers.length, containers };
    });

    const regions = [];
    enriched.forEach(c => {
        if (c.depth % 2 === 0) {
            const holes = enriched
                .filter(h => h.depth === c.depth + 1 && h.containers.includes(enriched.indexOf(c)))
                .map(h => h.points);
            regions.push({ outer: c.points, holes });
        }
    });
    // 兜底：若深度判定异常，按面积包含关系把奇数环挂到最近外环。
    if (!regions.length && enriched.length)
        regions.push({ outer: enriched.reduce((x, y) => Math.abs(y.area) > Math.abs(x.area) ? y : x).points, holes: [] });

    return { regions, cycles: enriched.map(c => ({ points: c.points, depth: c.depth, area: c.area })) };
}

// 轮廓环是否以 evenodd 方式覆盖某点（外环与内孔统一判定）。
export function contoursCover(cycles, p) {
    let count = 0;
    for (const c of cycles)
        if (pointInPolygon(p, c.points))
            count++;
    return count % 2 === 1;
}

// 一组线段的实际圆头笔迹胶囊环（用于校验/序列化复用）。
export function strokeCapsules(segments, radius, steps = 24) {
    return segments.map(([a, b]) => capsulePolygon(a, b, radius, steps));
}
