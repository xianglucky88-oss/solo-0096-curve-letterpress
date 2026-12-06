import { element } from './dom.js';
import { download } from './download.js';

export function renderApprovedDrafts(approvals) {
    const host = document.querySelector('#approved-drafts');
    if (!host)
        return;
    host.replaceChildren();
    const heading = element('h2', '已获批清稿');
    host.append(heading);
    if (!approvals.length) {
        host.append(element('p', '尚未确认任何改线锁孔诊样。确认后，清稿会保存在本浏览器；重开页面仍可下载。'));
        return;
    }
    const list = element('div');
    list.className = 'approval-list';
    for (const record of approvals) {
        const item = element('article', '');
        item.className = 'approval-item';
        const title = element('strong', record.label || record.id);
        const meta = element('p', `原文 “${record.text || ''}” · 轨迹版本 ${record.glyphTrajectoryVersion || '—'} · 弧长 ${Number(record.pathLength || 0).toFixed(1)}`);
        const button = element('button', `下载改稿前获批的清稿 · ${record.fileName || 'approved.svg'}`);
        button.type = 'button';
        button.className = 'approval-download';
        button.dataset.approvalId = record.id;
        button.onclick = () => download({ name: record.fileName || `${record.id}.svg`, body: record.svg, type: record.type || 'image/svg+xml' });
        item.append(title, meta, button);
        list.append(item);
    }
    host.append(list);
}
