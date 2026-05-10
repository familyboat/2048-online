import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { mkdirSync } from "node:fs";
import type {
  Board,
  Direction,
  RoomStatus,
  RoomRow,
  MoveRow,
  MessageRow,
  SpawnedTile,
} from "./types.js";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'playing',
    score INTEGER NOT NULL DEFAULT 0, board TEXT NOT NULL,
    init_board TEXT NOT NULL,
    player_id TEXT NOT NULL, player_name TEXT NOT NULL,
    created_at INTEGER NOT NULL, ended_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id TEXT NOT NULL REFERENCES rooms(id),
    direction TEXT NOT NULL, board_after TEXT NOT NULL,
    score_after INTEGER NOT NULL, ts INTEGER NOT NULL,
    spawned TEXT
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id TEXT NOT NULL REFERENCES rooms(id),
    user_id TEXT NOT NULL, nickname TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'spectator', text TEXT NOT NULL, ts INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_moves_room    ON moves(room_id);
  CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_id);
  CREATE INDEX IF NOT EXISTS idx_rooms_status  ON rooms(status);
`;

// ─── 工厂函数 ─────────────────────────────────────────────────────────────

export interface DbInstance {
  createRoom: (p: {
    id: string;
    board: Board;
    init_board: Board;
    player_id: string;
    player_name: string;
  }) => void;
  updateRoomState: (p: {
    id: string;
    status: RoomStatus;
    score: number;
    board: Board;
    ended_at?: number;
  }) => void;
  getRoom: (id: string) => (RoomRow & { board: Board, init_board: Board }) | null;
  listRooms: (limit?: number) => Omit<RoomRow, "board">[];
  listActiveRooms: () => Omit<RoomRow, "board">[];
  recordMove: (p: {
    room_id: string;
    direction: Direction;
    board_after: Board;
    score_after: number;
    spawned?: SpawnedTile
  }) => void;
  getMoves: (
    room_id: string,
  ) => (Omit<MoveRow, "board_after" | 'spawned'> & { board_after: Board, spawned: SpawnedTile })[];
  saveMessage: (p: {
    room_id: string;
    user_id: string;
    nickname: string;
    role: string;
    text: string;
  }) => void;
  getRecentMessages: (room_id: string, limit?: number) => MessageRow[];
}

export function createDb(dbPath: string): DbInstance {
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);

  const insertRoom = db.prepare<{
    id: string;
    board: string;
    init_board: string;
    player_id: string;
    player_name: string;
    created_at: number;
  }>(
    `INSERT INTO rooms (id, status, score, board, init_board, player_id, player_name, created_at)
     VALUES (@id, 'playing', 0, @board, @init_board, @player_id, @player_name, @created_at)`,
  );
  const updateRoom = db.prepare<{
    id: string;
    status: RoomStatus;
    score: number;
    board: string;
    ended_at: number | null;
  }>(
    `UPDATE rooms SET status=@status, score=@score, board=@board, ended_at=@ended_at WHERE id=@id`,
  );
  const selectRoom = db.prepare<[string], RoomRow>(
    `SELECT * FROM rooms WHERE id=?`,
  );
  const selectRooms = db.prepare<[number], Omit<RoomRow, "board">>(
    `SELECT id, status, score, player_id, player_name, created_at, ended_at
     FROM rooms ORDER BY created_at DESC LIMIT ?`,
  );
  const selectActive = db.prepare<[], Omit<RoomRow, "board">>(
    `SELECT id, status, score, player_id, player_name, created_at, ended_at
     FROM rooms WHERE status='playing' ORDER BY created_at DESC`,
  );
  const insertMove = db.prepare<{
    room_id: string;
    direction: Direction;
    board_after: string;
    score_after: number;
    ts: number;
    spawned: string | null
  }>(
    `INSERT INTO moves (room_id, direction, board_after, score_after, ts, spawned)
     VALUES (@room_id, @direction, @board_after, @score_after, @ts, @spawned)`,
  );
  const selectMoves = db.prepare<[string], MoveRow>(
    `SELECT id, direction, board_after, score_after, ts, spawned FROM moves WHERE room_id=? ORDER BY id ASC`,
  );
  const insertMsg = db.prepare<{
    room_id: string;
    user_id: string;
    nickname: string;
    role: string;
    text: string;
    ts: number;
  }>(
    `INSERT INTO messages (room_id, user_id, nickname, role, text, ts)
     VALUES (@room_id, @user_id, @nickname, @role, @text, @ts)`,
  );
  const selectMsgs = db.prepare<[string, number], MessageRow>(
    `SELECT id, user_id, nickname, role, text, ts
     FROM messages WHERE room_id=? ORDER BY id DESC LIMIT ?`,
  );

  return {
    createRoom(p) {
      insertRoom.run({
        ...p,
        board: JSON.stringify(p.board),
        init_board: JSON.stringify(p.init_board),
        created_at: Date.now(),
      });
    },
    updateRoomState(p) {
      updateRoom.run({
        id: p.id,
        status: p.status,
        score: p.score,
        board: JSON.stringify(p.board),
        ended_at: p.ended_at ?? null,
      });
    },
    getRoom(id) {
      const row = selectRoom.get(id);
      if (!row) return null;
      return { ...row, board: JSON.parse(row.board), init_board: JSON.parse(row.init_board) };
    },
    listRooms(limit = 50) {
      return selectRooms.all(limit);
    },
    listActiveRooms() {
      return selectActive.all();
    },
    recordMove(p) {
      insertMove.run({
        room_id: p.room_id,
        direction: p.direction,
        board_after: JSON.stringify(p.board_after),
        score_after: p.score_after,
        ts: Date.now(),
        spawned: p.spawned ? JSON.stringify(p.spawned) : null
      });
    },
    getMoves(room_id) {
      return selectMoves.all(room_id).map((m) => ({
        ...m,
        board_after: JSON.parse(m.board_after) as Board,
        spawned: JSON.parse(m.spawned ?? null)
      }));
    },
    saveMessage(p) {
      insertMsg.run({ ...p, ts: Date.now() });
    },
    getRecentMessages(room_id, limit = 50) {
      return selectMsgs.all(room_id, limit).reverse();
    },
  };
}

// ─── 生产单例（路径与原来一致，对外 API 完全不变） ────────────────────────

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, "../../data");
mkdirSync(dataDir, { recursive: true });

const _prod = createDb(join(dataDir, "2048.db"));

export const createRoom = _prod.createRoom.bind(_prod);
export const updateRoomState = _prod.updateRoomState.bind(_prod);
export const getRoom = _prod.getRoom.bind(_prod);
export const listRooms = _prod.listRooms.bind(_prod);
export const listActiveRooms = _prod.listActiveRooms.bind(_prod);
export const recordMove = _prod.recordMove.bind(_prod);
export const getMoves = _prod.getMoves.bind(_prod);
export const saveMessage = _prod.saveMessage.bind(_prod);
export const getRecentMessages = _prod.getRecentMessages.bind(_prod);
