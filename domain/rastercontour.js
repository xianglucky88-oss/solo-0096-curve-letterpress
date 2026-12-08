// 圆头笔迹实际下刀区轮廓提取：在图纸坐标上对“到中心线线段的距离 - 半径”
// 有符号场做 marching squares（阈值 0，边内线性插值），缝合为闭合环，
// 再按嵌套关系区分外环与内孔，Douglas–Peucker 轻度化简。
// 重叠笔迹在场中取 min，天然并集，重叠处只产生一条边界。

import { pointSegment, pointInPolygon, signedArea } from './cutunion.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Douglas–Peucker 折线化简（环按闭合处理）。
export function simplifyRing(ring, tolerance) {
    if (ring.length < 4 || tolerance <= 0)
        return ring;
    const keep = new Uint8Array(ring.length);
    keep[0] = keep[ring.length - 1] = 1;
    const stack = [[0, ring.length - 1]];
    while (stack.length) {
        const [s, e] = stack.pop();
        let maxD = -1, idx = -1;
        const a = ring[s], b = ring[e];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const d2 = dx * dx + dy * dy;
        for (let i = s + 1; i < e; i++) {
            const p = ring[i];
            let d;
            if (d2 <= 1e-18)
                d = Math.hypot(p[0] - a[0], p[1] - a[1]);
            else {
                const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d2, 0, 1);
                d = Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
            }
            if (d > maxD) { maxD = d; idx = i; }
        }
        if (maxD > tolerance && idx > 0) {
            keep[idx] = 1;
            stack.push([s, idx], [idx, e]);
        }
    }
    const out = ring.filter((_, i) => keep[i]);
    if (out.length > 2 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) < 1e-9)
        out.pop();
    return out;
}

function dedupeRing(ring) {
    const out = [];
    for (const p of ring) {
        const q = [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];
        const last = out.at(-1);
        if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-6)
            out.push(q);
    }
    if (out.length > 1 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) <= 1e-6)
        out.pop();
    return out;
}

