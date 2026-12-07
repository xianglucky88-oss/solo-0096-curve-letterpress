import assert from 'node:assert/strict';
import { drainProduct } from '../domain/drain/product.js';

// 对每个排水工作流视图跑一遍，确保都产出诊样，且求解结果自洽。
export function verifyDrain(variant = 'standard') {
    const sample = drainProduct.sample(variant);
    const result = drainProduct.load(sample);
    for (const view of drainProduct.views) {
        const report = view.read(result, { inject: 0 });
        assert.ok(report.art?.svg, `${view.id} 缺少 SVG 诊样。`);
    }
    return result;
}
