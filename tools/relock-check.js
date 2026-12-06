import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { arrange } from '../domain/pipeline.js';
import { relockAcceptanceInput, relockBlockedAcceptanceInput } from '../domain/relock-sample.js';
import { inputFingerprint } from '../domain/approval.js';
import { proof } from '../domain/proof.js';
import { createSession, replaceSource, memoryStorage } from '../ui/session.js';
import { approveCurrentProof } from '../ui/approval-actions.js';

function near(actual, expected, label) {
    assert.ok(Math.abs(actual - expected) < 1e-7, `${label}: expected ${expected}, got ${actual}`);
}

export function runRelockAcceptance() {
    const source = relockAcceptanceInput();
    const result = arrange(source);
    const relock = result.relock;

    assert.equal(relock.status, 'solved', relock.diagnosis);
    assert.deepEqual(relock.locks[0].candidates.map(item => item.s), [6, 34, 46], '同一图纸横坐标的三个折返弧长须分别登记');
    assert.deepEqual(relock.locks[1].candidates.map(item => item.s), [64], '横坐标 24 只在末段出现');
    assert.deepEqual(relock.centers.map(value => Number(value.toFixed(6))), [46, 52, 64]);
    near(relock.centers[0], 46, '首字中点弧长');
    near(relock.centers[1], 52, '中间字最早中点弧长');
    near(relock.centers[2], 64, '末字中点弧长');
    assert.deepEqual(relock.placements.map(p => [Number(p.start.toFixed(6)), Number(p.end.toFixed(6))]), [[44, 48], [50, 54], [62, 66]]);
    assert.equal(relock.pins[0].actual, 18);
    assert.equal(relock.pins[0].satisfied, true);
    assert.ok(relock.letters.every(letter => letter.lines.length === 3), 'III 的三个 I 均应按实际切向重画');
    assert.ok(relock.letters[0].angle > -1e-9 && relock.letters[0].angle < 1e-9, '首字位于水平末段，切向应为 0');

    const clean = proof(
        { path: result.path, available: result.available, letters: relock.letters },
        { guides: false }
    );
    assert.ok(clean.svg.includes('<polyline'));
    assert.ok(!clean.svg.includes('#96929f'), '清稿不得包含中心线辅助轨迹颜色');

    const blockedSource = relockBlockedAcceptanceInput();
    const blocked = arrange(blockedSource);
    assert.equal(blocked.relock.status, 'pin-conflict');
    assert.equal(blocked.relock.unsnapped.length, 0, '44–48 禁排不应造成孔位无法吸附');
    assert.ok(blocked.relock.lockOnlyCenters, '应存在只满足锁点和排版的诊断落位');
    assert.equal(blocked.relock.pins[0].satisfied, false);
    assert.equal(inputFingerprint(source) !== inputFingerprint(blockedSource), true);

    const storage = memoryStorage();
    const state = createSession({ views: [{ id: 'curve' }] }, storage);
    replaceSource({ load: arrange, views: [{ id: 'curve' }] }, state, source);
    assert.equal(state.view, 'relock');
    const record = approveCurrentProof(state);
    assert.equal(state.approvals.length, 1);
    assert.ok(record.svg.includes('<polyline'));
    assert.equal(record.inputFingerprint, inputFingerprint(source));

    replaceSource({ load: arrange, views: [{ id: 'curve' }] }, state, blockedSource);
    assert.equal(state.currentApprovalId, null, '候选输入改变后旧确认状态必须清除');
    assert.equal(state.result.relock.solved, false);
    assert.throws(() => approveCurrentProof(state), /无解/);
    assert.equal(state.approvals.length, 1, '改稿前获批清稿必须保留');
    assert.equal(state.approvals[0].id, record.id);

    const reopened = createSession({ views: [{ id: 'curve' }] }, storage);
    assert.equal(reopened.approvals.length, 1, '重开后应从持久存储读回获批清稿');
    assert.equal(reopened.approvals[0].svg, record.svg);
    assert.equal(reopened.approvals[0].fileName, record.fileName);

    const unmatched = arrange({
        ...source,
        locks: [
            { index: 0, x: 100, y: 100, tolerance: 0 },
            { index: 2, x: 24, y: 0, tolerance: 0 },
        ],
    });
    assert.equal(unmatched.relock.status, 'hole-unmatched');
    assert.equal(unmatched.relock.unsnapped[0].index, 0);

    const shared = arrange({
        ...source,
        pins: [
            { id: 'DP-A', a: 0, b: 1, min: 6, max: 6 },
            { id: 'DP-B', a: 1, b: 2, min: 12, max: 12 },
        ],
    });
    assert.equal(shared.relock.status, 'solved', shared.relock.diagnosis);
    assert.deepEqual(shared.relock.centers, [46, 52, 64]);

    console.log('relock-acceptance | 折返候选弧长=6/34/46 | 中点=46/52/64 | 加禁排诊断=pin-conflict | 获批清稿重开可读回');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
    runRelockAcceptance();
