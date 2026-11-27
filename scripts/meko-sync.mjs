/**
 * Mirror the Riverbank datapack into a real Meko Cloud datapack, then prove recall.
 *   MEKO_API_KEY=... MEKO_DATAPACK_ID=... node scripts/meko-sync.mjs
 *   node scripts/meko-sync.mjs --dry-run      # print the plan, no network
 * Writes durable approved memories (memory_add), every ticket thread
 * (conversation_create + conversation_add_message), the runbooks as one
 * knowledge-base document (knowledgebase_upload_document), a benchmark
 * artifact (artifact_put), and finishes with a context_search.
 */
import { createHash } from 'node:crypto';
import { buildSeed } from '../src/data/seed.js';
import { createRemoteMeko } from '../src/meko/remote.js';
import { runBenchmark, compareFirstVsRepeat } from '../src/agents/workflow.js';
import { LocalMeko } from '../src/meko/local.js';

const dry = process.argv.includes('--dry-run') || !process.env.MEKO_API_KEY;
const datapackId = process.env.MEKO_DATAPACK_ID || '';
const seed = buildSeed({ includeStaleKlarna: false });

const memories = seed.memories.filter((m) => m.approved);
const kbDoc = [
  `# ${seed.meta.name} — runbooks and policies`,
  '',
  ...seed.knowledge.flatMap((k) => [`## ${k.title}`, '', k.text, '']),
].join('\n');
const bench = compareFirstVsRepeat(runBenchmark(() => new LocalMeko(buildSeed({ includeStaleKlarna: false })), buildSeed().tickets));

const plan = {
  datapack: datapackId || '(set MEKO_DATAPACK_ID)',
  memory_add: memories.length,
  conversations: seed.conversations.length,
  conversation_messages: seed.conversations.reduce((a, c) => a + (c.messages?.length || 0), 0),
  knowledge_document_bytes: Buffer.byteLength(kbDoc),
  artifact_put: 1,
};
console.log('Meko sync plan', plan);
if (dry) {
  console.log('Dry run: set MEKO_API_KEY (Meko Settings > API Keys) and MEKO_DATAPACK_ID to write to Meko Cloud.');
  process.exit(0);
}

const meko = createRemoteMeko({ apiKey: process.env.MEKO_API_KEY, datapackId });

for (const m of memories) {
  await meko.memory_add({
    text: m.text,
    agent_id: m.agentId,
    metadata: { cairn_id: m.id, ticket: m.ticketId, cluster: m.cluster, claim_key: m.claimKey, approved_by: 'jules' },
  });
}
console.log(`memory_add ×${memories.length}`);

for (const c of seed.conversations) {
  const conv = await meko.conversation_create({ agent_id: 'ivy', title: `${c.ticketId} ${c.title || ''}`.trim(), metadata: { ticket: c.ticketId } });
  const convId = conv.conversation_id || conv.id;
  const msgs = c.messages || [];
  for (let i = 0; i < msgs.length; i += 2) {
    await meko.conversation_add_message({
      conversation_id: convId,
      agent_id: msgs[i + 1]?.agentId || 'ivy',
      input: msgs[i].text,
      output: msgs[i + 1]?.text || '',
    });
  }
}
console.log(`conversations ×${seed.conversations.length}`);

const bytes = Buffer.from(kbDoc, 'utf8');
const up = await meko.knowledgebase_upload_document({
  filename: 'riverbank-runbooks.md',
  size: bytes.length,
  content_hash: createHash('sha256').update(bytes).digest('hex'),
  content_head_base64: bytes.subarray(0, 3072).toString('base64'),
});
if (!up.already_uploaded) {
  const url = up.upload_url || up.url;
  if (up.fields) {
    const form = new FormData();
    for (const [k, v] of Object.entries(up.fields)) form.append(k, v);
    form.append('file', new Blob([bytes], { type: 'text/markdown' }), 'riverbank-runbooks.md');
    await fetch(url, { method: 'POST', body: form });
  } else {
    await fetch(url, { method: up.method || 'PUT', headers: { 'content-type': 'text/markdown', ...(up.headers || {}) }, body: bytes });
  }
}
console.log('knowledge base document uploaded', up.document_key || up.key || '');

await meko.artifact_put({
  filename: 'cairn-benchmark.json',
  content: JSON.stringify(bench, null, 2),
  content_type: 'application/json',
  agent_id: 'nia',
});
const hit = await meko.context_search({ query: 'why did checkout fail for EU cards last week?', agent_id: 'ivy', limit: 5 });
console.log('context_search →', JSON.stringify(hit).slice(0, 600));
