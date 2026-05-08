import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { mkdirSync } from "node:fs";
import type {
  Board,
  Direction,
  MessageRow,
  MoveRow,
  RoomRow,
  RoomStatus,
  Role,
} from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, "../../data");
mkdirSync(dataDir, { recursive: true });

const db = new Database(join(dataDir, "2048.db"));

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'playing',
    score INTEGER NOT NULL DEFAULT 0,
    board TEXT NOT NULL,
    player_id TEXT NOT NULL,
    player_name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    ended_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id TEXT NOT NULL REFERENCES rooms(id),
    direction TEXT NOT NULL,
    board_after TEXT NOT NULL,
    score_after INTEGER NOT NULL,
    ts INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id TEXT NOT NULL REFERENCES rooms(id),
    user_id TEXT NOT NULL,
    nickname TEXT NOT NULL,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    ts INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_moves_room ON moves(room_id);
  CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_id);
  CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status);
  `);

// prepared statements

const insertRoom = db.prepare<{
  id: string;
  board: string;
  player_id: string;
  player_name: string;
  created_at: number;
}>(`
    INSERT INTO rooms (id, status, score, board, player_id, player_name, created_at)
    VALUES (@id, 'playing', 0, @board, @player_id, @player_name, @created_at)
    `);
const updateRoom = db.prepare<{
  id: string;
  status: RoomStatus;
  score: number;
  board: string;
  ended_at: number | null;
}>(`
    UPDATE rooms SET status=@status, score=@score, board=@board, ended_at=@ended_at WHERE id=@id
    `);
const selectRoom = db.prepare<[string], RoomRow>(`
    SELECT * FROM rooms WHERE id=?
    `);
const selectRooms = db.prepare<[number], Omit<RoomRow, "board">>(`
    SELECT id, status, score, player_id, player_name, created_at, ended_at
    FROM rooms ORDER BY created_at DESC LIMIT ?
    `);
const selectActive = db.prepare<[], Omit<RoomRow, "board">>(`
    SELECT id, status, score, player_id, player_name, created_at, ended_at
    FROM rooms WHERE status='playing' ORDER BY created_at DESC
    `);
const insertMove = db.prepare<{
  room_id: string;
  direction: Direction;
  board_after: string;
  score_after: number;
  ts: number;
}>(`
    INSERT INTO moves (room_id, direction, board_after, score_after, ts)
    VALUES (@room_id, @direction, @board_after, @score_after, @ts)
    `);
const selectMoves = db.prepare<[string], MoveRow>(`
    SELECT id, direction, board_after, score_after, ts FROM moves WHERE room_id=? ORDER BY id ASC
    `);
const insertMsg = db.prepare<{
  room_id: string;
  user_id: string;
  nickname: string;
  role: string;
  text: string;
  ts: number;
}>(`
    INSERT INTO messages (room_id, user_id, nickname, role, text, ts)
    VALUES (@room_id, @user_id, @nickname, @role, @text, @ts)
    `);
const selectMsgs = db.prepare<[string, number], MessageRow>(`
    SELECT id, user_id, nickname, role, text, ts
    FROM messages WHERE room_id=? ORDER BY id DESC LIMIT ?
    `);

// Public API

export function createRoom(params: {
  id: string;
  board: Board;
  player_id: string;
  player_name: string;
}): void {
  insertRoom.run({
    ...params,
    board: JSON.stringify(params.board),
    created_at: Date.now(),
  });
}

export function updateRoomStatus(params: {
  id: string;
  status: RoomStatus;
  score: number;
  board: Board;
  ended_at?: number;
}): void {
  updateRoom.run({
    id: params.id,
    status: params.status,
    score: params.score,
    board: JSON.stringify(params.board),
    ended_at: params.ended_at ?? null,
  });
}

export function getRoom(id: string): (RoomRow & { board: Board }) | null {
  const row = selectRoom.get(id);
  if (!row) return null;
  return { ...row, board: JSON.parse(row.board) };
}

export function listRooms(limit = 50): Omit<RoomRow, "board">[] {
  return selectRooms.all(limit);
}

export function listActiveRooms(): Omit<RoomRow, "board">[] {
  return selectActive.all();
}

export function recordMove(params: {
  room_id: string;
  direction: Direction;
  board_after: Board;
  score_after: number;
}): void {
  insertMove.run({
    room_id: params.room_id,
    direction: params.direction,
    board_after: JSON.stringify(params.board_after),
    score_after: params.score_after,
    ts: Date.now(),
  });
}

export function getMoves(
  room_id: string,
): (Omit<MoveRow, "board_after"> & { board_after: Board })[] {
  return selectMoves.all(room_id).map((m) => ({
    ...m,
    board_after: JSON.parse(m.board_after),
  }));
}

export function saveMessage(params: {
  room_id: string;
  user_id: string;
  nickname: string;
  role: Role;
  text: string;
}): void {
  insertMsg.run({
    ...params,
    ts: Date.now(),
  });
}

export function getRecentMessages(room_id: string, limit = 50): MessageRow[] {
  return selectMsgs.all(room_id, limit).reverse();
}
