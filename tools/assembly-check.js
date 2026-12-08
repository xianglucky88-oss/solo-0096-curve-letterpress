import assert from 'node:assert/strict';
import { product } from '../domain/product.js';
import { curatedTDemo } from '../domain/assembly-example.js';
import { normalizeExplicitNetwork, intersectSegments, resolveEdgeLimit } from '../domain/wire-network.js';
import { solveAssembly } from '../domain/assembly-solve.js';
import { verifyInstallation, createSignoff, retestSignoff } from '../domain/assembly-verify.js';
import { assertNoNetworkIssues } from '../domain/assembly-error.js';
import { renderPlanSvg, renderVerificationSvg } from '../domain/assembly-svg.js';
import { buildTraceDocument } from '../domain/assembly.js';

function lexWorkOrder(overrides = {}) {
    return {
        id: 'WO-LEX-CHECK',
        lossPerUnit: 0,
        lossModel: 'linear',
        maxStripLength: 100,
        defaultMinBrightness: 0,
        sources: [
            { id: 'S1', node: 'N1', brightness: 100, enabled: true },
            { id: 'S2', node: 'N2', brightness: 100, enabled: true },
        ],
        receivers: [
            { id: 'R1', node: 'N1' },
            { id: 'R2', node: 'N2' },
        ],
        joints: [{ node: 'N1' }, { node: 'N2' }],
        ...overrides,
    };
}

function singleEdgeNetwork() {
    return normalizeExplicitNetwork({
        nodes: [
            { id: 'N1', point: [0, 0] },
            { id: 'N2', point: [10, 0] },
        ],
        edges: [{ id: 'E001', a: 'N1', b: 'N2', length: 10, refs: [{ ordinal: 1, char: 'A' }] }],
    }, { maxEdges: 60 });
}

