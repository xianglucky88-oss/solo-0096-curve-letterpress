import { cp, mkdir } from 'node:fs/promises';
import { walkModules, syntax } from './modules.js';
import { product } from '../domain/product.js';
import { drainProduct } from '../domain/drain/product.js';
const sources = (await Promise.all(['domain', 'ui', 'tools'].map(walkModules))).flat();
for (const path of sources)
    syntax(path);
product.load(product.sample());
drainProduct.load(drainProduct.sample('standard'));
await mkdir('dist', { recursive: true });
for (const path of ['index.html', 'drain.html', 'screen.css', 'domain', 'ui'])
    await cp(path, `dist/${path}`, { recursive: true });
console.log(`Built ${sources.length} JavaScript modules and the browser assets.`);
