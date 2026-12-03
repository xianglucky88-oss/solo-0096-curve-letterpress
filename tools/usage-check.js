import assert from 'node:assert/strict';
import { locate } from '../domain/arclength.js';
export function verify(product, view) {
    const sample = product.sample(), r = product.load(sample);
    assert.ok(r.path.total > 600 && r.available.length === 3 && r.letters.length > 6);
    for (const p of r.letters) {
        const [a, b] = r.available[p.span];
        assert.ok(p.start >= a && p.end <= b + 1e-8);
    }
    assert.deepEqual(locate(r.path, 0).point, sample.curve[0][0]);
    assert.deepEqual(locate(r.path, r.path.total).point, sample.curve.at(-1).at(-1));
    const blocked = product.load({ ...sample, blocks: [[0, 10000]] });
    assert.equal(blocked.letters.length, 0);
    assert.equal(blocked.layout.skipAt, 0);
    assert.throws(() => product.load({ ...sample, text: '字' }));
    const result = view.read(r);
    if (view.id === 'svg')
        assert.ok(result.files[0].body.includes('<polyline'));
    if (view.id === 'hit')
        assert.equal(result.metrics[1][1], 1);
    return result;
}
