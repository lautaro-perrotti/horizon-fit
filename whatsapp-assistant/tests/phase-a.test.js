import test from 'node:test';
import assert from 'node:assert/strict';
import { testing as agentTesting } from '../src/agent.js';
import { validateEditableSettings } from '../src/core/settings-policy.js';
import { defaultBehaviorSettings, horizonFitStyle } from '../src/conversation-style.js';

test('personality settings preserve the approved Horizon Fit baseline and accept configurable behavior', () => {
  assert.match(horizonFitStyle.personality, /asesora comercial argentina cálida/i);
  assert.match(horizonFitStyle.instructions, /No inventes precios/i);
  const settings = validateEditableSettings({ ...defaultBehaviorSettings, personality: horizonFitStyle.personality, instructions: horizonFitStyle.instructions, assistantName: 'Horizon Fit' });
  assert.equal(settings.tone, defaultBehaviorSettings.tone);
  assert.equal(settings.personality, horizonFitStyle.personality);
  assert.throws(() => validateEditableSettings({ OPENAI_API_KEY: 'secret' }), /invalid_settings/);
});

test('mock playground applies only explicit presentation overrides', () => {
  const base = agentTesting.composeMockReply({ text: 'Busco algo bordó', contact: { name: 'Cliente' }, products: [{ name: 'Top Bordó', price: 1500 }], knowledge: [], settings: defaultBehaviorSettings });
  const formal = agentTesting.composeMockReply({ text: 'Busco algo bordó', contact: { name: 'Cliente' }, products: [{ name: 'Top Bordó', price: 1500 }], knowledge: [], settings: { ...defaultBehaviorSettings, formality: 'formal', emojiUsage: 'ninguno' } });
  assert.match(base, /Mirá estas opciones/);
  assert.match(formal, /Te comparto estas opciones/);
  assert.doesNotMatch(formal, /[\u{1F300}-\u{1FAFF}]/u);
});
