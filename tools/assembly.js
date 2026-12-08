import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, basename, dirname, join } from 'node:path';
import { product } from '../domain/product.js';
import { curatedTDemo } from '../domain/assembly-example.js';
import { solveSourceAssembly, buildTraceDocument, verifyPlanAsActual } from '../domain/assembly.js';
import { solveAssembly } from '../domain/assembly-solve.js';
import { buildWireNetwork, normalizeExplicitNetwork, resolveEdgeLimit } from '../domain/wire-network.js';
import { normalizeWorkOrder } from '../domain/assembly-workorder.js';
import { verifyInstallation, createSignoff, retestSignoff } from '../domain/assembly-verify.js';
import { renderPlanSvg, renderVerificationSvg } from '../domain/assembly-svg.js';
import { runAssemblyChecks } from './assembly-check.js';

function parseArgs(argv) {
    const positional = [];
    const flags = {};
    for (let i = 0; i < argv.length; i++) {
        const token = argv[i];
        if (token.startsWith('--')) {
            const key = token.slice(2);
            const next = argv[i + 1];
            if (next == null || next.startsWith('--'))
                flags[key] = true;
            else {
                flags[key] = next;
                i++;
            }
        }
        else
            positional.push(token);
    }
    return { positional, flags };
}

async function readJson(path) {
    return JSON.parse(await readFile(resolve(path), 'utf8'));
}

