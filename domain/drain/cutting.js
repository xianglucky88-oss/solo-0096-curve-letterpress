import { EPS, pointAt, pointEq, cumulative, pointOnPolyline } from './geometry.js';

// 合并同一笔道上的候选开区间；重叠或相接的开区间并为一段。
function mergeIntervals(intervals) {
    const sorted = intervals.map(v => [v.t0, v.t1]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [lo, hi] of sorted) {
        const last = merged.at(-1);
        if (last && lo <= last[1] + EPS)
            last[1] = Math.max(last[1], hi);
        else
            merged.push([lo, hi]);
    }
    return merged;
}

const insideOpen = (t, lo, hi) => t > lo + EPS && t < hi - EPS;

// 只移除开区间内部；区间端点保留，除非该端点也落在另一个所选开区间内。
// 返回余条片段 points（含全部内部顶点），并在 nodes 上登记保留的切口边界。
function cutStroke(stroke, intervals) {
    const acc = cumulative(stroke.points);
    const marks = stroke.points.map((p, i) => ({ t: acc[i], p: p.slice(), vertex: true }));
    for (const [lo, hi] of intervals) {
        marks.push({ t: Math.max(0, Math.min(acc.at(-1), lo)), p: pointAt(stroke.points, lo), vertex: false });
        marks.push({ t: Math.max(0, Math.min(acc.at(-1), hi)), p: pointAt(stroke.points, hi), vertex: false });
    }
    marks.sort((a, b) => a.t - b.t);
    const unique = [];
    for (const m of marks)
        if (!unique.length || Math.abs(unique.at(-1).t - m.t) > EPS || !pointEq(unique.at(-1).p, m.p))
            unique.push(m);
    // 存活 = 不落在任何开区间内部（边界点存活）。
    const alive = m => !intervals.some(([lo, hi]) => insideOpen(m.t, lo, hi));
    const isBoundary = m => !m.vertex && alive(m) && intervals.some(([lo, hi]) => Math.abs(m.t - lo) <= EPS || Math.abs(m.t - hi) <= EPS);
    const nodes = unique.filter(isBoundary).map(m => m.p);

    // 依次连接相邻存活点；跨过一个切口区间时断开，但区间两端点各自保留。
    const fragments = [];
    let current = [];
    for (let i = 0; i < unique.length; i++) {
        const m = unique[i];
        if (!alive(m)) {
            if (current.length) { fragments.push(current); current = []; }
            continue;
        }
        if (current.length) {
            const prev = unique[i - 1];
            const gapBetween = intervals.some(([lo, hi]) => m.t > lo + EPS && prev.t < hi - EPS && !(Math.abs(prev.t - m.t) <= EPS));
            if (gapBetween) { fragments.push(current); current = []; }
        }
        current.push(m.p);
    }
    if (current.length) fragments.push(current);
    return fragments
        .map(points => points.filter((p, i) => i === 0 || !pointEq(p, points[i - 1])))
        .filter(points => points.length >= 2)
        .map(points => ({
            strip: stroke.strip,
            line: stroke.line,
            points,
            nodes: nodes.filter(node => pointEq(points[0], node) || pointEq(points.at(-1), node)),
        }));
}

// 应用所选缺口，返回余条（折线片段 + 保留的切口边界孤立端点）。
export function remainingStrips(model, selected) {
    const chosen = new Set(selected);
    const out = [];
    model.strips.forEach((strip, si) => {
        strip.strokes.forEach((stroke, li) => {
            const hit = model.gaps.filter(g => chosen.has(g.id) && g.strip === si && g.line === li);
            if (!hit.length) {
                out.push({ strip: si, line: li, points: stroke.points.map(p => p.slice()), nodes: [] });
                return;
            }
            out.push(...cutStroke(stroke, mergeIntervals(hit)));
        });
    });
    return out;
}

// 按实交接合：余条端点、折角或保留切口端点相接即归入同一连通部分。
export function components(strips) {
    const parent = strips.map((_, i) => i);
    const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const terminals = s => [s.points[0], s.points.at(-1), ...(s.nodes ?? [])];
    const touch = (a, b) => terminals(a).some(p => terminals(b).some(q => pointEq(p, q)));
    for (let i = 0; i < strips.length; i++)
        for (let j = i + 1; j < strips.length; j++)
            if (touch(strips[i], strips[j]))
                parent[find(j)] = find(i);
    const groups = new Map();
    strips.forEach((s, i) => {
        const root = find(i);
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(i);
    });
    return [...groups.values()].map(ids => ids.map(i => strips[i]));
}

// 每个连通部分须含固定点，且固定点未被切掉。
export function fixingReport(model, groups) {
    const holds = (part, fp) => pointOnPolyline(fp, part.points) || (part.nodes ?? []).some(p => pointEq(p, fp));
    return groups.map(group => ({
        parts: group,
        hasFix: group.some(part => model.fixings.some(f => holds(part, f.point))),
    }));
}
