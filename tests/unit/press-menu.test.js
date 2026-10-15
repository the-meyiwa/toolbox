import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
import { installPressMenu } from '../../js/lib/press-menu.js';
setupDOMEnvironment();

test('pointer capture movement cancels a held menu even without native touchmove', async () => {
  const root = document.createElement('div');document.body.appendChild(root);
  let opened = 0;
  const off = installPressMenu(root, { resolve: () => root, open: () => { opened++; }, delay: 20 });
  const start = () => { const event = new Event('touchstart');event.touches=[{clientX:10,clientY:10}];root.dispatchEvent(event); };
  try {
    start();
    const move=new Event('pointermove');Object.assign(move,{pointerType:'touch',clientX:10,clientY:26});root.dispatchEvent(move);
    await new Promise(resolve=>setTimeout(resolve,35));assert.equal(opened,0);
    start();await new Promise(resolve=>setTimeout(resolve,35));assert.equal(opened,1,'a deliberate stationary hold still opens its menu');
  } finally { off();root.remove(); }
});
