import { sample } from './sample.js';
import { arrange } from './pipeline.js';
import { buildWireNetwork } from './wire-network.js';
import { solveAssembly } from './assembly-solve.js';
import { verifyPlanAsActual } from './assembly.js';

const unitVector = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    return [dx / length, dy / length];
};

// 用现有完整示例中的第一个已排 T 字构造一张最小但完整的许可工单：
// 顶横在真实 T 接点被分成两条边，故最优为两根条，分别铺顶横和竖笔。
export function curatedTDemo(productResult) {
    const letter = productResult.letters.find(item => item.char === 'T' && item.lines.length > 0)
        ?? productResult.letters.find(item => item.lines.length > 0);
    const network = buildWireNetwork([letter], { maxEdges: 60 });
    const junction = network.nodes.find(node => node.degree === 3);
    if (!junction)
        throw new Error('示例 T 字线网未找到三折点 T 接头。');

    const incidentEdges = network.edges.filter(edge => edge.a === junction.id || edge.b === junction.id);
    const vectors = new Map(incidentEdges.map(edge => {
        const otherId = edge.a === junction.id ? edge.b : edge.a;
        const other = network.nodes.find(node => node.id === otherId);
        const junctionPoint = network.nodes.find(node => node.id === junction.id).point;
        return [edge.id, unitVector(junctionPoint, other.point)];
    }));

    let topPair = null;
    for (let i = 0; i < incidentEdges.length; i++) {
        for (let j = i + 1; j < incidentEdges.length; j++) {
            const a = incidentEdges[i], b = incidentEdges[j];
            const va = vectors.get(a.id), vb = vectors.get(b.id);
            if (va[0] * vb[0] + va[1] * vb[1] < -0.85) {
                topPair = [a, b];
                break;
            }
        }
        if (topPair)
            break;
    }
    if (!topPair)
        throw new Error('示例 T 字未识别出共线顶横成对边。');

    const stemEdge = incidentEdges.find(edge => !topPair.some(top => top.id === edge.id));
    const endpointOf = (edge, nodeId) => edge.a === nodeId ? edge.b : edge.a;
    const topSourceNode = endpointOf(topPair[0], junction.id);
    const topReceiverNode = endpointOf(topPair[1], junction.id);
    const stemSourceNode = endpointOf(stemEdge, junction.id);

    const workOrder = {
        id: 'WO-DEMO-T-CURATED',
        name: '示例工单：弧面 T 字双条装配',
        version: 1,
        lossPerUnit: 0.02,
        lossModel: 'linear',
        maxStripLength: 60,
        defaultMinBrightness: 80,
        requirements: [{ charIndex: letter.index, ordinal: letter.index + 1, char: 'T', minBrightness: 90 }],
        sources: [
            { id: 'S-T-TOP', node: topSourceNode, brightness: 120, enabled: true, label: '顶横光源' },
            { id: 'S-T-STEM', node: stemSourceNode, brightness: 120, enabled: true, label: '竖笔光源' },
        ],
        receivers: [
            { id: 'R-T-TIP', node: topReceiverNode, label: '顶横收条端' },
            { id: 'R-T-JOINT', node: junction.id, label: 'T 接头收条端' },
        ],
        joints: [{
            node: junction.id,
            pairs: [[topPair[0].id, topPair[1].id]],
            allowReverse: true,
        }],
    };

    const result = solveAssembly(network, workOrder);
    if (!result.ok)
        throw new Error(`示例 T 装配求解失败：${result.reasons.join('；')}`);
    const { actual, report } = verifyPlanAsActual({ network, workOrder, plan: result.plan });
    return { letter, network, workOrder, result, actual, report };
}

// 同一套原字高、字距、弧线、护边和禁排，只把演示文本取为前缀 ARC TYPE；
// 工单显式开放全部真实接头和成对过边，并在每个线网端点配置独立光源/收条端。
export function broadArcTypeDemo() {
    const rawSource = { ...sample(), text: 'ARC TYPE' };
    const arranged = arrange(rawSource);
    const network = buildWireNetwork(arranged.letters, { maxEdges: 60 });
    const workOrder = {
        id: 'WO-DEMO-ARC-TYPE-BROAD',
        name: '示例工单：ARC TYPE 全真实接头许可',
        version: 1,
        lossPerUnit: 0.02,
        lossModel: 'linear',
        maxStripLength: 120,
        defaultMinBrightness: 60,
        requirements: arranged.letters
            .filter(letter => letter.lines.length)
            .map(letter => ({ charIndex: letter.index, ordinal: letter.index + 1, char: letter.char, minBrightness: 70 })),
        sources: network.nodes.map(node => ({ id: `S-${node.id}`, node: node.id, brightness: 120, enabled: true })),
        receivers: network.nodes.map(node => ({ id: `R-${node.id}`, node: node.id })),
        joints: network.nodes.map(node => ({ node: node.id })),
    };
    const result = solveAssembly(network, workOrder);
    const verification = result.ok
        ? verifyPlanAsActual({ network, workOrder, plan: result.plan })
        : null;
    return { rawSource, arranged, network, workOrder, result, verification };
}
