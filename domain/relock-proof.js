import { polyline, circle, text } from './svg.js';
import { locate } from './arclength.js';
import { frame } from './bounds.js';

function arcPoints(path, start, end) {
    let a = Math.max(0, Math.min(path.total, start));
    let b = Math.max(0, Math.min(path.total, end));
    if (a > b)
        [a, b] = [b, a];
    const points = [locate(path, a).point];
    for (const edge of path.edges) {
        if (edge.end <= a + 1e-8 || edge.start >= b - 1e-8)
            continue;
        if (edge.start > a + 1e-8)
            points.push(edge.a);
        if (edge.end < b - 1e-8)
            points.push(edge.b);
    }
    points.push(locate(path, b).point);
    return points.filter((point, i) => i === 0 || Math.hypot(point[0] - points[i - 1][0], point[1] - points[i - 1][1]) > 1e-8);
}

function cross(x, y, color, size = 6) {
    return `<line x1="${x - size}" y1="${y - size}" x2="${x + size}" y2="${y + size}" stroke="${color}" stroke-width="2"/>`
        + `<line x1="${x - size}" y1="${y + size}" x2="${x + size}" y2="${y - size}" stroke="${color}" stroke-width="2"/>`;
}

export function relockProof(r, relock, { selected = null } = {}) {
    const letters = relock.letters || [];
    const all = letters.flatMap(letter => letter.lines.flat());
    const box = frame([...r.path.points, ...all], 34);
    let body = polyline(r.path.points, '#96929f', 1.1);

    for (const [a, b] of r.available) {
        const middle = r.path.edges.filter(e => e.end > a && e.end < b).map(e => e.b);
        body += polyline([locate(r.path, a).point, ...middle, locate(r.path, b).point], '#8fa599', 2);
    }

    for (const pin of relock.pins) {
        const u = Math.min(pin.a, pin.b);
        const v = Math.max(pin.a, pin.b);
        const centerU = relock.centers?.[u] ?? relock.lockOnlyCenters?.[u];
        const centerV = relock.centers?.[v] ?? relock.lockOnlyCenters?.[v];
        if (centerU == null || centerV == null)
            continue;
        const points = arcPoints(r.path, centerU, centerV);
        body += polyline(points, pin.satisfied ? '#2f7d5b' : '#b45309', 3.2).replace('<polyline ', '<polyline stroke-dasharray="8 6" ');
        const mid = locate(r.path, (centerU + centerV) / 2).point;
        body += text(mid[0] + 8, mid[1] - 10, `${pin.id}: ${pin.actual?.toFixed(1)}/${pin.min}-${pin.max}`, pin.satisfied ? '#2f7d5b' : '#b45309');
    }

    for (const lock of relock.locks) {
        body += cross(lock.x, lock.y, '#a24037', 7);
        lock.candidates.forEach((candidate, i) => {
            body += circle(candidate.point[0], candidate.point[1], 3.2, '#d97706');
            body += text(candidate.point[0] + 9, candidate.point[1] - 12 - i * 13, `s=${candidate.s.toFixed(1)}`, '#9a5b00');
        });
        if (!lock.candidates.length)
            body += text(lock.x + 9, lock.y - 12, `孔 ${lock.index + 1} 无吸附`, '#a24037');
    }

    for (const letter of letters) {
        const active = letter.index === selected;
        const tint = active ? '#a24037' : relock.solved ? '#292b51' : '#7a3b2e';
        body += letter.lines.map(line => polyline(line, tint, active ? 3 : 2)).join('');
        if (active) {
            body += circle(...letter.anchor, 3, '#a24037') + text(letter.anchor[0] + 5, letter.anchor[1] + 19, letter.index + 1, '#a24037');
        }
    }

    const label = relock.solved ? '改线锁孔可行诊样' : `改线锁孔诊样：${relock.status}`;
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" role="img" aria-label="${label}">${body}</svg>` };
}
