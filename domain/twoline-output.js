// 双行刻字产物：校样（实际站位表 + 足笔宽字形 SVG）与机器稿（每字笔迹并成的
// 闭合外轮廓/内孔 SVG 与结构化 JSON；另出全行并集稿保证重叠处不重复切）。

import { locate } from './arclength.js';
import { strokeContours } from './rastercontour.js';
import { getPlacement } from './twoline.js';

const f2 = v => String(Math.round(v * 100) / 100);
const f3 = v => String(Math.round(v * 1000) / 1000);

function xml(value) {
    return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]);
}

function pointsAttr(points) {
    return points.map(p => `${f2(p[0])},${f2(p[1])}`).join(' ');
}

function pathD(rings) {
    return rings.map(ring => `M ${ring.map(p => `${f2(p[0])} ${f2(p[1])}`).join(' L ')} Z`).join(' ');
}

function arcPolyline(line, a, b, step = 3) {
    const pts = [];
    const n = Math.max(2, Math.ceil((b - a) / step));
    for (let k = 0; k <= n; k++) {
        const s = a + ((b - a) * k) / n;
        const p = locate(line.path, s).point;
        const last = pts.at(-1);
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6)
            pts.push(p);
    }
    return pts;
}

function boundsOf(points) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) {
        if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))
            continue;
        if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    }
    return { x0, y0, x1, y1 };
}

const LINE_COLORS = ['#26306e', '#8c2f39'];
const LINE_SOFT = ['#8fa0d8', '#d9a0a6'];

// ---------------------------------------------------------------- 校样 SVG

