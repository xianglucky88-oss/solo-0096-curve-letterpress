import { frame } from './bounds.js';
import { xml } from './svg.js';
import { parseDirectedToken } from './assembly-workorder.js';

export const STRIP_COLORS = [
    '#2563eb', '#0d9488', '#d97706', '#7c3aed', '#dc2626',
    '#0891b2', '#65a30d', '#db2777', '#ea580c', '#4f46e5',
    '#059669', '#c026d3',
];

export function stripColor(index) {
    return STRIP_COLORS[index % STRIP_COLORS.length];
}

function pointAt(edge, direction, t) {
    const a = edge.geometry[0];
    const b = edge.geometry[1];
    const [start, end] = direction === '+' ? [a, b] : [b, a];
    return [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t];
}

function arrowMarkup(edge, direction, color) {
    const length = edge.length;
    if (length < 7)
        return '';
    const tip = pointAt(edge, direction, 0.62);
    const start = pointAt(edge, direction, 0.50);
    const dx = tip[0] - start[0], dy = tip[1] - start[1];
    const magnitude = Math.hypot(dx, dy) || 1;
    const ux = dx / magnitude, uy = dy / magnitude;
    const size = Math.min(7, length * 0.22);
    const base = [tip[0] - ux * size * 1.25, tip[1] - uy * size * 1.25];
    const perpendicular = [-uy * size * 0.55, ux * size * 0.55];
    const p1 = tip;
    const p2 = [base[0] + perpendicular[0], base[1] + perpendicular[1]];
    const p3 = [base[0] - perpendicular[0], base[1] - perpendicular[1]];
    return `<polygon points="${p1.map(v => v.toFixed(2)).join(',')} ${p2.map(v => v.toFixed(2)).join(',')} ${p3.map(v => v.toFixed(2)).join(',')}" fill="${color}" opacity="0.95"/>`;
}

function terminalMarkup(terminal, kind, { dim = false } = {}) {
    const [x, y] = terminal.point;
    const opacity = dim ? 0.35 : 1;
    if (kind === 'source') {
        const fill = terminal.enabled === false ? '#9ca3af' : '#16a34a';
        return `<g opacity="${opacity}"><circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="6.5" fill="${fill}" stroke="#ffffff" stroke-width="2"/>
            <text x="${(x + 9).toFixed(2)}" y="${(y - 8).toFixed(2)}" font-size="11" font-weight="700" fill="#14532d">${xml(terminal.id)}${terminal.brightness != null ? ` · ${Number(terminal.brightness).toFixed(0)}` : ''}</text>
            <title>光源 ${xml(terminal.id)} @ ${terminal.node}${terminal.enabled === false ? '（停用）' : ''}</title></g>`;
    }
    return `<g opacity="${opacity}"><rect x="${(x - 5.5).toFixed(2)}" y="${(y - 5.5).toFixed(2)}" width="11" height="11" rx="2" fill="#2563eb" stroke="#ffffff" stroke-width="2"/>
        <text x="${(x + 9).toFixed(2)}" y="${(y + 4).toFixed(2)}" font-size="11" font-weight="700" fill="#1e3a8a">${xml(terminal.id)}</text>
        <title>许可收条端 ${xml(terminal.id)} @ ${terminal.node}</title></g>`;
}

function routeTraceDescription(route, network) {
    const edgeById = new Map(network.edges.map(edge => [edge.id, edge]));
    const chars = new Map();
    for (const token of route.directedEdges ?? []) {
        const parsed = parseDirectedToken(token, network);
        for (const ref of parsed.edge.refs ?? []) {
            const key = `${ref.ordinal ?? '?'}:${ref.char ?? ''}`;
            if (!chars.has(key))
                chars.set(key, `#${ref.ordinal ?? '?'} ${ref.char ?? '?'}`);
        }
    }
    return [
        route.stripId ?? route.id,
        `光源 ${route.sourceId ?? '?'} → 收条端 ${route.receiverId ?? '?'}`,
        `有向边序列：${(route.directedEdges ?? route.tokens ?? []).join(' ')}`,
        `逐边溯字：${[...chars.values()].join('；') || '无'}`,
        `长度 ${Number(route.length ?? 0).toFixed(2)}，末端亮度 ${Number(route.endBrightness ?? 0).toFixed(2)}`,
    ].join('\n');
}

