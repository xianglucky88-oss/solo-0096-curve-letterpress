import assert from 'node:assert/strict';
import { drainProduct } from '../domain/drain/product.js';
import { drainSample } from '../domain/drain/sample.js';
import { segmentsIntersect, polylinesIntersect } from '../domain/drain/geometry.js';
import { remainingStrips, components, fixingReport } from '../domain/drain/cutting.js';
import { runTrial } from '../domain/drain/trial.js';
import { drainInput } from '../domain/drain/input.js';

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`); };

// 直接用底层模块评估特定子集，避免把求解器选择与核对混在一起。
const evaluate = (raw, selected) => {
    const model = drainInput(raw);
    const strips = remainingStrips(model, selected);
    const groups = components(strips);
    const fixings = fixingReport(model, groups);
    return { model, ...runTrial(model, strips, fixings), strips, groups, fixings };
};

// --- 基础几何：端点/折角接触也判相交 ---
ok('端点接触判为相交', () => {
    assert.equal(segmentsIntersect([0, 0], [2, 0], [2, 0], [2, 3]), true);
    assert.equal(segmentsIntersect([0, 0], [2, 0], [3, 0], [4, 0]), false);
});
ok('共线重叠判为相交', () => {
    assert.equal(segmentsIntersect([0, 0], [4, 0], [2, 0], [6, 0]), true);
});
ok('折角（折线端点）接触判为相交', () => {
    assert.equal(polylinesIntersect([[0, 0], [1, 1], [2, 0]], [[2, 0], [3, 1]]), true);
});

// --- 验收字 O：标准场景，只能选较贵缺口（代价 2）---
const standard = drainProduct.load(drainSample('standard'));
ok('标准场景有解且唯一选择较贵缺口 #1（代价 2）', () => {
    assert.equal(standard.status, 'solved');
    assert.deepEqual(standard.selected, [0]);
    assert.equal(standard.totalCost, 2);
    assert.equal(standard.chosen[0].cost, 2);
});

ok('不切口：无出路（直槽被底横笔挡住）', () => {
    const r = evaluate(drainSample('standard'), []);
    assert.equal(r.ok, false);
    assert.ok(r.reasons.some(x => x.code === 'no-exit'));
});
ok('只切便宜缺口 #2：无出路且开通漏向禁区', () => {
    const r = evaluate(drainSample('standard'), [1]);
    assert.equal(r.ok, false);
    const codes = r.reasons.map(x => x.code);
    assert.ok(codes.includes('no-exit'));
    assert.ok(codes.includes('leak'));
});
ok('只切较贵缺口 #1：到达出板口、不湿禁区、固定点保留', () => {
    const r = evaluate(drainSample('standard'), [0]);
    assert.equal(r.ok, true);
    assert.equal(r.floods[0].reachesExit, true);
    assert.equal(r.floods[0].touchesForbidden, false);
    assert.ok(r.fixings.every(f => f.hasFix));
});
ok('两处一起切：切出无固定点余条', () => {
    const r = evaluate(drainSample('standard'), [0, 1]);
    assert.equal(r.ok, false);
    assert.ok(r.reasons.some(x => x.code === 'unfixed'));
});

// --- (9,24) 改成另一个出板口：两处一起切仍留下无固定点一段 ---
ok('第二出口场景：两处同切仍留下无固定点余条（单切合规，但不允许同切）', () => {
    const product = drainProduct.load(drainSample('second-exit'));
    // 求解器可给出单切合规方案，但绝不会选两处同切。
    assert.ok(product.selected.length <= 1);
    const both = evaluate(drainSample('second-exit'), [0, 1]);
    assert.equal(both.ok, false);
    assert.ok(both.reasons.some(x => x.code === 'unfixed'));
});

// --- 较贵缺口左端移到 7：接触未取掉的端点，仍排不出去 ---
ok('端点接触场景：直槽接触保留端点而阻塞，无解（无出路）', () => {
    const r = drainProduct.load(drainSample('endpoint'));
    assert.equal(r.status, 'unsolved');
    assert.ok(r.reasons.some(x => x.code === 'no-exit'));
    const only = evaluate(drainSample('endpoint'), [0]);
    const direct = only.evaluated.find(c => c.from[0] === 7 && c.from[1] === 17 && c.to[0] === 7);
    assert.equal(direct.blocked, true);
});

// --- 固定点不得切掉：命中开区间的候选被永久禁切 ---
ok('固定点落在候选开区间内时该候选禁切', () => {
    const raw = drainSample('standard');
    raw.gaps[0] = { strip: 1, line: 4, from: [6, 2], to: [8, 2], cost: 1 }; // 顶横笔含固定点 (7.2,2)
    const model = drainInput(raw);
    assert.deepEqual(model.forbiddenByFixing, [0]);
});

// --- 端点保留：切口开区间端点仍在余条上 ---
ok('只移除开区间内部，端点保留（除非落在另一开区间内）', () => {
    const r = evaluate(drainSample('standard'), [0]);
    const bottom = r.strips.filter(s => s.line === 0);
    const allPts = bottom.flatMap(s => [...s.points, ...(s.nodes ?? [])]);
    assert.ok(allPts.some(p => Math.abs(p[0] - 6.5) < 1e-7 && Math.abs(p[1] - 22) < 1e-7));
    assert.ok(allPts.some(p => Math.abs(p[0] - 7.5) < 1e-7 && Math.abs(p[1] - 22) < 1e-7));
    // 开区间内部 (7,22) 已被移除。
    assert.ok(!allPts.some(p => Math.abs(p[0] - 7) < 1e-7 && Math.abs(p[1] - 22) < 1e-7));
});

// --- 求解器排序：最小代价 → 少切 → 候选号 ---
ok('平手时先少切再按候选号', () => {
    const raw = drainSample('standard');
    raw.gaps = [
        { strip: 1, line: 1, from: [6.5, 22], to: [7.5, 22], cost: 1 },
        { strip: 1, line: 1, from: [8.75, 22], to: [9.25, 22], cost: 1 },
    ];
    raw.trial.forbid = [];
    raw.trial.exits = [[7, 24], [9, 24]];
    const r = drainProduct.load(raw);
    assert.equal(r.status, 'solved');
    assert.equal(r.selected.length, 1);
    assert.deepEqual(r.selected, [0]); // 同代价同刀数，候选号小者胜
});

// --- 缺口上限 12 ---
ok('缺口候选超过输入上限时被拒', () => {
    const raw = drainSample('standard');
    raw.gaps = Array.from({ length: 201 }, () => ({ strip: 1, line: 1, from: [6.5, 22], to: [6.6, 22], cost: 1 }));
    assert.throws(() => drainInput(raw), /缺口候选/);
});

// --- 视图与下载 ---
ok('实切稿在有解时提供 SVG/JSON 下载，无解时不提供', () => {
    const cutView = drainProduct.views.find(v => v.id === 'drain-cut');
    const files = cutView.read(standard).files;
    assert.ok(files.some(f => f.name.endsWith('.svg')));
    const unsolved = drainProduct.load(drainSample('endpoint'));
    assert.equal(cutView.read(unsolved).files.length, 0);
});
ok('试水图按注水点给出同版湿槽与阻塞', () => {
    const trialView = drainProduct.views.find(v => v.id === 'drain-trial');
    const out = trialView.read(standard, { inject: 0 });
    assert.ok(out.art.svg.includes('<svg'));
    assert.equal(out.metrics[2][1], '否'); // 不湿禁区
});

console.log(`\n排水验收 ${passed} 项全部通过。`);
