// 单线字形线网：折点、端点、真实交点分边；近线不焊接，正长度重叠退回。
const KEY_PRECISION = 9;
const POINT_EPS = 1e-7;
const PARAM_EPS = 1e-9;
export const OVERLAP_EPS = 1e-5;
export const MAX_WIRE_EDGES = 60;

export function resolveEdgeLimit(value) {
    const requested = Number(value ?? MAX_WIRE_EDGES);
    if (!Number.isInteger(requested) || requested < 1)
        throw new Error(`线网上限须为正整数。`);
    return Math.min(MAX_WIRE_EDGES, requested);
}

export const roundCoordinate = value => Math.round(value * 1e9) / 1e9;
export const canonicalPoint = point => [roundCoordinate(point[0]), roundCoordinate(point[1])];
export const nodeKey = point => `${point[0].toFixed(KEY_PRECISION)}|${point[1].toFixed(KEY_PRECISION)}`;
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

export function pointOnSegment(point, a, b) {
    const ab = subtract(b, a);
    const ap = subtract(point, a);
    const tolerance = POINT_EPS * (1 + Math.hypot(ab[0], ab[1]));
    return Math.abs(cross(ab, ap)) <= tolerance
        && point[0] >= Math.min(a[0], b[0]) - POINT_EPS
        && point[0] <= Math.max(a[0], b[0]) + POINT_EPS
        && point[1] >= Math.min(a[1], b[1]) - POINT_EPS
        && point[1] <= Math.max(a[1], b[1]) + POINT_EPS;
}

function parameterOnSegment(point, a, b) {
    const ab = subtract(b, a);
    const lengthSquared = dot(ab, ab);
    if (lengthSquared < 1e-18)
        return 0;
    return Math.max(0, Math.min(1, dot(subtract(point, a), ab) / lengthSquared));
}

// 返回真实交点及在两条线段上的参数。端点接触与内部穿越都属于分边节点；
// 距离很近但不相交的线段不会产生结果。
export function intersectSegments(a, b, c, d) {
    const r = subtract(b, a);
    const s = subtract(d, c);
    const q = subtract(c, a);
    const denominator = cross(r, s);
    const lengthR = Math.hypot(r[0], r[1]);
    const lengthS = Math.hypot(s[0], s[1]);
    const parallelTolerance = 1e-10 * Math.max(1, lengthR * lengthS);

    if (Math.abs(denominator) > parallelTolerance) {
        const t = cross(q, s) / denominator;
        const u = cross(q, r) / denominator;
        if (t >= -PARAM_EPS && t <= 1 + PARAM_EPS && u >= -PARAM_EPS && u <= 1 + PARAM_EPS) {
            const tc = Math.max(0, Math.min(1, t));
            const uc = Math.max(0, Math.min(1, u));
            const point = [a[0] + r[0] * tc, a[1] + r[1] * tc];
            const interior = tc > PARAM_EPS && tc < 1 - PARAM_EPS && uc > PARAM_EPS && uc < 1 - PARAM_EPS;
            return { point, t: tc, u: uc, kind: interior ? 'crossing' : 'endpoint' };
        }
    }

    const contacts = [
        { point: c, t: parameterOnSegment(c, a, b), u: 0 },
        { point: d, t: parameterOnSegment(d, a, b), u: 1 },
        { point: a, t: 0, u: parameterOnSegment(a, c, d) },
        { point: b, t: 1, u: parameterOnSegment(b, c, d) },
    ];
    for (const contact of contacts) {
        if (pointOnSegment(contact.point, a, b) && pointOnSegment(contact.point, c, d))
            return { ...contact, kind: 'endpoint' };
    }
    return null;
}

function ownerPosition(owner) {
    return {
        charIndex: owner.charIndex,
        ordinal: owner.ordinal,
        char: owner.char,
        startArc: owner.startArc ?? null,
        endArc: owner.endArc ?? null,
        span: owner.span ?? null,
    };
}

