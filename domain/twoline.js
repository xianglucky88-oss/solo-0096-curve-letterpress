// 双向双行循弧排字：输入两行素材（开放连续曲线、阅读方向、原字高字距、护边禁排、
// 图纸方向候选中心、圆头笔径与两行外缘净空下限），按
//   第一行阅读次序 → 第二行阅读次序，逐位在可行站位中择早
// 做联合选择；任一位无可行站位即无解，扣发清稿。
//
// 坐标约定：图纸坐标 y 向下；曲线弧长 s 按素材中贝塞尔段的存储方向（图纸方向）累计。
// 正向（forward）阅读 q=s；反读（reverse）阅读 q=total-s，字形旋转角与基线法线
// 都随阅读切向 φ=θd+π / 阅读法线 n_r=(-sinφ,cosφ)；护边与禁排区间始终用图纸弧长 s。

import { glyph } from './alphabet.js';
import { arclength } from './arclength.js';
import { spans } from './spans.js';
import { pointSegment, segmentClosest } from './cutunion.js';

export const TWOLINE_LIMITS = { charsPerLine: 12, stationsPerLine: 24, lines: 2 };
const TOL = 1e-7;

const DIRECTION_ALIASES = {
    forward: 1, fwd: 1, arc: 1, increasing: 1, ltr: 1, 正读: 1, 顺读: 1, 正向: 1,
    reverse: -1, rev: -1, backward: -1, decreasing: -1, rtl: -1, 反读: -1, 反向: -1, 逆向: -1,
};

export class TwoLineInputError extends Error {}

function fail(message) {
    throw new TwoLineInputError(message);
}

function finite(value, min, max, label, fallback) {
    const v = value === undefined || value === null ? fallback : Number(value);
    if (!Number.isFinite(v) || v < min || v > max)
        fail(`${label}须为 ${min}–${max} 范围内的有限数${fallback === undefined ? '' : `（缺省 ${fallback}）`}。`);
    return v;
}

function pointPair(value, label) {
    if (Array.isArray(value) && value.length === 2)
        return [finite(value[0], -10000, 10000, `${label} x`), finite(value[1], -10000, 10000, `${label} y`)];
    if (value && typeof value === 'object' && Number.isFinite(Number(value.x)) && Number.isFinite(Number(value.y)))
        return [finite(value.x, -10000, 10000, `${label} x`), finite(value.y, -10000, 10000, `${label} y`)];
    fail(`${label}须为 [x, y] 坐标对。`);
}

function normalizeCurves(rawCurve) {
    if (!Array.isArray(rawCurve) || rawCurve.length < 1 || rawCurve.length > 12)
        fail('每条线须给 1–12 段相接的三次贝塞尔曲线。');
    const curves = rawCurve.map((curve, ci) => {
        if (!Array.isArray(curve) || curve.length !== 4)
            fail(`第 ${ci + 1} 段贝塞尔须有 4 个控制点。`);
        return curve.map((p, pi) => pointPair(p, `第 ${ci + 1} 段控制点 ${pi + 1}`));
    });
    curves.forEach((c, i) => {
        if (i > 0 && c[0].some((v, j) => v !== curves[i - 1][3][j]))
            fail('各曲线段须首尾相接（后段首点等于前段末点）。');
    });
    return curves;
}

function normalizeBlocks(rawBlocks) {
    if (rawBlocks === undefined || rawBlocks === null)
        return [];
    if (!Array.isArray(rawBlocks) || rawBlocks.length > 40)
        fail('禁排区间须为 0–40 个 [起弧长, 止弧长]。');
    return rawBlocks.map((b, i) => {
        if (!Array.isArray(b) || b.length !== 2)
            fail(`第 ${i + 1} 个禁排区间须为 [a, b]。`);
        const a = finite(b[0], 0, 1e5, `禁排区间 ${i + 1} 起点`);
        const c = finite(b[1], 0, 1e5, `禁排区间 ${i + 1} 终点`);
        if (a >= c)
            fail(`禁排区间 ${i + 1} 的终点须晚于起点。`);
        return [a, c];
    });
}