export function buildProofSvg(spec, solution) {
    const blocks = [];
    const lineById = new Map(spec.lines.map((l, i) => [l.id, { line: l, index: i }]));
    for (const l of spec.lines) {
        for (const p of l.path.points) blocks.push(p);
        for (const st of l.stations) blocks.push(st.given);
        for (const a of solution.lines.find(s => s.id === l.id)?.assignments ?? []) {
            if (a.hasCut) {
                const p = getPlacement(l, a.pos, a.stationIndex);
                for (const poly of p.strokes) blocks.push(...poly);
            }
        }
    }
    const cr = solution.clearanceReport;
    if (cr?.pairs?.length) {
        const tight = cr.pairs.reduce((m, p) => (p.edgeGap < m.edgeGap ? p : m), cr.pairs[0]);
        if (tight.closest) { blocks.push(tight.closest.p1, tight.closest.p2); }
    }
    const b = boundsOf(blocks);
    const padX = 34, padTop = 64, padBottom = 30;
    const vx = b.x0 - padX, vy = b.y0 - padTop;
    const vw = b.x1 - b.x0 + padX * 2, vh = b.y1 - b.y0 + padTop + padBottom;

    const body = [];
    body.push(`<rect x="${f2(vx)}" y="${f2(vy)}" width="${f2(vw)}" height="${f2(vh)}" fill="#fbfaf7"/>`);
    body.push(`<text x="${f2(vx + 12)}" y="${f2(vy + 24)}" font-family="sans-serif" font-size="15" font-weight="700" fill="#22243a">循弧排字 · 双向双行校样（实际圆头笔径 D=${f2(solution.diameter)}，两行外缘净空下限 C=${f2(solution.clearanceRequired)}）</text>`);
    body.push(`<text x="${f2(vx + 12)}" y="${f2(vy + 44)}" font-family="sans-serif" font-size="11.5" fill="#55586e">● 已选站位（编号=候选中心序号）　○ 候选中心　绿色弧段=护边/禁排后可用　红色弧段=禁排区间　字形按足笔宽 ${f2(solution.diameter)} 圆头笔迹绘制；空格只占原宽、无刀痕</text>`);

    spec.lines.forEach((line, li) => {
        const solLine = solution.lines.find(s => s.id === line.id);
        const color = LINE_COLORS[li % 2], soft = LINE_SOFT[li % 2];

        // 整条曲线（图纸方向中心线）。
        body.push(`<polyline points="${pointsAttr(line.path.points)}" fill="none" stroke="#c7c3d2" stroke-width="1.3" stroke-linecap="round"/>`);
        // 禁排区间（图纸弧长方向）。
        for (const [a, c] of line.blocks)
            body.push(`<polyline points="${pointsAttr(arcPolyline(line, a, c))}" fill="none" stroke="#d98b86" stroke-width="7" stroke-linecap="round" opacity="0.55"/>`);
        // 可用弧段。
        for (const [a, c] of line.available)
            body.push(`<polyline points="${pointsAttr(arcPolyline(line, a, c))}" fill="none" stroke="#7fae97" stroke-width="3.4" stroke-linecap="round" opacity="0.9"/>`);

        // 候选中心。
        for (const st of line.stations) {
            const chosen = solLine?.assignments?.some(a => a.stationIndex === st.index);
            if (chosen) {
                body.push(`<circle cx="${f2(st.given[0])}" cy="${f2(st.given[1])}" r="6" fill="${color}" stroke="#fff" stroke-width="1.6"/>`);
                body.push(`<text x="${f2(st.given[0] + 8)}" y="${f2(st.given[1] - 7)}" font-family="sans-serif" font-size="11" font-weight="700" fill="${color}">S${st.index + 1}</text>`);
            } else {
                body.push(`<circle cx="${f2(st.given[0])}" cy="${f2(st.given[1])}" r="3.1" fill="#fff" stroke="${soft}" stroke-width="1.3"/>`);
                body.push(`<text x="${f2(st.given[0] + 4.5)}" y="${f2(st.given[1] - 4)}" font-family="sans-serif" font-size="8.5" fill="#8a8798">${st.index + 1}</text>`);
            }
        }

        // 行首标签。
        const start = line.path.points[0];
        body.push(`<text x="${f2(start[0] - 6)}" y="${f2(start[1] - 12)}" font-family="sans-serif" font-size="13" font-weight="700" fill="${color}">${xml(line.id)} · ${line.direction === 'forward' ? '正读 弧长↑' : '反读 弧长↓'}</text>`);

        if (!solLine?.assignments)
            return;
        // 空格原宽占位（无刀痕）。
        for (const a of solLine.assignments) {
            if (a.isSpace) {
                const [lo, hi] = a.widthBox;
                body.push(`<polyline points="${pointsAttr(arcPolyline(line, lo, hi))}" fill="none" stroke="#9a94a8" stroke-width="1.6" stroke-dasharray="4 3" stroke-linecap="round"/>`);
                body.push(`<text x="${f2(a.center[0])}" y="${f2(a.center[1] + 4)}" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#8a8798">空格</text>`);
            }
        }
        // 实际足笔宽字形（圆头笔迹，线宽=给定正直径）。
        for (const a of solLine.assignments) {
            if (!a.hasCut)
                continue;
            const p = getPlacement(line, a.pos, a.stationIndex);
            for (const poly of p.strokes)
                body.push(`<polyline points="${pointsAttr(poly)}" fill="none" stroke="${color}" stroke-width="${f2(line.diameter)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.95"/>`);
        }
    });

    // 最紧净空标注。
    if (cr?.pairs?.length && cr.minEdgeGap !== null) {
        const tight = cr.pairs.reduce((m, p) => (p.edgeGap < m.edgeGap ? p : m), cr.pairs[0]);
        if (tight.closest) {
            const { p1, p2 } = tight.closest;
            const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
            body.push(`<line x1="${f2(p1[0])}" y1="${f2(p1[1])}" x2="${f2(p2[0])}" y2="${f2(p2[1])}" stroke="#e08a1e" stroke-width="1.6" stroke-dasharray="4 3"/>`);
            body.push(`<circle cx="${f2(p1[0])}" cy="${f2(p1[1])}" r="2.6" fill="#e08a1e"/><circle cx="${f2(p2[0])}" cy="${f2(p2[1])}" r="2.6" fill="#e08a1e"/>`);
            body.push(`<text x="${f2(mx + 6)}" y="${f2(my - 6)}" font-family="sans-serif" font-size="11.5" font-weight="700" fill="#b06a0c">外缘净空 ${f2(tight.edgeGap)} / 下限 ${f2(cr.required)}</text>`);
        }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f2(vx)} ${f2(vy)} ${f2(vw)} ${f2(vh)}" role="img" aria-label="双向双行循弧排字校样">${body.join('')}</svg>`;
}

// ---------------------------------------------------------------- 校样 Markdown

function mdTable(headers, rows) {
    const esc = v => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    return [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(r => `| ${r.map(esc).join(' | ')} |`)].join('\n');
}