export function renderAssemblySvg({
    network,
    routes = [],
    title = '导光条装配图',
    selectedStripId = null,
    failingSegments = [],
    sourceTerminals = [],
    receiverTerminals = [],
    showLegend = true,
    subtitle = '',
}) {
    const points = network.nodes.map(node => node.point);
    const box = frame(points, 58);
    const legendWidth = showLegend ? 270 : 0;
    const width = box[2] + legendWidth + (showLegend ? 28 : 0);
    const legendPanelHeight = routes.length * 24 + (failingSegments.length ? 128 : 100);
    const height = Math.max(box[3], showLegend ? legendPanelHeight + 36 : 0);
    const legendX = box[0] + box[2] + 18;
    const legendY = box[1] + 42;

    let body = `<rect x="${box[0]}" y="${box[1]}" width="${width}" height="${height}" fill="#fbfaf7"/>`;
    body += `<text x="${box[0] + 16}" y="${box[1] + 28}" font-size="19" font-weight="700" fill="#202431">${xml(title)}</text>`;
    if (subtitle)
        body += `<text x="${box[0] + 16}" y="${box[1] + 48}" font-size="12" fill="#5b5866">${xml(subtitle)}</text>`;

    // 原始字线网底色。
    body += '<g id="wire-network">';
    for (const edge of network.edges) {
        const [a, b] = edge.geometry;
        body += `<line x1="${a[0].toFixed(2)}" y1="${a[1].toFixed(2)}" x2="${b[0].toFixed(2)}" y2="${b[1].toFixed(2)}" stroke="#d2cedb" stroke-width="1.7" stroke-linecap="round"/>`;
    }
    for (const node of network.nodes) {
        const radius = node.degree >= 3 ? 2.8 : 1.7;
        body += `<circle cx="${node.point[0].toFixed(2)}" cy="${node.point[1].toFixed(2)}" r="${radius}" fill="${node.degree >= 3 ? '#8f89a0' : '#b8b3c4'}"/>`;
    }
    body += '</g>';

    const routeColorById = new Map();
    routes.forEach((route, index) => {
        const id = route.stripId ?? route.id ?? `ROUTE-${index + 1}`;
        routeColorById.set(id, stripColor(index));
    });

    // 各根导光条分组，可按 id 拆看；箭头表示登记/推荐方向。
    routes.forEach((route, index) => {
        const id = route.stripId ?? route.id ?? `ROUTE-${index + 1}`;
        const color = routeColorById.get(id);
        const active = !selectedStripId || selectedStripId === id;
        const opacity = active ? 0.96 : 0.16;
        const width = selectedStripId === id ? 6.2 : 4.2;
        body += `<g id="${xml(id)}" data-strip="${xml(id)}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round">`;
        body += `<title>${xml(routeTraceDescription(route, network))}</title><desc>${xml(routeTraceDescription(route, network))}</desc>`;
        const tokens = route.directedEdges ?? route.tokens ?? [];
        for (const token of tokens) {
            const parsed = parseDirectedToken(token, network);
            const edge = parsed.edge;
            const [start, end] = parsed.direction === '+' ? [edge.geometry[0], edge.geometry[1]] : [edge.geometry[1], edge.geometry[0]];
            body += `<line x1="${start[0].toFixed(2)}" y1="${start[1].toFixed(2)}" x2="${end[0].toFixed(2)}" y2="${end[1].toFixed(2)}" stroke="${color}" stroke-width="${width}"/>`;
            body += arrowMarkup(edge, parsed.direction, color);
        }
        const longest = tokens.map(token => parseDirectedToken(token, network).edge).sort((a, b) => b.length - a.length)[0];
        if (longest) {
            const midpoint = [
                (longest.geometry[0][0] + longest.geometry[1][0]) / 2,
                (longest.geometry[0][1] + longest.geometry[1][1]) / 2,
            ];
            body += `<circle cx="${midpoint[0].toFixed(2)}" cy="${midpoint[1].toFixed(2)}" r="10" fill="${color}" stroke="#ffffff" stroke-width="2"/>`;
            body += `<text x="${midpoint[0].toFixed(2)}" y="${(midpoint[1] + 4).toFixed(2)}" text-anchor="middle" font-size="11" font-weight="700" fill="#ffffff">${index + 1}</text>`;
        }
        body += '</g>';
    });

    // 实接亮度不达标子段：红色加粗虚线覆盖在对应几何边上。
    for (const segment of failingSegments) {
        const [a, b] = segment.geometry;
        body += `<g id="failing-${xml(segment.routeId)}-${xml(segment.edgeId)}"><title>不达标子段 ${xml(segment.routeId)} ${xml(segment.edgeId)}：${Number(segment.brightnessRange?.[1] ?? 0).toFixed(2)} &lt; ${Number(segment.requiredBrightness ?? 0).toFixed(2)}</title>`;
        body += `<line x1="${a[0].toFixed(2)}" y1="${a[1].toFixed(2)}" x2="${b[0].toFixed(2)}" y2="${b[1].toFixed(2)}" stroke="#e11d48" stroke-width="7" stroke-linecap="round" opacity="0.82" stroke-dasharray="9 5"/>`;
        body += `<circle cx="${((a[0] + b[0]) / 2).toFixed(2)}" cy="${((a[1] + b[1]) / 2).toFixed(2)}" r="8" fill="#e11d48"/>`;
        body += `<text x="${((a[0] + b[0]) / 2).toFixed(2)}" y="${((a[1] + b[1] + 3.5).toFixed(2))}" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">!</text></g>`;
    }

    for (const terminal of sourceTerminals)
        body += terminalMarkup(terminal, 'source', { dim: selectedStripId && !routes.some(route => (route.stripId ?? route.id) === selectedStripId && route.sourceId === terminal.id) });
    for (const terminal of receiverTerminals)
        body += terminalMarkup(terminal, 'receive', { dim: selectedStripId && !routes.some(route => (route.stripId ?? route.id) === selectedStripId && route.receiverId === terminal.id) });

    if (showLegend) {
        body += `<g id="legend">`;
        body += `<rect x="${legendX - 10}" y="${legendY - 24}" width="250" height="${legendPanelHeight}" rx="10" fill="#ffffff" stroke="#dedbe6"/>`;
        body += `<text x="${legendX}" y="${legendY}" font-size="13" font-weight="700" fill="#202431">导光条（按优化次序）</text>`;
        routes.forEach((route, index) => {
            const y = legendY + 24 + index * 24;
            const id = route.stripId ?? route.id ?? `ROUTE-${index + 1}`;
            const color = routeColorById.get(id);
            body += `<line x1="${legendX}" y1="${y - 4}" x2="${legendX + 28}" y2="${y - 4}" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`;
            body += `<text x="${legendX + 36}" y="${y}" font-size="11.5" fill="#303446">${xml(`${id} ${route.sourceId ?? ''}→${route.receiverId ?? ''} ${Number(route.length ?? 0).toFixed(1)}`)}${route.endBrightness != null ? ` · 暗端${Number(route.endBrightness).toFixed(1)}` : ''}</text>`;
        });
        let legendBottom = legendY + 24 + routes.length * 24 + 10;
        body += `<circle cx="${legendX + 5}" cy="${legendBottom}" r="5" fill="#16a34a"/><text x="${legendX + 18}" y="${legendBottom + 4}" font-size="11" fill="#303446">许可光源端</text>`;
        body += `<rect x="${legendX}" y="${legendBottom + 12}" width="10" height="10" rx="2" fill="#2563eb"/><text x="${legendX + 18}" y="${legendBottom + 22}" font-size="11" fill="#303446">许可收条端</text>`;
        if (failingSegments.length) {
            body += `<line x1="${legendX}" y1="${legendBottom + 42}" x2="${legendX + 28}" y2="${legendBottom + 42}" stroke="#e11d48" stroke-width="6" stroke-dasharray="8 4" stroke-linecap="round"/><text x="${legendX + 36}" y="${legendBottom + 46}" font-size="11" fill="#be123c">亮度不达标子段 ×${failingSegments.length}</text>`;
        }
        body += '</g>';
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box[0].toFixed(2)} ${box[1].toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}" role="img" aria-label="${xml(title)}">${body}</svg>`;
}