function normalizeLine(raw, index, jobDiameter) {
    if (!raw || typeof raw !== 'object')
        fail(`第 ${index + 1} 行素材须为对象。`);
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `L${index + 1}`;
    const dirKey = String(raw.direction ?? raw.readingDirection ?? 'forward').toLowerCase();
    const sign = DIRECTION_ALIASES[dirKey] ?? DIRECTION_ALIASES[String(raw.direction ?? 'forward')];
    if (!sign)
        fail(`第 ${index + 1} 行阅读方向须为 forward（弧长递增）或 reverse（弧长递减）。`);

    const text = typeof raw.text === 'string' ? raw.text : fail(`第 ${index + 1} 行须给 text 原文。`);
    const chars = [...text];
    if (chars.length < 1 || chars.length > TWOLINE_LIMITS.charsPerLine)
        fail(`第 ${index + 1} 行字符数须为 1–${TWOLINE_LIMITS.charsPerLine}（含空格），当前 ${chars.length}。`);
    for (const ch of chars)
        if (!glyph(ch))
            fail(`第 ${index + 1} 行含字库外字符 “${ch}”；仅接受大写拉丁字母、空格、斜杠、连字符和点。`);

    const curves = normalizeCurves(raw.curve ?? raw.curves);
    const path = arclength(curves);
    if (path.total < 0.5)
        fail(`第 ${index + 1} 行曲线太短，无法建立弧长坐标。`);

    const size = finite(raw.fontSize ?? raw.height ?? raw.glyphHeight, 4, 160, `第 ${id} 行原字高`);
    const tracking = finite(raw.tracking ?? raw.trackingGap, 0, 30, `第 ${id} 行字距`);
    const margin = finite(raw.margin ?? raw.endMargin ?? raw.guard, 0, 400, `第 ${id} 行两端护边`);
    const offset = finite(raw.offset ?? raw.baselineOffset, -100, 100, `第 ${id} 行基线偏移`, 0);
    const diameter = raw.diameter === undefined || raw.diameter === null ? jobDiameter
        : finite(raw.diameter, 0.001, 200, `第 ${id} 行圆头笔迹直径`);
    if (!(diameter > 0))
        fail(`第 ${id} 行圆头笔迹直径须为正数。`);
    const blocks = normalizeBlocks(raw.blocks ?? raw.noPlace ?? raw.forbidden);
    const available = spans(path.total, margin, blocks);

    const rawStations = raw.stations ?? raw.candidateCenters ?? raw.centers;
    if (!Array.isArray(rawStations) || rawStations.length < 1 || rawStations.length > TWOLINE_LIMITS.stationsPerLine)
        fail(`第 ${id} 行候选中心须为 1–${TWOLINE_LIMITS.stationsPerLine} 个图纸坐标点（当前 ${Array.isArray(rawStations) ? rawStations.length : 0}）。`);

    const stations = rawStations.map((p, j) => {
        const given = pointPair(p, `第 ${id} 行候选中心 ${j + 1}`);
        let best = null;
        for (const e of path.edges) {
            const hit = pointSegment(given, e.a, e.b);
            if (!best || hit.distance < best.distance)
                best = { ...hit, edge: e };
        }
        const e = best.edge;
        const s = e.start + best.t * (e.end - e.start);
        const theta = Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0]);
        const q = sign === 1 ? s : path.total - s;
        return { index: j, given, point: best.point, s, q, theta, residual: best.distance };
    });
    stations.sort((a, b) => a.q - b.q || a.s - b.s || a.index - b.index);
    // 保留输入顺序编号（图纸量出顺序），另给阅读次序排名。
    const readingRank = new Map(stations.map((st, rank) => [st.index, rank]));

    return {
        id, sign, direction: sign === 1 ? 'forward' : 'reverse',
        text, chars, curves, path, total: path.total, available, blocks,
        size, tracking, margin, offset, diameter, stations, readingRank,
        glyphs: chars.map(ch => ({ char: ch, model: glyph(ch), width: glyph(ch).width * size })),
        _cache: new Map(),
    };
}

export function normalizeInstance(raw) {
    if (!raw || typeof raw !== 'object')
        fail('素材须为 JSON 对象。');
    const rawLines = raw.lines ?? raw.rows;
    if (!Array.isArray(rawLines) || rawLines.length !== TWOLINE_LIMITS.lines)
        fail(`本任务为双向双行，素材须含恰好 ${TWOLINE_LIMITS.lines} 行 lines。`);
    const diameter = finite(raw.diameter ?? raw.penDiameter ?? raw.strokeDiameter, 0.001, 200, '圆头笔迹正直径');
    if (!(diameter > 0))
        fail('圆头笔迹直径须为给定正数。');
    const clearance = finite(raw.clearance ?? raw.minClearance ?? raw.clearanceLowerBound, 0, 1000, '两行笔画外缘净空下限', 0);
    const lines = rawLines.map((l, i) => normalizeLine(l, i, diameter));
    return { diameter, clearance, lines };
}

