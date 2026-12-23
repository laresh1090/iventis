/**
 * ping: the smallest possible task, used by `npm run ai:keys -- test` to check
 * that a key and model answer at all and can return JSON.
 */
export default `---
key: ping
version: 1
mode: json
effort: low
max_tokens: 50
metered: false
cache_hours: 0
budget_seconds: 30
required_keys: ok
---
## System
You check that a connection works. Reply with JSON only.

## Prompt
Reply with {"ok": true}.

## Schema
\`\`\`json
{
  "type": "object",
  "properties": { "ok": { "type": "boolean" } },
  "required": ["ok"],
  "additionalProperties": false
}
\`\`\`
`;
