import { input } from './input.js';
import { arclength } from './arclength.js';
import { spans } from './spans.js';
import { compose } from './composition.js';
import { outline } from './outline.js';
import { solveRelock } from './relock.js';
export function arrange(raw) {
    const spec = input(raw), path = arclength(spec.curves);
    if (path.total < .5)
        throw new Error('曲线太短，无法建立弧长坐标。');
    const available = spans(path.total, spec.margin, spec.blocks), layout = compose(spec.chars, spec.size, spec.tracking, available);
    const letters = layout.placements.map(p => outline(p, path, spec.size, spec.offset));
    const result = { spec, path, available, layout, letters };
    if (spec.lockMode) {
        const relock = solveRelock(spec, path, available);
        relock.letters = relock.placements.map(p => outline(p, path, spec.size, spec.offset));
        result.relock = relock;
        result.letters = relock.letters;
        if (relock.solved)
            result.layout = { placements: relock.placements, overflow: [], skipAt: null };
    }
    return result;
}
