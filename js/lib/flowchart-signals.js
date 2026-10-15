// Ordinary prose containing "then" must not launch image-model recognition.
export function hasFlowchartSignals(text = '') {
  if (/\bflow\s?chart\b/i.test(text)) return true;
  const nodes = new Set((text.toLowerCase().match(/\b(?:start|end|input|output|while|else|decision)\b/g) || []));
  return nodes.size >= 2 || (nodes.size > 0 && /(?:→|↓|->|=>)/.test(text));
}
