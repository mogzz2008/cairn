/** Temporal decay, reuse reinforcement, and stale-memory retirement. */
import { clamp } from './util.js';

export const DEFAULT_HALF_LIFE_MS = 1000 * 60 * 60 * 24 * 45; // 45 days

export function recencyWeight(updatedAt, now, halfLifeMs = DEFAULT_HALF_LIFE_MS) {
  const t = typeof updatedAt === 'number' ? updatedAt : Date.parse(updatedAt);
  if (!Number.isFinite(t)) return 1;
  const age = Math.max(0, now - t);
  return 2 ** -(age / halfLifeMs);
}

export function reuseBoost(reuseCount = 0) {
  return 1 + Math.log1p(Math.max(0, reuseCount)) * 0.35;
}

export function effectiveConfidence(memory, now = Date.now(), halfLifeMs = DEFAULT_HALF_LIFE_MS) {
  const base = memory.confidence ?? 0.5;
  const rec = recencyWeight(memory.updatedAt || memory.createdAt, now, halfLifeMs);
  const reuse = reuseBoost(memory.reuseCount);
  const approval = memory.status === 'promoted' || memory.approved ? 1.15 : memory.status === 'rejected' ? 0.15 : 1;
  return clamp(base * rec * reuse * approval, 0, 1);
}

export function shouldDecay(memory, now = Date.now(), floor = 0.18, halfLifeMs = DEFAULT_HALF_LIFE_MS) {
  if (memory.status === 'promoted' && (memory.reuseCount || 0) >= 2) return false;
  if (memory.status === 'rejected' || memory.status === 'decayed') return true;
  return effectiveConfidence(memory, now, halfLifeMs) < floor;
}

export function applyDecay(memories, now = Date.now(), halfLifeMs = DEFAULT_HALF_LIFE_MS) {
  return memories.map((m) => {
    const conf = effectiveConfidence(m, now, halfLifeMs);
    if (shouldDecay(m, now, 0.18, halfLifeMs) && m.status !== 'promoted') {
      return { ...m, status: m.status === 'rejected' ? 'rejected' : 'decayed', effectiveConfidence: conf };
    }
    return { ...m, effectiveConfidence: conf };
  });
}
