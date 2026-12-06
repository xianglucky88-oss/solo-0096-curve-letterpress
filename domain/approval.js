import { proof } from './proof.js';

export const GLYPH_TRAJECTORY_VERSION = 'original-single-line-glyphs-v1';

export function canonicalJson(value) {
    if (Array.isArray(value))
        return `[${value.map(canonicalJson).join(',')}]`;
    if (value && typeof value === 'object') {
        return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

export function inputFingerprint(source) {
    const text = canonicalJson(source);
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}-${text.length}`;
}

function createId() {
    return `APR-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function approvalFileName(record) {
    const text = String(record.text || 'text').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 24) || 'clear';
    return `approved-clear-${text}-${record.id.slice(-6)}.svg`;
}

export function createApproval(result, source) {
    if (!result?.relock?.solved || !result.relock.letters?.length)
        throw new Error('只有当前可行的改线锁孔诊样可以确认获批。');
    const clean = proof(
        { path: result.path, available: result.available, letters: result.relock.letters },
        { guides: false }
    );
    const createdAt = new Date().toISOString();
    const record = {
        id: createId(),
        createdAt,
        label: `获批清稿 · ${new Date(createdAt).toLocaleString('zh-CN', { hour12: false })}`,
        text: source.text,
        inputFingerprint: inputFingerprint(source),
        proofRevision: result.proofRevision ?? null,
        glyphTrajectoryVersion: GLYPH_TRAJECTORY_VERSION,
        pathLength: result.path.total,
        centers: result.relock.centers,
        locks: result.relock.locks.map(lock => ({ index: lock.index, x: lock.x, y: lock.y, candidates: lock.candidates.map(candidate => candidate.s) })),
        pins: result.relock.pins.map(pin => ({ id: pin.id, a: pin.a, b: pin.b, min: pin.min, max: pin.max, actual: pin.actual })),
        svg: clean.svg,
        type: 'image/svg+xml',
        fileName: '',
    };
    record.fileName = approvalFileName(record);
    return record;
}