export function buildProofMarkdown(spec, solution) {
    const out = [];
    out.push('# 循弧排字 · 双向双行校样');
    out.push('');
    out.push(`- 选择策略：${solution.policy}`);
    out.push(`- 圆头笔迹正直径 D = ${solution.diameter}（图纸单位）`);
    out.push(`- 两行笔画外缘净空下限 C = ${solution.clearanceRequired}（可等于下限）`);
    out.push(`- 状态：**${solution.status === 'placed' ? '两行合选完成，须排字符全部排全' : '无解，扣发清稿'}**`);
    if (solution.placedCount)
        out.push(`- 排字统计：第一行 ${solution.placedCount.line1} 位、第二行 ${solution.placedCount.line2} 位；其中有刀痕字符 ${solution.placedCount.inkChars}、空格 ${solution.placedCount.spaces}（按原宽占位、无刀痕）。`);
    out.push('');

    for (const solLine of solution.lines) {
        out.push(`## ${solLine.id} · ${solLine.directionLabel}`);
        out.push('');
        out.push(`原文（按本行读向排列）：\`${solLine.text}\`　｜　字高 H=${solLine.size}　字距 K=${solLine.tracking}　两端护边=${solLine.margin}　基线偏移(读向法线)=${solLine.offset}　本行笔径=${solLine.diameter}　曲线弧长=${f3(solLine.totalArc)}`);
        out.push('');
        out.push('候选中心（按图纸方向量出；阅读早序已随方向重排）：');
        out.push('');
        out.push(mdTable(['站位号', '输入序号', '图纸中心 (x,y)', '图纸弧长 s', '阅读弧位 q', '切向角°', '投影残差'],
            solLine.stations.map(s => [`S${s.stationNo}`, s.stationIndex, `(${s.x}, ${s.y})`, s.arcS, s.readingQ, s.tangentDeg, s.projectionResidual])));
        out.push('');
        if (solLine.assignments) {
            out.push('实际站位（逐位择早结果）与足笔宽字形：');
            out.push('');
            out.push(mdTable(['阅读位', '字符', '站位', '实际中心 (x,y)', '弧长 s', '阅读 q', '阅读切向°', '原字宽', '原宽占位 [起,止]', '字距余量', '刀痕'],
                solLine.assignments.map(a => [
                    a.pos + 1,
                    a.isSpace ? '␠空格' : a.char,
                    `S${a.stationNo}`,
                    `(${a.center[0]}, ${a.center[1]})`,
                    a.arcS, a.readingQ, a.readingAngleDeg,
                    a.glyphWidth,
                    `[${a.widthBox[0]}, ${a.widthBox[1]}]`,
                    a.spacingFromPrevious ? `${a.spacingFromPrevious.margin}（需${a.spacingFromPrevious.requiredCenterArc}/实${a.spacingFromPrevious.actualCenterArc}）` : '—（首字）',
                    a.hasCut ? `圆头笔迹 d=${a.penDiameter}，${a.segmentCount} 段中心线` : '无（空格原宽占位）',
                ])));
            out.push('');
        } else {
            out.push(`**本行未排出：第 ${solution.failure?.pos + 1} 位 “${solution.failure?.char}” 无可行站位。**`);
            out.push('');
        }
    }

    if (solution.clearanceReport) {
        const cr = solution.clearanceReport;
        out.push('## 两行同图纸笔画外缘净空核验');
        out.push('');
        out.push(`全局最小外缘净空 = **${cr.minEdgeGap}**（下限 ${cr.required}，余量 ${cr.margin}）；全部跨线字符对：${cr.allPass ? '均满足' : '存在不满足'}。`);
        out.push('');
        out.push(mdTable(['L1 位/字/站位', 'L2 位/字/站位', '中心线最小距', '外缘净空', '判定'],
            cr.pairs.map(p => [
                `${p.line1Pos + 1}/${p.line1Char}/S${p.stationNo1}`,
                `${p.line2Pos + 1}/${p.line2Char}/S${p.stationNo2}`,
                p.minCenterDistance,
                p.edgeGap,
                p.ok ? '≥下限 OK' : '不足 FAIL',
            ])));
        out.push('');
    }

    if (solution.failure) {
        out.push('## 无解明细（扣清稿）');
        out.push('');
        out.push(solution.failure.message);
        out.push('');
        out.push(mdTable(['尝试站位', '不可行原因'], solution.failure.tried.map(t => [`S${t.stationNo}`, t.reasons.join('；')])));
        out.push('');
        out.push('按规则不生成机器清稿与足笔宽成稿；仅保留本报告与 solution.json 供复核。');
        out.push('');
    }
    return out.join('\n');
}

// ---------------------------------------------------------------- 机器稿

const CHAR_ID = { '/': 'SLASH', '-': 'HYPHEN', '.': 'DOT', ' ': 'SPACE' };

