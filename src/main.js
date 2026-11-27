import { LocalMeko } from './meko/local.js';
import { buildSeed, DEMO_NOW } from './data/seed.js';
import { processTicket, runBenchmark } from './agents/workflow.js';
import { explainTrace } from './engine/provenance.js';
import { createAudio } from './ui/audio.js';
import { mountGraph } from './ui/graph.js';

const meko = new LocalMeko(buildSeed(), { now: DEMO_NOW });
const audio = createAudio();
const state = {
  tab: 'retrieval',
  query: '',
  retrieval: null,
  selectedTicket: null,
  lastRun: null,
  muted: true,
  reducedMotion: false,
  benchmark: null,
  ready: false,
};

const $ = (sel) => document.querySelector(sel);

function fmtMs(ms) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

function fmtPct(n) {
  return `${Math.round(n * 100)}%`;
}

function clip(text, n) {
  if (text.length <= n) return text;
  const cut = text.slice(0, n);
  const at = cut.lastIndexOf(' ');
  return `${(at > n * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:—-]+$/, '')}…`;
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function renderAgents() {
  const ul = $('[data-qa="agents"]');
  ul.innerHTML = meko.seed.agents.map((a) => (
    `<li title="${escapeHtml(a.role)}"><i style="--dot:${a.color}"></i>${escapeHtml(a.name)}</li>`
  )).join('');
}

function renderTickets() {
  const ul = $('[data-qa="tickets"]');
  const rows = meko.seed.tickets.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  $('[data-bind="ticketCount"]').textContent = `${rows.length} in the datapack`;
  ul.innerHTML = rows.map((t) => `
    <li>
      <button type="button" class="ticket-btn" data-ticket="${escapeHtml(t.id)}" ${state.selectedTicket === t.id ? 'data-on="1"' : ''}>
        <span class="tid">${escapeHtml(t.id)}</span>
        <h3>${escapeHtml(t.title)}</h3>
        <span class="pill ${escapeHtml(t.status)}">${escapeHtml(t.status.replace('_', ' '))}</span>
        <span class="meta">${escapeHtml(t.cluster)} · ${escapeHtml(t.assignee)}</span>
      </button>
    </li>
  `).join('');
  for (const btn of ul.querySelectorAll('button')) {
    if (btn.getAttribute('data-on')) btn.parentElement.classList.add('is-on');
    btn.addEventListener('click', () => selectTicket(btn.getAttribute('data-ticket')));
  }
}

function renderMeter(sent = 0, total = 0) {
  $('[data-bind="sentTokens"]').textContent = sent.toLocaleString();
  $('[data-bind="datapackTokens"]').textContent = total.toLocaleString();
  const pct = total ? Math.min(100, (sent / total) * 100) : 0;
  $('[data-bind="meterFill"]').style.width = `${pct}%`;
}

function renderBuckets(retrieval) {
  const root = $('[data-qa="buckets"]');
  if (!retrieval) {
    root.hidden = true;
    root.innerHTML = '';
    return;
  }
  const conv = retrieval.results.conversation?.hits || [];
  const items = [
    { kind: 'memory', hit: (retrieval.results.memory || [])[0], empty: 'No durable memory yet' },
    { kind: 'knowledge', hit: (retrieval.results.knowledge_base || [])[0], empty: 'No runbook in scope' },
    { kind: 'conversation', hit: conv[0], empty: 'No prior thread' },
    retrieval.gaps[0]
      ? { kind: 'gap', hit: { title: retrieval.gaps[0].label, score: null, text: retrieval.gaps[0].action || 'ingest requested' } }
      : { kind: 'log', hit: retrieval.rejected.find((h) => h.kind === 'log'), empty: 'No rejected noise' },
  ];
  root.hidden = false;
  root.innerHTML = items.map((item) => {
    const hit = item.hit;
    return `<article class="bucket ${item.kind}">
      <header><span>${item.kind}</span>${hit?.score != null ? `<span class="score">${hit.score.toFixed(2)}</span>` : ''}</header>
      <h3>${escapeHtml(hit?.title || item.empty)}</h3>
      ${hit?.text ? `<p>${escapeHtml(hit.kind === 'log' || item.kind === 'log' ? 'Rejected. Not sent.' : clip(hit.text || '', 110))}</p>` : ''}
    </article>`;
  }).join('');
}

function renderPanel() {
  const body = $('[data-qa="panel-body"]');
  if (state.tab === 'retrieval') body.innerHTML = retrievalPanel();
  if (state.tab === 'trace') body.innerHTML = tracePanel();
  if (state.tab === 'learnings') body.innerHTML = learningsPanel();
  if (state.tab === 'metrics') body.innerHTML = metricsPanel();
  bindPanel();
}

function retrievalPanel() {
  const r = state.retrieval;
  if (!r) {
    return `<h2>Retrieval</h2><p>Search the datapack, or open a ticket. Ivy always searches memory, knowledge, and past conversations before she works.</p>`;
  }
  const hits = [
    ...(r.results.memory || []).map((h) => ({ ...h, kind: 'memory' })),
    ...(r.results.knowledge_base || []).map((h) => ({ ...h, kind: 'knowledge' })),
    ...(r.results.conversation?.hits || []).map((h) => ({ ...h, kind: 'conversation' })),
  ].sort((a, b) => b.score - a.score).slice(0, 8);
  const rejected = (r.rejected || []).filter((h) => h.kind === 'log').slice(0, 3);
  const gaps = r.gaps || [];
  return `
    <h2>Retrieval</h2>
    <p class="explain">${escapeHtml(r.agent_hint)}</p>
    <p class="explain">Match quality: ${escapeHtml(r.match_quality)}. Sent ${r.token_savings.sentTokens.toLocaleString()} of ${r.token_savings.datapackTokens.toLocaleString()} tokens (${fmtPct(r.token_savings.savedRatio)} saved vs stuffing).</p>
    ${hits.map(hitCard).join('')}
    ${gaps.map((g) => `<article class="hit"><header><span class="kind gap">gap</span></header><h3>${escapeHtml(g.label)}</h3><p>${escapeHtml(g.action || '')}</p></article>`).join('')}
    ${rejected.map((h) => `<article class="hit"><header><span class="kind rejected">rejected log</span><span>${h.score.toFixed(2)}</span></header><h3>${escapeHtml(h.title)}</h3><p>${escapeHtml(h.rejectReason)}</p></article>`).join('')}
  `;
}

function hitCard(h) {
  return `<article class="hit">
    <header><span class="kind ${h.kind}">${h.kind}</span><span>${h.score.toFixed(2)}</span></header>
    <h3>${escapeHtml(h.title)}</h3>
    <p>${escapeHtml(clip(h.text || '', 240))}</p>
  </article>`;
}

function tracePanel() {
  const traces = meko.seed.traces.slice().reverse();
  const run = state.lastRun;
  if (!traces.length && !run) {
    return `<h2>Decision traces</h2><p>Every search, reuse, escalation, approval, and promotion is recorded. After a ticket is worked, anyone can answer “why did the agent do that?” in under two minutes.</p>`;
  }
  const active = run?.trace || traces[0];
  const explain = active ? explainTrace(active) : '';
  return `
    <h2>Decision traces</h2>
    ${active ? `<article class="trace-card" data-qa="trace-card"><h3>${escapeHtml(active.ticketId || '')}</h3><p class="explain">${escapeHtml(explain)}</p></article>` : ''}
    ${traces.slice(0, 8).map((tr) => `<article class="hit"><header><span class="kind">${escapeHtml(tr.agentId)}</span><span>${tr.tokensIn} tok</span></header><h3>${escapeHtml(tr.input)}</h3><p>${escapeHtml(tr.outcome)}</p></article>`).join('')}
  `;
}

function learningsPanel() {
  const pending = meko.pending();
  const memories = meko.seed.memories.slice().sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return `
    <h2>Learnings</h2>
    <p>Jules approves a fix before it becomes shared memory. Nia promotes approved memories into the knowledge base.</p>
    ${pending.length ? pending.map((p) => `
      <article class="learn" data-qa="pending-learning">
        <header><span class="kind">pending</span><span>${escapeHtml(p.proposedBy)}</span></header>
        <h3>${escapeHtml(p.title)}</h3>
        <p>${escapeHtml(p.text)}</p>
        <button type="button" class="primary-btn" data-qa="approve" data-memory="${escapeHtml(p.memoryId)}">Approve & promote</button>
      </article>
    `).join('') : '<p>No learnings waiting on Jules.</p>'}
    <h3>Durable memories</h3>
    ${memories.slice(0, 12).map((m) => `
      <article class="hit">
        <header><span class="kind memory">${escapeHtml(m.status)}</span><span>${escapeHtml(m.agentId || '')}</span></header>
        <h3>${escapeHtml(m.title)}</h3>
        <p>${escapeHtml(clip(m.text, 180))}${m.supersededBy ? ' Superseded by a newer approved learning.' : ''}</p>
      </article>
    `).join('')}
  `;
}

function metricsPanel() {
  const t = state.benchmark?.totals;
  if (!t) return '<h2>Metrics</h2><p>Benchmark is still running.</p>';
  return `
    <h2>First-time vs repeat</h2>
    <p>32 synthetic Riverbank tickets, including repeated issues, run in chronological order on a cold engine. Quality stays at ${fmtPct(t.quality)} while repeat work shrinks.</p>
    <div class="metrics-grid">
      <div class="metric"><span>First-time steps</span><strong>${t.avgFirstSteps}</strong><em>average tool steps</em></div>
      <div class="metric"><span>Repeat steps</span><strong>${t.avgRepeatSteps}</strong><em>search, reuse, close</em></div>
      <div class="metric"><span>First-time work</span><strong>${fmtMs(t.avgFirstTimeMs)}</strong><em>search + investigation</em></div>
      <div class="metric"><span>Repeat work</span><strong>${fmtMs(t.avgRepeatTimeMs)}</strong><em>known-issue path</em></div>
      <div class="metric"><span>First-time tokens</span><strong>${Math.round(t.avgFirstTokens).toLocaleString()}</strong><em>sent to the model</em></div>
      <div class="metric"><span>Repeat tokens</span><strong>${Math.round(t.avgRepeatTokens).toLocaleString()}</strong><em>tight reused slice</em></div>
      <div class="metric"><span>Vs stuffing</span><strong>${fmtPct(t.savedRatio)}</strong><em>${t.savedTokens.toLocaleString()} tokens saved</em></div>
      <div class="metric"><span>Quality held</span><strong>${fmtPct(t.quality)}</strong><em>same resolution outcome</em></div>
    </div>
  `;
}

function bindPanel() {
  for (const btn of document.querySelectorAll('[data-qa="approve"]')) {
    btn.addEventListener('click', () => approveAndPromote(btn.getAttribute('data-memory')));
  }
}

function renderStrip() {
  const t = state.benchmark?.totals;
  if (!t) return;
  $('[data-bind="firstSteps"]').textContent = t.avgFirstSteps;
  $('[data-bind="firstTime"]').textContent = fmtMs(t.avgFirstTimeMs);
  $('[data-bind="firstTokens"]').textContent = Math.round(t.avgFirstTokens).toLocaleString();
  $('[data-bind="repeatSteps"]').textContent = t.avgRepeatSteps;
  $('[data-bind="repeatTime"]').textContent = fmtMs(t.avgRepeatTimeMs);
  $('[data-bind="repeatTokens"]').textContent = Math.round(t.avgRepeatTokens).toLocaleString();
  $('[data-bind="savedRatio"]').textContent = fmtPct(t.savedRatio);
  $('[data-bind="quality"]').textContent = fmtPct(t.quality);
}

function setHint(text) {
  $('[data-qa="agent-hint"]').textContent = text;
}

function setTab(tab) {
  state.tab = tab;
  for (const btn of document.querySelectorAll('.tabs button')) {
    btn.classList.toggle('is-on', btn.getAttribute('data-tab') === tab);
  }
  renderPanel();
}

function search(query, { conversationId, agentId = 'ivy' } = {}) {
  state.query = query;
  const input = $('[data-qa="query"]');
  if (input && input.value !== query) input.value = query;
  const retrieval = meko.context_search({
    query,
    conversation_id: conversationId,
    agent_id: agentId,
    limit: 8,
  });
  state.retrieval = retrieval;
  renderMeter(retrieval.token_savings.sentTokens, retrieval.token_savings.datapackTokens);
  renderBuckets(retrieval);
  setHint(retrieval.agent_hint);
  const ids = retrieval.sent.map((h) => `${h.kind === 'knowledge' ? 'knowledge' : h.kind}:${h.id}`);
  if (retrieval.gaps[0]) ids.push(`gap:${retrieval.gaps[0].id}`);
  graph.setHighlight(ids);
  if (state.tab === 'retrieval' || state.tab === 'trace') renderPanel();
  else renderPanel();
  audio.chime();
  return retrieval;
}

function selectTicket(id) {
  const ticket = meko.seed.tickets.find((t) => t.id === id);
  if (!ticket) return;
  state.selectedTicket = id;
  $('[data-qa="stage-title"]').textContent = ticket.id;
  renderTickets();
  search(`${ticket.title}. ${ticket.body}`, { conversationId: `conv_${ticket.id}` });
  return ticket;
}

function runSelected(opts = {}) {
  const ticket = meko.seed.tickets.find((t) => t.id === (opts.ticketId || state.selectedTicket));
  if (!ticket) return null;
  const run = processTicket(meko, ticket, { autoApprove: opts.autoApprove ?? false, agentId: 'ivy' });
  state.lastRun = run;
  graph.refresh();
  renderTickets();
  setTab('trace');
  setHint(run.outcome);
  if (run.kind === 'repeat') audio.stone();
  else audio.warn();
  return run;
}

function approveAndPromote(memoryId) {
  meko.approve_learning({ memoryId, agent_id: 'jules' });
  const promoted = meko.promote_to_knowledge({ memoryId, agent_id: 'nia' });
  const gap = meko.seed.gaps.find((g) => g.id === 'gap_klarna');
  if (gap && /klarna/i.test(promoted.memory.entity || promoted.memory.text)) {
    meko.fillGap('gap_klarna', promoted.knowledge.id);
    meko.artifact_put({
      filename: 'klarna-fallback-runbook.md',
      content: `# Klarna fallback\n\n${promoted.memory.text}\n`,
      agent_id: 'nia',
    });
  }
  const ticket = meko.seed.tickets.find((t) => t.id === promoted.memory.ticketId || t.memoryId === memoryId);
  if (ticket) {
    ticket.status = 'resolved';
    ticket.resolvedBy = ticket.resolvedBy || 'beck';
    ticket.memoryId = memoryId;
  }
  graph.refresh();
  renderTickets();
  setHint('Jules approved it. Nia promoted the runbook.');
  if (state.query) search(state.query);
  else renderPanel();
  audio.stone();
  return promoted;
}

async function playGuided() {
  setTab('retrieval');
  search('why did checkout fail for EU cards last week?');
  await wait(900);
  selectTicket('RB-4488');
  await wait(800);
  runSelected({ autoApprove: true, ticketId: 'RB-4488' });
  await wait(1200);
  selectTicket('RB-4490');
  await wait(800);
  runSelected({ autoApprove: false, ticketId: 'RB-4490' });
  setTab('learnings');
  await wait(900);
  const pending = meko.pending()[0];
  if (pending) approveAndPromote(pending.memoryId);
  await wait(700);
  setTab('metrics');
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function bindChrome() {
  $('[data-qa="search-form"]').addEventListener('submit', (ev) => {
    ev.preventDefault();
    search($('[data-qa="query"]').value || 'why did checkout fail for EU cards last week?');
  });
  for (const btn of document.querySelectorAll('[data-query]')) {
    btn.addEventListener('click', () => search(btn.getAttribute('data-query')));
  }
  for (const btn of document.querySelectorAll('.tabs button')) {
    btn.addEventListener('click', () => setTab(btn.getAttribute('data-tab')));
  }
  $('[data-qa="mute"]').addEventListener('click', () => {
    state.muted = !state.muted;
    audio.setMuted(state.muted);
    const btn = $('[data-qa="mute"]');
    btn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
    btn.textContent = state.muted ? 'Muted' : 'Sound on';
    btn.setAttribute('aria-label', state.muted ? 'Unmute sound' : 'Mute sound');
  });
  $('[data-qa="guided-demo"]').addEventListener('click', () => playGuided());
}

const graph = mountGraph($('[data-qa="graph"]'), () => meko.graphView(), {
  onClick(node) {
    if (node.kind === 'ticket') selectTicket(node.ref);
  },
});

function boot() {
  renderAgents();
  renderTickets();
  bindChrome();
  state.benchmark = runBenchmark(() => new LocalMeko(buildSeed({ includeStaleKlarna: false })), buildSeed().tickets);
  renderStrip();
  renderMeter(0, state.retrieval?.token_savings.datapackTokens || meko.context_search({ query: 'riverbank runbooks' }).token_savings.datapackTokens);
  renderPanel();
  state.ready = true;
}

boot();

window.__cairn = {
  get ready() { return state.ready; },
  search,
  selectTicket,
  runSelected,
  approveAndPromote,
  setTab,
  playGuided,
  getState() { return { ...state, muted: audio.muted, pending: meko.pending(), seed: meko.seed }; },
  setState(next) {
    if (next.muted != null) {
      state.muted = !!next.muted;
      audio.setMuted(state.muted);
      const btn = $('[data-qa="mute"]');
      btn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
      btn.textContent = state.muted ? 'Muted' : 'Sound on';
    }
    if (next.tab) setTab(next.tab);
  },
  reset() {
    const fresh = new LocalMeko(buildSeed(), { now: DEMO_NOW });
    meko.seed = fresh.seed;
    meko.now = fresh.now;
    meko._refresh();
    state.retrieval = null;
    state.selectedTicket = null;
    state.lastRun = null;
    graph.refresh();
    renderTickets();
    renderBuckets(null);
    renderPanel();
    setHint('Search before solving. Every approved fix is a cairn for the next agent.');
  },
  meko,
};
