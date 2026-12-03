import { lerp, magnitude } from './vector.js';
export function split(points) {
    const [a, b, c, d] = points, m = lerp(a, b, .5), n = lerp(b, c, .5), o = lerp(c, d, .5), l = lerp(m, n, .5), r = lerp(n, o, .5), mid = lerp(l, r, .5);
    return [[a, m, l, mid], [mid, r, o, d]];
}
export function flatten(points, tolerance = .10, maxDepth = 15) {
    const out = [points[0]];
    function project(curve, depth) {
        const [a, b, c, d] = curve;
        if (depth === maxDepth || magnitude(a, b) + magnitude(b, c) + magnitude(c, d) - magnitude(a, d) <= tolerance) {
            out.push(d);
            return;
        }
        const [left, right] = split(curve);
        project(left, depth + 1);
        project(right, depth + 1);
    }
    project(points, 0);
    return out;
}
