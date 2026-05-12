import type { WebSocket } from "ws";
import * as db from "./db.js";
import type {
  Direction,
  Role,
  Room,
  RoomSummary,
  ServerMsg,
  SpectatorInfo,
  StateMsg,
} from "./types.js";
import { hasWon, initGame, isGameOver, move } from "./game.js";

// 内存中的活跃房间

const rooms = new Map<string, Room>();

// 工具

function send(ws: WebSocket | null, msg: ServerMsg): void {
  if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(room: Room, msg: ServerMsg): void {
  const data = JSON.stringify(msg);
  if (room.player.ws?.readyState === 1) room.player.ws.send(data);
  for (const s of room.spectators.values()) {
    if (s.ws.readyState === 1) s.ws.send(data);
  }
}

function buildState(
  room: Room,
  opts: {
    role?: StateMsg["role"];
    direction?: Direction;
    spawned?: StateMsg["spawned"];
    moved?: StateMsg["moved"]
  } = {},
): StateMsg {
  return {
    type: "state",
    board: room.board,
    score: room.score,
    status: room.status,
    moveCount: room.moveCount,
    ...(opts.role ? { role: opts.role } : {}),
    ...(opts.direction ? { direction: opts.direction } : {}),
    ...(opts.spawned ? { spawned: opts.spawned } : {}),
    ...(opts.moved === undefined  ? {} : {moved: opts.moved})
  };
}

function spectatorSnapshot(
  room: Room,
): Pick<SpectatorInfo, "userId" | "nickname">[] {
  return [...room.spectators.values()].map(({ userId, nickname }) => ({
    userId,
    nickname,
  }));
}

// 房间操作

export function createRoom(params: {
  userId: string;
  nickname: string;
  ws: WebSocket;
}): Room {
  const id = crypto.randomUUID().slice(0, 8).toUpperCase();
  const board = initGame();

  const room: Room = {
    id,
    status: "playing",
    board,
    score: 0,
    moveCount: 0,
    player: { userId: params.userId, nickname: params.nickname, ws: params.ws },
    spectators: new Map(),
  };

  rooms.set(id, room);
  db.createRoom({
    id,
    board,
    player_id: params.userId,
    player_name: params.nickname,
  });

  send(params.ws, { type: "room_created", roomId: id });
  send(params.ws, buildState(room, { role: "player" }));

  return room;
}

export function joinRoom(params: {
  roomId: string;
  userId: string;
  nickname: string;
  ws: WebSocket;
}): void {
  const { roomId, userId, nickname, ws } = params;
  const room = rooms.get(roomId);

  if (!room) {
    //    房间不在内存（已结束）：从 DB 加载只读快照
    const row = db.getRoom(roomId);
    if (!row) {
      send(ws, { type: "error", msg: "房间不存在" });
      return;
    }
    send(ws, {
      type: "state",
      board: row.board,
      score: row.score,
      status: row.status,
      moveCount: db.getMoves(roomId).length,
      role: "spectator",
    });
    return;
  }

  const isPlayer = room.player.userId === userId;

  if (isPlayer) {
    room.player.ws = ws;
    send(ws, buildState(room, { role: "player" }));
  } else {
    room.spectators.set(userId, { userId, nickname, ws });
    send(ws, buildState(room, { role: "spectator" }));
    // 推送近期聊天历史
    const history = db.getRecentMessages(roomId, 30);
    if (history.length > 0)
      send(ws, { type: "chat_history", messages: history });
    broadcast(room, {
      type: "spectators",
      count: room.spectators.size,
      list: spectatorSnapshot(room),
    });
  }
}

export function handleMove(params: {
  roomId: string;
  userId: string;
  dir: Direction;
}): void {
  const { roomId, userId, dir } = params;
  const room = rooms.get(roomId);

  if (!room) return;
  if (room.player.userId !== userId) return;
  if (room.status !== "playing") return;

  const result = move(room.board, dir);
  if (!result.moved) {
    send(room.player.ws, buildState(room, {moved: false}))
    return
  };

  room.board = result.board;
  room.score += result.score;
  room.moveCount++;

  if (hasWon(room.board)) room.status = "won";
  else if (isGameOver(room.board)) room.status = "over";

  const ended = room.status !== "playing";

  db.updateRoomState({
    id: roomId,
    status: room.status,
    score: room.score,
    board: room.board,
    ...(ended ? { ended_at: Date.now() } : {}),
  });

  const spawned = result.spawned
    ? { r: result.spawned.r, c: result.spawned.c, value: result.spawned.value }
    : undefined;

  db.recordMove({
    room_id: roomId,
    direction: dir,
    board_after: room.board,
    score_after: room.score,
    ...(spawned ? {spawned} : {})
  });    

  broadcast(
    room,
    buildState(room, {
      direction: dir,
      spawned,
      moved: true
    }),
  );

  if (ended)
    setTimeout(() => {
      rooms.delete(roomId);
    }, 10_000);
}

export function handleChat(params: {
  roomId: string;
  userId: string;
  nickname: string;
  text: string;
}): void {
  const { roomId, userId, nickname, text } = params;
  const room = rooms.get(roomId);
  if (!room) return;

  const clean = text.trim().slice(0, 200);
  if (!clean) return;

  const role: Role = room.player.userId === userId ? "player" : "spectator";
  const ts = Date.now();

  db.saveMessage({
    room_id: roomId,
    user_id: userId,
    nickname,
    role,
    text,
  });
  broadcast(room, {
    type: "chat",
    userId,
    nickname,
    role,
    text: clean,
    ts,
  });
}

export function handleDisconnect(userId: string): void {
  for (const room of rooms.values()) {
    if (room.spectators.has(userId)) {
      room.spectators.delete(userId);
      broadcast(room, {
        type: "spectators",
        count: room.spectators.size,
        list: spectatorSnapshot(room),
      });
    }
    if (room.player.userId === userId) {
      room.player.ws = null;
    }
  }
}

// 这里的逻辑需要再斟酌一下，
// 现在使用的不是数据库的数据
// 对两种情形还未做细化的判断：
//  1. 返回大厅 - 可以设置为：返回既失败
//  2. 断开连接 - 可以向房间里的其他人广播玩家中的断连状态，并同步修改房间状态为 disconnected
export function getActiveRoomList(): RoomSummary[] {
  return [...rooms.values()].map((r) => ({
    id: r.id,
    status: r.status,
    score: r.score,
    moveCount: r.moveCount,
    playerName: r.player.nickname,
    spectators: r.spectators.size,
  }));
}

export { rooms };