export async function runAssemblyChecks() {
    // 1. 字典序决胜：同条数、同亮度时选择 E001+（'+' 字典序早于 '-'）。
    {
        const network = singleEdgeNetwork();
        const result = solveAssembly(network, lexWorkOrder());
        assert.equal(result.ok, true);
        assert.equal(result.plan.objective.stripCount, 1);
        assert.deepEqual(result.plan.routes[0].directedEdges, ['E001+']);
        assert.equal(result.plan.routes[0].sourceId, 'S1');
        assert.equal(result.plan.routes[0].receiverId, 'R2');
    }

    // 2. 亮度优先于字典序：高亮度光源对应的反向有向序列更优。
    {
        const network = singleEdgeNetwork();
        const workOrder = lexWorkOrder({
            lossPerUnit: 1,
            sources: [
                { id: 'S1', node: 'N1', brightness: 100, enabled: true },
                { id: 'S2', node: 'N2', brightness: 120, enabled: true },
            ],
        });
        const result = solveAssembly(network, workOrder);
        assert.equal(result.ok, true);
        assert.deepEqual(result.plan.routes[0].directedEdges, ['E001-']);
        assert.equal(result.plan.routes[0].sourceId, 'S2');
        assert.ok(result.plan.objective.minEndBrightness > 109);
    }

    // 3. 随附弧面 T 示例：原排数据不变，真实交点分边，最优两根并通过复核/签署。
    const arranged = product.load(product.sample());
    const demo = curatedTDemo(arranged);
    assert.equal(demo.network.edges.length, 3);
    assert.equal(demo.result.plan.objective.stripCount, 2);
    assert.deepEqual(demo.result.plan.routes.map(route => route.directedEdges), [
        ['E001+', 'E002+'],
        ['E003-'],
    ]);
    assert.equal(demo.report.passed, true);
    assert.equal(demo.report.summary.errorCount, 0);
    const signed = createSignoff({
        actual: demo.actual,
        report: demo.report,
        workOrder: demo.workOrder,
        network: demo.network,
        signedBy: 'assembly-check',
    });
    assert.equal(signed.status, 'signed');
    assert.ok(renderPlanSvg(demo.network, demo.result.plan).includes('<svg'));
    assert.ok(buildTraceDocument({ arranged, network: demo.network, rawWorkOrder: demo.workOrder, plan: demo.result.plan, actual: demo.actual, report: demo.report }).edgeTrace.E003.stripId === 'STRIP-02');

    // 4. 漏铺一条边必须不合格，且不能签署。
    const missingActual = { ...demo.actual, routes: demo.actual.routes.filter(route => route.id !== 'STRIP-02') };
    const missingReport = verifyInstallation(demo.network, demo.workOrder, missingActual);
    assert.equal(missingReport.passed, false);
    assert.ok(missingReport.issues.some(issue => issue.code === 'EDGE_NOT_LAID' && issue.edgeId === 'E003'));
    assert.throws(() => createSignoff({ actual: missingActual, report: missingReport, workOrder: demo.workOrder, network: demo.network }), /不能签署/);

    // 5. 光源降亮到字下限以下：画出不达标子段；签后复测撤签。
    const dimActual = {
        ...demo.actual,
        sources: demo.actual.sources.map(source => source.id === 'S-T-STEM' ? { ...source, brightness: 45 } : source),
    };
    const dimReport = verifyInstallation(demo.network, demo.workOrder, dimActual);
    assert.equal(dimReport.passed, false);
    assert.ok(dimReport.issues.some(issue => issue.code === 'BRIGHTNESS_BELOW_MIN' && issue.edgeId === 'E003'));
    assert.ok(dimReport.failingSegments.some(segment => segment.edgeId === 'E003' && segment.geometry.length === 2));
    const failingSvg = renderVerificationSvg(demo.network, demo.workOrder, dimActual, dimReport);
    assert.ok(failingSvg.includes('stroke="#e11d48"') && failingSvg.includes('<svg'));
    const revoked = retestSignoff({ ...signed, actual: dimActual });
    assert.equal(revoked.status, 'revoked');
    assert.match(revoked.revocationReason, /BRIGHTNESS_BELOW_MIN|亮度/);

    // 6. 光源可在许可端替换；接到未许可端必须失败；近线不得被焊接成交点。
    {
        const replacedActual = {
            ...demo.actual,
            routes: demo.actual.routes.map(route => route.id === 'STRIP-02' ? { ...route, sourceId: 'S-NEW-STEM' } : route),
            sources: [{ id: 'S-NEW-STEM', node: 'N004', brightness: 120, enabled: true, replacement: 'S-T-STEM' }],
        };
        const replacedReport = verifyInstallation(demo.network, demo.workOrder, replacedActual);
        assert.equal(replacedReport.passed, true, replacedReport.issues.map(i => i.message).join('\n'));

        const unlicensedSourceActual = {
            ...replacedActual,
            sources: [{ id: 'S-NEW-STEM', node: 'N999', brightness: 120, enabled: true }],
        };
        const unlicensedReport = verifyInstallation(demo.network, demo.workOrder, unlicensedSourceActual);
        assert.equal(unlicensedReport.passed, false);
        assert.ok(unlicensedReport.issues.some(issue => issue.code === 'SOURCE_TERMINAL_NOT_LICENSED'));

        assert.equal(intersectSegments([0, 0], [10, 0], [0, 0.2], [10, 0.2]), null);
        assert.equal(resolveEdgeLimit(121), 60);
    }

    // 7. 重叠线网退回并标字位；超过 60 边拒绝。
    const overlapNetwork = normalizeExplicitNetwork({
        nodes: [
            { id: 'A', point: [0, 0] },
            { id: 'B', point: [10, 0] },
            { id: 'C', point: [5, 0] },
        ],
        edges: [
            { id: 'E1', a: 'A', b: 'B', refs: [{ ordinal: 1, char: 'A' }] },
            { id: 'E2', a: 'C', b: 'B', refs: [{ ordinal: 2, char: 'R' }] },
        ],
    });
    assert.ok(overlapNetwork.issues.some(issue => issue.code === 'OVERLAP'));
    assert.throws(() => assertNoNetworkIssues(overlapNetwork), /重叠/);

    const nodes = Array.from({ length: 62 }, (_, i) => ({ id: `N${String(i + 1).padStart(3, '0')}`, point: [i, 0] }));
    const edges = Array.from({ length: 61 }, (_, i) => ({ id: `E${String(i + 1).padStart(3, '0')}`, a: nodes[i].id, b: nodes[i + 1].id }));
    const tooMany = normalizeExplicitNetwork({ nodes, edges });
    assert.ok(tooMany.issues.some(issue => issue.code === 'EDGE_LIMIT' && issue.count === 61));

    console.log('assembly-check | 字典序/亮度优化、T 示例 2 条、复核签署、漏铺、降亮撤签、重叠与 60 边上界全部通过');
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href)
    runAssemblyChecks().catch(error => { console.error(error); process.exit(1); });
