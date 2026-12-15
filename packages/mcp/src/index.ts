#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ArchLensApiClient } from './client.js';
import { createArchLensMcpServer } from './server.js';

async function main(): Promise<void> {
  const client = new ArchLensApiClient({
    baseUrl: process.env.ARCHLENS_API_URL,
    githubToken: process.env.ARCHLENS_GITHUB_TOKEN,
  });
  const server = createArchLensMcpServer(client);
  const transport = new StdioServerTransport();

  await server.connect(transport);
  console.error(`[archlens-mcp] Connected on stdio (API: ${client.baseUrl})`);
}

main().catch((err: unknown) => {
  console.error('[archlens-mcp] Fatal startup error:', err);
  process.exit(1);
});
