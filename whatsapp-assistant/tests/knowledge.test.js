import test from 'node:test';
import assert from 'node:assert/strict';
import { recordKnowledgeHistory, validateKnowledgeInput } from '../src/core/knowledge.js';

test('knowledge entries validate editable fields and preserve draft status', () => {
  assert.deepEqual(validateKnowledgeInput({ title: 'Envíos', type: 'shipping', status: 'draft', content: 'Contenido aprobado' }), { title: 'Envíos', type: 'shipping', status: 'draft', content: 'Contenido aprobado' });
  assert.throws(() => validateKnowledgeInput({ title: '', content: 'x' }), /knowledge_title_invalid/);
  assert.throws(() => validateKnowledgeInput({ title: 'x', content: 'y', status: 'live' }), /knowledge_status_invalid/);
});

test('knowledge history is tenant-scoped and records immutable snapshots', () => {
  const state = { knowledgeHistory: [] };
  const entry = { id: 'kb_1', tenantId: 'tenant-a', title: 'Pagos', type: 'policy', status: 'published', content: 'Transferencia', updatedAt: '2026-12-16T10:00:00.000Z' };
  recordKnowledgeHistory(state, entry, 'created');
  entry.content = 'Modificado';
  assert.equal(state.knowledgeHistory.length, 1);
  assert.equal(state.knowledgeHistory[0].snapshot.content, 'Transferencia');
  assert.equal(state.knowledgeHistory[0].tenantId, 'tenant-a');
});