// 计算某行某字符在某站位上的实际变换笔迹（图纸坐标）。sj 为候选中心的输入下标。
export function getPlacement(line, ci, sj) {
    const key = `${ci}:${sj}`;
    const cached = line._cache.get(key);
    if (cached)
        return cached;
    const item = line.glyphs[ci];
    const st = line.stations.find(s => s.index === sj);
    if (!st)
        throw new Error(`站位下标 ${sj} 不存在于 ${line.id}。`);
    const phi = line.sign === 1 ? st.theta : st.theta + Math.PI;
    const cp = Math.cos(phi), sp = Math.sin(phi);
    const nr = [-Math.sin(phi), Math.cos(phi)];
    const anchor = [st.point[0] + line.offset * nr[0], st.point[1] + line.offset * nr[1]];
    const radius = line.diameter / 2;
    const strokes = [];
    const segments = [];
    for (const modelLine of item.model.lines) {
        const world = modelLine.map(([x, y]) => {
            const lx = (x - item.model.width / 2) * line.size;
            const ly = y * line.size;
            return [anchor[0] + lx * cp - ly * sp, anchor[1] + lx * sp + ly * cp];
        });
        strokes.push(world);
        for (let k = 1; k < world.length; k++)
            segments.push([world[k - 1], world[k]]);
    }
    const placement = {
        lineId: line.id, ci, sj, char: item.char, ink: item.model.lines.length > 0,
        width: item.width, station: st, phi, anchor, radius,
        angleDeg: (phi * 180) / Math.PI, strokes, segments,
    };
    line._cache.set(key, placement);
    return placement;
}

// 两行两个“字符-站位”放置之间的圆头笔迹外缘最小净空。
export function pairEdgeClearance(aLine, aCi, aSj, bLine, bCi, bSj, required) {
    const pa = getPlacement(aLine, aCi, aSj);
    const pb = getPlacement(bLine, bCi, bSj);
    let minCenter = Infinity;
    let closest = null;
    for (const sa of pa.segments) {
        const abox = segBox(sa[0], sa[1]);
        for (const sb of pb.segments) {
            const bbox = segBox(sb[0], sb[1]);
            if (!boxesNear(abox, bbox, minCenter === Infinity ? Infinity : minCenter + pa.radius + pb.radius))
                continue;
            const close = segmentClosest(sa[0], sa[1], sb[0], sb[1]);
            if (close.distance < minCenter) {
                minCenter = close.distance;
                closest = close;
            }
        }
    }
    const edgeGap = minCenter === Infinity ? Infinity : minCenter - pa.radius - pb.radius;
    return {
        minCenterDistance: minCenter === Infinity ? null : minCenter,
        edgeGap: edgeGap === Infinity ? null : edgeGap,
        ok: edgeGap >= required - TOL,
        closest,
        radii: [pa.radius, pb.radius],
    };
}

