const editable = Object.freeze({
  assistantName: 80, identity: 500, personality: 2_000, instructions: 4_000, businessHours: 200, handoffRules: 500, model: 80,
  tone: 300, formality: 120, responseLength: 120, emojiUsage: 120, vocabulary: 600, ambiguityHandling: 600,
  recommendationCriteria: 800, outOfContext: 600, humanHandoff: 600, errorHandling: 600, brandContext: 1_000,
  showTypingIndicator: true,
});

export function validateEditableSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid_settings');
  const output = {};
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(editable, key) || (key === 'showTypingIndicator' ? typeof value !== 'boolean' : typeof value !== 'string' || value.length > editable[key])) throw new Error('invalid_settings');
    output[key] = value;
  }
  return output;
}

export function settingsSnapshot(input) {
  return validateEditableSettings(input);
}
