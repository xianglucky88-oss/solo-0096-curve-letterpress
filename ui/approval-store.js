const STORAGE_KEY = 'curve-letterpress.approved-clear.v1';
const MAX_RECORDS = 20;

export function readApprovals(storage) {
    if (!storage || typeof storage.getItem !== 'function')
        return [];
    try {
        const raw = storage.getItem(STORAGE_KEY);
        const records = raw ? JSON.parse(raw) : [];
        return Array.isArray(records) ? records.filter(record => record && typeof record.svg === 'string' && record.id) : [];
    }
    catch {
        return [];
    }
}

export function saveApproval(storage, record) {
    const previous = readApprovals(storage).filter(item => item.id !== record.id);
    const records = [record, ...previous].slice(0, MAX_RECORDS);
    if (storage && typeof storage.setItem === 'function')
        storage.setItem(STORAGE_KEY, JSON.stringify(records));
    return records;
}

export function approvalStorageKey() {
    return STORAGE_KEY;
}
