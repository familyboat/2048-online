import * as rm from '../roomManager.js';
import type { ClientMsg, Direction } from '../types.js';

interface WsCtx {
  userId:   string | null;
  nickname: string;
  roomId:   string | null;
}

const VALID_DIRS = new Set<Direction>(['left', 'right', 'up', 'down']);

/**
 * 接入一个原生 WebSocket 连接。
 * 兼容 Deno（Deno.upgradeWebSocket 返回值）和 Node.js 22+（globalThis.WebSocket）。
 * 使用标准事件属性（onmessage / onclose / onerror），不依赖 ws 包的 EventEmitter 风格。
 */
export function handleConnection(socket: WebSocket): void {
  const ctx: WsCtx = { userId: null, nickname: '匿名', roomId: null };

  socket.onmessage = (event: MessageEvent) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(
        typeof event.data === 'string' ? event.data : event.data.toString()
      ) as ClientMsg;
    } catch {
      return;
    }

    switch (msg.type) {

      case 'auth': {
        ctx.userId   = msg.userId;
        ctx.nickname = msg.nickname.slice(0, 20);
        break;
      }

      case 'create_room': {
        if (!ctx.userId) return;
        const room  = rm.createRoom({ userId: ctx.userId, nickname: ctx.nickname, ws: socket });
        ctx.roomId  = room.id;
        break;
      }

      case 'join_room': {
        if (!msg.userId) return;
        // 更新 ctx（允许从 URL 携带 identity）
        ctx.userId   = msg.userId;
        ctx.nickname = msg.nickname.slice(0, 20);
        ctx.roomId   = msg.roomId;
        rm.joinRoom({ roomId: msg.roomId, userId: ctx.userId, nickname: ctx.nickname, ws: socket });
        break;
      }

      case 'move': {
        if (!ctx.userId || !ctx.roomId) return;
        if (!VALID_DIRS.has(msg.dir)) return;
        rm.handleMove({ roomId: ctx.roomId, userId: ctx.userId, dir: msg.dir });
        break;
      }

      case 'chat': {
        if (!ctx.userId || !ctx.roomId) return;
        rm.handleChat({
          roomId: ctx.roomId, userId: ctx.userId,
          nickname: ctx.nickname, text: msg.text,
        });
        break;
      }

      case 'get_rooms': {
        socket.send(JSON.stringify({ type: 'room_list', rooms: rm.getActiveRoomList() }));
        break;
      }
    }
  };

  socket.onclose = () => {
    if (ctx.userId) rm.handleDisconnect(ctx.userId);
  };

  socket.onerror = (err: Event) => {
    console.error('[WS]', err instanceof ErrorEvent ? err.message : err.type);
  };
}
