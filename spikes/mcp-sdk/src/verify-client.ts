import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const PORT = Number(process.env.SPIKE_PORT ?? 4099);
const BASE_URL = `http://127.0.0.1:${PORT}/mcp`;
const TOKEN = process.env.SPIKE_BEARER_TOKEN;

if (!TOKEN) {
  console.error('Set SPIKE_BEARER_TOKEN env var to run verification client.');
  process.exit(1);
}

async function main() {
  // 1. Unauthorized: missing Bearer header
  const rNoAuth = await fetch(BASE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  console.log('TEST_NO_AUTH_STATUS:', rNoAuth.status);
  console.log('TEST_NO_AUTH_WWW_AUTH:', rNoAuth.headers.get('www-authenticate'));
  if (rNoAuth.status !== 401) throw new Error(`Expected 401, got ${rNoAuth.status}`);

  // 2. Unauthorized: invalid Bearer token
  const rBadAuth = await fetch(BASE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: 'Bearer invalid_token_xyz',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  });
  console.log('TEST_BAD_AUTH_STATUS:', rBadAuth.status);
  if (rBadAuth.status !== 401) throw new Error(`Expected 401, got ${rBadAuth.status}`);

  // 3. Raw Streamable HTTP initialize check to inspect response content-type/headers
  const rRawInit = await fetch(BASE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'raw-check', version: '0.1.0' },
      },
    }),
  });
  console.log('TEST_RAW_INIT_STATUS:', rRawInit.status);
  console.log('TEST_RAW_INIT_CONTENT_TYPE:', rRawInit.headers.get('content-type'));
  console.log('TEST_RAW_INIT_BODY:', await rRawInit.text());

  // 4. Official @modelcontextprotocol/client StreamableHTTPClientTransport
  const transport = new StreamableHTTPClientTransport(new URL(BASE_URL), {
    requestInit: {
      headers: {
        authorization: `Bearer ${TOKEN}`,
      },
    },
  });

  const client = new Client({
    name: 'twiggy-spike-verify-client',
    version: '0.1.0',
  });

  await client.connect(transport);
  console.log('CLIENT_CONNECTED: true');
  console.log('SERVER_INFO:', JSON.stringify(client.getServerVersion()));

  const toolsResult = await client.listTools();
  console.log('LIST_TOOLS:', JSON.stringify(toolsResult, null, 2));

  const callResult = await client.callTool({
    name: 'health_check',
    arguments: { echo: 'twiggy-spike-ok' },
  });
  console.log('CALL_TOOL_HEALTH_CHECK:', JSON.stringify(callResult, null, 2));

  await client.close();
  console.log('ALL_CLIENT_CHECKS_PASSED');
}

main().catch((err) => {
  console.error('VERIFY_FAILED:', err);
  process.exit(1);
});
