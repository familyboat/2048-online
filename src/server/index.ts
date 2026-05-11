import { handleRequest }    from './handlers/http.js';
import { handleConnection } from './handlers/ws.js';

/**
 * Deno Deploy 入口点。
 *
 * Deno.serve() 接收标准 Request，返回标准 Response。
 * WebSocket 升级通过 Deno.upgradeWebSocket(req) 在请求层完成，
 * 不再依赖 ws 包附着于 Node.js HTTP server 的方式。
 */
const PORT = Number(Deno.env.get('PORT') ?? 3000);

Deno.serve(
  { port: PORT, onListen: ({ port }) => console.log(`🎮 2048 Online  →  http://localhost:${port}`) },
  (req: Request): Response | Promise<Response> => {
    // WebSocket 升级请求
    if (req.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      const { socket, response } = Deno.upgradeWebSocket(req);
      handleConnection(socket);
      return response;          // 必须同步返回，不能 await
    }

    // 普通 HTTP 请求（REST API + 静态文件）
    return handleRequest(req);
  },
);