async function writeJson(path, data) {
    await mkdir(dirname(resolve(path)), { recursive: true });
    await writeFile(resolve(path), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

async function writeText(path, text) {
    await mkdir(dirname(resolve(path)), { recursive: true });
    await writeFile(resolve(path), text, 'utf8');
}

function loadBundle(json) {
    if (json?.actual && json?.workOrder && json?.network)
        return { actual: json.actual, workOrder: json.workOrder, network: json.network, signoff: json };
    return null;
}

async function loadWorkOrderAndNetwork(workOrderPath, networkPath, workOrderJson = null) {
    const workOrder = workOrderJson ?? (workOrderPath ? await readJson(workOrderPath) : null);
    let network = null;
    if (networkPath)
        network = await readJson(networkPath);
    else if (workOrder?.network)
        network = workOrder.network;
    return { workOrder, network };
}

async function commandDemo(flags) {
    const out = resolve(flags.out ?? 'assembly');
    await mkdir(out, { recursive: true });
    const arranged = product.load(product.sample());
    const fullNetwork = buildWireNetwork(arranged.letters, { maxEdges: 60 });
    await writeJson(join(out, 'original-sample-audit.json'), {
        title: '原完整示例线网审计（原字高、字距、弧线、禁排不变）',
        base: {
            text: arranged.spec.chars.join(''),
            fontSize: arranged.spec.size,
            tracking: arranged.spec.tracking,
            margin: arranged.spec.margin,
            offset: arranged.spec.offset,
            blocks: arranged.spec.blocks,
        },
        overflow: arranged.layout.overflow,
        skipAtOrdinal: arranged.layout.skipAt === null ? null : arranged.layout.skipAt + 1,
        visibleNonSpaceCharacters: arranged.letters.filter(letter => letter.lines.length).length,
        network: {
            nodes: fullNetwork.nodes.length,
            physicalEdges: fullNetwork.edges.length,
            rawStrokeSegments: fullNetwork.rawSegmentCount,
            intersectionRecords: fullNetwork.intersectionCount,
        },
        crossCharacterIntersections: fullNetwork.intersections.filter(item => new Set(item.positions.map(position => position.charIndex)).size > 1),
        issues: fullNetwork.issues,
        conclusion: fullNetwork.issues.some(issue => issue.code === 'EDGE_LIMIT')
            ? '完整重复示例分边后超过 60 条；按上限退回或拆成不超过 60 条的工单，原弧排与溢字结果不变。'
            : '完整示例线网满足 60 条上限。',
    });
    const demo = curatedTDemo(arranged);
    const plan = demo.result.plan;
    const trace = buildTraceDocument({
        arranged,
        network: demo.network,
        rawWorkOrder: demo.workOrder,
        workOrder: demo.result.workOrder,
        plan,
        actual: demo.actual,
        report: demo.report,
    });

    await writeJson(join(out, 't-work-order.json'), demo.workOrder);
    await writeJson(join(out, 't-network.json'), demo.network);
    await writeJson(join(out, 't-trace.json'), trace);
    await writeJson(join(out, 't-actual.json'), demo.actual);
    await writeJson(join(out, 't-verification.json'), demo.report);
    await writeText(join(out, 't-assembly.svg'), renderPlanSvg(demo.network, plan));
    for (const route of plan.routes) {
        const singlePlan = { ...plan, routes: [route] };
        await writeText(
            join(out, `t-${route.stripId.toLowerCase()}.svg`),
            renderPlanSvg(demo.network, singlePlan, { showLegend: false, title: `可拆看单根 · ${route.stripId}`, subtitle: route.directedEdges.join(' → ') }),
        );
    }

    const signed = createSignoff({
        actual: demo.actual,
        report: demo.report,
        workOrder: demo.workOrder,
        network: demo.network,
        signedBy: '装配台示例',
    });
    await writeJson(join(out, 't-signed.json'), signed);

    const dimActual = {
        ...demo.actual,
        sources: demo.actual.sources.map(source => source.id === 'S-T-STEM' ? { ...source, brightness: 45 } : source),
    };
    const dimReport = verifyInstallation(demo.network, demo.workOrder, dimActual);
    await writeJson(join(out, 't-dim-verification.json'), dimReport);
    await writeText(join(out, 't-dim-failing.svg'), renderVerificationSvg(demo.network, demo.workOrder, dimActual, dimReport));
    const revoked = retestSignoff({ ...signed, actual: dimActual });
    await writeJson(join(out, 't-revoked-signoff.json'), revoked);

    await writeText(join(out, 'README.md'), `# 导光条装配示例产物

- \`t-work-order.json\`：许可工单（光源、收条端、许可接头与成对过边、损失、长度、字亮度下限）。
- \`t-network.json\`：原示例第 5 字 T 经折点/端点/真实交点分边后的 3 条实物边。
- \`original-sample-audit.json\`：完整原示例的溢字、121 条分边和 60 边上界退回审计。
- \`t-trace.json\`：最优 2 根条、有向边、逐边溯字和亮度剖面。
- \`t-assembly.svg\`：全部导光条装配图；\`t-strip-01.svg\`、\`t-strip-02.svg\` 可拆看单根。
- \`t-actual.json\` / \`t-verification.json\`：按推荐有向边登记的实际安装与复核。
- \`t-signed.json\`：复核合格后的实际版签单。
- \`t-dim-verification.json\` / \`t-dim-failing.svg\`：把竖笔光源降亮到 45 后的复测，红色虚线为不达标子段。
- \`t-revoked-signoff.json\`：签后复测不合格，签单自动撤销。

复跑：\`node tools/assembly.js check\`。
`);

    console.log(`demo | 输出目录 ${out}`);
    console.log(`demo | 网络边=${demo.network.edges.length} 条数=${plan.objective.stripCount} 最暗末端=${plan.objective.minEndBrightness.toFixed(2)} 复核=${demo.report.passed ? 'PASS' : 'FAIL'}`);
    console.log(`demo | 降亮复测问题=${dimReport.summary.errorCount} 不达标子段=${dimReport.summary.failingSegmentCount} 签单状态=${revoked.status}`);
}

async function solveInput(inputJson, inputPath) {
    if (inputJson?.base && inputJson?.workOrder)
        return solveSourceAssembly({ ...inputJson.base, assembly: inputJson.workOrder });
    if (inputJson?.curve && (inputJson.assembly || inputJson.workOrder))
        return solveSourceAssembly(inputJson);
    if (inputJson?.network && (inputJson.sources || inputJson.workOrder)) {
        const rawWorkOrder = inputJson.workOrder ?? inputJson;
        const network = normalizeExplicitNetwork(inputJson.network, { maxEdges: resolveEdgeLimit(rawWorkOrder.maxEdges ?? inputJson.maxEdges) });
        const workOrder = normalizeWorkOrder(rawWorkOrder, network);
        return { network, workOrder, rawWorkOrder, ...solveAssembly(network, workOrder) };
    }
    if (Array.isArray(inputJson?.nodes) && Array.isArray(inputJson?.edges) && inputJson.sources) {
        const network = normalizeExplicitNetwork({ nodes: inputJson.nodes, edges: inputJson.edges }, { maxEdges: resolveEdgeLimit(inputJson.maxEdges) });
        const workOrder = normalizeWorkOrder(inputJson, network);
        return { network, workOrder, rawWorkOrder: inputJson, ...solveAssembly(network, workOrder) };
    }
    throw new Error('无法识别工单 JSON：需要弧排素材 + assembly，或 base/workOrder，或显式 network/workOrder。');
}

async function commandSolve(positional, flags) {
    const inputPath = positional[0];
    if (!inputPath)
        throw new Error('用法：node tools/assembly.js solve <work-order.json> [--out assembly-output]');
    const inputJson = await readJson(inputPath);
    const solved = await solveInput(inputJson, inputPath);
    const baseName = basename(inputPath).replace(/\.json$/i, '');
    const out = resolve(flags.out ?? join('assembly-output', baseName));
    await mkdir(out, { recursive: true });

    if (!solved.ok) {
        await writeJson(join(out, `${baseName}-result.json`), solved);
        console.error(`solve | 无可行装配：${solved.reasons.join('；')}`);
        process.exitCode = 2;
        return;
    }
    const verification = verifyPlanAsActual({ network: solved.network, workOrder: solved.workOrder, plan: solved.plan });
    const trace = buildTraceDocument({
        arranged: solved.arranged ?? null,
        network: solved.network,
        workOrder: solved.workOrder,
        rawWorkOrder: solved.rawWorkOrder ?? inputJson,
        plan: solved.plan,
        actual: verification.actual,
        report: verification.report,
    });
    await writeJson(join(out, `${baseName}-trace.json`), trace);
    await writeText(join(out, `${baseName}-assembly.svg`), renderPlanSvg(solved.network, solved.plan));
    await writeJson(join(out, `${baseName}-actual.json`), verification.actual);
    await writeJson(join(out, `${baseName}-verification.json`), verification.report);
    console.log(`solve | ${solved.plan.objective.stripCount} 根；边=${solved.network.edges.length}；最暗末端=${solved.plan.objective.minEndBrightness.toFixed(2)}；实装复核=${verification.report.passed ? 'PASS' : 'FAIL'}`);
    for (const route of solved.plan.routes)
        console.log(`  ${route.stripId}: ${route.directedEdges.join(' ')} | ${route.sourceId}→${route.receiverId} | ${route.length.toFixed(2)} | 暗端 ${route.endBrightness.toFixed(2)}`);
    console.log(`solve | 产物目录 ${out}`);
}

async function commandVerify(positional, flags) {
    const actualPath = positional[0];
    if (!actualPath)
        throw new Error('用法：node tools/assembly.js verify <actual.json> --work-order <work-order.json> [--network network.json] [--out dir]');
    const actualJson = await readJson(actualPath);
    const bundle = loadBundle(actualJson);
    const actual = bundle?.actual ?? actualJson;
    const { workOrder, network } = bundle ?? await loadWorkOrderAndNetwork(flags['work-order'], flags.network);
    if (!network)
        throw new Error('复核需要线网：用 --network 指定，或在工单中内嵌 network。');
    const report = verifyInstallation(network, workOrder, actual);
    const out = flags.out ? resolve(flags.out) : dirname(resolve(actualPath));
    await writeJson(join(out, `${basename(actualPath).replace(/\.json$/i, '')}.verification.json`), report);
    await writeText(join(out, `${basename(actualPath).replace(/\.json$/i, '')}-check.svg`), renderVerificationSvg(network, workOrder, actual, report));
    console.log(`verify | ${report.status} 条=${report.summary.routeCount} 边=${report.summary.edgeCount} 问题=${report.summary.errorCount} 不达标段=${report.summary.failingSegmentCount}`);
    for (const issue of report.issues)
        console.log(`  [${issue.code}] ${issue.message}`);
    process.exitCode = report.passed ? 0 : 2;
}

async function commandSign(positional, flags) {
    const actualPath = positional[0];
    if (!actualPath || !flags['work-order'])
        throw new Error('用法：node tools/assembly.js sign <actual.json> --work-order <work-order.json> [--network network.json] --out signed.json');
    const actual = await readJson(actualPath);
    const { workOrder, network } = await loadWorkOrderAndNetwork(flags['work-order'], flags.network);
    if (!network)
        throw new Error('签署需要线网：用 --network 指定，或在工单中内嵌 network。');
    const report = verifyInstallation(network, workOrder, actual);
    if (!report.passed) {
        console.error('sign | 复核不合格，拒绝签署：');
        for (const issue of report.issues)
            console.error(`  [${issue.code}] ${issue.message}`);
        process.exitCode = 2;
        return;
    }
    const signoff = createSignoff({ actual, report, workOrder, network, signedBy: flags.by ?? '安装员' });
    const out = resolve(flags.out ?? join(dirname(resolve(actualPath)), 'signed-assembly.json'));
    await writeJson(out, signoff);
    console.log(`sign | 已签署实际版 ${out}（${report.summary.routeCount} 根，${report.summary.edgeCount} 边，最暗末端 ${report.summary.minEndBrightness.toFixed(2)}）`);
}

async function commandRetest(positional, flags) {
    const signedPath = positional[0];
    if (!signedPath)
        throw new Error('用法：node tools/assembly.js retest <signed.json> [--out retested.json]');
    const signoff = await readJson(signedPath);
    if (!signoff.network || !signoff.workOrder || !signoff.actual)
        throw new Error('签单文件须包含 network、workOrder 和 actual。');
    const retested = retestSignoff(signoff, { signedBy: flags.by ?? signoff.signedBy });
    const out = resolve(flags.out ?? signedPath.replace(/\.json$/i, '.retested.json'));
    await writeJson(out, retested);
    console.log(`retest | 签单状态=${retested.status}`);
    if (retested.status === 'revoked') {
        console.log(retested.revocationReason);
        process.exitCode = 3;
    }
}

const parsedArgs = parseArgs(process.argv.slice(2));
const command = parsedArgs.positional[0] ?? 'check';
const commandArgs = parsedArgs.positional.slice(1);
if (command === 'check')
    await runAssemblyChecks();
else if (command === 'demo')
    await commandDemo(parsedArgs.flags);
else if (command === 'solve')
    await commandSolve(commandArgs, parsedArgs.flags);
else if (command === 'verify')
    await commandVerify(commandArgs, parsedArgs.flags);
else if (command === 'sign')
    await commandSign(commandArgs, parsedArgs.flags);
else if (command === 'retest')
    await commandRetest(commandArgs, parsedArgs.flags);
else {
    console.error('未知命令。可用：check | demo | solve | verify | sign | retest');
    process.exit(1);
}
