import type { WebSocket } from "ws";

// 游戏核心

export type Board = number[][];
export type Direction = "left" | "right" | "up" | "down";
export type RoomStatus = "playing" | "won" | "over";

export interface MoveResult {
  board: Board;
  score: number;
  moved: boolean;
  spawned: SpawnedTile | null;
}

export interface SpawnedTile {
  r: number;
  c: number;
  value: 2 | 4;
}

// 用户角色

export type Role = "player" | "spectator";

//  房间

export interface PlayerInfo {
  userId: string;
  nickname: string;
  ws: WebSocket | null;
}

export interface SpectatorInfo {
  userId: string;
  nickname: string;
  ws: WebSocket;
}

export interface Room {
  id: string;
  status: RoomStatus;
  board: Board;
  score: number;
  moveCount: number;
  player: PlayerInfo;
  spectators: Map<string, SpectatorInfo>;
}

export interface RoomSummary {
  id: string;
  status: RoomStatus;
  score: number;
  moveCount: number;
  playerName: string;
  spectators: number;
}

// 数据库行

export interface RoomRow {
  id: string;
  status: RoomStatus;
  score: number;
  init_board: string; // JSON
  board: string; // JSON
  player_id: string;
  player_name: string;
  created_at: number;
  ended_at: number | null;
}

export interface MoveRow {
  id: number;
  room_id: string;
  direction: Direction;
  board_after: string; // JSON 本次有效移动结束后的棋盘状态
  score_after: number; // 本次有效移动结束后的分数
  spawned: string;  // 有效移动结束后可能存在的新 tile
  ts: number;
}

export interface MessageRow {
  id: number;
  room_id: string;
  user_id: string;
  nickname: string;
  role: Role;
  text: string;
  ts: number;
}

// WS 消息（客户端 → 服务端）

export type ClientMsg =
  | { type: "auth"; userId: string; nickname: string }
  | { type: "create_room" }
  | { type: "join_room"; roomId: string; userId: string; nickname: string }
  | { type: "move"; dir: Direction }
  | { type: "chat"; text: string }
  | { type: "get_rooms" };

// WS　消息（服务端　→　客户端）

export type StateMsg = {
  type: "state";
  board: Board;
  score: number;
  status: RoomStatus;
  moveCount: number;
  direction?: Direction;
  spawned?: SpawnedTile;
  role?: Role;
  moved: boolean
};

export type ServerMsg =
  | { type: "room_created"; roomId: string }
  | StateMsg
  | {
      type: "chat";
      userId: string;
      nickname: string;
      role: Role;
      text: string;
      ts: number;
    }
  | { type: "chat_history"; messages: MessageRow[] }
  | {
      type: "spectators";
      count: number;
      list: Pick<SpectatorInfo, "userId" | "nickname">[];
    }
  | { type: "room_list"; rooms: RoomSummary[] }
  | { type: "error"; msg: string };
