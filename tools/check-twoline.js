#!/usr/bin/env node
// 双向双行循弧刻字的领域自检：
//   node tools/check-twoline.js
// 覆盖：输入边界、逐位择早的标准答案、占位完整/字距/站位互异、正反向切向法线、
// 禁排仍用图纸弧长、圆头外缘净空与“可等于下限”、无解扣清稿（含 CLI）、
// 校样 SVG/MD 内容、机器稿闭合外轮廓+内孔对精确笔迹预言机的覆盖一致性。

import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { normalizeInstance, solveSpec, solveInstance, getPlacement, pairEdgeClearance } from '../domain/twoline.js';
import { buildProofSvg, buildProofMarkdown, buildMachineDraft } from '../domain/twoline-output.js';
import { strokeContours, contoursCover } from '../domain/rastercontour.js';
import { glyph } from '../domain/alphabet.js';
import { pointSegment, capsulePolygon, unionContours, signedArea } from '../domain/cutunion.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixturePath = resolve(root, 'data/twoline-instance.json');
const TOL = 1e-6;
let groups = 0;
let failures = 0;

async function test(name, fn) {
    groups++;
    try {
        await fn();
        console.log(`  ok  ${name}`);
    } catch (error) {
        failures++;
        console.error(`  FAIL ${name}\n       ${error?.stack?.split('\n').slice(0, 3).join('\n       ')}`);
    }
}

function lcg(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const rawFixture = JSON.parse(await readFile(fixturePath, 'utf8'));

await test('素材通过校验且达到 12 字符 / 24 站位上限场景', () => {
    const spec = normalizeInstance(rawFixture);
    assert.equal(spec.lines[0].chars.length, 12);
    assert.equal(spec.lines[0].stations.length, 24);
    assert.equal(spec.lines[1].direction, 'reverse');
    assert.equal(spec.diameter > 0, true);
});

await test('标准答案：第一行、第二行按阅读次序逐位择早（含禁排跳段与净空跳站）', () => {
    const sol = solveInstance(rawFixture);
    assert.equal(sol.status, 'placed');
    assert.deepEqual(sol.lines[0].assignments.map(a => a.stationIndex), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 14, 15]);
    assert.deepEqual(sol.lines[1].assignments.map(a => a.stationIndex), [21, 20, 19, 18, 17, 16, 15, 13]);
    assert.equal(sol.lines[0].assignments.map(a => a.char).join(''), 'ARC TYPE SET');
    assert.equal(sol.lines[1].assignments.map(a => a.char).join(''), 'CUT LINE');
    // L2 末字 E 的最早站位 S15（输入下标 14）因净空被拒，记录在案。
    const pos8 = sol.lines[1].greedy.consideredByPos[7];
    const s15 = pos8.find(c => c.stationIndex === 14);
    assert.equal(s15.eligible, false);
    assert.ok(s15.reasons.some(r => r.includes('净空')));
    assert.ok(Math.abs(s15.clearance.edgeGap - 5.462) < 0.01);
});

await test('所有站位选择满足：互异、原宽占位完整落入可用弧段、字距、阅读弧位递增', () => {
    const spec = normalizeInstance(rawFixture);
    const sol = solveSpec(spec);
    sol.lines.forEach((sl, li) => {
        const line = spec.lines[li];
        const used = new Set();
        let prevQ = -Infinity;
        sl.assignments.forEach((a, i) => {
            assert.ok(!used.has(a.stationIndex), `line ${line.id} station reused`);
            used.add(a.stationIndex);
            assert.ok(a.readingQ > prevQ + TOL, `line ${line.id} reading order not monotone`);
            prevQ = a.readingQ;
            assert.ok(a.containedInterval, `${line.id} pos ${i} not contained`);
            const [u0, u1] = a.containedInterval;
            assert.ok(a.widthBox[0] >= u0 - 1e-6 && a.widthBox[1] <= u1 + 1e-6);
            if (a.spacingFromPrevious) {
                assert.ok(a.spacingFromPrevious.margin >= -1e-6, `line ${line.id} pos ${i} tracking violated`);
                assert.ok(a.spacingFromPrevious.actualCenterArc >= a.spacingFromPrevious.requiredCenterArc - 1e-6);
            }
            const st = line.stations.find(s => s.index === a.stationIndex);
            assert.ok(st);
            assert.ok(Math.abs(st.given[0] - a.center[0]) < 1e-3 && Math.abs(st.given[1] - a.center[1]) < 1e-3);
        });
    });
});

