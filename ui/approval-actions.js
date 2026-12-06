import { createApproval } from '../domain/approval.js';
import { saveApproval } from './approval-store.js';

export function approveCurrentProof(state) {
    if (!state.result?.relock?.solved)
        throw new Error('当前诊样无解，不能确认获批清稿。');
    const record = createApproval(state.result, state.source);
    state.approvals = saveApproval(state.approvalStorage, record);
    state.currentApprovalId = record.id;
    state.message = `已确认并保存获批清稿 ${record.id}。候选排版输入一经修改并应用，旧诊样即失去确认资格；历史获批清稿仍可重开后下载。`;
    return record;
}
