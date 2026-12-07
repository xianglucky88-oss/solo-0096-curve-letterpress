import { drainProduct } from '../domain/drain/product.js';
import { createSession, replaceSource } from './session.js';
import { draw } from './screen.js';
import { bind } from './inputs.js';

const state = createSession(drainProduct);
const render = () => {
    draw(drainProduct, state, value => { state.view = value; render(); });
};
bind(source => {
    replaceSource(drainProduct, state, source);
    document.querySelector('#source-text').value = JSON.stringify(state.source, null, 2);
    render();
}, () => drainProduct.sample('standard'), message => { document.querySelector('#notice').textContent = message; });
replaceSource(drainProduct, state, drainProduct.sample('standard'));
document.querySelector('#source-text').value = JSON.stringify(state.source, null, 2);
render();
