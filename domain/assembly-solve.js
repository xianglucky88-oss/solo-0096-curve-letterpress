import { AssemblyError, assertNoNetworkIssues } from './assembly-error.js';
import { brightnessAt, requirementForEdge } from './assembly-light.js';
import { directedToken, normalizeWorkOrder } from './assembly-workorder.js';

const roundBrightness = value => Math.round(value * 1e6) / 1e6;
const lexCompare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function compareStringLists(a, b) {
    const length = Math.min(a.length, b.length);
    for (let i = 0; i < length; i++) {
        const compared = lexCompare(a[i], b[i]);
        if (compared)
            return compared;
    }
    return a.length - b.length;
}

function popcountBigInt(value) {
    let count = 0;
    while (value) {
        count += Number(value & 1n);
        value >>= 1n;
    }
    return count;
}

function lowestUncoveredIndex(mask, edgeCount) {
    for (let i = 0; i < edgeCount; i++) {
        if ((mask & (1n << BigInt(i))) === 0n)
            return i;
    }
    return -1;
}

function checkEdgeBrightness(edge, distance, sourceBrightness, workOrder) {
    const brightness = brightnessAt(sourceBrightness, distance, workOrder);
    const required = requirementForEdge(edge, workOrder.requirements);
    return { brightness, required, ok: brightness + 1e-8 >= required };
}

// 枚举从启用光源出发、到许可收条端结束的全部简单有向路径。
// 一条候选路径就是一根可安装导光条；物理边在后续集合覆盖中保证恰铺一次。
export function enumerateRoutes(network, workOrder, { maxCandidates = 300000 } = {}) {
    const edgeIndex = new Map(network.edges.map((edge, index) => [edge.id, index]));
    const edgeById = new Map(network.edges.map(edge => [edge.id, edge]));
    const candidates = [];

    const extend = (route) => {
        const currentNode = route.steps.at(-1).nodeTo;

        for (const receiver of workOrder.receivers.filter(item => item.node === currentNode)) {
            candidates.push({
                ...route,
                receiverId: receiver.id,
                receiverNode: receiver.node,
                routeKey: route.tokens.join('>'),
            });
            if (candidates.length > maxCandidates)
                throw new AssemblyError(`合法导光条候选超过 ${maxCandidates}，请收紧许可接头/长度或减小线网。`, { code: 'SEARCH_TOO_LARGE' });
        }

        for (const nextEdgeId of workOrder.incident.get(currentNode) ?? []) {
            if (route.edgeIds.includes(nextEdgeId))
                continue;
            const previousEdgeId = route.steps.at(-1).edgeId;
            if (!workOrder.isTransitionAllowed(currentNode, previousEdgeId, nextEdgeId))
                continue;
            const nextEdge = edgeById.get(nextEdgeId);

            const direction = nextEdge.a === currentNode ? '+' : '-';
            const nextNode = direction === '+' ? nextEdge.b : nextEdge.a;
            if (route.nodes.includes(nextNode))
                continue; // 单根条不重访接头。

            const length = route.length + nextEdge.length;
            if (length > workOrder.maxStripLength + 1e-8)
                continue;

            const check = checkEdgeBrightness(nextEdge, length, route.sourceBrightness, workOrder);
            if (!check.ok)
                continue;

            const index = edgeIndex.get(nextEdge.id);
            const step = {
                edgeId: nextEdge.id,
                direction,
                nodeFrom: currentNode,
                nodeTo: nextNode,
                length: nextEdge.length,
                distanceEnd: length,
                brightnessEnd: check.brightness,
                requiredBrightness: check.required,
            };
            extend({
                ...route,
                steps: [...route.steps, step],
                tokens: [...route.tokens, directedToken(nextEdge, direction)],
                edgeIds: [...route.edgeIds, nextEdge.id],
                mask: route.mask | (1n << BigInt(index)),
                nodes: [...route.nodes, nextNode],
                length,
                endBrightness: check.brightness,
            });
        }
    };

    for (const source of workOrder.enabledSources) {
        for (const edge of network.edges.filter(item => item.a === source.node || item.b === source.node)) {
            const direction = edge.a === source.node ? '+' : '-';
            const endNode = direction === '+' ? edge.b : edge.a;
            const check = checkEdgeBrightness(edge, edge.length, source.brightness, workOrder);
            if (!check.ok)
                continue;
            const index = edgeIndex.get(edge.id);
            extend({
                sourceId: source.id,
                sourceNode: source.node,
                sourceBrightness: source.brightness,
                receiverId: null,
                receiverNode: null,
                steps: [{
                    edgeId: edge.id,
                    direction,
                    nodeFrom: source.node,
                    nodeTo: endNode,
                    length: edge.length,
                    distanceEnd: edge.length,
                    brightnessEnd: check.brightness,
                    requiredBrightness: check.required,
                }],
                tokens: [directedToken(edge, direction)],
                edgeIds: [edge.id],
                mask: 1n << BigInt(index),
                nodes: [source.node, endNode],
                length: edge.length,
                endBrightness: check.brightness,
            });
        }
    }
    return candidates;
}

function buildSolution(chosen) {
    const routes = chosen.map((candidate, index) => ({
        candidateIndex: index,
        sourceId: candidate.sourceId,
        sourceNode: candidate.sourceNode,
        sourceBrightness: candidate.sourceBrightness,
        receiverId: candidate.receiverId,
        receiverNode: candidate.receiverNode,
        directedEdges: candidate.tokens,
        edgeIds: candidate.edgeIds,
        length: candidate.length,
        endBrightness: candidate.endBrightness,
        steps: candidate.steps,
    }));
    const canonicalRoutes = [...routes].sort((a, b) => lexCompare(a.directedEdges.join('>'), b.directedEdges.join('>')));
    const sequenceKey = canonicalRoutes.map(route => route.directedEdges.join('>')).sort(lexCompare);
    const minEndBrightness = Math.min(...routes.map(route => route.endBrightness));
    return { routeCount: routes.length, minEndBrightness, sequenceKey, routes: canonicalRoutes };
}