// segments: [{a:[x,y], b:[x,y], r}] 或 [[a,b,r], ...]。
// 返回 { regions:[{outer, holes}], cycles:[{points,depth,area}] }。
export function strokeContours(segmentsInput, options = {}) {
    const segments = segmentsInput.map(s => Array.isArray(s) ? { a: s[0], b: s[1], r: s[2] } : s);
    if (!segments.length)
        return { regions: [], cycles: [] };

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, maxR = 0;
    for (const s of segments) {
        maxR = Math.max(maxR, s.r);
        x0 = Math.min(x0, s.a[0], s.b[0]) - s.r;
        y0 = Math.min(y0, s.a[1], s.b[1]) - s.r;
        x1 = Math.max(x1, s.a[0], s.b[0]) + s.r;
        y1 = Math.max(y1, s.a[1], s.b[1]) + s.r;
    }
    let grid = options.grid ?? clamp(maxR * 0.055, 0.07, 0.16);
    const maxNodes = options.maxNodes ?? 3_500_000;
    let nx = Math.ceil((x1 - x0) / grid) + 1;
    let ny = Math.ceil((y1 - y0) / grid) + 1;
    if (nx * ny > maxNodes) {
        grid *= Math.sqrt((nx * ny) / maxNodes);
        nx = Math.ceil((x1 - x0) / grid) + 1;
        ny = Math.ceil((y1 - y0) / grid) + 1;
    }
    // 外扩两格，保证网格边界在笔迹之外，轮廓不会切断在边界上。
    const ox = x0 - grid * 2, oy = y0 - grid * 2;
    nx += 4; ny += 4;

    const field = new Float64Array(nx * ny).fill(Infinity);
    for (const s of segments) {
        const bx0 = Math.min(s.a[0], s.b[0]) - s.r, bx1 = Math.max(s.a[0], s.b[0]) + s.r;
        const by0 = Math.min(s.a[1], s.b[1]) - s.r, by1 = Math.max(s.a[1], s.b[1]) + s.r;
        const i0 = clamp(Math.floor((bx0 - ox) / grid), 0, nx - 1);
        const i1 = clamp(Math.ceil((bx1 - ox) / grid), 0, nx - 1);
        const j0 = clamp(Math.floor((by0 - oy) / grid), 0, ny - 1);
        const j1 = clamp(Math.ceil((by1 - oy) / grid), 0, ny - 1);
        for (let j = j0; j <= j1; j++) {
            const py = oy + j * grid;
            const row = j * nx;
            for (let i = i0; i <= i1; i++) {
                const px = ox + i * grid;
                const d = pointSegment([px, py], s.a, s.b).distance - s.r;
                const idx = row + i;
                if (d < field[idx])
                    field[idx] = d;
            }
        }
    }

    // 网格边交点（按边键缓存插值坐标）。
    const edgePoint = new Map();
    const hKey = (j, i) => `h${j}_${i}`; // 水平边：节点 (i,j)-(i+1,j)
    const vKey = (j, i) => `v${j}_${i}`; // 竖直边：节点 (i,j)-(i,j+1)
    const pointOnEdge = (key, kind, j, i) => {
        const cached = edgePoint.get(key);
        if (cached)
            return cached;
        const safe = v => Number.isFinite(v) ? v : 1e6;
        let p;
        if (kind === 'h') {
            const fa = safe(field[j * nx + i]), fb = safe(field[j * nx + i + 1]);
            const t = clamp(fa / (fa - fb || 1e-12), 0, 1);
            p = [ox + (i + t) * grid, oy + j * grid];
        } else {
            const fa = safe(field[j * nx + i]), fb = safe(field[(j + 1) * nx + i]);
            const t = clamp(fa / (fa - fb || 1e-12), 0, 1);
            p = [ox + i * grid, oy + (j + t) * grid];
        }
        edgePoint.set(key, p);
        return p;
    };

    // marching squares：每个单元产出 1–2 条连接网格边的线段。
    const cellSegs = []; // {aKey,bKey}
    const adj = new Map(); // edgeKey -> [segIndex]
    const addSeg = (ka, kb, cell) => {
        const id = cellSegs.length;
        cellSegs.push({ aKey: ka, bKey: kb, cell });
        if (!adj.has(ka)) adj.set(ka, []);
        if (!adj.has(kb)) adj.set(kb, []);
        adj.get(ka).push(id);
        adj.get(kb).push(id);
    };

    for (let j = 0; j < ny - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
            const fTL = field[j * nx + i];
            const fTR = field[j * nx + i + 1];
            const fBR = field[(j + 1) * nx + i + 1];
            const fBL = field[(j + 1) * nx + i];
            const inTL = fTL < 0, inTR = fTR < 0, inBR = fBR < 0, inBL = fBL < 0;
            const T = hKey(j, i), R = vKey(j, i + 1), B = hKey(j + 1, i), L = vKey(j, i);
            const touch = (key, kind, ej, ei) => pointOnEdge(key, kind, ej, ei);
            const crossT = inTL !== inTR;
            const crossR = inTR !== inBR;
            const crossB = inBL !== inBR;
            const crossL = inTL !== inBL;
            const crossed = [];
            if (crossT) { crossed.push('T'); touch(T, 'h', j, i); }
            if (crossR) { crossed.push('R'); touch(R, 'v', j, i + 1); }
            if (crossB) { crossed.push('B'); touch(B, 'h', j + 1, i); }
            if (crossL) { crossed.push('L'); touch(L, 'v', j, i); }
            if (crossed.length === 2) {
                const map = { T, R, B, L };
                addSeg(map[crossed[0]], map[crossed[1]], [i, j]);
            } else if (crossed.length === 4) {
                // 鞍点：按“围绕在内角点两侧的边”配对，保持并集的正确连通。
                const mask = (inTL ? 1 : 0) | (inTR ? 2 : 0) | (inBR ? 4 : 0) | (inBL ? 8 : 0);
                if (mask === 5) { // TL、BR 在内
                    addSeg(T, L, [i, j]);
                    addSeg(R, B, [i, j]);
                } else { // mask === 10：TR、BL 在内
                    addSeg(T, R, [i, j]);
                    addSeg(L, B, [i, j]);
                }
            }
        }
    }

    // 沿边键图缝合闭合环。
    const usedSeg = new Uint8Array(cellSegs.length);
    const rawLoops = [];
    for (let s0 = 0; s0 < cellSegs.length; s0++) {
        if (usedSeg[s0])
            continue;
        usedSeg[s0] = 1;
        const firstKey = cellSegs[s0].aKey;
        let curKey = cellSegs[s0].bKey;
        const keyChain = [firstKey, curKey];
        let closed = false;
        let guard = 0;
        while (guard++ < cellSegs.length + 8) {
            const ids = adj.get(curKey) || [];
            const nextId = ids.find(id => !usedSeg[id]);
            if (nextId === undefined)
                break;
            usedSeg[nextId] = 1;
            const seg = cellSegs[nextId];
            const nextKey = seg.aKey === curKey ? seg.bKey : seg.aKey;
            if (nextKey === firstKey) {
                closed = true;
                break;
            }
            keyChain.push(nextKey);
            curKey = nextKey;
        }
        if (closed && keyChain.length >= 4) {
            const ring = dedupeRing(keyChain.map(k => edgePoint.get(k)));
            if (ring.length >= 3 && Math.abs(signedArea(ring)) > 1e-4)
                rawLoops.push(simplifyRing(ring, grid * 0.4));
        }
    }

    // 嵌套分类：深度偶数为外环，奇数为内孔。
    const cycles = rawLoops.map(points => ({ points, area: signedArea(points) }));
    const enriched = cycles.map((c, ci) => {
        const pts = c.points;
        const a = pts[0], b = pts[1];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const nL = [-dy / len, dx / len];
        const probeL = [mid[0] + nL[0] * 0.02, mid[1] + nL[1] * 0.02];
        const probeR = [mid[0] - nL[0] * 0.02, mid[1] - nL[1] * 0.02];
        const probe = pointInPolygon(probeL, pts) ? probeL : pointInPolygon(probeR, pts) ? probeR : mid;
        const containers = [];
        cycles.forEach((other, oi) => {
            if (oi !== ci && pointInPolygon(probe, other.points))
                containers.push(oi);
        });
        return { ...c, depth: containers.length, containers };
    });

    const regions = [];
    enriched.forEach((c, ci) => {
        if (c.depth % 2 === 0) {
            const holes = enriched
                .filter(h => h.depth === c.depth + 1 && h.containers.includes(ci))
                .map(h => h.points);
            regions.push({ outer: c.points, holes });
        }
    });
    if (!regions.length && enriched.length)
        regions.push({ outer: enriched.reduce((x, y) => Math.abs(y.area) > Math.abs(x.area) ? y : x).points, holes: [] });

    return { regions, cycles: enriched.map(c => ({ points: c.points, depth: c.depth, area: c.area })), grid };
}

// 轮廓 evenodd 覆盖判定（用于自检）。
export function contoursCover(cyclesOrRegions, p) {
    const rings = [];
    for (const c of cyclesOrRegions) {
        if (c.points) rings.push(c.points);
        if (c.outer) { rings.push(c.outer); c.holes.forEach(h => rings.push(h)); }
    }
    let count = 0;
    for (const ring of rings)
        if (pointInPolygon(p, ring))
            count++;
    return count % 2 === 1;
}