function collectCharRegions(spec, solution) {
    const characters = [];
    const allSegs = [];
    spec.lines.forEach((line, li) => {
        const solLine = solution.lines.find(s => s.id === line.id);
        if (!solLine?.assignments)
            return;
        for (const a of solLine.assignments) {
            if (!a.hasCut)
                continue;
            const p = getPlacement(line, a.pos, a.stationIndex);
            const segInputs = p.segments.map(([u, v]) => ({ a: u, b: v, r: p.radius }));
            const unioned = strokeContours(segInputs);
            const regions = unioned.regions.map(r => ({
                outer: r.outer.map(q => [Math.round(q[0] * 1000) / 1000, Math.round(q[1] * 1000) / 1000]),
                holes: r.holes.map(h => h.map(q => [Math.round(q[0] * 1000) / 1000, Math.round(q[1] * 1000) / 1000])),
            }));
            characters.push({
                lineId: line.id, lineIndex: li, pos: a.pos, char: a.char,
                charId: CHAR_ID[a.char] ?? a.char,
                stationIndex: a.stationIndex, stationNo: a.stationNo,
                center: a.center, diameter: line.diameter,
                contourCycles: unioned.cycles.length, contourGrid: Math.round(unioned.grid * 1000) / 1000,
                regions,
            });
            allSegs.push(...segInputs);
        }
    });
    return { characters, allSegs };
}

function machineViewBox(regionSets, pad = 6) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const eat = p => { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; };
    for (const rs of regionSets)
        for (const r of rs) { r.outer.forEach(eat); r.holes.forEach(h => h.forEach(eat)); }
    if (!Number.isFinite(x0))
        return '0 0 100 100';
    return `${f2(x0 - pad)} ${f2(y0 - pad)} ${f2(x1 - x0 + pad * 2)} ${f2(y1 - y0 + pad * 2)}`;
}

export function buildMachineDraft(spec, solution) {
    const { characters, allSegs } = collectCharRegions(spec, solution);

    // 每字并成的下刀区：闭合外轮廓 + 内孔，evenodd 成孔。
    const perCharSvg = [];
    const allRegionSets = characters.map(c => c.regions);
    perCharSvg.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${machineViewBox(allRegionSets)}" role="img" aria-label="每字笔迹并成的实际下刀区（闭合外轮廓与内孔）">`);
    for (const c of characters) {
        const gid = `cut-${c.lineId}-${String(c.pos + 1).padStart(2, '0')}-${c.charId}`;
        perCharSvg.push(`<g id="${gid}" data-line="${xml(c.lineId)}" data-pos="${c.pos + 1}" data-char="${xml(c.char)}" data-station="S${c.stationNo}" data-diameter="${c.diameter}">`);
        perCharSvg.push(`<title>${xml(`${c.lineId} 第${c.pos + 1}位 “${c.char}” @ S${c.stationNo}：每字圆头笔迹并集下刀区`)}</title>`);
        for (const r of c.regions)
            perCharSvg.push(`<path data-role="cut-region" fill="#111111" fill-rule="evenodd" d="${pathD([r.outer, ...r.holes])}"/>`);
        perCharSvg.push('</g>');
    }
    perCharSvg.push('</svg>');

    // 整稿并集：所有字、两行的笔迹在场中取 min 后重新提轮廓，任何重叠只保留一条边界、绝不重复切。
    const jobUnion = strokeContours(allSegs);
    const jobRegions = jobUnion.regions.map(r => ({
        outer: r.outer.map(q => [Math.round(q[0] * 1000) / 1000, Math.round(q[1] * 1000) / 1000]),
        holes: r.holes.map(h => h.map(q => [Math.round(q[0] * 1000) / 1000, Math.round(q[1] * 1000) / 1000])),
    }));
    const jobSvg = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${machineViewBox([jobRegions])}" role="img" aria-label="全行实际下刀区并集（重叠处不重复切）">`,
        `<title>两行全部圆头笔迹的并集下刀区：闭合外轮廓与内孔，重叠只切一次</title>`];
    for (const r of jobRegions)
        jobSvg.push(`<path data-role="job-cut-region" fill="#111111" fill-rule="evenodd" d="${pathD([r.outer, ...r.holes])}"/>`);
    jobSvg.push('</svg>');

    const json = {
        format: 'arc-two-line-machine/v1',
        description: '每字圆头笔迹（给定正直径）并成的实际下刀区；regions[].outer 为闭合外轮廓，holes 为内孔；坐标为图纸坐标。machine-job-union.svg 为整稿并集，重叠处不重复切。',
        diameter: solution.diameter,
        clearanceRequired: solution.clearanceRequired,
        status: solution.status,
        characters,
        jobRegions,
    };
    return { machineSvg: perCharSvg.join(''), jobUnionSvg: jobSvg.join(''), machineJson: json };
}
