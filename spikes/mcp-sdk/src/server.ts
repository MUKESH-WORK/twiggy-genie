import crypto from 'node:crypto';
import * as z from 'zod';
import {
  McpServer,
  OAuthError,
  OAuthErrorCode,
  createMcpHandler,
  type AuthInfo,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server';
import { createMcpExpressApp, requireBearerAuth } from '@modelcontextprotocol/express';
import { toNodeHandler } from '@modelcontextprotocol/node';

const HOST = '127.0.0.1';
const PORT = Number(process.env.SPIKE_PORT ?? 4099);
const EXPECTED_RESOURCE = new URL(`http://${HOST}:${PORT}/mcp`);

// Ephemeral in-memory spike token only (never a real credential, never stored in repo/.env).
const SPIKE_TOKEN =
  process.env.SPIKE_BEARER_TOKEN || `spike_${crypto.randomBytes(16).toString('hex')}`;
const SPIKE_TOKEN_HASH = crypto.createHash('sha256').update(SPIKE_TOKEN).digest();

const verifier: OAuthTokenVerifier = {
  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const candidateHash = crypto.createHash('sha256').update(token).digest();
    if (!crypto.timingSafeEqual(candidateHash, SPIKE_TOKEN_HASH)) {
      throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid or unknown Bearer token');
    }
    return {
      token,
      clientId: 'spike-user-1',
      scopes: ['mcp:tools'],
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      resource: EXPECTED_RESOURCE,
    };
  },
};

const mcpHandler = createMcpHandler(({ authInfo }) => {
  const server = new McpServer({
    name: 'twiggy-mcp-sdk-spike',
    version: '0.1.0',
  });

  server.registerTool(
    'health_check',
    {
      description: 'Harmless spike tool verifying Streamable HTTP, Zod v4, and Bearer auth.',
      inputSchema: {
        echo: z.string().max(100).optional(),
      },
      outputSchema: {
        ok: z.boolean(),
        server: z.string(),
        echo: z.string(),
        clientId: z.string(),
        timestamp: z.string(),
      },
    },
    async ({ echo }) => {
      const payload = {
        ok: true,
        server: 'twiggy-mcp-sdk-spike',
        echo: echo ?? 'pong',
        clientId: authInfo?.clientId ?? 'unknown',
        timestamp: new Date().toISOString(),
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    }
  );

  return server;
});

const app = createMcpExpressApp({ host: HOST });

const authMiddleware = requireBearerAuth({
  verifier,
  requiredScopes: ['mcp:tools'],
  expectedResource: EXPECTED_RESOURCE,
});

const nodeHandler = toNodeHandler(mcpHandler);

app.get('/health', (_req, res) => {
  res.json({ ok: true, spike: true });
});

app.all('/mcp', authMiddleware, (req, res) => {
  void nodeHandler(req, res, req.body);
});

app.listen(PORT, HOST, () => {
  console.log(`SPIKE_READY http://${HOST}:${PORT}/mcp`);
  if (!process.env.SPIKE_BEARER_TOKEN) {
    console.log(`SPIKE_EPHEMERAL_TOKEN_SET (len=${SPIKE_TOKEN.length})`);
  }
});
