import { AssemblyError } from './assembly-error.js';
import { normalizeRequirements } from './assembly-light.js';

const transitionKey = (node, from, to) => `${node}\u0000${from}\u0000${to}`;

function idOf(value, fallback) {
    return value == null || value === '' ? fallback : String(value);
}

function nodeOf(entry) {
    return entry?.node ?? entry?.at ?? entry?.nodeId ?? (Array.isArray(entry) ? entry[0] : null);
}

function edgePair(entry, fallbackNode = null) {
    if (Array.isArray(entry)) {
        if (entry.length === 2 && fallbackNode != null)
            return { node: String(fallbackNode), edges: [String(entry[0]), String(entry[1])] };
        return { node: String(entry[0]), edges: [String(entry[1]), String(entry[2])] };
    }
    const node = nodeOf(entry) ?? fallbackNode;
    const edges = entry.edges ?? entry.pair ?? entry.edgeIds ?? [entry.a, entry.b];
    return { node: String(node), edges: edges.map(String) };
}

export function normalizeWorkOrder(rawWorkOrder, network) {
    if (!rawWorkOrder || typeof rawWorkOrder !== 'object')
        throw new AssemblyError('缺少导光条工单（assembly/workOrder）。', { code: 'WORK_ORDER_MISSING' });
    const edgeById = new Map(network.edges.map(edge => [edge.id, edge]));
    const nodeById = new Map(network.nodes.map(node => [node.id, node]));
    const incident = new Map(network.nodes.map(node => [node.id, []]));
    for (const edge of network.edges) {
        incident.get(edge.a)?.push(edge.id);
        incident.get(edge.b)?.push(edge.id);
    }

    const lossPerUnit = Number(rawWorkOrder.lossPerUnit ?? rawWorkOrder.loss ?? 0);
    if (!Number.isFinite(lossPerUnit) || lossPerUnit < 0 || lossPerUnit > 1000)
        throw new AssemblyError('工单单位损失 lossPerUnit 须为 0–1000 的非负数。');
    const lossModel = rawWorkOrder.lossModel ?? 'linear';
    if (!['linear', 'exponential'].includes(lossModel))
        throw new AssemblyError('lossModel 仅支持 linear 或 exponential。');
    const maxStripLength = rawWorkOrder.maxStripLength ?? rawWorkOrder.maxLength ?? rawWorkOrder.maxRouteLength ?? Number.POSITIVE_INFINITY;
    if (!Number.isFinite(maxStripLength) || maxStripLength <= 0)
        throw new AssemblyError('maxStripLength 必须是正数。');
    const maxEdges = Number(rawWorkOrder.maxEdges ?? network.maxEdges ?? 60);
    if (!Number.isInteger(maxEdges) || maxEdges < 1 || maxEdges > 10000)
        throw new AssemblyError('maxEdges 须为正整数。');

    const sourceRows = Array.isArray(rawWorkOrder.sources) ? rawWorkOrder.sources : [];
    const sources = sourceRows.map((row, index) => {
        const node = String(nodeOf(row));
        if (!nodeById.has(node))
            throw new AssemblyError(`光源 ${idOf(row.id, `S${index + 1}`)} 接在不存在的节点 ${node}。`);
        const brightness = Number(row.brightness ?? row.level ?? row.intensity);
        if (!Number.isFinite(brightness) || brightness < 0 || brightness > 1_000_000)
            throw new AssemblyError(`光源 ${row.id ?? index + 1} 的亮度须为非负有限数。`);
        return {
            id: idOf(row.id, `S${String(index + 1).padStart(2, '0')}`),
            node,
            brightness,
            enabled: row.enabled !== false,
            label: row.label ?? `光源 ${index + 1}`,
        };
    });
    const sourceIds = new Set();
    const sourceNodes = new Set();
    for (const source of sources) {
        if (sourceIds.has(source.id))
            throw new AssemblyError(`光源编号重复：${source.id}`);
        if (sourceNodes.has(source.node))
            throw new AssemblyError(`许可光源端 ${source.node} 被多个独立光源占用。`);
        sourceIds.add(source.id);
        sourceNodes.add(source.node);
    }

    const receiverRows = Array.isArray(rawWorkOrder.receivers)
        ? rawWorkOrder.receivers
        : Array.isArray(rawWorkOrder.endpoints)
            ? rawWorkOrder.endpoints.filter(entry => (entry.role ?? 'receive') === 'receive')
            : Array.isArray(rawWorkOrder.ends) ? rawWorkOrder.ends : [];
    const receivers = receiverRows.map((row, index) => {
        const node = String(nodeOf(row));
        if (!nodeById.has(node))
            throw new AssemblyError(`收条端 ${idOf(row.id, `R${index + 1}`)} 位于不存在的节点 ${node}。`);
        return { id: idOf(row.id, `R${String(index + 1).padStart(2, '0')}`), node, label: row.label ?? `收条端 ${index + 1}` };
    });
    const receiverIds = new Set();
    const receiverNodes = new Set();
    for (const receiver of receivers) {
        if (receiverIds.has(receiver.id))
            throw new AssemblyError(`收条端编号重复：${receiver.id}`);
        if (receiverNodes.has(receiver.node))
            throw new AssemblyError(`许可收条端 ${receiver.node} 被多个收条器占用。`);
        receiverIds.add(receiver.id);
        receiverNodes.add(receiver.node);
    }
    if (!sources.some(source => source.enabled))
        throw new AssemblyError('工单没有启用的独立光源。');
    if (receivers.length === 0)
        throw new AssemblyError('工单至少需要一个许可收条端。');

    const allowedOrientations = new Set();
    const openJoints = new Set();
    const addOrientation = (node, from, to) => {
        if (!edgeById.has(from) || !edgeById.has(to))
            throw new AssemblyError(`过边许可引用了不存在的实物边：${from} → ${to}。`);
        if (from === to)
            throw new AssemblyError(`接头 ${node} 不允许同一条边自过渡。`);
        const fromEdge = edgeById.get(from), toEdge = edgeById.get(to);
        if ((fromEdge.a !== node && fromEdge.b !== node) || (toEdge.a !== node && toEdge.b !== node))
            throw new AssemblyError(`过边许可 ${from} → ${to} 的两条边必须都经过接头 ${node}。`);
        allowedOrientations.add(transitionKey(node, from, to));
    };
    const addPair = (pair, { reverse = true, node: fallbackNode = null } = {}) => {
        const { node, edges } = edgePair(pair, fallbackNode);
        if (!nodeById.has(node))
            throw new AssemblyError(`许可接头 ${node} 不存在。`);
        if (edges.length !== 2)
            throw new AssemblyError(`接头 ${node} 的成对过边必须恰有两条边。`);
        const [a, b] = edges;
        addOrientation(node, a, b);
        if (reverse)
            addOrientation(node, b, a);
    };

    for (const joint of rawWorkOrder.joints ?? rawWorkOrder.permittedJoints ?? []) {
        if (typeof joint === 'string' || typeof joint === 'number') {
            if (!nodeById.has(String(joint)))
                throw new AssemblyError(`许可接头 ${joint} 不存在。`);
            openJoints.add(String(joint));
            continue;
        }
        const node = String(nodeOf(joint));
        if (!nodeById.has(node))
            throw new AssemblyError(`许可接头 ${node} 不存在。`);
        if (Array.isArray(joint.pairs) && joint.pairs.length) {
            for (const pair of joint.pairs)
                addPair(pair, { reverse: joint.allowReverse !== false, node });
        } else {
            openJoints.add(node);
        }
    }
    for (const pair of rawWorkOrder.allowedPairs ?? rawWorkOrder.pairPasses ?? [])
        addPair(pair);
    for (const move of rawWorkOrder.allowedTransitions ?? rawWorkOrder.directedMoves ?? [])
        addOrientation(String(nodeOf(move)), String(move.from ?? move.in ?? move.edgeIn), String(move.to ?? move.out ?? move.edgeOut));

    const requirements = normalizeRequirements(rawWorkOrder);
    return {
        id: idOf(rawWorkOrder.id, `WO-${Date.now().toString(36).toUpperCase()}`),
        name: rawWorkOrder.name ?? '导光条装配工单',
        version: rawWorkOrder.version ?? 1,
        lossPerUnit,
        lossModel,
        maxStripLength,
        maxEdges,
        sources,
        receivers,
        sourceById: new Map(sources.map(source => [source.id, source])),
        receiverById: new Map(receivers.map(receiver => [receiver.id, receiver])),
        enabledSources: sources.filter(source => source.enabled),
        sourceNodes,
        receiverNodes,
        allowedOrientations,
        openJoints,
        incident,
        requirements,
        isTransitionAllowed(node, fromEdgeId, toEdgeId) {
            if (allowedOrientations.has(transitionKey(node, fromEdgeId, toEdgeId)))
                return true;
            return openJoints.has(node) && incident.get(node)?.includes(fromEdgeId) && incident.get(node)?.includes(toEdgeId);
        },
    };
}

export function directedToken(edge, direction) {
    return `${edge.id}${direction === '+' ? '+' : '-'}`;
}

export function parseDirectedToken(token, network) {
    const match = /^(E\d+)([+-])$/.exec(String(token));
    if (!match)
        throw new AssemblyError(`有向边标记无效：${token}`);
    const edge = network.edges.find(item => item.id === match[1]);
    if (!edge)
        throw new AssemblyError(`有向边引用了不存在的实物边：${match[1]}`);
    const direction = match[2];
    return {
        edge,
        direction,
        start: direction === '+' ? edge.a : edge.b,
        end: direction === '+' ? edge.b : edge.a,
        token,
    };
}
