/** Provenance records attached to every memory, retrieval, and decision. */

export function makeProvenance({ agentId, ticketId, conversationId, sources = [], method = 'context_search', note = '' }) {
  return {
    agentId,
    ticketId,
    conversationId,
    sources: sources.map((s) => ({
      id: s.id,
      kind: s.kind,
      title: s.title || s.id,
      score: s.score ?? null,
    })),
    method,
    note,
    at: new Date().toISOString(),
  };
}

export function traceEvent({
  runId,
  agentId,
  conversationId,
  ticketId,
  input,
  retrievals = [],
  toolCalls = [],
  tokensIn = 0,
  tokensOut = 0,
  datapackTokens = 0,
  reasoning = '',
  outcome = '',
  latencyMs = 0,
  gaps = [],
  rejected = [],
  conflicts = [],
}) {
  return {
    id: runId,
    agentId,
    conversationId,
    ticketId,
    input,
    retrievals,
    toolCalls,
    tokensIn,
    tokensOut,
    datapackTokens,
    savedTokens: Math.max(0, datapackTokens - tokensIn),
    reasoning,
    outcome,
    latencyMs,
    gaps,
    rejected,
    conflicts,
    at: new Date().toISOString(),
  };
}

export function explainTrace(trace) {
  const lines = [];
  lines.push(`${trace.agentId} received: “${trace.input}”`);
  if (trace.retrievals.length) {
    lines.push(`Retrieved ${trace.retrievals.length} slices (${trace.tokensIn} tokens) instead of stuffing ${trace.datapackTokens} tokens.`);
    for (const r of trace.retrievals.slice(0, 6)) {
      lines.push(`· ${r.kind} · ${r.title || r.id} · score ${Number(r.score || 0).toFixed(2)}`);
    }
  } else {
    lines.push('No prior memory matched — this was a first-time investigation.');
  }
  if (trace.rejected?.length) {
    lines.push(`Rejected ${trace.rejected.length} low-relevance ${trace.rejected.length === 1 ? 'slice' : 'slices'} (noise, not sent to the model).`);
  }
  if (trace.gaps?.length) {
    for (const g of trace.gaps) lines.push(`Gap: ${g.label || g}.`);
  }
  if (trace.conflicts?.length) {
    for (const c of trace.conflicts) lines.push(`Conflict resolved: ${c.reason}`);
  }
  if (trace.reasoning) lines.push(trace.reasoning);
  if (trace.outcome) lines.push(`Outcome: ${trace.outcome}`);
  return lines.join('\n');
}
