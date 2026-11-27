/**
 * Meko Cloud client over MCP Streamable HTTP (JSON-RPC 2.0).
 * Endpoint: https://mcp.mekodata.ai/mcp · auth: a user API key from Meko Settings > API Keys.
 * Exposes the same tool names as LocalMeko, so the agent workflow can run against either.
 * The judged GitHub Pages demo runs LocalMeko so it works offline without a key.
 */
export function createRemoteMeko({
  endpoint = 'https://mcp.mekodata.ai/mcp',
  apiKey = '',
  datapackId = '',
  fetchImpl = globalThis.fetch,
} = {}) {
  let id = 0;
  let session = '';
  let initialized = null;

  async function rpc(method, params, { notify = false } = {}) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${apiKey}`,
    };
    if (session) headers['mcp-session-id'] = session;
    const body = { jsonrpc: '2.0', method, params };
    if (!notify) body.id = ++id;
    const res = await fetchImpl(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
    const sid = res.headers.get('mcp-session-id');
    if (sid) session = sid;
    if (!res.ok) throw new Error(`Meko ${method} failed: HTTP ${res.status}`);
    if (notify) return null;
    const type = res.headers.get('content-type') || '';
    const text = await res.text();
    const msg = type.includes('text/event-stream') ? parseSse(text, body.id) : JSON.parse(text);
    if (msg.error) throw new Error(`Meko ${method}: ${msg.error.message || JSON.stringify(msg.error)}`);
    return msg.result;
  }

  function init() {
    if (!initialized) {
      initialized = (async () => {
        await rpc('initialize', {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'cairn', version: '1.0.0' },
        });
        await rpc('notifications/initialized', {}, { notify: true });
      })();
    }
    return initialized;
  }

  async function call(name, args = {}) {
    await init();
    const result = await rpc('tools/call', {
      name,
      arguments: { ...args, datapack_id: args.datapack_id || datapackId },
    });
    if (result?.isError) throw new Error(`Meko ${name}: ${toolText(result)}`);
    if (result?.structuredContent) return result.structuredContent;
    const text = toolText(result);
    try { return JSON.parse(text); } catch { return { text }; }
  }

  const tools = [
    'context_search', 'memory_add', 'memory_search', 'memory_update', 'memory_promote', 'memory_get_all',
    'knowledgebase_search', 'knowledgebase_upload_document', 'knowledgebase_document_status',
    'conversation_create', 'conversation_add_message', 'conversation_get', 'conversation_list',
    'artifact_put', 'artifact_get', 'track_token_usage', 'datapack_list',
  ];
  const client = { mode: 'remote', call, listTools: async () => { await init(); return rpc('tools/list', {}); } };
  for (const t of tools) client[t] = (args) => call(t, args);
  return client;
}

export function parseSse(text, wantId) {
  let last = null;
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
    if (!data) continue;
    try {
      const msg = JSON.parse(data);
      if (wantId === undefined || msg.id === wantId) last = msg;
    } catch { /* keep-alive or partial frame */ }
  }
  if (!last) throw new Error('Meko: empty event stream');
  return last;
}

function toolText(result) {
  return (result?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
}
