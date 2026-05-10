import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import type { Application, Request, Response } from "express";
import * as db from "../db.js";
import * as rm from "../roomManager.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pub = join(__dirname, "../../../public");

export function register(app: Application): void {
  // 页面路由
  app.get("/", (_, res) => res.sendFile(join(pub, "index.html")));
  app.get("/room/:roomId", (_, res) => res.sendFile(join(pub, "room.html")));
  app.get("/replay/:roomId", (_, res) =>
    res.sendFile(join(pub, "replay.html")),
  );

  // REST API

  // 活跃房间（WS 主推， HTTP 备用轮询）
  app.get("/api/rooms", (_: Request, res: Response) => {
    res.json(rm.getActiveRoomList());
  });

  // 房间详情
  app.get("/api/rooms/:roomId", (req: Request, res: Response) => {
    const row = db.getRoom(req.params.roomId as string);
    if (!row)
      return void res.status(404).json({
        error: "房间不存在",
      });
    res.json({
      ...row,
      spectators: rm.rooms.get(row.id)?.spectators.size ?? 0,
    });
  });

  // 复盘数据
  app.get("/api/replay/:roomId", (req: Request, res: Response) => {
    const row = db.getRoom(req.params.roomId as string);
    if (!row)
      return void res.status(404).json({
        error: "房间不存在",
      });
    res.json({
      room: row,
      moves: db.getMoves(req.params.roomId as string),
    });
  });

  // 历史记录（最近 50 局）
  app.get("/api/history", (_: Request, res: Response) => {
    res.json(db.listRooms(50));
  });
}
