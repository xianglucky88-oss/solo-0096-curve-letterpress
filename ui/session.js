import { readApprovals } from './approval-store.js';

export function memoryStorage() {
    const values = new Map();
    return {
        getItem: key => values.has(key) ? values.get(key) : null,
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: key => values.delete(key),
        clear: () => values.clear(),
    };
}

export function createSession(product, storage) {
    const approvalStorage = storage ?? (typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : memoryStorage());
    return {
        source: null,
        result: null,
        view: product.views[0].id,
        options: {},
        message: '',
        approvalStorage,
        approvals: readApprovals(approvalStorage),
        currentApprovalId: null,
        proofRevision: 0,
    };
}
export function replaceSource(product, state, source) {
    const result = product.load(source);
    state.proofRevision += 1;
    Object.assign(state, {
        source,
        result,
        options: {},
        message: '素材已载入。',
        currentApprovalId: null,
    });
    result.proofRevision = state.proofRevision;
    if (result.relock?.mode)
        state.view = 'relock';
    return result;
}
