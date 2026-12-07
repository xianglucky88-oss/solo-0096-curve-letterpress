import assert from 'node:assert/strict';
import { product } from '../domain/product.js';
import { verify } from './usage-check.js';
import { verifyDrain } from './drain-usage-check.js';
const id = process.argv[2];
const views = id ? product.views.filter(view => view.id === id) : product.views;
assert.ok(views.length, `Unknown workflow: ${id}`);
for (const view of views) {
    const report = verify(product, view);
    assert.ok(report.art?.svg || report.art?.rgba?.length, `${view.id} has no output`);
    console.log(`${view.id} | ${report.metrics.map(([label, value]) => `${label}=${value}`).join(' | ')}`);
}
assert.throws(() => product.load({ version: -1 }));
const drain = verifyDrain('standard');
console.log(`drain | 状态=${drain.status} | 实切=${drain.selected.length} | 总代价=${drain.totalCost}`);
for (const variant of ['endpoint', 'second-exit']) {
    const r = verifyDrain(variant);
    console.log(`drain-${variant} | 状态=${r.status} | 原因=${r.reasons.map(x => x.label).join(',') || '—'}`);
}