function segBox(a, b) {
    return { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
}
function boxesNear(a, b, pad) {
    return !(a.x1 + pad < b.x0 || b.x1 + pad < a.x0 || a.y1 + pad < b.y0 || b.y1 + pad < a.y0);
}

function containmentCheck(line, ci, sj) {
    const w = line.glyphs[ci].width;
    const st = line.stations.find(s => s.index === sj);
    const lo = st.s - w / 2;
    const hi = st.s + w / 2;
    const interval = line.available.find(([u0, u1]) => lo >= u0 - TOL && hi <= u1 + TOL);
    return { lo, hi, interval: interval ?? null, ok: !!interval };
}

// 单行逐位择早贪心。other 为已固定的另一行及其分配（用于跨线净空）。
function greedyLine(line, other, otherAssign, requiredClearance) {
    const n = line.chars.length;
    const assign = new Array(n).fill(null);
    const trace = [];
    const consideredByPos = [];
    const used = new Set();
    // 阅读早序：q 升序（reverse 时即图纸 s 降序），再按输入站位号。
    const ordered = [...line.stations].sort((a, b) => a.q - b.q || a.s - b.s || a.index - b.index);

    for (let ci = 0; ci < n; ci++) {
        const w = line.glyphs[ci].width;
        const considered = [];
        let chosen = null;
        for (const st of ordered) {
            const sj = st.index;
            const reasons = [];
            if (used.has(sj))
                reasons.push('站位已占用');
            const contain = containmentCheck(line, ci, sj);
            if (!contain.ok)
                reasons.push(`原字宽占位 [${contain.lo.toFixed(2)}, ${contain.hi.toFixed(2)}] 不能完整落入护边/禁排后的可用弧段`);
            let spacing = null;
            if (ci > 0) {
                const pj = assign[ci - 1];
                const prevW = line.glyphs[ci - 1].width;
                const prevSt = line.stations.find(s => s.index === pj);
                const requiredGap = (prevW + w) / 2 + line.tracking;
                const dq = st.q - prevSt.q;
                spacing = { required: requiredGap, actual: dq, margin: dq - requiredGap };
                if (dq < requiredGap - TOL)
                    reasons.push(`字距不足：阅读弧距 ${dq.toFixed(2)} < 需 ${requiredGap.toFixed(2)}（含两侧半字宽与字距 ${line.tracking}）`);
            }
            let clearance = null;
            if (other && otherAssign) {
                for (let oci = 0; oci < other.chars.length; oci++) {
                    const osj = otherAssign[oci];
                    if (osj === null || osj === undefined)
                        continue;
                    const cr = pairEdgeClearance(line, ci, sj, other, oci, osj, requiredClearance);
                    if (!cr.ok) {
                        reasons.push(`与 ${other.id} 第 ${oci + 1} 位 “${other.chars[oci]}” 笔画外缘净空 ${cr.edgeGap === null ? '∞' : cr.edgeGap.toFixed(2)} < 下限 ${requiredClearance}`);
                        clearance = cr;
                        break;
                    }
                    clearance = cr;
                }
            }
            const eligible = reasons.length === 0;
            considered.push({ stationIndex: sj, stationNo: sj + 1, q: st.q, s: st.s, x: st.given[0], y: st.given[1], eligible, reasons, spacing, clearance });
            if (eligible && !chosen)
                chosen = { sj, contain, spacing };
        }
        if (!chosen)
            return { ok: false, failedAt: ci, char: line.chars[ci], assign, trace, considered };
        assign[ci] = chosen.sj;
        used.add(chosen.sj);
        consideredByPos.push(considered);
        trace.push({ pos: ci, char: line.chars[ci], stationIndex: chosen.sj, stationNo: chosen.sj + 1, containment: chosen.contain, spacing: chosen.spacing });
    }
    return { ok: true, assign, trace, consideredByPos };
}

export function solveInstance(raw) {
    return solveSpec(normalizeInstance(raw));
}

export function solveSpec(spec) {
    const [line1, line2] = spec.lines;

    const phase1 = greedyLine(line1, null, null, spec.clearance);
    const result = {
        schema: 'arc-two-line-engraving/v1',
        status: 'placed',
        policy: '两行合选：先第一行、后第二行，各自按阅读次序逐位在可行站位中取阅读最早者；跨线以图纸坐标圆头笔迹外缘净空约束。',
        limits: TWOLINE_LIMITS,
        diameter: spec.diameter,
        clearanceRequired: spec.clearance,
        lines: [],
        clearanceReport: null,
        failure: null,
    };

    const serializeLine = (line, greedy) => ({
        id: line.id,
        direction: line.direction,
        directionLabel: line.direction === 'forward' ? '弧长递增（图纸正向阅读）' : '弧长递减（反读）',
        text: line.text,
        charCount: line.chars.length,
        size: line.size,
        tracking: line.tracking,
        margin: line.margin,
        offset: line.offset,
        diameter: line.diameter,
        totalArc: line.total,
        blocks: line.blocks,
        available: line.available,
        stations: line.stations.map(st => ({
            stationIndex: st.index,
            stationNo: st.index + 1,
            x: round3(st.given[0]), y: round3(st.given[1]),
            projected: [round3(st.point[0]), round3(st.point[1])],
            arcS: round3(st.s), readingQ: round3(st.q),
            tangentDeg: round3(st.theta * 180 / Math.PI),
            projectionResidual: round3(st.residual),
            readingRank: line.readingRank.get(st.index) + 1,
        })),
        assignments: greedy.ok ? line.chars.map((ch, ci) => {
            const sj = greedy.assign[ci];
            const p = getPlacement(line, ci, sj);
            const tc = greedy.trace[ci];
            return {
                pos: ci,
                char: ch,
                isSpace: ch === ' ',
                hasCut: p.ink,
                stationIndex: sj,
                stationNo: sj + 1,
                center: [round3(p.station.given[0]), round3(p.station.given[1])],
                trackPoint: [round3(p.station.point[0]), round3(p.station.point[1])],
                arcS: round3(p.station.s),
                readingQ: round3(p.station.q),
                glyphWidth: round3(p.width),
                widthBox: [round3(tc.containment.lo), round3(tc.containment.hi)],
                containedInterval: tc.containment.interval ? tc.containment.interval.map(round3) : null,
                readingAngleDeg: round3(p.angleDeg),
                anchor: [round3(p.anchor[0]), round3(p.anchor[1])],
                baselineOffset: line.offset,
                penDiameter: line.diameter,
                spacingFromPrevious: tc.spacing ? {
                    requiredCenterArc: round3(tc.spacing.required),
                    actualCenterArc: round3(tc.spacing.actual),
                    margin: round3(tc.spacing.margin),
                } : null,
                strokeCount: p.strokes.length,
                segmentCount: p.segments.length,
            };
        }) : null,
        greedy,
    });

    result.lines.push(serializeLine(line1, phase1));
    if (!phase1.ok) {
        result.status = 'no-solution';
        result.failure = {
            phase: 'line1', lineId: line1.id, pos: phase1.failedAt, char: phase1.char,
            message: `第一行第 ${phase1.failedAt + 1} 位字符 “${phase1.char}” 在逐位择早时无可行站位，按规则扣发清稿。`,
            tried: phase1.considered.filter(c => !c.eligible).map(c => ({ stationNo: c.stationNo, reasons: c.reasons })),
        };
        return result;
    }

    const phase2 = greedyLine(line2, line1, phase1.assign, spec.clearance);
    result.lines.push(serializeLine(line2, phase2));
    if (!phase2.ok) {
        result.status = 'no-solution';
        result.failure = {
            phase: 'line2', lineId: line2.id, pos: phase2.failedAt, char: phase2.char,
            message: `第二行第 ${phase2.failedAt + 1} 位字符 “${phase2.char}” 在第一行已选站位下无满足字距、占位与两行净空的站位，按规则扣发清稿。`,
            tried: phase2.considered.filter(c => !c.eligible).map(c => ({ stationNo: c.stationNo, reasons: c.reasons })),
        };
        return result;
    }

    // 两行全部排全：汇总所有跨线字符对的外缘净空。
    const pairs = [];
    let minGap = Infinity;
    for (let ci = 0; ci < line1.chars.length; ci++) {
        const a = getPlacement(line1, ci, phase1.assign[ci]);
        if (!a.ink)
            continue;
        for (let oci = 0; oci < line2.chars.length; oci++) {
            const b = getPlacement(line2, oci, phase2.assign[oci]);
            if (!b.ink)
                continue;
            const cr = pairEdgeClearance(line1, ci, phase1.assign[ci], line2, oci, phase2.assign[oci], spec.clearance);
            pairs.push({
                line1Pos: ci, line1Char: line1.chars[ci], stationNo1: phase1.assign[ci] + 1,
                line2Pos: oci, line2Char: line2.chars[oci], stationNo2: phase2.assign[oci] + 1,
                minCenterDistance: cr.minCenterDistance === null ? null : round3(cr.minCenterDistance),
                edgeGap: cr.edgeGap === null ? null : round3(cr.edgeGap),
                ok: cr.ok,
                closest: cr.closest ? { p1: cr.closest.p1.map(round3), p2: cr.closest.p2.map(round3) } : null,
            });
            if (cr.edgeGap !== null && cr.edgeGap < minGap)
                minGap = cr.edgeGap;
        }
    }
    result.clearanceReport = {
        required: spec.clearance,
        minEdgeGap: minGap === Infinity ? null : round3(minGap),
        margin: minGap === Infinity ? null : round3(minGap - spec.clearance),
        allPass: pairs.every(p => p.ok),
        pairs,
    };
    result.placedCount = {
        line1: line1.chars.length, line2: line2.chars.length,
        inkChars: result.lines.flatMap(l => l.assignments).filter(a => a.hasCut).length,
        spaces: result.lines.flatMap(l => l.assignments).filter(a => a.isSpace).length,
    };
    return result;
}

export function round3(v) {
    return Math.round(v * 1000) / 1000;
}
