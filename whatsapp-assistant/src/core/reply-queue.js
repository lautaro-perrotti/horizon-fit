export function supersedePendingAssistantReplies(state, conversationId) {
  let count = 0;
  for (const outbox of state.outbox.filter((item) => item.conversationId === conversationId && item.source === 'assistant' && item.status === 'pending_send')) {
    outbox.status = 'superseded';
    const message = state.messages.find((item) => item.id === outbox.messageId);
    if (message) message.status = 'superseded';
    count += 1;
  }
  return count;
}

// A manual reactivation changes control state, not message history. Pending
// inbound work belongs to the old handoff/paused state and must never be
// replayed as a new customer turn after an operator reactivates the assistant.
export function discardPendingAssistantWork(state, conversationId, at = new Date().toISOString(), reason = 'manual_reactivation') {
  let count = 0;
  for (const message of state.messages.filter((item) => item.conversationId === conversationId && item.direction === 'inbound' && !item.agentProcessedAt)) {
    message.agentProcessedAt = at;
    message.agentProcessingOutcome = 'skipped';
    message.agentProcessingReason = reason;
    count += 1;
  }
  const conversation = state.conversations.find((item) => item.id === conversationId);
  if (conversation) {
    conversation.agentPending = false;
    conversation.agentPendingMessageIds = [];
    conversation.agentPendingSince = null;
  }
  return count;
}
