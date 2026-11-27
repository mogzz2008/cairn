import test from 'node:test';
import assert from 'node:assert/strict';
import { createRemoteMeko, parseSse } from '../src/meko/remote.js';

function fakeFetch(log) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    log.push({ url, headers: init.headers, body });
    const headers = new Map([['mcp-session-id', 'sess-1']]);
    if (body.method === 'notifications/initialized') {
      return { ok: true, status: 202, headers: { get: (k) => headers.get(k) || null }, text: async () => '' };
    }
    let result;
    if (body.method === 'initialize') result = { protocolVersion: '2025-06-18', capabilities: { tools: {} } };
    if (body.method === 'tools/call') {
      result = { content: [{ type: 'text', text: JSON.stringify({ tool: body.params.name, args: body.params.arguments }) }] };
    }
    const sse = `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result })}\n\n`;
    headers.set('content-type', 'text/event-stream');
    return { ok: true, status: 200, headers: { get: (k) => headers.get(k) || null }, text: async () => sse };
  };
}

test('remote Meko speaks MCP JSON-RPC: initialize, session header, tools/call', async () => {
  const log = [];
  const meko = createRemoteMeko({ apiKey: 'k', datapackId: 'dp_1', fetchImpl: fakeFetch(log) });
  const out = await meko.context_search({ query: 'EU 3DS', agent_id: 'ivy' });
  assert.equal(out.tool, 'context_search');
  assert.equal(out.args.datapack_id, 'dp_1');
  assert.deepEqual(log.map((l) => l.body.method), ['initialize', 'notifications/initialized', 'tools/call']);
  assert.equal(log[0].url, 'https://mcp.mekodata.ai/mcp');
  assert.equal(log[0].headers.authorization, 'Bearer k');
  assert.match(log[0].headers.accept, /text\/event-stream/);
  assert.equal(log[2].headers['mcp-session-id'], 'sess-1');
  assert.equal(log[2].body.jsonrpc, '2.0');
  await meko.memory_add({ text: 'x' });
  assert.equal(log.filter((l) => l.body.method === 'initialize').length, 1, 'initializes once');
});

test('remote Meko surfaces tool errors', async () => {
  const meko = createRemoteMeko({
    apiKey: 'k',
    fetchImpl: async (u, init) => {
      const body = JSON.parse(init.body);
      const result = body.method === 'tools/call' ? { isError: true, content: [{ type: 'text', text: 'free_tier_limit_reached' }] } : {};
      return { ok: true, status: 200, headers: { get: (k) => (k === 'content-type' ? 'application/json' : null) }, text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result }) };
    },
  });
  await assert.rejects(() => meko.memory_search({ query: 'q' }), /free_tier_limit_reached/);
});

test('parseSse picks the matching JSON-RPC id', () => {
  const text = 'data: {"jsonrpc":"2.0","method":"notifications/progress"}\n\ndata: {"jsonrpc":"2.0","id":7,"result":{"ok":1}}\n\n';
  assert.deepEqual(parseSse(text, 7).result, { ok: 1 });
});
