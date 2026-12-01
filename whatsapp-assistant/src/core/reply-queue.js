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