await test('反读行字形与基线偏移随阅读切向/法线（角=图纸切向+π），禁排仍用图纸弧长', () => {
    const spec = normalizeInstance(rawFixture);
    const sol = solveSpec(spec);
    const l1 = spec.lines[0], l2 = spec.lines[1];
    sol.lines[0].assignments.forEach(a => {
        const st = l1.stations.find(s => s.index === a.stationIndex);
        let d = Math.abs(a.readingAngleDeg - (st.theta * 180) / Math.PI) % 360;
        d = Math.min(d, 360 - d);
        assert.ok(d < 0.002); // 结果角度按 0.001 取整
    });
    sol.lines[1].assignments.forEach(a => {
        const st = l2.stations.find(s => s.index === a.stationIndex);
        const expected = (st.theta * 180) / Math.PI + 180;
        let d = Math.abs(a.readingAngleDeg - expected) % 360;
        d = Math.min(d, 360 - d);
        assert.ok(d < 0.002, `reverse frame angle off: ${d}`);
        // 占位区间与禁排都在图纸 s 坐标：宽度盒端点围绕 arcS 对称。
        assert.ok(Math.abs((a.widthBox[0] + a.widthBox[1]) / 2 - a.arcS) < 1e-6);
    });
    // L2 的禁排 [248,290] 是图纸 s；被拒站位 S9/S10/S11 正落其中。
    const pos1 = sol.lines[1].greedy.consideredByPos[0];
    for (const idx of [8, 9, 10]) {
        const c = pos1.find(x => x.stationIndex === idx);
        assert.ok(c && !c.eligible && c.reasons.some(r => r.includes('不能完整落入')));
    }
});

await test('空格按原宽占位且无刀痕；非空格均有圆头笔迹段', () => {
    const spec = normalizeInstance(rawFixture);
    const sol = solveSpec(spec);
    const spaces = sol.lines.flatMap(l => l.assignments.filter(a => a.isSpace));
    assert.equal(spaces.length, 3);
    for (const a of spaces) {
        assert.equal(a.hasCut, false);
        assert.equal(a.segmentCount, 0);
        assert.ok(Math.abs(a.glyphWidth - glyph(' ').width * 26) < 1e-6);
    }
    for (const l of sol.lines)
        for (const a of l.assignments)
            if (!a.isSpace) {
                assert.ok(a.hasCut && a.segmentCount > 0);
                const model = glyph(a.char);
                assert.equal(a.strokeCount, model.lines.length);
            }
});

await test('两行外缘净空独立复算一致，全局最小值满足下限 6', () => {
    const spec = normalizeInstance(rawFixture);
    const sol = solveSpec(spec);
    assert.equal(sol.clearanceReport.allPass, true);
    assert.ok(Math.abs(sol.clearanceReport.minEdgeGap - 8.128) < 0.01);
    const [l1, l2] = spec.lines;
    let rawMin = Infinity;
    for (let ci = 0; ci < l1.chars.length; ci++) {
        const sj = sol.lines[0].assignments[ci].stationIndex;
        const a = getPlacement(l1, ci, sj);
        if (!a.ink) continue;
        for (let oci = 0; oci < l2.chars.length; oci++) {
            const osj = sol.lines[1].assignments[oci].stationIndex;
            const b = getPlacement(l2, oci, osj);
            if (!b.ink) continue;
            const cr = pairEdgeClearance(l1, ci, sj, l2, oci, osj, 6);
            rawMin = Math.min(rawMin, cr.edgeGap);
            assert.ok(cr.ok);
        }
    }
    assert.ok(Math.abs(rawMin - sol.clearanceReport.minEdgeGap) < 0.002);
});

await test('净空可等于下限：C=精确最小外缘距时排全且判 OK；略增即无解扣清稿', () => {
    const horizontal = (y) => [[[0, y], [100, y], [300, y], [400, y]]];
    const base = {
        version: 2, diameter: 6, clearance: 0,
        lines: [
            { id: 'L1', curve: horizontal(100), direction: 'forward', text: 'A', fontSize: 20, tracking: 4, margin: 0, offset: 0, blocks: [], stations: [[200, 100]] },
            { id: 'L2', curve: horizontal(200), direction: 'forward', text: 'A', fontSize: 20, tracking: 4, margin: 0, offset: 0, blocks: [], stations: [[200, 200]] },
        ],
    };
    const spec0 = normalizeInstance(base);
    const sol0 = solveSpec(spec0);
    assert.equal(sol0.status, 'placed');
    const g = pairEdgeClearance(spec0.lines[0], 0, 0, spec0.lines[1], 0, 0, 0).edgeGap;
    assert.ok(Number.isFinite(g) && g > 10);
    const eq = solveInstance({ ...base, clearance: g });
    assert.equal(eq.status, 'placed');
    assert.equal(eq.clearanceReport.allPass, true);
    assert.ok(eq.clearanceReport.minEdgeGap + 1e-3 >= g);
    const tight = solveInstance({ ...base, clearance: g + 0.01 });
    assert.equal(tight.status, 'no-solution');
    assert.equal(tight.failure.phase, 'line2');
    assert.ok(/无满足/.test(tight.failure.message));
});

