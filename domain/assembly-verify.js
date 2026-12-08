import { AssemblyError } from './assembly-error.js';
import { brightnessAt, requirementForEdge } from './assembly-light.js';
import { normalizeWorkOrder, parseDirectedToken } from './assembly-workorder.js';

const EPS = 1e-8;

function nodePoint(network, nodeId) {
    return network.nodes.find(node => node.id === nodeId)?.point ?? null;
}

function interpolate(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function thresholdDistance(sourceBrightness, required, workOrder) {
    if (required <= 0)
        return null;
    if (workOrder.lossModel === 'exponential') {
        if (sourceBrightness <= 0 || workOrder.lossPerUnit === 0)
            return sourceBrightness < required ? 0 : null;
        return Math.log(sourceBrightness / required) / workOrder.lossPerUnit;
    }
    if (workOrder.lossPerUnit === 0)
        return sourceBrightness < required ? 0 : null;
    return (sourceBrightness - required) / workOrder.lossPerUnit;
}

export function verifyInstallation(network, rawWorkOrder, actualInput = {}) {
    const workOrder = rawWorkOrder.isTransitionAllowed ? rawWorkOrder : normalizeWorkOrder(rawWorkOrder, network);
    const actual = actualInput ?? {};
    const issues = [];
    const routeReports = [];
    const failingSegments = [];
    const edgeUseCounts = new Map(network.edges.map(edge => [edge.id, 0]));
    const usedSourceRoutes = new Map();
    const usedReceiverRoutes = new Map();

    const sourceRegistry = new Map(workOrder.sources.map(source => [source.id, { ...source }]));
    for (const source of actual.sources ?? []) {
        const id = String(source.id ?? `ACT-SRC-${sourceRegistry.size + 1}`);
        sourceRegistry.set(id, {
            id,
            node: String(source.node ?? source.at),
            brightness: Number(source.brightness ?? source.level ?? 0),
            enabled: source.enabled !== false,
            label: source.label ?? id,
            replacement: source.replacement ?? null,
        });
    }

    const actualRoutes = Array.isArray(actual.routes) ? actual.routes : [];
    if (actualRoutes.length === 0)
        issues.push({ code: 'NO_ROUTES', severity: 'error', message: '实装登记中没有任何有向条。' });

    actualRoutes.forEach((route, routeIndex) => {
        const routeId = String(route.id ?? `ROUTE-${String(routeIndex + 1).padStart(2, '0')}`);
        const routeIssues = [];
        const parsed = [];
        for (const token of route.directedEdges ?? route.edges ?? []) {
            try {
                const item = parseDirectedToken(token, network);
                parsed.push(item);
                edgeUseCounts.set(item.edge.id, (edgeUseCounts.get(item.edge.id) ?? 0) + 1);
            }
            catch (error) {
                routeIssues.push({ code: 'BAD_DIRECTED_EDGE', severity: 'error', routeId, message: error.message, token });
            }
        }

        const sourceId = String(route.sourceId ?? route.source ?? '');
        const source = sourceRegistry.get(sourceId);
        if (!source) {
            routeIssues.push({ code: 'SOURCE_UNKNOWN', severity: 'error', routeId, sourceId, message: `条 ${routeId} 引用了未登记光源 ${sourceId}。` });
        }
        else {
            usedSourceRoutes.set(sourceId, (usedSourceRoutes.get(sourceId) ?? 0) + 1);
            if (!workOrder.sourceNodes.has(source.node))
                routeIssues.push({ code: 'SOURCE_TERMINAL_NOT_LICENSED', severity: 'error', routeId, sourceId, node: source.node, message: `光源 ${sourceId} 接在未许可端 ${source.node}。` });
            if (source.enabled === false)
                routeIssues.push({ code: 'SOURCE_DISABLED', severity: 'error', routeId, sourceId, message: `光源 ${sourceId} 已停用。` });
            if (!Number.isFinite(source.brightness) || source.brightness < 0)
                routeIssues.push({ code: 'SOURCE_BRIGHTNESS_INVALID', severity: 'error', routeId, sourceId, message: `光源 ${sourceId} 亮度无效。` });
        }

        const receiverId = String(route.receiverId ?? route.receiver ?? '');
        const receiver = workOrder.receiverById.get(receiverId);
        if (!receiver)
            routeIssues.push({ code: 'RECEIVER_UNKNOWN', severity: 'error', routeId, receiverId, message: `条 ${routeId} 引用了未许可收条端 ${receiverId}。` });
        else
            usedReceiverRoutes.set(receiverId, (usedReceiverRoutes.get(receiverId) ?? 0) + 1);

        const nodeSequence = [];
        if (source)
            nodeSequence.push(source.node);
        let length = 0;
        let distance = 0;
        const profile = [];

        if (parsed.length > 0 && source && parsed[0].start !== source.node) {
            routeIssues.push({ code: 'CONTINUITY_SOURCE', severity: 'error', routeId, message: `首条有向边 ${parsed[0].token} 的起点 ${parsed[0].start} 与光源端 ${source.node} 不连续。` });
        }

        parsed.forEach((item, index) => {
            const { edge, start, end, token } = item;
            if (nodeSequence.length && start !== nodeSequence.at(-1))
                routeIssues.push({ code: 'CONTINUITY_GAP', severity: 'error', routeId, message: `有向边 ${token} 起点 ${start} 与上一节点 ${nodeSequence.at(-1)} 不相接。` });

            if (index > 0) {
                const previous = parsed[index - 1];
                const joint = start;
                if (!workOrder.isTransitionAllowed(joint, previous.edge.id, edge.id))
                    routeIssues.push({ code: 'JOINT_DIRECTION_NOT_LICENSED', severity: 'error', routeId, joint, from: previous.edge.id, to: edge.id, message: `接头 ${joint} 不允许 ${previous.edge.id} → ${edge.id} 的走向。` });
            }

            if (nodeSequence.includes(end))
                routeIssues.push({ code: 'JOINT_REVISIT', severity: 'error', routeId, node: end, message: `条 ${routeId} 重访了接头 ${end}。` });
            nodeSequence.push(end);

            const d0 = distance;
            const d1 = d0 + edge.length;
            length += edge.length;
            distance = d1;
            const brightnessStart = brightnessAt(source?.brightness ?? 0, d0, workOrder);
            const brightnessEnd = brightnessAt(source?.brightness ?? 0, d1, workOrder);
            const required = requirementForEdge(edge, workOrder.requirements);
            profile.push({ edgeId: edge.id, direction: item.direction, token, distanceStart: d0, distanceEnd: d1, brightnessStart, brightnessEnd, required, ok: brightnessEnd + EPS >= required });

            if (source && Number.isFinite(source.brightness) && brightnessEnd + EPS < required) {
                routeIssues.push({
                    code: 'BRIGHTNESS_BELOW_MIN', severity: 'error', routeId, edgeId: edge.id,
                    char: edge.refs?.map(ref => `${ref.ordinal ?? ''}${ref.char ?? ''}`).join('/') ?? '',
                    brightnessEnd, required,
                    message: `条 ${routeId} 在 ${edge.id}（${edge.refs?.map(ref => `字位#${ref.ordinal ?? '?'} ${ref.char ?? '?'}`).join('、') ?? '未标字'}）末端亮度 ${brightnessEnd.toFixed(3)} 低于下限 ${required.toFixed(3)}。`,
                });
            }

            if (source && Number.isFinite(source.brightness)) {
                const failDistance = thresholdDistance(source.brightness, required, workOrder);
                if (failDistance !== null && d1 > Math.max(d0, failDistance) + EPS) {
                    const failStartDistance = Math.max(d0, failDistance);
                    const t0 = Math.max(0, (failStartDistance - d0) / edge.length);
                    const startPoint = nodePoint(network, start);
                    const endPoint = nodePoint(network, end);
                    failingSegments.push({
                        routeId, sourceId, edgeId: edge.id, direction: item.direction, token,
                        characters: edge.refs?.map(ref => ({ ordinal: ref.ordinal ?? null, charIndex: ref.charIndex ?? null, char: ref.char ?? null })) ?? [],
                        requiredBrightness: required,
                        distanceRange: [failStartDistance, d1],
                        geometry: [interpolate(startPoint, endPoint, t0), interpolate(startPoint, endPoint, 1)],
                        brightnessRange: [brightnessAt(source.brightness, failStartDistance, workOrder), brightnessEnd],
                    });
                }
            }
        });

        if (length > workOrder.maxStripLength + EPS)
            routeIssues.push({ code: 'LENGTH_EXCEEDED', severity: 'error', routeId, length, limit: workOrder.maxStripLength, message: `条 ${routeId} 长度 ${length.toFixed(3)} 超过上限 ${workOrder.maxStripLength}。` });

        if (receiver && parsed.length > 0 && parsed.at(-1).end !== receiver.node)
            routeIssues.push({ code: 'RECEIVER_END_MISMATCH', severity: 'error', routeId, expected: receiver.node, actual: parsed.at(-1).end, message: `条 ${routeId} 终点 ${parsed.at(-1).end} 不是许可收条端 ${receiver.node}。` });

        const routeEdgeCounts = new Map();
        for (const item of parsed)
            routeEdgeCounts.set(item.edge.id, (routeEdgeCounts.get(item.edge.id) ?? 0) + 1);
        for (const [edgeId, count] of routeEdgeCounts) {
            if (count > 1)
                routeIssues.push({ code: 'EDGE_REPEATED_IN_ROUTE', severity: 'error', routeId, edgeId, count, message: `条 ${routeId} 重复经过实物边 ${edgeId}。` });
        }

        routeReports.push({ routeId, sourceId, receiverId, tokens: parsed.map(item => item.token), length, nodeSequence, profile, issues: routeIssues });
        issues.push(...routeIssues);
    });

    for (const [sourceId, count] of usedSourceRoutes) {
        if (count > 1)
            issues.push({ code: 'SOURCE_SHARED', severity: 'error', sourceId, count, message: `独立光源 ${sourceId} 被 ${count} 根条共用，违反单根独立光源。` });
    }
    for (const [receiverId, count] of usedReceiverRoutes) {
        if (count > 1)
            issues.push({ code: 'RECEIVER_SHARED', severity: 'error', receiverId, count, message: `许可收条端 ${receiverId} 被 ${count} 根条重复占用。` });
    }

    for (const edge of network.edges) {
        const count = edgeUseCounts.get(edge.id) ?? 0;
        if (count === 0)
            issues.push({ code: 'EDGE_NOT_LAID', severity: 'error', edgeId: edge.id, message: `实物边 ${edge.id} 未被任何导光条铺设。` });
        if (count > 1)
            issues.push({ code: 'EDGE_LAID_MULTIPLE_TIMES', severity: 'error', edgeId: edge.id, count, message: `实物边 ${edge.id} 被铺设 ${count} 次，违反恰铺一次。` });
    }

    const totalLength = routeReports.reduce((sum, route) => sum + route.length, 0);
    const endBrightness = routeReports.map(route => route.profile.at(-1)?.brightnessEnd ?? 0);
    const passed = issues.length === 0;
    return {
        passed,
        status: passed ? 'PASS' : 'FAIL',
        summary: {
            routeCount: actualRoutes.length,
            edgeCount: network.edges.length,
            laidEdgeOccurrences: [...edgeUseCounts.values()].reduce((sum, count) => sum + count, 0),
            errorCount: issues.length,
            totalLength,
            minEndBrightness: endBrightness.length ? Math.min(...endBrightness) : 0,
            failingSegmentCount: failingSegments.length,
        },
        issues,
        routes: routeReports,
        failingSegments,
        sourceRegistry: [...sourceRegistry.values()],
    };
}

export function createSignoff({ actual, report, workOrder, network, signedBy = '安装员', signedAt = new Date().toISOString() }) {
    if (!report?.passed)
        throw new AssemblyError('实装复核未通过，不能签署实际版。', { code: 'SIGNOFF_BLOCKED', issues: report?.issues ?? [] });
    return {
        kind: 'light-guide-installation-signoff',
        schema: 'light-guide-signoff/v1',
        status: 'signed',
        signedAt,
        signedBy,
        workOrderId: workOrder?.id ?? actual?.workOrderId ?? null,
        actual,
        workOrder,
        network,
        verification: report,
    };
}

export function retestSignoff(signoff, { signedBy = signoff.signedBy, at = new Date().toISOString() } = {}) {
    const report = verifyInstallation(signoff.network, signoff.workOrder, signoff.actual);
    if (report.passed)
        return { ...signoff, status: 'signed', lastRetestedAt: at, lastVerification: report };
    return {
        ...signoff,
        status: 'revoked',
        revokedAt: at,
        revokedBy: signedBy,
        revocationReason: report.issues.map(issue => issue.message).join('\n'),
        lastVerification: report,
    };
}
