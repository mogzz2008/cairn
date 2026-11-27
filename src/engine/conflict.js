/** Detect opposing memories about the same entity and pick a winner with provenance. */
import { tokens } from './tokenize.js';
import { effectiveConfidence } from './decay.js';

const OPPOSITES = [
  ['disable', 'enable'],
  ['disable', 'retry'],
  ['block', 'allow'],
  ['block', 'retry'],
  ['outdated', 'current'],
  ['turn_off', 'turn_on'],
  ['remove', 'restore'],
];

function bag(text) {
  return new Set(tokens(text));
}

function mentionsEntity(text, entity) {
  const b = bag(text);
  return tokens(entity).every((t) => b.has(t));
}

function polarity(text) {
  const b = bag(text);
  const flags = [];
  for (const [neg, pos] of OPPOSITES) {
    if (b.has(neg)) flags.push(['neg', neg]);
    if (b.has(pos)) flags.push(['pos', pos]);
  }
  return flags;
}

function claimKey(memory) {
  if (memory.claimKey) return memory.claimKey;
  if (memory.entity) return `entity:${memory.entity}`;
  return null;
}

export function findConflicts(memories, _now = Date.now()) {
  const live = memories.filter((m) => m.status !== 'rejected' && m.status !== 'decayed');
  const pairs = [];
  for (let i = 0; i < live.length; i += 1) {
    for (let j = i + 1; j < live.length; j += 1) {
      const a = live[i];
      const b = live[j];
      const keyA = claimKey(a);
      const keyB = claimKey(b);
      const sameKey = keyA && keyB && keyA === keyB;
      const sameEntity = a.entity && b.entity && a.entity === b.entity;
      const shared = a.entity && mentionsEntity(b.text, a.entity) || b.entity && mentionsEntity(a.text, b.entity);
      if (!(sameKey || sameEntity || shared)) continue;
      const explicit = (a.conflictsWith || []).includes(b.id) || (b.conflictsWith || []).includes(a.id);
      const pa = polarity(a.text);
      const pb = polarity(b.text);
      const opposed = pa.some((x) => pb.some((y) => x[0] !== y[0]));
      if (explicit || opposed) {
        pairs.push({ a, b, reason: explicit ? 'edge' : 'polarity' });
      }
    }
  }
  return pairs;
}

function strength(memory, now) {
  const conf = effectiveConfidence(memory, now);
  const approved = memory.approved || memory.status === 'promoted' ? 2 : 0;
  const corroboration = Math.min(3, memory.corroboration || memory.reuseCount || 0);
  const recency = Date.parse(memory.updatedAt || memory.createdAt) || 0;
  return { conf, approved, corroboration, recency, score: approved * 10 + corroboration * 2 + conf };
}

export function resolveConflict(a, b, now = Date.now()) {
  const sa = strength(a, now);
  const sb = strength(b, now);
  let winner = a;
  let loser = b;
  if (sb.score > sa.score + 1e-6) {
    winner = b;
    loser = a;
  } else if (Math.abs(sb.score - sa.score) < 1e-6 && sb.recency > sa.recency) {
    winner = b;
    loser = a;
  }
  return {
    winnerId: winner.id,
    loserId: loser.id,
    winner,
    loser,
    reason: [
      winner.approved || winner.status === 'promoted' ? 'human-approved learning' : null,
      `confidence ${effectiveConfidence(winner, now).toFixed(2)} vs ${effectiveConfidence(loser, now).toFixed(2)}`,
      'newer corroborated memory supersedes the stale advice',
    ].filter(Boolean).join('; '),
    at: new Date(now).toISOString(),
  };
}

export function applyResolutions(memories, now = Date.now()) {
  const byId = new Map(memories.map((m) => [m.id, { ...m }]));
  const resolutions = [];
  for (const pair of findConflicts([...byId.values()], now)) {
    const a = byId.get(pair.a.id);
    const b = byId.get(pair.b.id);
    if (!a || !b) continue;
    if (a.status === 'decayed' || b.status === 'decayed') continue;
    const res = resolveConflict(a, b, now);
    const loser = byId.get(res.loserId);
    const winner = byId.get(res.winnerId);
    loser.status = 'decayed';
    loser.supersededBy = winner.id;
    winner.supersedes = [...new Set([...(winner.supersedes || []), loser.id])];
    resolutions.push(res);
  }
  return { memories: [...byId.values()], resolutions };
}
