const KNOWLEDGE_STATUSES = new Set(['draft', 'published', 'archived']);
const KNOWLEDGE_TYPES = new Set(['faq', 'policy', 'business', 'product', 'shipping', 'other']);

export function validateKnowledgeInput(input = {}, { partial = false } = {}) {
  const result = {};
  if (!partial || input.title !== undefined) {
    const title = String(input.title ?? '').trim();
    if (!title || title.length > 240) throw new Error('knowledge_title_invalid');
    result.title = title;
  }
  if (!partial || input.content !== undefined) {
    const content = String(input.content ?? '').trim();
    if (!content || content.length > 20_000) throw new Error('knowledge_content_invalid');
    result.content = content;
  }
  if (!partial || input.type !== undefined) {
    const type = String(input.type || 'faq').trim().toLowerCase();
    if (!KNOWLEDGE_TYPES.has(type)) throw new Error('knowledge_type_invalid');
    result.type = type;
  }
  if (!partial || input.status !== undefined) {
    const status = String(input.status || 'draft').trim().toLowerCase();
    if (!KNOWLEDGE_STATUSES.has(status)) throw new Error('knowledge_status_invalid');
    result.status = status;
  }
  return result;
}

export function knowledgeSnapshot(entry) {
  return { id: entry.id, tenantId: entry.tenantId, title: entry.title, type: entry.type, status: entry.status, content: entry.content, updatedAt: entry.updatedAt };
}

export function recordKnowledgeHistory(state, entry, action, actor = 'dashboard') {
  state.knowledgeHistory ||= [];
  state.knowledgeHistory.push({ id: `kbh_${Math.random().toString(36).slice(2, 14)}`, tenantId: entry.tenantId, knowledgeId: entry.id, action, actor, snapshot: knowledgeSnapshot(entry), createdAt: new Date().toISOString() });
  if (state.knowledgeHistory.length > 2_000) state.knowledgeHistory.splice(0, state.knowledgeHistory.length - 2_000);
}

export const knowledgeTesting = { KNOWLEDGE_STATUSES, KNOWLEDGE_TYPES };
