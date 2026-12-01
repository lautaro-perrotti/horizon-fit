const editable = Object.freeze({ assistantName: 80, identity: 500, personality: 2_000, instructions: 4_000, businessHours: 200, handoffRules: 500, model: 80 });

export function validateEditableSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid_settings');
  const output = {};
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(editable, key) || typeof value !== 'string' || value.length > editable[key]) throw new Error('invalid_settings');
    output[key] = value;
  }
  return output;
}
