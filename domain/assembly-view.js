import { jsonFile, number, svgFile } from './format.js';
import { svg as svgDocument, xml } from './svg.js';
import { renderPlanSvg } from './assembly-svg.js';
import { buildTraceDocument, solveArrangementAssembly, verifyPlanAsActual } from './assembly.js';
import { curatedTDemo } from './assembly-example.js';
import { parseDirectedToken } from './assembly-workorder.js';

function errorView(error) {
    const lines = String(error?.message ?? error).split('\n').slice(0, 20);
    const height = Math.max(180, 70 + lines.length * 26);
    const body = `<rect width="1200" height="${height}" fill="#fff7f5"/>`
        + `<text x="28" y="42" font-size="20" font-weight="700" fill="#a24037">导光条工单被退回</text>`
        + lines.map((line, index) => `<text x="28" y="${78 + index * 26}" font-size="15" fill="#5b201c">${xml(line.slice(0, 180))}</text>`).join('');
    return {
        art: { svg: svgDocument(1200, height, body, '导光条装配错误') },
        metrics: [['装配状态', '退回']],
        columns: ['退回原因'],
        rows: lines.map(line => [line]),
        description: '请按退回字位/边号修改工单或线网；原弧排结果保持不变。',
        files: [],
        assemblyPlan: null,
    };
}

function traceRows(network, plan) {
    const edgeById = new Map(network.edges.map(edge => [edge.id, edge]));
    const rows = [];
    for (const route of plan.routes) {
        route.directedEdges.forEach((token, index) => {
            const parsed = parseDirectedToken(token, network);
            const step = route.steps?.[index];
            const characters = (parsed.edge.refs ?? [])
                .map(ref => `#${ref.ordinal ?? '?'} ${ref.char ?? '?'}`)
                .join('、') || '—';
            rows.push([
                route.stripId,
                `${route.sourceId} → ${route.receiverId}`,
                token,
                characters,
                number(parsed.edge.length, 2),
                number(step?.brightnessEnd ?? route.endBrightness, 2),
            ]);
        });
    }
    return rows;
}

export function readAssemblyView(result, options = {}) {
    try {
        let network, plan, rawWorkOrder, normalizedWorkOrder, verification, sourceLabel;
        if (result.assembly) {
            const solved = solveArrangementAssembly(result, result.assembly);
            if (!solved.ok)
                return errorView(new Error(`${solved.reasons.join('\n')}\n候选路径 ${solved.candidateCount}，搜索节点 ${solved.searchNodes}`));
            network = solved.network;
            plan = solved.plan;
            rawWorkOrder = solved.rawWorkOrder;
            normalizedWorkOrder = solved.workOrder;
            verification = verifyPlanAsActual({ network, workOrder: normalizedWorkOrder, plan });
            sourceLabel = '当前素材中的 assembly 工单';
        }
        else {
            const demo = curatedTDemo(result);
            network = demo.network;
            plan = demo.result.plan;
            rawWorkOrder = demo.workOrder;
            normalizedWorkOrder = demo.result.workOrder;
            verification = { actual: demo.actual, report: demo.report };
            sourceLabel = '随附许可示例：原示例第 5 字 T';
        }

        const selectedStripId = options.stripId || null;
        const art = { svg: renderPlanSvg(network, plan, { selectedStripId }) };
        const trace = buildTraceDocument({
            arranged: result,
            network,
            workOrder: normalizedWorkOrder,
            rawWorkOrder,
            plan,
            actual: verification.actual,
            report: verification.report,
        });
        const fullSvg = renderPlanSvg(network, plan);
        const visibleCount = result.letters.filter(letter => letter.lines.length).length;
        const overflowText = result.layout.overflow.length ? result.layout.overflow.join('') : '无';
        const description = result.assembly
            ? `已按原字高 ${result.spec.size}、字距 ${result.spec.tracking}、弧线和禁排复核；排入可见非空格字 ${visibleCount} 个，溢字退回：${overflowText}。优化目标：${plan.objective.stripCount} 根条 → 最暗末端亮度 ${plan.objective.minEndBrightness.toFixed(2)} → 有向序列字典序。实装自复核：${verification.report.passed ? '合格' : '不合格'}。`
            : `素材未携带 assembly 工单，展示 ${sourceLabel} 的完整最小闭环：真实 T 线网 3 边、许可接头 1 处、2 个独立光源和 2 个收条端，最优为 2 根条。原示例仍保留 ${visibleCount} 个可见字形及溢字 ${overflowText}。在素材 JSON 顶层加入 assembly 工单即可求解任意工单。`;

        return {
            art,
            metrics: [
                ['数据来源', sourceLabel],
                ['导光条数', plan.objective.stripCount],
                ['实物边', network.edges.length],
                ['线网节点', network.nodes.length],
                ['最暗末端亮度', number(plan.objective.minEndBrightness)],
                ['实装复核', verification.report.passed ? '合格' : '不合格'],
            ],
            columns: ['条', '光源 → 收条端', '有向边', '逐边溯字', '边长', '边末亮度'],
            rows: traceRows(network, plan),
            description,
            files: [
                svgFile('light-guide-assembly', fullSvg, '下载装配 SVG（全条）'),
                ...plan.routes.map(route => svgFile(
                    `light-guide-${route.stripId.toLowerCase()}`,
                    renderPlanSvg(network, { ...plan, routes: [route] }, { showLegend: false, title: `拆看 ${route.stripId}`, subtitle: route.directedEdges.join(' → ') }),
                    `下载 ${route.stripId} 单根 SVG`,
                )),
                jsonFile('light-guide-trace', trace, '下载逐边溯字/复核 JSON'),
            ],
            assemblyPlan: plan,
            assemblyReport: verification.report,
        };
    }
    catch (error) {
        return errorView(error);
    }
}
