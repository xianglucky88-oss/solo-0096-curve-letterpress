import { frame } from '../bounds.js';
import { polyline, circle, line, text, xml } from '../svg.js';
import { pointAt } from './geometry.js';

const INK = '#292b51';       // 余条笔道
const CUT = '#a24037';       // 实切缺口
const CANDIDATE = '#b07a2b'; // 候选缺口
const FIX = '#2f6d4f';       // 固定点
const WET = '#2f6fb0';       // 湿槽
const DRY = '#9aa0a6';       // 阻塞槽
const FORBID = '#7d3b86';    // 禁区
const EXIT = '#2f8f5b';      // 出板口

function allPoints(result) {
    const pts = [];
    for (const s of result.model.strips)
        for (const line of s.points) pts.push(...line);
    for (const f of result.model.fixings) pts.push(f.point);
    for (const c of result.model.trial.channels) pts.push(...c.points);
    return pts;
}

function baseFrame(result, extra = []) {
    return frame([...allPoints(result), ...extra], 18);
}

function drawStrips(result, box, { selectedOnly = false } = {}) {
    const chosen = new Set(result.selected);
    let body = '';
    result.model.strips.forEach(strip => {
        for (const line of strip.points)
            body += polyline(line, INK, 2.4);
    });
    result.model.gaps.forEach(gap => {
        const stroke = result.model.strips[gap.strip].strokes[gap.line];
        const a = pointAt(stroke.points, gap.t0), b = pointAt(stroke.points, gap.t1);
        const picked = chosen.has(gap.id);
        if (selectedOnly && !picked) return;
        body += line(a[0], a[1], b[0], b[1], picked ? CUT : CANDIDATE, picked ? 3.4 : 2);
        if (!selectedOnly) {
            const mid = pointAt(stroke.points, (gap.t0 + gap.t1) / 2);
            body += text(mid[0] + 4, mid[1] - 6, `#${gap.code} 代价${gap.cost}`, picked ? CUT : CANDIDATE);
        }
        body += circle(a[0], a[1], 2.2, picked ? CUT : CANDIDATE) + circle(b[0], b[1], 2.2, picked ? CUT : CANDIDATE);
    });
    for (const f of result.model.fixings)
        body += circle(f.point[0], f.point[1], 3.6, FIX) + text(f.point[0] + 5, f.point[1] - 6, '固定点', FIX);
    return body;
}

// 候选稿：字位、原笔道起止、代价，外加材料固定点。
export function candidateSvg(result) {
    const box = baseFrame(result);
    const body = drawStrips(result, box);
    return { svg: wrap(box, body, '挡水条排水候选稿') };
}

// 实切稿：定稿挡水条、实际移除的开区间与固定点。
export function cuttingSvg(result) {
    const box = baseFrame(result);
    const body = drawStrips(result, box, { selectedOnly: true });
    return { svg: wrap(box, body, '挡水条实切稿') };
}

// 试水图：按注水点看同版湿槽与阻塞位置。
export function trialSvg(result, injectionIndex = 0) {
    const box = baseFrame(result);
    const flood = result.trial?.floods?.[injectionIndex];
    const evaluated = result.trial?.evaluated ?? [];
    const wetIds = new Set((flood?.wetChannels ?? []).map(c => c.id));
    let body = drawStrips(result, box, { selectedOnly: true });
    for (const channel of evaluated) {
        const wet = wetIds.has(channel.id);
        body += polyline(channel.points, wet ? WET : DRY, wet ? 3 : 1.6);
        if (channel.blocked) {
            const mid = channel.points[Math.floor(channel.points.length / 2)];
            body += text(mid[0] + 4, mid[1] + 12, '阻塞', DRY);
        }
    }
    const t = result.model.trial;
    t.forbid.forEach(p => { body += square(p, FORBID) + text(p[0] + 5, p[1] + 16, '禁区', FORBID); });
    t.exits.forEach(p => { body += circle(p[0], p[1], 4, EXIT) + text(p[0] + 6, p[1] - 6, '出板口', EXIT); });
    t.inject.forEach((p, i) => { body += circle(p[0], p[1], 4, i === injectionIndex ? WET : INK) + text(p[0] + 6, p[1] + 4, `注水${i + 1}`, i === injectionIndex ? WET : INK); });
    return { svg: wrap(box, body, `试水图 · 注水点 ${injectionIndex + 1}`) };
}

function square(p, color) {
    return `<rect x="${p[0] - 4}" y="${p[1] - 4}" width="8" height="8" fill="${color}"/>`;
}

function wrap(box, body, label) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" role="img" aria-label="${xml(label)}">${body}</svg>`;
}
