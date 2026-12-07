import { requireThat, finite, sequence, integer } from '../guard.js';
import { paramAt, cumulative, pointEq, segmentLength } from './geometry.js';

const pair = (value, label) => sequence(value, 2, 2, label).map(v => finite(v, -100000, 100000, label));

function parseStrips(raw) {
    const entries = sequence(raw.strips, 1, 400, '挡水条');
    return entries.map((entry, si) => {
        requireThat(entry && Array.isArray(entry.points), `挡水条 ${si + 1} 缺少笔道点列。`);
        const lines = sequence(entry.points, 1, 200, `挡水条 ${si + 1} 笔道`).map(line =>
            sequence(line, 2, 200, `挡水条 ${si + 1} 笔道点`).map(p => pair(p, '笔道坐标')));
        const strokes = lines.map((points, li) => ({ strip: si, line: li, points, acc: cumulative(points), length: segmentLength(points) }));
        return { id: si, label: entry.label ?? `条${si + 1}`, points: lines, strokes };
    });
}

function parseFixings(raw, strips) {
    const entries = sequence(raw.fixings ?? [], 0, 200, '材料固定点');
    return entries.map((p, i) => {
        const point = pair(p, '固定点');
        const on = strips.find(strip => strip.strokes.some(stroke => paramAt(stroke.points, point) !== null));
        requireThat(on, `固定点 ${i + 1} 须落在某条挡水笔道上。`);
        return { point, strip: on.id };
    });
}

function parseGaps(raw, strips) {
    const entries = sequence(raw.gaps ?? [], 0, 200, '缺口候选');
    return entries.map((entry, gi) => {
        requireThat(entry && typeof entry === 'object', `缺口候选 ${gi + 1} 无效。`);
        const strip = strips[integer(entry.strip, 1, strips.length, '候选条号') - 1];
        const line = integer(entry.line, 1, strip.strokes.length, '候选笔道号') - 1;
        const stroke = strip.strokes[line];
        const from = pair(entry.from, '原笔道起点');
        const to = pair(entry.to, '原笔道终点');
        const t0 = paramAt(stroke.points, from);
        const t1 = paramAt(stroke.points, to);
        requireThat(t0 !== null, `候选 ${gi + 1} 的原笔道起点不在指定笔道上。`);
        requireThat(t1 !== null, `候选 ${gi + 1} 的原笔道终点不在指定笔道上。`);
        requireThat(t1 > t0 + 1e-9, `候选 ${gi + 1} 的笔道终点须晚于起点。`);
        const cost = finite(entry.cost, 0, 100000, '候选代价');
        return { id: gi, code: gi + 1, strip: strip.id, line, from, to, t0, t1, length: t1 - t0, cost };
    });
}

function parseTrial(raw) {
    const trial = raw.trial;
    requireThat(trial && typeof trial === 'object', '试水单缺少 trial。');
    const inject = sequence(trial.inject, 1, 50, '注水点').map(p => pair(p, '注水点'));
    const exits = sequence(trial.exits ?? [], 0, 50, '出板口').map(p => pair(p, '出板口'));
    const forbid = sequence(trial.forbid ?? [], 0, 50, '禁水槽位').map(p => pair(p, '禁水槽位'));
    const known = [...inject, ...exits, ...forbid];
    const internal = [];
    const channels = sequence(trial.channels ?? [], 0, 400, '定向试水槽').map((c, i) => {
        requireThat(c && Array.isArray(c.points) && c.points.length >= 2, `定向试水槽 ${i + 1} 须给坐标折线。`);
        const points = c.points.map(p => pair(p, '试水槽坐标'));
        const start = points[0], end = points.at(-1);
        // 端点须是注水点、出板口、禁水槽位，或连通它们的中间槽位。
        for (const node of [start, end])
            if (!known.some(n => pointEq(n, node)) && !internal.some(n => pointEq(n, node)))
                internal.push(node);
        return { id: i, points, from: start, to: end };
    });
    const kindOf = point => {
        if (inject.some(p => pointEq(p, point))) return 'inject';
        if (exits.some(p => pointEq(p, point))) return 'exit';
        if (forbid.some(p => pointEq(p, point))) return 'forbid';
        return 'internal';
    };
    return { inject, exits, forbid, internal, channels, kindOf };
}

export function drainInput(raw) {
    requireThat(raw && raw.version === 1, '仅接受 version=1 的排水素材。');
    const strips = parseStrips(raw);
    const fixings = parseFixings(raw, strips);
    const gaps = parseGaps(raw, strips);
    const trial = parseTrial(raw);
    const maxCuts = integer(raw.maxCuts ?? 12, 0, 12, '缺口上限');
    // 固定点不得切掉：命中候选开区间的固定点使该候选永久不可选。
    const forbiddenByFixing = gaps.filter(gap => fixings.some(f => {
        if (f.strip !== gap.strip) return false;
        const t = paramAt(strips[gap.strip].strokes[gap.line].points, f.point);
        return t !== null && t > gap.t0 + 1e-9 && t < gap.t1 - 1e-9;
    })).map(g => g.id);
    return { strips, fixings, gaps, trial, maxCuts, forbiddenByFixing };
}
