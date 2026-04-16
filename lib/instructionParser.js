/**
 * Parses plain-English tutorial instructions into structured action steps.
 *
 * Supported action patterns:
 *   navigate / go to [url]
 *   click on / click [text]
 *   fill / type / enter [value] in [field]
 *   sign in / log in with email [x] and password [y]
 *   scroll (down|up|to [selector])
 *   wait [n] seconds
 *   hover over [element]
 *   press [key]
 *   select [option] from [dropdown]
 *   take screenshot
 */

const URL_RE = /https?:\/\/[^\s"',)>]+/i;

/**
 * Split raw text into sentence fragments, preserving URLs intact.
 */
function splitSentences(text) {
  // Replace URLs with placeholders to avoid splitting inside them
  const urls = [];
  const safe = text.replace(URL_RE, (m) => { urls.push(m); return `__URL${urls.length - 1}__`; });

  // Split on ". ", ", and ", " and ", " then ", " after that "
  const parts = safe
    .split(/\.\s+(?=[A-Z])|(?:,?\s+and\s+(?=(?:click|navigate|go|fill|type|enter|sign|log|scroll|wait|hover|press|select|take)\b))|(?:,?\s+then\s+)/i)
    .map(s => s.trim())
    .filter(Boolean);

  // Restore URLs
  return parts.map(p => p.replace(/__URL(\d+)__/g, (_, i) => urls[i]));
}

/**
 * Detect action type and extract parameters from a sentence fragment.
 */
function classifyStep(sentence) {
  const s = sentence.trim();
  const sl = s.toLowerCase();

  // ── navigate ────────────────────────────────────────────────────────────────
  const navMatch = s.match(/(?:navigate|go|open|visit|load)\s+(?:to\s+)?([^\s"']+)/i);
  if (navMatch) {
    const url = navMatch[1].replace(/[.,;]+$/, '');
    if (url.startsWith('http') || url.startsWith('www')) {
      const fullUrl = url.startsWith('http') ? url : `https://${url}`;
      return { action: 'navigate', url: fullUrl, description: `Navigate to ${fullUrl}` };
    }
  }

  // URL anywhere in sentence (implicit navigate)
  const bareUrl = s.match(URL_RE);
  if (bareUrl && !sl.includes('click') && !sl.includes('fill') && !sl.includes('sign')) {
    return { action: 'navigate', url: bareUrl[0], description: `Navigate to ${bareUrl[0]}` };
  }

  // ── sign in / log in ────────────────────────────────────────────────────────
  const signinMatch = s.match(/(?:sign\s*in|log\s*in|login|authenticate)(?:\s+using|\s+with)?(?:[^a-z])/i);
  if (signinMatch) {
    const emailMatch = s.match(/email\s+([^\s,]+)/i);
    const passMatch = s.match(/password\s+([^\s,.]+)/i);
    if (emailMatch || passMatch) {
      return {
        action: 'signin',
        email: emailMatch ? emailMatch[1] : null,
        password: passMatch ? passMatch[1] : null,
        description: `Sign in${emailMatch ? ` as ${emailMatch[1]}` : ''}`,
      };
    }
  }

  // ── fill field ──────────────────────────────────────────────────────────────
  const fillMatch = s.match(/(?:fill\s+(?:in\s+)?|type\s+|enter\s+)["']?([^"']+?)["']?\s+(?:in(?:to)?\s+(?:the\s+)?)?(?:["']?([^"'.]+?)["']?\s*(?:field|input|box|form)?)/i)
    || s.match(/(?:in\s+(?:the\s+)?["']?([^"'.]+?)["']?\s*(?:field|input|box),?\s+(?:type|enter|fill(?:\s+in)?)\s+["']?([^"'.]+?)["']?)/i);
  if (fillMatch) {
    return {
      action: 'fill',
      selector: (fillMatch[2] || fillMatch[1] || '').trim().toLowerCase(),
      value: (fillMatch[1] || fillMatch[2] || '').trim(),
      description: `Fill "${(fillMatch[2] || fillMatch[1] || '').trim()}" field`,
    };
  }

  // ── click ───────────────────────────────────────────────────────────────────
  // Priority: quoted target (captures full "Existing Client" style phrases)
  const clickQuoted = s.match(/click\s+(?:on\s+)?(?:the\s+)?[\u201c"']([^\u201d"'\n]+?)[\u201d"']?\s*(?:button|link|tab|icon|item|option|menu|$)/i);
  if (clickQuoted) {
    const target = clickQuoted[1].trim();
    return { action: 'click', target, description: `Click "${target}"` };
  }
  // Fallback: unquoted — grab words up to a role keyword or sentence end
  const clickUnquoted = s.match(/click\s+(?:on\s+)?(?:the\s+)?([\w][\w\s]{1,50}?)\s+(?:button|link|tab|icon|item|option|menu|checkbox)/i)
    || s.match(/click\s+(?:on\s+)?(?:the\s+)?([\w][\w\s]{1,50}?)(?:\s*$|\.)/i);
  if (clickUnquoted) {
    const target = clickUnquoted[1].trim();
    return { action: 'click', target, description: `Click "${target}"` };
  }

  // ── scroll ──────────────────────────────────────────────────────────────────
  if (/scroll\s+down/i.test(s)) return { action: 'scroll', direction: 'down', description: 'Scroll down' };
  if (/scroll\s+up/i.test(s)) return { action: 'scroll', direction: 'up', description: 'Scroll up' };

  // ── wait ────────────────────────────────────────────────────────────────────
  const waitMatch = s.match(/wait\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|ms)?/i);
  if (waitMatch) {
    const ms = parseFloat(waitMatch[1]) * (s.toLowerCase().includes('ms') ? 1 : 1000);
    return { action: 'wait', ms, description: `Wait ${waitMatch[1]}s` };
  }

  // ── hover ───────────────────────────────────────────────────────────────────
  const hoverMatch = s.match(/hover\s+(?:over\s+)?(?:the\s+)?["']?([^"']+?)["']?(?:\s+button|\s+link|\s+menu)?/i);
  if (hoverMatch) {
    return { action: 'hover', target: hoverMatch[1].trim(), description: `Hover over "${hoverMatch[1].trim()}"` };
  }

  // ── press key ───────────────────────────────────────────────────────────────
  const pressMatch = s.match(/press\s+(?:the\s+)?["']?([^"']+?)["']?\s+key/i);
  if (pressMatch) {
    return { action: 'press', key: pressMatch[1].trim(), description: `Press ${pressMatch[1].trim()}` };
  }

  // ── screenshot ──────────────────────────────────────────────────────────────
  if (/take\s+(?:a\s+)?screenshot/i.test(s)) {
    return { action: 'screenshot', description: 'Take screenshot' };
  }

  // ── fallback — treat as observation/caption ──────────────────────────────────
  return { action: 'observe', description: s.slice(0, 80) };
}

/**
 * Main export — returns array of step objects.
 */
function parseInstructions(text) {
  if (!text || !text.trim()) return [];

  const sentences = splitSentences(text);
  const steps = [];

  for (const sentence of sentences) {
    const step = classifyStep(sentence);
    if (step) {
      // Expand "signin" into two fill steps + a click
      if (step.action === 'signin') {
        if (step.email) {
          steps.push({ action: 'fill', selector: 'email', value: step.email, description: `Enter email: ${step.email}` });
        }
        if (step.password) {
          steps.push({ action: 'fill', selector: 'password', value: step.password, description: `Enter password` });
        }
        steps.push({ action: 'click', target: 'sign in', description: 'Click Sign In', isSubmit: true });
      } else {
        steps.push(step);
      }
    }
  }

  return steps;
}

module.exports = { parseInstructions };
