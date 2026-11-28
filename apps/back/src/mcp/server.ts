import 'reflect-metadata';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './createServer.js';
import { createHeadlessContext } from './headlessContext.js';

declare const __RDLC_MCP_VERSION__: string | undefined;

async function main(): Promise<void> {
  const ctx = createHeadlessContext();
  const server = createMcpServer(
    ctx,
    typeof __RDLC_MCP_VERSION__ === 'string' ? __RDLC_MCP_VERSION__ : undefined,
  );

  let closing = false;
  const shutdown = async (): Promise<void> => {
    if (closing) return;
    closing = true;
    for (const session of ctx.sessions.listSessions()) {
      await ctx.sessions.close(session.sessionId, { force: true });
    }
    await server.close();
    process.exit(0);
  };

  process.stdin.on('end', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
  process.on('uncaughtException', (error) => console.error('[rdlc-mcp] uncaughtException', error));
  process.on('unhandledRejection', (error) =>
    console.error('[rdlc-mcp] unhandledRejection', error),
  );

  await server.connect(new StdioServerTransport());
  console.error('[rdlc-mcp] listening on stdio');
}

main().catch((error) => {
  console.error('[rdlc-mcp] failed to start', error);
  process.exit(1);
});
