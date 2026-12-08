import { arrange } from './pipeline.js';
import { buildWireNetwork, normalizeExplicitNetwork, resolveEdgeLimit } from './wire-network.js';
import { normalizeWorkOrder } from './assembly-workorder.js';
import { solveAssembly } from './assembly-solve.js';
import { verifyInstallation } from './assembly-verify.js';

export function prepareAssemblySource(rawSource) {
    const arranged = arrange(rawSource);
    const rawWorkOrder = rawSource.assembly ?? rawSource.workOrder ?? null;
    if (!rawWorkOrder || typeof rawWorkOrder !== 'object')
        throw new Error('素材缺少 assembly 工单：需包含光源、许可收条端、许可接头/成对过边、损失和长度等字段。');
    const maxEdges = resolveEdgeLimit(rawWorkOrder.maxEdges);
    const network = rawWorkOrder.network
        ? normalizeExplicitNetwork(rawWorkOrder.network, { maxEdges })
        : buildWireNetwork(arranged.letters, { maxEdges });
    const workOrder = normalizeWorkOrder(rawWorkOrder, network);
    return { arranged, network, workOrder, rawWorkOrder };
}

export function solveSourceAssembly(rawSource) {
    const prepared = prepareAssemblySource(rawSource);
    const result = solveAssembly(prepared.network, prepared.workOrder);
    return { ...prepared, ...result };
}

export function solveArrangementAssembly(arranged, rawWorkOrder) {
    const maxEdges = resolveEdgeLimit(rawWorkOrder.maxEdges);
    const network = rawWorkOrder.network
        ? normalizeExplicitNetwork(rawWorkOrder.network, { maxEdges })
        : buildWireNetwork(arranged.letters, { maxEdges });
    const workOrder = normalizeWorkOrder(rawWorkOrder, network);
    const result = solveAssembly(network, workOrder);
    return { arranged, network, workOrder, rawWorkOrder, ...result };
}

export function actualInstallationFromPlan(plan, { sources = null, registeredAt = null } = {}) {
    return {
        id: `ACT-${plan.planId}`,
        schema: 'light-guide-actual-installation/v1',
        workOrderId: plan.workOrderId,
        registeredAt,
        sources: sources ?? plan.routes.map(route => ({
            id: route.sourceId,
            node: route.sourceNode,
            brightness: route.sourceBrightness,
            enabled: true,
        })),
        routes: plan.routes.map(route => ({
            id: route.stripId,
            sourceId: route.sourceId,
            receiverId: route.receiverId,
            directedEdges: route.directedEdges,
        })),
    };
}

export function verifyPlanAsActual({ network, workOrder, plan }) {
    const actual = actualInstallationFromPlan(plan);
    const report = verifyInstallation(network, workOrder, actual);
    return { actual, report };
}

export function buildTraceDocument({ arranged = null, network, workOrder = null, rawWorkOrder = null, plan = null, actual = null, report = null }) {
    const edgeTrace = {};
    for (const edge of network.edges) {
        edgeTrace[edge.id] = {
            geometry: edge.geometry,
            length: edge.length,
            characters: edge.refs.map(ref => ({ ordinal: ref.ordinal ?? null, charIndex: ref.charIndex ?? null, char: ref.char ?? null })),
        };
    }
    if (plan) {
        for (const route of plan.routes) {
            for (const token of route.directedEdges) {
                const edgeId = token.replace(/[+-]$/, '');
                edgeTrace[edgeId].stripId = route.stripId;
                edgeTrace[edgeId].direction = token.endsWith('+') ? '+' : '-';
                edgeTrace[edgeId].routeId = route.stripId;
            }
        }
    }
    return {
        schema: 'light-guide-assembly-trace/v1',
        generatedBy: '循弧排字台',
        base: arranged ? {
            text: arranged.spec.chars.join(''),
            fontSize: arranged.spec.size,
            tracking: arranged.spec.tracking,
            margin: arranged.spec.margin,
            offset: arranged.spec.offset,
            curve: arranged.spec.curves,
            blocks: arranged.spec.blocks,
            overflow: arranged.layout.overflow,
            skipAt: arranged.layout.skipAt,
            placedCount: arranged.letters.length,
            visibleCharacterCount: arranged.letters.filter(letter => letter.lines.length).length,
        } : null,
        workOrder: rawWorkOrder ?? plainWorkOrder(workOrder),
        normalizedWorkOrder: plainWorkOrder(workOrder),
        network: { nodeCount: network.nodes.length, edgeCount: network.edges.length, nodes: network.nodes, edges: network.edges },
        objective: plan?.objective ?? null,
        strips: plan?.routes.map(route => ({
            stripId: route.stripId,
            sourceId: route.sourceId,
            sourceNode: route.sourceNode,
            sourceBrightness: route.sourceBrightness,
            receiverId: route.receiverId,
            receiverNode: route.receiverNode,
            directedEdges: route.directedEdges,
            length: route.length,
            endBrightness: route.endBrightness,
            characterTrace: route.characterTrace,
            brightnessProfile: route.steps.map(step => ({
                edgeId: step.edgeId,
                direction: step.direction,
                distanceEnd: step.distanceEnd,
                brightnessEnd: step.brightnessEnd,
                requiredBrightness: step.requiredBrightness,
            })),
        })) ?? [],
        actual: actual ?? null,
        verification: report ?? null,
        edgeTrace,
    };
}

// 归一化工单含 Map/函数，导出 JSON 时保留原始可序列化字段。
export function plainWorkOrder(workOrder) {
    if (!workOrder)
        return null;
    return {
        id: workOrder.id,
        name: workOrder.name,
        lossPerUnit: workOrder.lossPerUnit,
        lossModel: workOrder.lossModel,
        maxStripLength: workOrder.maxStripLength === Number.POSITIVE_INFINITY ? null : workOrder.maxStripLength,
        sources: workOrder.sources,
        receivers: workOrder.receivers,
        requirements: workOrder.requirements?.exactIndex ? undefined : undefined,
    };
}
