import { drainInput } from './input.js';
import { solve } from './solve.js';

export function drain(raw) {
    const model = drainInput(raw);
    const result = solve(model);
    return {
        model,
        status: result.status,
        selected: result.selected,
        chosen: result.selected.map(id => model.gaps[id]),
        strips: result.strips,
        groups: result.groups ?? [],
        fixings: result.fixings ?? [],
        trial: result.trial ?? null,
        totalCost: result.totalCost,
        reasons: result.reasons ?? [],
        failureExamples: result.failureExamples ?? [],
    };
}
