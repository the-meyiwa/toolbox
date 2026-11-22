/* ============================================================
   TOOLBOX — Mind: making what you typed readable

   Mind is the Assistant's notebook about you, not a free-text pile, so
   what gets written has to be something the Assistant can read back and
   quote without guessing at it. People type "my favorite composer is
   saint saens, danse macabre specially" and mean a fact; the Assistant
   needs "My favourite composer is Saint-Saëns, Danse macabre especially."

   Everything here is deterministic and offline. It fixes mechanics
   (spacing, capitalisation, contractions, punctuation, repeated words)
   and never rewrites meaning, invents details or changes word choice.
   The person sees the cleaned line and confirms it before it is saved
   (see saveCapture in tools/mind.js), which is the point: Mind cleans
   up your writing, but you still say yes to what it records.
   ============================================================ */

/* Contractions people leave the apostrophe out of where there is only one
   reading. Deliberately no entries for "its", "lets", "well", "were" or
   "hell": those are real words too, and guessing would corrupt meaning. */
const CONTRACTIONS = {
  dont: "don't", cant: "can't", wont: "won't", isnt: "isn't", arent: "aren't",
  wasnt: "wasn't", werent: "weren't", didnt: "didn't", doesnt: "doesn't",
  couldnt: "couldn't", shouldnt: "shouldn't", wouldnt: "wouldn't", havent: "haven't",
  hasnt: "hasn't", hadnt: "hadn't", aint: "ain't", im: "I'm", ive: "I've",
  youre: "you're", theyre: "they're", weve: "we've", wouldve: "would've",
  couldve: "could've", shouldve: "should've", thats: "that's", whats: "what's",
  theres: "there's", heres: "here's", wheres: "where's", hes: "he's", shes: "she's",
  ill: "I'll",
};

const cap = (word) => word.charAt(0).toUpperCase() + word.slice(1);

/** Fix a contraction while keeping the capitalisation the person used. */
function fixContraction(word) {
  const key = word.toLowerCase();
  if (key === "ill") return word[0] === word[0].toUpperCase() ? "I'll" : "i'll";
  const fix = CONTRACTIONS[key];
  if (!fix) return word;
  if (word[0] === word[0].toUpperCase()) return cap(fix);
  return fix;
}

/**
 * Clean one piece of text without changing what it means.
 * @param {string} input
 * @returns {{text: string, changed: boolean}}
 */
export function cleanText(input) {
  const before = String(input ?? "");
  let text = before;

  // Typographic noise: smart quotes, non-breaking spaces, dashes, ellipsis.
  text = text
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");

  // Whitespace: collapse runs, drop space before punctuation, one space after it.
  text = text
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, " ")
    .trim()
    .replace(/ +([,.;:!?])/g, "$1")
    .replace(/([,;:])(?=\S)/g, "$1 ")
    .replace(/([.!?])(?=[A-Za-z])/g, "$1 ");

  // Repeated words: "the the", "I I". Case-insensitive, keeps the first.
  text = text.replace(/\b(\p{L}+)(\s+\1\b)+/giu, "$1");

  // Contractions and the first person pronoun.
  text = text.replace(/\b[\p{L}']+\b/gu, (w) => fixContraction(w));
  text = text.replace(/\bi\b/g, "I");

  // Capitalise the first letter of the text and of each sentence.
  text = text.replace(/(^|[.!?]\s+)(\p{Ll})/gu, (m, lead, ch) => lead + ch.toUpperCase());

  // A sentence ends in a full stop; a question mark or bang stays as it was.
  if (text && !/[.!?]$/.test(text)) text += ".";

  return { text, changed: text !== before };
}

/** True when the text reads as a sentence rather than a name. */
export function looksLikeProse(text) {
  const value = String(text ?? "").trim();
  if (!value) return false;
  return value.split(/\s+/).length >= 4 || /[.!?]/.test(value.slice(0, -1));
}

/** A short label for the thing, taken from the cleaned sentence. */
export function deriveName(text) {
  const sentence = String(text ?? "").replace(/[.!?]+$/, "").trim();
  if (!sentence) return "";
  // "my favourite composer is Saint-Saens" -> "Saint-Saens". Only when the
  // predicate follows a plain copula, and only if what is left is short.
  const copula = sentence.match(/\b(?:is|are|was|were|means)\b\s+(.+)$/i);
  if (copula) {
    const tail = copula[1].replace(/^the\s+/i, "").trim();
    if (tail && tail.split(/\s+/).length <= 8 && tail.length <= 72) return cap(tail);
  }
  const colon = sentence.match(/^[^:]{2,60}:\s*(.+)$/);
  if (colon && colon[1].length <= 72) return cap(colon[1].trim());
  // Otherwise the opening words, unchanged, just bounded.
  const words = sentence.split(/\s+/);
  if (words.length <= 8) return cap(sentence);
  return cap(words.slice(0, 7).join(" ").replace(/[,:;]$/, "")) + "...";
}

/**
 * Turn what someone typed into what Mind will store.
 * @param {{name?: string, content?: string, type?: string}} input
 * @returns {{name: string, content: string, type: string, changed: boolean, confirm: boolean}}
 */
export function cleanEntry({ name = "", content = "", type = "" } = {}) {
  const rawName = String(name ?? "").trim();
  const rawContent = String(content ?? "").trim();
  const sentence = cleanText(rawContent || rawName);
  const prose = rawContent ? false : looksLikeProse(rawName);

  const cleanName = prose ? cleanText(deriveName(sentence.text)).text.replace(/\.$/, "") : cleanText(rawName).text.replace(/\.$/, "");
  const cleanContent = rawContent ? sentence.text : prose ? sentence.text : "";

  const changed = cleanName !== rawName.replace(/\.$/, "") || (rawContent && cleanContent !== rawContent);
  return {
    name: cleanName || rawName,
    content: cleanContent,
    type: String(type ?? "").trim(),
    changed: !!changed,
    // Confirm when Mind rewrote something, or when the entry is a sentence
    // rather than a name. A bare name saves in one keystroke, as before.
    confirm: !!changed || prose,
  };
}
