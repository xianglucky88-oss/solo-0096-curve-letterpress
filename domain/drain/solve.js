import { remainingStrips, components, fixingReport } from './cutting.js';
import { runTrial } from './trial.js';
function evaluate(model, selected) {
    const strips = remainingStrips(model, selected);
    const groups = components(strips);
    const fixings = fixingReport(model, groups);
    const trial = runTrial(model, strips, fixings);
    const totalCost = selected.reduce((sum, id) => sum + model.gaps[id].cost, 0);
    return { selected: selected.slice(), strips, groups, fixings, trial, totalCost, feasible: trial.ok };
}

// 平手：先少切，再按候选号（已选候选号序列字典序）。
function better(candidate, best) {
    if (!best) return true;
    if (candidate.totalCost !== best.totalCost) return candidate.totalCost < best.totalCost;
    if (candidate.selected.length !== best.selected.length) return candidate.selected.length < best.selected.length;
    for (let i = 0; i < Math.max(candidate.selected.length, best.selected.length); i++) {
        const a = candidate.selected[i] ?? Infinity, b = best.selected[i] ?? Infinity;
        if (a !== b) return a < b;
    }
    return false;
}

export function solve(model) {
    const allowed = model.gaps.filter(g => !model.forbiddenByFixing.includes(g.id));
    const n = allowed.length;
    let best = null;
    const seenFailureCodes = new Set();
    const failureExamples = [];

    const rememberFailure = report => {
        for (const reason of report.trial.reasons)
            if (!seenFailureCodes.has(reason.code)) {
                seenFailureCodes.add(reason.code);
                failureExamples.push({ selected: report.selected.slice(), reasons: report.trial.reasons.map(r => ({ ...r })) });
            }
    };

    const dfs = (index, chosen) => {
        if (chosen.length > model.maxCuts) return;
        const report = evaluate(model, chosen);
        if (report.feasible) {
            if (better(report, best)) best = report;
        }
        else
            rememberFailure(report);
        // 代价只增不减：当前代价已严格高于已知最优时，继续加候选只会更贵。
        if (best && report.totalCost > best.totalCost)
            return;
        for (let i = index; i < n; i++) {
            chosen.push(allowed[i].id);
            dfs(i + 1, chosen);
            chosen.pop();
        }
    };
    dfs(0, []);

    if (best)
        return { status: 'solved', ...best, failureExamples };
    const codes = [...seenFailureCodes];
    const labelMap = { 'no-exit': '无出路', leak: '开通漏向禁区', unfixed: '切出无固定点余条' };
    const baseline = evaluate(model, []);
    return {
        status: 'unsolved',
        selected: [],
        strips: baseline.strips,
        groups: baseline.groups,
        fixings: baseline.fixings,
        trial: baseline.trial,
        totalCost: null,
        reasons: codes.map(code => ({ code, label: labelMap[code] })),
        failureExamples,
    };
}
