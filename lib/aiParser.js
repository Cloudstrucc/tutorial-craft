/**
 * aiParser.js — uses the Anthropic API to convert plain-English tutorial
 * instructions into a structured, editable list of browser automation steps.
 */

const Anthropic = require('@anthropic-ai/sdk');

const SYSTEM_PROMPT = `You are a web automation expert. Parse the user's plain-English tutorial instructions into a structured list of browser automation steps.

Return ONLY a valid JSON array — no markdown fences, no explanation, just raw JSON.

Each step object must have:
- "action": one of "navigate" | "click" | "fill" | "scroll" | "wait" | "hover" | "press" | "screenshot" | "observe"
- "description": a clear, human-readable sentence describing what this step does

Additional required fields per action type:
- navigate  → "url": the full URL (always include https://)
- click     → "target": the exact text of the button, link, or element to click
- fill      → "selector": the field identifier (e.g. "email", "password", "username", "search", "name")
              "value": the text to type into that field
- scroll    → "direction": "down" | "up"
- wait      → "ms": number of milliseconds to pause
- hover     → "target": the element text to hover over
- press     → "key": the key to press (e.g. "Enter", "Tab", "Escape")
- screenshot → no extra fields needed
- observe   → no extra fields needed (used for passive notes)

Rules:
- "Sign in" / "Log in" patterns should expand into: fill email, fill password, click submit
- Always infer https:// for URLs that don't have a protocol
- Keep descriptions concise and action-oriented (e.g. "Click the 'Sign In' button")
- Be specific with targets — use the actual button/link label from the instructions
- If credentials are mentioned (email/password), create separate fill steps for each

Example input: "Go to https://app.example.com and click on Existing Client. Sign in with email admin@example.com and password secret123"

Example output:
[
  {"action":"navigate","url":"https://app.example.com","description":"Navigate to the application"},
  {"action":"click","target":"Existing Client","description":"Click the 'Existing Client' button"},
  {"action":"fill","selector":"email","value":"admin@example.com","description":"Enter email address"},
  {"action":"fill","selector":"password","value":"secret123","description":"Enter password"},
  {"action":"click","target":"sign in","description":"Click the 'Sign In' button to submit","isSubmit":true}
]`;

/**
 * Parse instructions using Claude and return an array of step objects.
 * @param {string} instructions  Raw plain-English instructions from the user
 * @returns {Promise<Array>}     Structured step objects
 */
async function parseWithAI(instructions) {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error('ANTHROPIC_API_KEY is not set in your .env file');
  }

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const message = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: instructions.trim() }],
  });

  const raw = message.content[0].text.trim();

  // Strip any accidental markdown fences
  const clean = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();

  let steps;
  try {
    steps = JSON.parse(clean);
  } catch (err) {
    throw new Error(`AI returned invalid JSON: ${err.message}\nRaw: ${clean.slice(0, 200)}`);
  }

  if (!Array.isArray(steps)) {
    throw new Error('AI did not return a JSON array of steps');
  }

  return steps;
}

module.exports = { parseWithAI };
