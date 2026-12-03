import { flatten } from './bezier.js';
import { lerp, magnitude } from './vector.js';
export function arclength(beziers) {
    const points = beziers.flatMap((curve, i) => flatten(curve).slice(i ? 1 : 0));
    let total = 0;
    const edges = [];
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], len = magnitude(a, b);
        if (!len)
            continue;
        edges.push({ a, b, start: total, end: total + len });
        total += len;
    }
    return { points, edges, total };
}
export function locate(path, travel) {
    const s = Math.max(0, Math.min(path.total, travel));
    let l = 0, r = path.edges.length - 1;
    while (l < r) {
        const m = (l + r) >> 1;
        if (path.edges[m].end <= s)
            l = m + 1;
        else
            r = m;
    }
    const { a, b, start, end } = path.edges[l];
    return { point: lerp(a, b, (s - start) / (end - start)), angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}
