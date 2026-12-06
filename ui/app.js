import { product } from '../domain/product.js';
import { relockAcceptanceInput, relockBlockedAcceptanceInput } from '../domain/relock-sample.js';
import { createSession, replaceSource } from './session.js';
import { draw } from './screen.js';
import { bind } from './inputs.js';
import { commands } from './commands.js';
import { renderApprovalAction } from './approval-controls.js';
import { renderApprovedDrafts } from './approvals-panel.js';
const state = createSession(product);
const render = () => {
    draw(product, state, value => { state.view = value; render(); });
    commands(product, state, render);
    renderApprovalAction(state, render);
    renderApprovedDrafts(state.approvals);
};
const loadSource = source => {
    replaceSource(product, state, source);
    document.querySelector('#source-text').value = JSON.stringify(state.source, null, 2);
    render();
};
bind(loadSource, () => product.sample(), message => { document.querySelector('#notice').textContent = message; });
document.querySelector('#load-relock-acceptance').onclick = () => {
    try {
        loadSource(relockAcceptanceInput());
    }
    catch (error) {
        document.querySelector('#notice').textContent = error.message;
    }
};
document.querySelector('#load-relock-blocked').onclick = () => {
    try {
        loadSource(relockBlockedAcceptanceInput());
    }
    catch (error) {
        document.querySelector('#notice').textContent = error.message;
    }
};
replaceSource(product, state, product.sample());
document.querySelector('#source-text').value = JSON.stringify(state.source, null, 2);
render();
