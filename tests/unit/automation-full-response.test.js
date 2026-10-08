import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { createAutomation, runAutomation, loadAutomations } = await import('../../js/lib/automations.js');
const { NotificationEngine } = await import('../../js/lib/notifications.js');
test('automation notification retains full response beyond preview and run-history limits', async () => {
  const text = 'Full briefing detail. '.repeat(160) + 'END OF BRIEF';
  const automation = createAutomation({name:'News test',trigger:{type:'manual'},actions:[{type:'compose',text},{type:'notify',message:'{{previous}}'}]});
  await runAutomation(automation.id);
  const notification = (await NotificationEngine.getNotifications()).find(n => n.data?.automationId === automation.id);
  assert.equal(notification.message.length, 600);
  assert.equal(notification.data.response, text);
  assert.equal(loadAutomations().find(a => a.id === automation.id).log[0].output, text);
});
