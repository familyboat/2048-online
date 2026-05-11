import * as db from '../db.js';
import * as rm from '../roomManager.js';

// ─── 静态文件 MIME 映射 ───────────────────────────────────────────────────

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js:   'application/javascript; charset=utf-8',
  css:  'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  ico:  'image/x-icon',
  png:  'image/png',
  svg:  'image/svg+xml',
};

function mime(path: string): string {
  const ext = path.split('.').pop() ?? '';
  return MIME[ext] ?? 'application/octet-stream';
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/**
 * 读取 public/ 下的静态文件并返回 Response。
 * 使用 import.meta.url 构造 URL，在 Deno 和 Node.js 22+ 均可用。
 * 在没有 Deno 的环境（如 Node.js 测试）中，静态文件会返回 404——
 * E2E 测试只验证 REST API，不需要前端页面。
 */
async function serveStatic(urlPath: string): Promise<Response> {
  // SPA 页面路由 → 对应 HTML 文件
  let filePath = urlPath;
  if (filePath === '/' || filePath === '')        filePath = '/index.html';
  else if (/^\/room(\/|$)/.test(filePath))        filePath = '/room.html';
  else if (/^\/replay(\/|$)/.test(filePath))      filePath = '/replay.html';

  const fileUrl = new URL(`../../../public${filePath}`, import.meta.url);

  try {
    const file = await Deno.open(fileUrl);
    return new Response(file.readable, {
      headers: { 'content-type': mime(filePath) },
    });
  } catch {
    return new Response('Not Found', { status: 404 });
  }
}

// ─── 主请求处理器 ─────────────────────────────────────────────────────────

export async function handleRequest(req: Request): Promise<Response> {
  const { pathname } = new URL(req.url);

  // ── REST API ─────────────────────────────────────────────────────────────

  // 活跃房间（WS 主推， HTTP 备用轮询）
  if (pathname === '/api/rooms' && req.method === 'GET') {
    return json(rm.getActiveRoomList());
  }

  // 房间详情
  const roomMatch   = pathname.match(/^\/api\/rooms\/([^/]+)$/);
  if (roomMatch && req.method === 'GET') {
    const row = db.getRoom(roomMatch[1]!);
    if (!row) return json({ error: '房间不存在' }, 404);
    return json({ ...row, spectators: rm.rooms.get(row.id)?.spectators.size ?? 0 });
  }

  // 复盘数据
  const replayMatch = pathname.match(/^\/api\/replay\/([^/]+)$/);
  if (replayMatch && req.method === 'GET') {
    const row = db.getRoom(replayMatch[1]!);
    if (!row) return json({ error: '房间不存在' }, 404);
    return json({ room: row, moves: db.getMoves(replayMatch[1]!) });
  }

  // 历史记录（最近 50 局）
  if (pathname === '/api/history' && req.method === 'GET') {
    return json(db.listRooms(50));
  }

  // ── 静态文件 ──────────────────────────────────────────────────────────────

  return serveStatic(pathname);
}