function compareSolutions(a, b) {
    if (a.routeCount !== b.routeCount)
        return a.routeCount - b.routeCount;
    const aBrightness = roundBrightness(a.minEndBrightness);
    const bBrightness = roundBrightness(b.minEndBrightness);
    if (aBrightness !== bBrightness)
        return bBrightness - aBrightness; // 最暗末端越亮越优。
    return compareStringLists(a.sequenceKey, b.sequenceKey);
}

export function solveAssembly(network, rawWorkOrder = {}) {
    const workOrder = rawWorkOrder.isTransitionAllowed
        ? rawWorkOrder
        : normalizeWorkOrder(rawWorkOrder, network);
    assertNoNetworkIssues(network);

    const candidates = enumerateRoutes(network, workOrder);
    if (candidates.length === 0) {
        return {
            ok: false,
            code: 'NO_ROUTE_CANDIDATE',
            reasons: ['不存在同时满足光源端、许可走向、长度和字亮度下限的单根路径。'],
            candidateCount: 0,
            workOrder,
            network,
        };
    }

    const edgeCount = network.edges.length;
    const allMask = (1n << BigInt(edgeCount)) - 1n;
    const byEdge = network.edges.map(() => []);
    const edgeIndex = new Map(network.edges.map((edge, index) => [edge.id, index]));
    for (const candidate of candidates) {
        for (const edgeId of candidate.edgeIds)
            byEdge[edgeIndex.get(edgeId)].push(candidate);
    }
    const maxCandidateEdges = Math.max(...candidates.map(candidate => candidate.edgeIds.length));

    let best = null;
    let searchNodes = 0;
    const usedSourceGuard = new Set();
    const usedReceiverGuard = new Set();

    const dfs = (mask, usedSources, usedReceivers, chosen) => {
        searchNodes++;
        if (mask === allMask) {
            const solution = buildSolution(chosen);
            if (!best || compareSolutions(solution, best) < 0)
                best = solution;
            return;
        }
        if (best && chosen.length >= best.routeCount)
            return;
        const uncovered = edgeCount - popcountBigInt(mask);
        if (best && chosen.length + Math.ceil(uncovered / maxCandidateEdges) > best.routeCount)
            return;

        const first = lowestUncoveredIndex(mask, edgeCount);
        const options = byEdge[first].filter(candidate =>
            (candidate.mask & mask) === 0n
            && !usedSources.has(candidate.sourceId)
            && !usedReceivers.has(candidate.receiverId));
        options.sort((a, b) => {
            if (b.edgeIds.length !== a.edgeIds.length)
                return b.edgeIds.length - a.edgeIds.length;
            if (b.endBrightness !== a.endBrightness)
                return b.endBrightness - a.endBrightness;
            return lexCompare(a.routeKey, b.routeKey);
        });

        for (const candidate of options) {
            if (usedSourceGuard.has(candidate.sourceId) || usedReceiverGuard.has(candidate.receiverId))
                continue;
            usedSourceGuard.add(candidate.sourceId);
            usedReceiverGuard.add(candidate.receiverId);
            dfs(
                mask | candidate.mask,
                new Set(usedSources).add(candidate.sourceId),
                new Set(usedReceivers).add(candidate.receiverId),
                [...chosen, candidate],
            );
            usedSourceGuard.delete(candidate.sourceId);
            usedReceiverGuard.delete(candidate.receiverId);
        }
    };

    dfs(0n, new Set(), new Set(), []);

    if (!best) {
        return {
            ok: false,
            code: 'NO_FEASIBLE_PARTITION',
            reasons: ['候选路径不能将全部实物边恰好覆盖一次；请补充许可接头/成对过边或收条端。'],
            candidateCount: candidates.length,
            searchNodes,
            workOrder,
            network,
        };
    }

    const routes = best.routes.map((route, index) => ({
        stripId: `STRIP-${String(index + 1).padStart(2, '0')}`,
        ...route,
        characterTrace: traceRouteCharacters(route, network),
    }));
    return {
        ok: true,
        plan: {
            planId: `PLAN-${workOrder.id}`,
            workOrderId: workOrder.id,
            objective: {
                stripCount: best.routeCount,
                minEndBrightness: roundBrightness(best.minEndBrightness),
                tieSequence: best.sequenceKey,
            },
            routes,
            sequenceKey: best.sequenceKey,
        },
        candidateCount: candidates.length,
        searchNodes,
        workOrder,
        network,
    };
}

export function traceRouteCharacters(route, network) {
    const byId = new Map(network.edges.map(edge => [edge.id, edge]));
    const positions = new Map();
    for (const edgeId of route.edgeIds) {
        const edge = byId.get(edgeId);
        for (const ref of edge.refs ?? []) {
            const key = ref.charIndex != null ? `i${ref.charIndex}` : `o${ref.ordinal}-${ref.char}`;
            if (!positions.has(key))
                positions.set(key, { charIndex: ref.charIndex ?? null, ordinal: ref.ordinal ?? null, char: ref.char ?? null, edgeIds: [] });
            const entry = positions.get(key);
            if (!entry.edgeIds.includes(edgeId))
                entry.edgeIds.push(edgeId);
        }
    }
    return [...positions.values()].sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0));
}
