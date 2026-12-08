// 双向双行刻字工作台页面：同一套领域引擎（domain/twoline.js + twoline-output.js）
// 在浏览器中求解并展示校样、站位表与机器稿下载。
import { normalizeInstance, solveSpec } from '../domain/twoline.js';
import { buildProofSvg, buildProofMarkdown, buildMachineDraft } from '../domain/twoline-output.js';
import { download } from './download.js';

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function notice(message, error = false) {
    const node = $('#tl-notice');
    node.textContent = message;
    node.style.color = error ? '#a24037' : '';
}

function lineTable(sl, solution) {
    let body;
    if (sl.assignments) {
        body = sl.assignments.map(a => `<tr>
            <td>${a.pos + 1}</td>
            <td>${a.isSpace ? '␠空格' : esc(a.char)}</td>
            <td>S${a.stationNo}</td>
            <td>(${a.center[0]}, ${a.center[1]})</td>
            <td>${a.arcS}</td>
            <td>${a.readingQ}</td>
            <td>${a.readingAngleDeg}</td>
            <td>${a.glyphWidth}</td>
            <td>${a.spacingFromPrevious ? a.spacingFromPrevious.margin : '—'}</td>
            <td>${a.hasCut ? `圆头 d=${a.penDiameter}` : '无刀痕'}</td>
        </tr>`).join('');
    } else {
        const f = solution.failure;
        body = `<tr><td colspan="10">本行未排出：${esc(f ? f.message : '无可行站位')}</td></tr>`;
    }
    return `<section><h2>${esc(sl.id)} · ${esc(sl.directionLabel)} · 原文 “${esc(sl.text)}”</h2>
    <table><thead><tr><th>阅读位</th><th>字符</th><th>实际站位</th><th>中心 (x,y)</th><th>图纸弧长 s</th><th>阅读 q</th><th>阅读切向°</th><th>原字宽</th><th>字距余量</th><th>刀痕</th></tr></thead>
    <tbody>${body}</tbody></table></section>`;
}

function clearanceTable(solution) {
    const cr = solution.clearanceReport;
    if (!cr)
        return '';
    const rows = [...cr.pairs].sort((a, b) => a.edgeGap - b.edgeGap).slice(0, 12).map(p => `<tr>
        <td>${p.line1Pos + 1}/${esc(p.line1Char)}/S${p.stationNo1}</td>
        <td>${p.line2Pos + 1}/${esc(p.line2Char)}/S${p.stationNo2}</td>
        <td>${p.minCenterDistance}</td><td>${p.edgeGap}</td>
        <td>${p.ok ? 'OK' : '不足'}</td></tr>`).join('');
    return `<section><h2>两行外缘净空（最小 ${cr.minEdgeGap} / 下限 ${cr.required}，最紧 12 对）</h2>
    <table><thead><tr><th>第一行</th><th>第二行</th><th>中心线距</th><th>外缘净空</th><th>判定</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function render(source) {
    const spec = normalizeInstance(source);
    const solution = solveSpec(spec);
    const proofSvg = buildProofSvg(spec, solution);
    const markdown = buildProofMarkdown(spec, solution);
    const machine = solution.status === 'placed' ? buildMachineDraft(spec, solution) : null;

    $('#tl-proof').innerHTML = proofSvg;
    const metricRows = [
        ['状态', solution.status === 'placed' ? '两行合选排全' : '无解 · 扣发清稿'],
        ['圆头笔径 D', solution.diameter],
        ['净空下限 C', solution.clearanceRequired],
    ];
    if (solution.placedCount) {
        metricRows.push(
            ['字符位（L1/L2）', `${solution.placedCount.line1} / ${solution.placedCount.line2}`],
            ['有刀痕字 / 空格', `${solution.placedCount.inkChars} / ${solution.placedCount.spaces}`],
            ['最小外缘净空', `${solution.clearanceReport.minEdgeGap}（余量 ${solution.clearanceReport.margin}）`],
        );
    }
    if (solution.failure)
        metricRows.push(['失败位置', `${solution.failure.phase} 第 ${solution.failure.pos + 1} 位 “${solution.failure.char}”`]);
    $('#tl-metrics').innerHTML = metricRows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    $('#tl-description').textContent = solution.status === 'placed' ? solution.policy : solution.failure.message;
    $('#tl-records').innerHTML = solution.lines.map(sl => lineTable(sl, solution)).join('') + clearanceTable(solution);

    const files = [
        { name: 'proof.svg', body: proofSvg, type: 'image/svg+xml', label: '下载校样 proof.svg（足笔宽字形+实际站位）' },
        { name: 'proof.md', body: markdown, type: 'text/markdown', label: '下载校样表 proof.md' },
        { name: 'solution.json', body: JSON.stringify(solution, null, 2), type: 'application/json', label: '下载 solution.json' },
    ];
    if (machine) {
        files.push(
            { name: 'machine.svg', body: machine.machineSvg, type: 'image/svg+xml', label: '下载机器稿 machine.svg（每字外轮廓+内孔）' },
            { name: 'machine-job-union.svg', body: machine.jobUnionSvg, type: 'image/svg+xml', label: '下载整稿并集 machine-job-union.svg（重叠不重复切）' },
            { name: 'machine.json', body: JSON.stringify(machine.machineJson, null, 2), type: 'application/json', label: '下载 machine.json（轮廓坐标）' },
        );
    }
    $('#tl-exports').replaceChildren(...files.map(file => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = file.label;
        button.onclick = () => download(file);
        return button;
    }));
    notice(solution.status === 'placed' ? '求解完成：两行须排字符全部排全，产物可下载。' : '无解：按规则扣发机器清稿，仅保留报告。', solution.status !== 'placed');
}

async function loadExample() {
    try {
        const response = await fetch('./data/twoline-instance.json');
        if (!response.ok)
            throw new Error(`HTTP ${response.status}`);
        const text = await response.text();
        $('#tl-source').value = text;
        render(JSON.parse(text));
    } catch (error) {
        notice(`示例自动载入失败（${error.message}）：可用“打开素材”选择 data/twoline-instance.json，或粘贴 JSON 后应用。`, true);
    }
}

$('#tl-apply').addEventListener('click', () => {
    try {
        render(JSON.parse($('#tl-source').value));
    } catch (error) {
        notice(`素材无效：${error.message}`, true);
    }
});
$('#tl-reset').addEventListener('click', loadExample);
$('#tl-file').addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file)
        return;
    const text = await file.text();
    $('#tl-source').value = text;
    try {
        render(JSON.parse(text));
    } catch (error) {
        notice(`素材无效：${error.message}`, true);
    }
});

loadExample();
