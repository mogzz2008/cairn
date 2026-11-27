/** Light tokenizer used for BM25, entity overlap, and token accounting. */

const STOP = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'is', 'it',
  'at', 'by', 'from', 'as', 'be', 'was', 'are', 'this', 'that', 'these', 'those',
  'we', 'you', 'they', 'i', 'our', 'your', 'their', 'but', 'if', 'not', 'no',
  'can', 'has', 'had', 'have', 'do', 'did', 'does', 'will', 'would', 'should',
  'into', 'about', 'over', 'after', 'before', 'than', 'then', 'so', 'just',
]);

const ENTITY_KEEP = new Set([
  'eu', 'uk', 'de', 'nl', 'se', 'fr', 'us', 'sca', 'psd2', '3ds', 'jpy', 'ach',
  'r01', 'rdr', 'sepa', 'ofac', 'api', 'sdk',
]);

const PHRASES = [
  [/3[\s-]*d[\s-]*secure/g, ' 3ds '],
  [/3[\s-]*ds\b/g, ' 3ds '],
  [/apple\s*pay/g, ' applepay '],
  [/google\s*pay/g, ' googlepay '],
  [/client[\s_-]*token/g, ' clienttoken '],
  [/zero[\s-]*decimal/g, ' zerodecimal '],
  [/strong\s+customer\s+authentication/g, ' sca '],
];

export function normalize(text) {
  let s = String(text || '').toLowerCase().replace(/[’']/g, '');
  for (const [re, rep] of PHRASES) s = s.replace(re, rep);
  return s.replace(/[^a-z0-9.+#]+/g, ' ').trim();
}

export function tokens(text, { keepStop = false } = {}) {
  const raw = normalize(text).split(/\s+/).filter(Boolean);
  const out = [];
  for (const t of raw) {
    if (!keepStop && t.length < 2 && !ENTITY_KEEP.has(t)) continue;
    if (!keepStop && STOP.has(t) && !ENTITY_KEEP.has(t)) continue;
    out.push(t);
  }
  return out;
}

export function ngrams(toks, n = 2) {
  const grams = [];
  for (let i = 0; i <= toks.length - n; i += 1) {
    grams.push(toks.slice(i, i + n).join('_'));
  }
  return grams;
}

export function terms(text) {
  const toks = tokens(text);
  return [...toks, ...ngrams(toks, 2)];
}