export function renderPlanSvg(network, plan, options = {}) {
    const sourceTerminals = plan.routes.map(route => ({ id: route.sourceId, node: route.sourceNode, point: network.nodes.find(n => n.id === route.sourceNode)?.point, brightness: route.sourceBrightness, enabled: true }));
    const receiverTerminals = plan.routes.map(route => ({ id: route.receiverId, node: route.receiverNode, point: network.nodes.find(n => n.id === route.receiverNode)?.point }));
    return renderAssemblySvg({
        network,
        routes: plan.routes,
        title: options.title ?? `推荐装配 · ${plan.objective.stripCount} 根导光条`,
        subtitle: options.subtitle ?? `最少条数优先；最暗末端亮度 ${plan.objective.minEndBrightness.toFixed(2)}；有向序列字典序决胜`,
        selectedStripId: options.selectedStripId ?? null,
        sourceTerminals,
        receiverTerminals,
        showLegend: options.showLegend ?? true,
    });
}

export function renderVerificationSvg(network, workOrder, actual, report, options = {}) {
    const routes = report.routes.map(route => ({
        stripId: route.routeId,
        id: route.routeId,
        directedEdges: route.tokens,
        length: route.length,
        endBrightness: route.profile.at(-1)?.brightnessEnd ?? 0,
        sourceId: route.sourceId,
        receiverId: route.receiverId,
    }));
    const sourceTerminals = report.sourceRegistry
        .filter(source => actual.routes.some(route => String(route.sourceId ?? route.source ?? '') === source.id))
        .map(source => ({ ...source, point: network.nodes.find(node => node.id === source.node)?.point }));
    const receiverTerminals = workOrder.receivers
        .filter(receiver => actual.routes.some(route => String(route.receiverId ?? route.receiver ?? '') === receiver.id))
        .map(receiver => ({ ...receiver, point: network.nodes.find(node => node.id === receiver.node)?.point }));
    return renderAssemblySvg({
        network,
        routes,
        title: options.title ?? `实装复核图 · ${report.passed ? '合格' : '不合格'}`,
        subtitle: `按实接有向边绘制；${report.summary.errorCount} 项问题，${report.summary.failingSegmentCount} 个不达标子段`,
        selectedStripId: options.selectedStripId ?? null,
        failingSegments: report.failingSegments,
        sourceTerminals,
        receiverTerminals,
        showLegend: options.showLegend ?? true,
    });
}
