import { drain } from './pipeline.js';
import { drainViews } from './views.js';
import { drainSample } from './sample.js';

export function drainControls(state) {
    const count = state.result.model.trial.inject.length;
    if (count <= 1)
        return [];
    return [{
        label: '注水点',
        value: String(state.options.inject ?? 0),
        options: state.result.model.trial.inject.map((p, i) => [String(i), `${i + 1} · ${p.join(',')}`]),
        run: value => { state.options.inject = Number(value); },
    }];
}

export const drainProduct = { sample: drainSample, load: drain, views: drainViews, controls: drainControls };