// 检测正长度共线重叠。仅端点相触的长度为零，不属于重叠。
export function findOverlaps(segments) {
    const overlaps = [];
    for (let i = 0; i < segments.length; i++) {
        for (let j = i + 1; j < segments.length; j++) {
            const first = segments[i], second = segments[j];
            const r = subtract(first.b, first.a);
            const s = subtract(second.b, second.a);
            const lengthR = Math.hypot(r[0], r[1]);
            const lengthS = Math.hypot(s[0], s[1]);
            if (lengthR < 1e-9 || lengthS < 1e-9)
                continue;
            const denominator = cross(r, s);
            if (Math.abs(denominator) > 1e-9 * lengthR * lengthS)
                continue;
            const distanceToLine = Math.abs(cross(r, subtract(second.a, first.a))) / lengthR;
            if (distanceToLine > POINT_EPS)
                continue;

            const tc = dot(subtract(second.a, first.a), r) / (lengthR * lengthR);
            const td = dot(subtract(second.b, first.a), r) / (lengthR * lengthR);
            const low = Math.max(0, Math.min(tc, td));
            const high = Math.min(1, Math.max(tc, td));
            const overlapLength = (high - low) * lengthR;
            if (overlapLength <= OVERLAP_EPS)
                continue;

            const middleT = (low + high) / 2;
            overlaps.push({
                code: 'OVERLAP',
                message: `线段重叠并退回：字位 #${first.owner?.ordinal ?? '?'} ${first.owner?.char ?? '?'} 与 #${second.owner?.ordinal ?? '?'} ${second.owner?.char ?? '?'}（重叠长度 ${overlapLength.toFixed(3)}）`,
                length: overlapLength,
                point: [first.a[0] + r[0] * middleT, first.a[1] + r[1] * middleT],
                positions: [ownerPosition(first.owner ?? {}), ownerPosition(second.owner ?? {})],
                segmentIds: [first.id, second.id],
            });
        }
    }
    return overlaps;
}

function dedupeSplits(splits) {
    const sorted = [...splits].sort((a, b) => a.t - b.t);
    const result = [];
    for (const split of sorted) {
        const last = result.at(-1);
        if (last && Math.abs(split.t - last.t) <= PARAM_EPS) {
            last.point = canonicalPoint(last.point);
            continue;
        }
        result.push({ t: split.t, point: canonicalPoint(split.point) });
    }
    return result;
}

export function buildWireNetwork(letters, { maxEdges = 60 } = {}) {
    const rawSegments = [];
    for (const letter of letters) {
        if (!letter.lines || letter.lines.length === 0)
            continue;
        letter.lines.forEach((line, stroke) => {
            for (let part = 1; part < line.length; part++) {
                const a = line[part - 1];
                const b = line[part];
                const length = distance(a, b);
                if (length < 1e-9)
                    continue;
                const owner = {
                    charIndex: letter.index,
                    ordinal: letter.index + 1,
                    char: letter.char,
                    startArc: letter.start,
                    endArc: letter.end,
                    span: letter.span,
                    stroke,
                    part: part - 1,
                };
                rawSegments.push({
                    id: `R${String(rawSegments.length + 1).padStart(3, '0')}`,
                    a: [...a], b: [...b], length, owner,
                    splits: [
                        { t: 0, point: canonicalPoint(a) },
                        { t: 1, point: canonicalPoint(b) },
                    ],
                });
            }
        });
    }

    const overlaps = findOverlaps(rawSegments);
    const intersections = [];
    for (let i = 0; i < rawSegments.length; i++) {
        for (let j = i + 1; j < rawSegments.length; j++) {
            const first = rawSegments[i], second = rawSegments[j];
            const hit = intersectSegments(first.a, first.b, second.a, second.b);
            if (!hit)
                continue;
            first.splits.push({ t: hit.t, point: hit.point });
            second.splits.push({ t: hit.u, point: hit.point });
            intersections.push({
                point: canonicalPoint(hit.point),
                kind: hit.kind,
                segments: [first.id, second.id],
                positions: [ownerPosition(first.owner), ownerPosition(second.owner)],
            });
        }
    }

    const nodePoints = new Map();
    const intervalRecords = [];
    for (const segment of rawSegments) {
        const splits = dedupeSplits(segment.splits);
        for (let i = 1; i < splits.length; i++) {
            const start = splits[i - 1].point;
            const end = splits[i].point;
            if (distance(start, end) < 1e-8)
                continue;
            const startKey = nodeKey(start), endKey = nodeKey(end);
            nodePoints.set(startKey, start);
            nodePoints.set(endKey, end);
            intervalRecords.push({ segment, start, end, startKey, endKey });
        }
    }

    const nodes = [...nodePoints.entries()]
        .map(([key, point]) => ({ key, point }))
        .sort((a, b) => a.point[0] - b.point[0] || a.point[1] - b.point[1]);
    const nodeIdByKey = new Map(nodes.map((node, index) => [node.key, `N${String(index + 1).padStart(3, '0')}`]));
    const nodeById = new Map(nodes.map(node => [nodeIdByKey.get(node.key), { id: nodeIdByKey.get(node.key), point: node.point }]));

    const edges = intervalRecords.map((record, index) => {
        const { segment, start, end } = record;
        let first = nodeById.get(nodeIdByKey.get(record.startKey));
        let second = nodeById.get(nodeIdByKey.get(record.endKey));
        if (first.id > second.id)
            [first, second] = [second, first];
        return {
            id: `E${String(index + 1).padStart(3, '0')}`,
            a: first.id,
            b: second.id,
            length: distance(first.point, second.point),
            geometry: [first.point, second.point],
            refs: [{ ...ownerPosition(segment.owner), stroke: segment.owner.stroke, part: segment.owner.part, rawSegment: segment.id }],
        };
    });

    const degree = new Map();
    for (const edge of edges) {
        degree.set(edge.a, (degree.get(edge.a) ?? 0) + 1);
        degree.set(edge.b, (degree.get(edge.b) ?? 0) + 1);
    }
    const nodeOutput = [...nodeById.values()].map(node => ({ ...node, degree: degree.get(node.id) ?? 0 }));
    const issues = [...overlaps];
    if (edges.length > maxEdges) {
        issues.push({
            code: 'EDGE_LIMIT',
            message: `非空格字线网分边后为 ${edges.length} 条，超过工单上限 ${maxEdges} 条。`,
            count: edges.length,
            limit: maxEdges,
        });
    }

    return {
        kind: 'glyph-network',
        nodes: nodeOutput,
        edges,
        rawSegmentCount: rawSegments.length,
        intersectionCount: intersections.length,
        intersections,
        overlaps,
        issues,
        maxEdges,
    };
}

