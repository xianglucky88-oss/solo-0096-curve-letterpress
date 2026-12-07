// 挡水条排水几何：坐标、折线段、弧长参数与接触判定。
// 端点或折角接触也算相交（试水时接触即堵）。
export const EPS = 1e-7;

export function pointEq(a, b) {
    return Math.abs(a[0] - b[0]) <= EPS && Math.abs(a[1] - b[1]) <= EPS;
}

export function add(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
export function sub(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
export function scale(a, k) { return [a[0] * k, a[1] * k]; }
export function dot(a, b) { return a[0] * b[0] + a[1] * b[1]; }
export function cross(a, b) { return a[0] * b[1] - a[1] * b[0]; }

export function segmentLength(polyline) {
    let total = 0;
    for (let i = 0; i < polyline.length - 1; i++)
        total += Math.hypot(polyline[i + 1][0] - polyline[i][0], polyline[i + 1][1] - polyline[i][1]);
    return total;
}

// 累计长度参数（0..length），返回各顶点对应的累计值。
export function cumulative(polyline) {
    const acc = [0];
    for (let i = 1; i < polyline.length; i++)
        acc.push(acc[i - 1] + Math.hypot(polyline[i][0] - polyline[i - 1][0], polyline[i][1] - polyline[i - 1][1]));
    return acc;
}

// 折线上某点的累计弧长参数；点不在折线上时返回 null。
export function paramAt(polyline, point) {
    const acc = cumulative(polyline);
    for (let i = 0; i < polyline.length - 1; i++) {
        const a = polyline[i], b = polyline[i + 1];
        const ab = sub(b, a), ap = sub(point, a);
        const len = Math.hypot(ab[0], ab[1]);
        if (len <= EPS) {
            if (pointEq(point, a)) return acc[i];
            continue;
        }
        const u = dot(ap, ab) / (len * len);
        if (u >= -EPS && u <= 1 + EPS && Math.abs(cross(ab, ap)) <= EPS * Math.max(1, len))
            return acc[i] + Math.min(1, Math.max(0, u)) * len;
    }
    return pointEq(point, polyline.at(-1)) ? acc.at(-1) : null;
}

// 累计弧长参数处的坐标。
export function pointAt(polyline, target) {
    const acc = cumulative(polyline);
    if (target <= 0) return polyline[0].slice();
    if (target >= acc.at(-1)) return polyline.at(-1).slice();
    for (let i = 0; i < polyline.length - 1; i++) {
        if (target <= acc[i + 1] || i === polyline.length - 2) {
            const a = polyline[i], b = polyline[i + 1];
            const span = acc[i + 1] - acc[i] || 1;
            const u = (target - acc[i]) / span;
            return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
        }
    }
    return polyline.at(-1).slice();
}

// 点是否落在某线段上（含端点）。
export function pointOnSegment(p, a, b) {
    const ab = sub(b, a), ap = sub(p, a);
    if (Math.abs(cross(ab, ap)) > EPS * Math.max(1, Math.hypot(ab[0], ab[1]))) return false;
    return dot(sub(p, a), sub(p, b)) <= EPS;
}

function orient(a, b, c) { return cross(sub(b, a), sub(c, a)); }

// 点是否落在折线任意一段（含折线顶点）上。
export function pointOnPolyline(p, polyline) {
    for (let i = 0; i < polyline.length - 1; i++)
        if (pointOnSegment(p, polyline[i], polyline[i + 1])) return true;
    return polyline.length === 1 && pointEq(p, polyline[0]);
}

// 槽在接触点处的方向向量（取包含该点的那一段；点为槽顶点时用两侧方向之和）。
function channelDirectionAt(channel, p) {
    for (let i = 0; i < channel.length - 1; i++) {
        const a = channel[i], b = channel[i + 1];
        if (pointOnSegment(p, a, b)) {
            const ab = sub(b, a);
            const len = Math.hypot(ab[0], ab[1]) || 1;
            return scale(ab, 1 / len);
        }
    }
    return [0, 0];
}

// 余条在保留端点处的材料方向（相邻片段的切线）。
function stripTangentAt(strip, node) {
    for (let i = 0; i < strip.points.length - 1; i++) {
        const a = strip.points[i], b = strip.points[i + 1];
        if (pointOnSegment(node, a, b)) {
            const ab = sub(b, a);
            const len = Math.hypot(ab[0], ab[1]) || 1;
            return scale(ab, 1 / len);
        }
    }
    return null;
}

// 两线段是否相交（含端点接触、折角接触、共线重叠）。
export function segmentsIntersect(a, b, c, d) {
    const degAB = pointEq(a, b), degCD = pointEq(c, d);
    if (degAB && degCD) return pointEq(a, c);
    if (degAB) return pointOnSegment(a, c, d);
    if (degCD) return pointOnSegment(c, a, b);
    const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
    const tol = EPS;
    if (((o1 > tol && o2 < -tol) || (o1 < -tol && o2 > tol)) && ((o3 > tol && o4 < -tol) || (o3 < -tol && o4 > tol)))
        return true;
    if (Math.abs(o1) <= tol && pointOnSegment(c, a, b)) return true;
    if (Math.abs(o2) <= tol && pointOnSegment(d, a, b)) return true;
    if (Math.abs(o3) <= tol && pointOnSegment(a, c, d)) return true;
    if (Math.abs(o4) <= tol && pointOnSegment(b, c, d)) return true;
    return false;
}

// 折线 A 是否与折线 B 有任何接触（含端点/折角）。
export function polylinesIntersect(a, b) {
    for (let i = 0; i < a.length - 1; i++)
        for (let j = 0; j < b.length - 1; j++)
            if (segmentsIntersect(a[i], a[i + 1], b[j], b[j + 1])) return true;
    return false;
}

// 一条定向槽（折线）是否被某条余条挡住：整槽不得有任何接触。
// 余条保留下来的切口边界端点同样挡水；但槽沿笔道方向穿过开区间时，
// 只是经过边界点而不接触材料实体，不挡（横向或折角接触才堵）。
export function channelBlocked(channel, strips) {
    for (const strip of strips) {
        if (polylinesIntersect(channel, strip.points)) return true;
        for (const node of strip.nodes ?? []) {
            if (!pointOnPolyline(node, channel)) continue;
            const tangent = stripTangentAt(strip, node);
            if (!tangent) { if (pointOnPolyline(node, channel)) return true; continue; }
            const dir = channelDirectionAt(channel, node);
            // 槽方向与笔道切线平行（共线穿过开口）不堵；其余接触（横向/折角）即堵。
            if (Math.abs(cross(dir, tangent)) > EPS) return true;
        }
    }
    return false;
}
