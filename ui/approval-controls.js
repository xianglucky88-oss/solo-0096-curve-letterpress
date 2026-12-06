import { element } from './dom.js';
import { approveCurrentProof } from './approval-actions.js';

export function renderApprovalAction(state, render) {
    const host = document.querySelector('#work-actions');
    if (!host)
        return;
    document.querySelector('#approve-relock')?.remove();
    if (!state.result?.relock?.mode)
        return;

    const relock = state.result.relock;
    const button = element('button', '确认当前诊样并保存获批清稿');
    button.id = 'approve-relock';
    button.type = 'button';
    button.disabled = !relock.solved;
    button.dataset.approvalEligible = String(relock.solved);
    button.setAttribute('aria-describedby', 'notice');
    button.title = relock.solved
        ? '使用当前最近的内置字形与新中心线实际切向、原偏移生成并保存清稿。'
        : relock.diagnosis;
    button.onclick = () => {
        try {
            approveCurrentProof(state);
        }
        catch (error) {
            state.message = error.message;
        }
        render();
    };
    host.append(button);
}