// 工单也可直接提供已经分好边的实物线网；仍检查引用、长度和正长度重叠。
export function normalizeExplicitNetwork(input, { maxEdges = 60 } = {}) {
    if (!input || !Array.isArray(input.nodes) || !Array.isArray(input.edges))
        throw new Error('显式线网须包含 nodes 与 edges 数组。');
    const nodes = new Map();
    for (const rawNode of input.nodes) {
        const point = rawNode.point ?? rawNode.coordinates ?? rawNode;
        if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1]))
            throw new Error(`线网节点 ${rawNode.id ?? '?'} 坐标无效。`);
        const id = String(rawNode.id);
        if (nodes.has(id))
            throw new Error(`线网节点编号重复：${id}`);
        nodes.set(id, { id, point: canonicalPoint(point), degree: 0 });
    }
    const edges = [];
    const rawSegments = [];
    for (const rawEdge of input.edges) {
        const id = String(rawEdge.id);
        if (edges.some(edge => edge.id === id))
            throw new Error(`实物边编号重复：${id}`);
        const a = nodes.get(String(rawEdge.a));
        const b = nodes.get(String(rawEdge.b));
        if (!a || !b)
            throw new Error(`实物边 ${id} 引用了不存在的端点。`);
        if (a.id === b.id)
            throw new Error(`实物边 ${id} 是零长自环。`);
        const geometry = [a.point, b.point];
        const length = Number.isFinite(rawEdge.length) ? rawEdge.length : distance(a.point, b.point);
        if (!(length > 0))
            throw new Error(`实物边 ${id} 长度必须为正数。`);
        const refs = Array.isArray(rawEdge.refs) ? rawEdge.refs : (rawEdge.charIndex != null || rawEdge.char ? [{
            charIndex: rawEdge.charIndex ?? null,
            ordinal: rawEdge.ordinal ?? (rawEdge.charIndex == null ? null : rawEdge.charIndex + 1),
            char: rawEdge.char ?? null,
        }] : []);
        const edge = { id, a: a.id, b: b.id, length, geometry, refs };
        if (edge.a > edge.b) {
            [edge.a, edge.b] = [edge.b, edge.a];
            edge.geometry = [nodes.get(edge.a).point, nodes.get(edge.b).point];
        }
        edges.push(edge);
        rawSegments.push({ id, a: a.point, b: b.point, length, owner: refs[0] ?? { ordinal: '?', char: '?' } });
        a.degree++;
        b.degree++;
    }
    const overlaps = findOverlaps(rawSegments);
    const issues = [...overlaps];
    if (edges.length > maxEdges)
        issues.push({ code: 'EDGE_LIMIT', message: `实物边 ${edges.length} 条超过上限 ${maxEdges}。`, count: edges.length, limit: maxEdges });
    return { kind: input.kind ?? 'work-order-network', nodes: [...nodes.values()], edges, overlaps, issues, rawSegmentCount: edges.length, intersectionCount: 0, maxEdges };
}