await test('输入边界与字库校验', () => {
    assert.throws(() => normalizeInstance({ ...rawFixture, diameter: 0 }), /直径/);
    assert.throws(() => normalizeInstance({ ...rawFixture, clearance: -1 }), /净空/);
    assert.throws(() => normalizeInstance({ ...rawFixture, lines: rawFixture.lines.slice(0, 1) }), /恰好 2 行/);
    const badDir = structuredClone(rawFixture); badDir.lines[1].direction = 'sideways';
    assert.throws(() => normalizeInstance(badDir), /阅读方向/);
    const longText = structuredClone(rawFixture); longText.lines[0].text = 'ABCDEFGHIJKLM'; // 13
    assert.throws(() => normalizeInstance(longText), /1–12/);
    const manyStations = structuredClone(rawFixture); manyStations.lines[0].stations = Array.from({ length: 25 }, (_, i) => [i, i]);
    assert.throws(() => normalizeInstance(manyStations), /1–24/);
    const badChar = structuredClone(rawFixture); badChar.lines[0].text = 'ARC 字';
    assert.throws(() => normalizeInstance(badChar), /字库外/);
    const disconnected = structuredClone(rawFixture); disconnected.lines[0].curve[1][0] = [999, 999];
    assert.throws(() => normalizeInstance(disconnected), /首尾相接/);
});

await test('机器稿轮廓：每字闭合外轮廓+内孔，且对精确圆头笔迹预言机无越界矛盾', () => {
    const spec = normalizeInstance(rawFixture);
    const sol = solveSpec(spec);
    const machine = buildMachineDraft(spec, sol);
    const mj = machine.machineJson;
    assert.equal(mj.characters.length, 17);
    assert.equal(mj.jobRegions.length, 17);
    // A/R/P 的单线笔画在给定笔径下围成内孔。
    const holeChars = new Map(mj.characters.map(c => [c.char + c.lineId, c.regions.reduce((n, r) => n + r.holes.length, 0)]));
    assert.ok(holeChars.get('AL1') >= 1);
    assert.ok(holeChars.get('RL1') >= 1);
    assert.ok(holeChars.get('PL1') >= 1);
    assert.equal(mj.jobRegions.reduce((n, r) => n + r.holes.length, 0), 3);

    const rnd = lcg(20261208);
    for (const c of mj.characters) {
        const line = spec.lines.find(l => l.id === c.lineId);
        const a = sol.lines.find(s => s.id === c.lineId).assignments[c.pos];
        const p = getPlacement(line, c.pos, c.stationIndex);
        const segInputs = p.segments.map(([u, v]) => ({ a: u, b: v, r: p.radius }));
        const check = strokeContours(segInputs, { grid: 0.12 });
        assert.ok(check.regions.length >= 1, `${c.lineId} ${c.char} no outer`);
        // 用产物 JSON 中（已化简/取整）的环做覆盖一致性，容差一个网格带。
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const s of p.segments) for (const q of [s[0], s[1]]) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
        x0 -= p.radius + 2; y0 -= p.radius + 2; x1 += p.radius + 2; y1 += p.radius + 2;
        let violations = 0;
        for (let k = 0; k < 1200; k++) {
            const px = x0 + rnd() * (x1 - x0), py = y0 + rnd() * (y1 - y0);
            let sd = Infinity;
            for (const [u, v] of p.segments)
                sd = Math.min(sd, pointSegment([px, py], u, v).distance - p.radius);
            const covered = contoursCover(c.regions, [px, py]);
            if (sd < -0.22 && !covered) violations++;
            if (sd > 0.22 && covered) violations++;
        }
        assert.equal(violations, 0, `${c.lineId} ${c.char} contour coverage violations`);
    }
    // SVG 结构：每字一组、evenodd、title 闭合、无 Infinity。
    assert.ok(machine.machineSvg.startsWith('<svg'));
    assert.equal((machine.machineSvg.match(/<title>/g) || []).length, 17);
    assert.equal((machine.machineSvg.match(/<\/title>/g) || []).length, 17);
    assert.equal((machine.machineSvg.match(/data-role="cut-region"/g) || []).length, 17);
    assert.ok(machine.machineSvg.includes('fill-rule="evenodd"'));
    assert.ok(!machine.machineSvg.includes('Infinity'));
    assert.equal((machine.jobUnionSvg.match(/data-role="job-cut-region"/g) || []).length, 17);
});

