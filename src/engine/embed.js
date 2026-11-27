/**
 * Hashed n-gram embeddings plus a payments-domain concept lexicon.
 * Similar documents land nearby in cosine space; this is a real retriever,
 * not a stub, and stays small enough to run instantly in the browser.
 */
import { l2Normalize, hash32 } from './util.js';
import { normalize, tokens } from './tokenize.js';

export const EMBED_DIM = 256;

/** Domain concepts get reserved dimensions so related tickets cluster tightly. */
export const CONCEPTS = {
  '3ds': 0,
  threeds: 0,
  sca: 1,
  psd2: 2,
  visa: 3,
  mastercard: 4,
  klarna: 5,
  bnpl: 5,
  applepay: 6,
  'apple_pay': 6,
  googlepay: 7,
  ach: 8,
  r01: 9,
  webhook: 10,
  signature: 11,
  sepa: 12,
  mandate: 13,
  jpy: 14,
  'zero-decimal': 14,
  zerodecimal: 14,
  settlement: 15,
  timezone: 16,
  chargeback: 17,
  rdr: 17,
  representment: 17,
  ofac: 18,
  screening: 18,
  payout: 19,
  timeout: 20,
  retry: 21,
  fallback: 22,
  checkout: 23,
  eu: 24,
  issuer: 25,
  domain: 26,
  verification: 26,
  rounding: 27,
  currency: 27,
  creditor: 12,
  runbook: 28,
  retry_policy: 21,
  webhook_secret: 11,
  merchant: 29,
  germany: 30,
  de: 30,
  netherlands: 31,
  nl: 31,
};

function charNgrams(s, n) {
  const grams = [];
  const padded = ` ${s} `;
  for (let i = 0; i <= padded.length - n; i += 1) grams.push(padded.slice(i, i + n));
  return grams;
}

export function embed(text) {
  const vec = new Float32Array(EMBED_DIM);
  const raw = normalize(text);
  if (!raw) return vec;
  for (const n of [3, 4]) {
    for (const g of charNgrams(raw, n)) {
      const h = hash32(g);
      const idx = h % EMBED_DIM;
      const sign = (h & 1) === 0 ? 1 : -1;
      vec[idx] += sign;
    }
  }
  for (const tok of tokens(text, { keepStop: true })) {
    const concept = CONCEPTS[tok];
    if (concept !== undefined) vec[concept] += 6;
    const th = hash32(`tok:${tok}`);
    vec[th % EMBED_DIM] += (th & 1) === 0 ? 1.2 : -1.2;
  }
  return l2Normalize(vec);
}

export function embedToArray(vec) {
  return Array.from(vec, (x) => +x.toFixed(6));
}

export function arrayToEmbed(arr) {
  const vec = new Float32Array(EMBED_DIM);
  if (!arr) return vec;
  for (let i = 0; i < Math.min(EMBED_DIM, arr.length); i += 1) vec[i] = arr[i];
  return vec;
}
