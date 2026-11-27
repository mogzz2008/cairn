/** Deterministic token estimator used for stuffing vs retrieved-slice accounting. */
import { normalize } from './tokenize.js';

/**
 * Approximate LLM subword tokens without shipping a vocabulary.
 * Words contribute ceil(length / 4), isolated punctuation is one token,
 * and a short message always costs at least one token.
 */
export function estimateTokens(text) {
  const s = String(text || '');
  if (!s.trim()) return 0;
  const parts = s.split(/(\s+|[^A-Za-z0-9]+)/).filter((p) => p && !/^\s+$/.test(p));
  let n = 0;
  for (const p of parts) {
    if (/^[A-Za-z0-9]+$/.test(p)) n += Math.max(1, Math.ceil(p.length / 4));
    else n += 1;
  }
  return Math.max(1, n);
}

export function estimateTokensMany(items) {
  return items.reduce((sum, item) => sum + estimateTokens(typeof item === 'string' ? item : item?.text || ''), 0);
}

export function packingReport({ datapackText, sentTexts, rejectedTexts = [] }) {
  const datapackTokens = estimateTokens(datapackText);
  const sent = estimateTokensMany(sentTexts);
  const rejected = estimateTokensMany(rejectedTexts);
  const saved = Math.max(0, datapackTokens - sent);
  const pct = datapackTokens === 0 ? 0 : saved / datapackTokens;
  return {
    datapackTokens,
    sentTokens: sent,
    rejectedTokens: rejected,
    savedTokens: saved,
    savedRatio: pct,
    method: 'slice-vs-full-datapack',
  };
}

export function joinDatapack(records) {
  return records.map((r) => r.text || r.body || r.content || '').join('\n\n');
}

export function previewTokens(text) {
  return `${estimateTokens(text)} tok · ${normalize(text).split(/\s+/).filter(Boolean).length} words`;
}