await test('校样 SVG/Markdown 列出实际站位与足笔宽字形', () => {
    const spec = normalizeInstance(rawFixture);
    const sol = solveSpec(spec);
    const svg = buildProofSvg(spec, sol);
    const md = buildProofMarkdown(spec, sol);
    assert.ok(svg.includes('viewBox="6 '));
    assert.ok(!svg.includes('Infinity'));
    assert.ok(svg.includes('stroke-width="6"')); // 足笔宽 = 给定正直径
    assert.ok(svg.includes('S14'));            // L2 末字实际站位
    assert.ok(svg.includes('外缘净空'));
    assert.ok(md.includes('ARC TYPE SET'));
    assert.ok(md.includes('CUT LINE'));
    assert.ok(md.includes('实际站位（逐位择早结果）'));
    assert.ok(md.includes('S14'));
    assert.ok(md.includes('外缘净空'));
    assert.ok(md.includes('无（空格原宽占位）'));
});

await test('几何内核：单胶囊一个外环；闭合环笔迹产出外轮廓与内孔', () => {
    const cap = capsulePolygon([0, 0], [100, 0], 6, 24);
    const one = unionContours([cap]);
    assert.equal(one.regions.length, 1);
    assert.equal(one.regions[0].holes.length, 0);
    assert.ok(contoursCover(one.cycles, [50, 0]));
    assert.ok(!contoursCover(one.cycles, [50, 20]));
    const N = 40, R = 30, C = [200, 200], pts = [];
    for (let k = 0; k < N; k++) { const a = (2 * Math.PI * k) / N; pts.push([C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)]); }
    const rings = [];
    for (let k = 0; k < N; k++) rings.push(capsulePolygon(pts[k], pts[(k + 1) % N], 6, 12));
    const ringUnion = unionContours(rings);
    assert.ok(ringUnion.regions[0].holes.length >= 1);
    assert.ok(!contoursCover(ringUnion.cycles, C));
    assert.ok(contoursCover(ringUnion.cycles, [C[0], C[1] + R]));
    assert.ok(Math.abs(signedArea(cap)) > 1200); // 体育场面积 ≈ 100*12 + π*36
});

await test('CLI 端到端：示例产出全部交付物；无解素材扣发清稿并写报告', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'twoline-check-'));
    try {
        const out1 = join(tmp, 'out-ok');
        const stdout = execFileSync(process.execPath, [resolve(root, 'tools/twoline.js'), fixturePath, out1], { encoding: 'utf8' });
        assert.ok(stdout.includes('已排全'));
        for (const name of ['solution.json', 'proof.md', 'proof.svg', 'machine.json', 'machine.svg', 'machine-job-union.svg'])
            await access(join(out1, name));
        const mj = JSON.parse(await readFile(join(out1, 'machine.json'), 'utf8'));
        assert.equal(mj.status, 'placed');
        assert.equal(mj.characters.length, 17);

        const infeasible = structuredClone(rawFixture);
        infeasible.clearance = 1000;
        const inPath = join(tmp, 'infeasible.json');
        await writeFile(inPath, JSON.stringify(infeasible), 'utf8');
        const out2 = join(tmp, 'out-no');
        const out = execFileSync(process.execPath, [resolve(root, 'tools/twoline.js'), inPath, out2], { encoding: 'utf8' });
        assert.ok(out.includes('无解'));
        const solNo = JSON.parse(await readFile(join(out2, 'solution.json'), 'utf8'));
        assert.equal(solNo.status, 'no-solution');
        assert.equal(solNo.failure.phase, 'line2');
        await access(join(out2, 'no-clean-draft.md'));
        await assert.rejects(access(join(out2, 'machine.svg')));
    } finally {
        await rm(tmp, { recursive: true, force: true });
    }
});

console.log(`\ncheck-twoline: ${groups - failures}/${groups} 组检查通过。`);
if (failures) {
    console.error(`check-twoline: ${failures} 组失败。`);
    process.exit(1);
}
