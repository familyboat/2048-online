import type { WebSocket } from "ws";
import * as rm from "../roomManager.js";
import type { ClientMsg, Direction } from "../types.js";

interface WsCtx {
  userId: string | null;
  nickname: string;
  roomId: string | null;
}

export function handleConnection(ws: WebSocket): void {
  const ctx: WsCtx = { userId: null, nickname: "匿名", roomId: null };

  ws.on("message", (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw.toString()) as ClientMsg;
    } catch {
      return;
    }

    switch (msg.type) {
      case "auth": {
        ctx.userId = msg.userId;
        ctx.nickname = msg.nickname.slice(0, 20);
        break;
      }
      case "create_room": {
        if (!ctx.userId) return;
        const room = rm.createRoom({
          userId: ctx.userId,
          nickname: ctx.nickname,
          ws,
        });
        ctx.roomId = room.id;
        break;
      }
      case "join_room": {
        if (!msg.userId) return;
        // 更新 ctx（允许从 URL 携带 identity）
        ctx.userId = msg.userId;
        ctx.nickname = msg.nickname.slice(0, 20);
        ctx.roomId = msg.roomId;
        rm.joinRoom({
          roomId: ctx.roomId,
          userId: ctx.userId,
          nickname: ctx.nickname,
          ws,
        });
        break;
      }
      case "move": {
        if (!ctx.userId || !ctx.roomId) return;
        const VALID_DIRS = new Set<Direction>(["left", "right", "up", "down"]);
        if (!VALID_DIRS.has(msg.dir)) return;
        rm.handleMove({
          roomId: ctx.roomId,
          userId: ctx.userId,
          dir: msg.dir,
        });
        break;
      }
      case "chat": {
        if (!ctx.userId || !ctx.roomId) return;
        rm.handleChat({
          roomId: ctx.roomId,
          userId: ctx.userId,
          nickname: ctx.nickname,
          text: msg.text,
        });
        break;
      }
      case "get_rooms": {
        ws.send(
          JSON.stringify({
            type: "room_list",
            rooms: rm.getActiveRoomList(),
          }),
        );
        break;
      }
    }
  });

  ws.on("close", () => {
    if (ctx.userId) rm.handleDisconnect(ctx.userId);
  });

  ws.on("error", (err) => {
    console.error("[WS]", err.message);
  });
}
