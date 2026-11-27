/** Classic BM25 over an in-memory corpus of tokenized documents. */
import { terms } from './tokenize.js';

const K1 = 1.5;
const B = 0.75;

export function buildIndex(docs) {
  const df = new Map();
  const lengths = [];
  const postings = docs.map((doc) => {
    const tf = new Map();
    const toks = terms(doc.text);
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    lengths.push(toks.length);
    for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
    return { id: doc.id, tf };
  });
  const avgdl = lengths.reduce((a, n) => a + n, 0) / Math.max(1, lengths.length);
  return { docs, postings, df, lengths, avgdl, n: docs.length };
}

export function scoreQuery(index, query, { limit = 20 } = {}) {
  const qterms = terms(query);
  if (!qterms.length || !index.n) return [];
  const scores = new Map();
  const N = index.n;
  for (const term of qterms) {
    const df = index.df.get(term) || 0;
    if (!df) continue;
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    index.postings.forEach((post, i) => {
      const f = post.tf.get(term);
      if (!f) return;
      const dl = index.lengths[i];
      const denom = f + K1 * (1 - B + B * (dl / index.avgdl));
      const add = idf * ((f * (K1 + 1)) / denom);
      scores.set(post.id, (scores.get(post.id) || 0) + add);
    });
  }
  return [...scores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function maxScore(hits) {
  return hits.reduce((m, h) => Math.max(m, h.score), 0);
}
