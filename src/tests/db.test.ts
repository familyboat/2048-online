import { describe, it, expect, beforeEach } from "vitest";
import { createDb, type DbInstance } from "../server/db.js";

function delay(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

// ─── 每个 describe 块共用一个 in-memory 实例，beforeEach 重建保证隔离 ────

let db: DbInstance;

const BOARD = [
  [2, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
];
const BOARD2 = [
  [4, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
];

function seed() {
  db.createRoom({
    id: "R1",
    board: BOARD,
    player_id: "U1",
    player_name: "Alice",
  });
}

beforeEach(() => {
  // 每次用新 :memory: 实例，天然隔离
  db = createDb(":memory:");
});

// ─── createRoom / getRoom ─────────────────────────────────────────────────

describe("createRoom + getRoom", () => {
  it("写入后可取出", () => {
    seed();
    const room = db.getRoom("R1");
    expect(room).not.toBeNull();
    expect(room!.id).toBe("R1");
    expect(room!.player_id).toBe("U1");
    expect(room!.player_name).toBe("Alice");
  });

  it("board 字段正确反序列化为二维数组", () => {
    seed();
    const room = db.getRoom("R1");
    expect(room!.board).toEqual(BOARD);
  });

  it("初始 status 为 playing，score 为 0", () => {
    seed();
    const room = db.getRoom("R1");
    expect(room!.status).toBe("playing");
    expect(room!.score).toBe(0);
  });

  it("created_at 是合理的 Unix 时间戳", () => {
    const before = Date.now();
    seed();
    const after = Date.now();
    const room = db.getRoom("R1");
    expect(room!.created_at).toBeGreaterThanOrEqual(before);
    expect(room!.created_at).toBeLessThanOrEqual(after);
  });

  it("不存在的 id 返回 null", () => {
    expect(db.getRoom("NOTEXIST")).toBeNull();
  });

  it("重复 id 抛出唯一键冲突", () => {
    seed();
    expect(() => seed()).toThrow();
  });
});

// ─── updateRoomState ──────────────────────────────────────────────────────

describe("updateRoomState", () => {
  beforeEach(seed);

  it("更新 status 和 score", () => {
    db.updateRoomState({ id: "R1", status: "won", score: 4096, board: BOARD2 });
    const room = db.getRoom("R1");
    expect(room!.status).toBe("won");
    expect(room!.score).toBe(4096);
  });

  it("更新后 board 正确反序列化", () => {
    db.updateRoomState({ id: "R1", status: "over", score: 512, board: BOARD2 });
    expect(db.getRoom("R1")!.board).toEqual(BOARD2);
  });

  it("ended_at 默认为 null", () => {
    db.updateRoomState({ id: "R1", status: "playing", score: 0, board: BOARD });
    expect(db.getRoom("R1")!.ended_at).toBeNull();
  });

  it("可写入 ended_at", () => {
    const ts = Date.now();
    db.updateRoomState({
      id: "R1",
      status: "over",
      score: 0,
      board: BOARD,
      ended_at: ts,
    });
    expect(db.getRoom("R1")!.ended_at).toBe(ts);
  });
});

// ─── listRooms / listActiveRooms ──────────────────────────────────────────

describe("listRooms", () => {
  it("空库返回空数组", () => {
    expect(db.listRooms()).toHaveLength(0);
  });

  it("返回全部房间", () => {
    db.createRoom({
      id: "R1",
      board: BOARD,
      player_id: "U1",
      player_name: "Alice",
    });
    db.createRoom({
      id: "R2",
      board: BOARD,
      player_id: "U2",
      player_name: "Bob",
    });
    expect(db.listRooms()).toHaveLength(2);
  });

  it("limit 参数生效", () => {
    for (let i = 0; i < 5; i++) {
      db.createRoom({
        id: `R${i}`,
        board: BOARD,
        player_id: "U",
        player_name: "X",
      });
    }
    expect(db.listRooms(3)).toHaveLength(3);
  });

  it("按 created_at 降序排列（最新在前）", async () => {
    db.createRoom({
      id: "R1",
      board: BOARD,
      player_id: "U",
      player_name: "First",
    });
    await delay(1);
    db.createRoom({
      id: "R2",
      board: BOARD,
      player_id: "U",
      player_name: "Second",
    });
    const rooms = db.listRooms();
    // SQLite 插入顺序保证 R2 created_at >= R1
    expect(rooms[0]!.id).toBe("R2");
  });
});

describe("listActiveRooms", () => {
  beforeEach(() => {
    db.createRoom({
      id: "R1",
      board: BOARD,
      player_id: "U1",
      player_name: "Alice",
    });
    db.createRoom({
      id: "R2",
      board: BOARD,
      player_id: "U2",
      player_name: "Bob",
    });
    db.updateRoomState({ id: "R2", status: "over", score: 0, board: BOARD });
  });

  it("只返回 status=playing 的房间", () => {
    const active = db.listActiveRooms();
    expect(active).toHaveLength(1);
    expect(active[0]!.id).toBe("R1");
  });

  it("房间结束后不再出现在活跃列表", () => {
    db.updateRoomState({ id: "R1", status: "won", score: 2048, board: BOARD });
    expect(db.listActiveRooms()).toHaveLength(0);
  });
});

// ─── recordMove / getMoves ────────────────────────────────────────────────

describe("recordMove + getMoves", () => {
  beforeEach(seed);

  it("空房间无移动记录", () => {
    expect(db.getMoves("R1")).toHaveLength(0);
  });

  it("写入后可按顺序取出", () => {
    db.recordMove({
      room_id: "R1",
      direction: "left",
      board_after: BOARD2,
      score_after: 4,
    });
    db.recordMove({
      room_id: "R1",
      direction: "right",
      board_after: BOARD,
      score_after: 4,
    });
    const moves = db.getMoves("R1");
    expect(moves).toHaveLength(2);
    expect(moves[0]!.direction).toBe("left");
    expect(moves[1]!.direction).toBe("right");
  });

  it("board_after 正确反序列化", () => {
    db.recordMove({
      room_id: "R1",
      direction: "up",
      board_after: BOARD2,
      score_after: 0,
    });
    expect(db.getMoves("R1")[0]!.board_after).toEqual(BOARD2);
  });

  it("score_after 正确存储", () => {
    db.recordMove({
      room_id: "R1",
      direction: "down",
      board_after: BOARD,
      score_after: 1024,
    });
    expect(db.getMoves("R1")[0]!.score_after).toBe(1024);
  });

  it("ts 是合理的时间戳", () => {
    const before = Date.now();
    db.recordMove({
      room_id: "R1",
      direction: "left",
      board_after: BOARD,
      score_after: 0,
    });
    const after = Date.now();
    const ts = db.getMoves("R1")[0]!.ts;
    expect(ts).toBeGreaterThanOrEqual(before);
    expect(ts).toBeLessThanOrEqual(after);
  });

  it("不同房间的移动记录互相隔离", () => {
    db.createRoom({
      id: "R2",
      board: BOARD,
      player_id: "U2",
      player_name: "Bob",
    });
    db.recordMove({
      room_id: "R1",
      direction: "left",
      board_after: BOARD,
      score_after: 0,
    });
    db.recordMove({
      room_id: "R2",
      direction: "right",
      board_after: BOARD,
      score_after: 0,
    });
    expect(db.getMoves("R1")).toHaveLength(1);
    expect(db.getMoves("R2")).toHaveLength(1);
  });
});

// ─── saveMessage / getRecentMessages ─────────────────────────────────────

describe("saveMessage + getRecentMessages", () => {
  beforeEach(seed);

  it("空房间无消息", () => {
    expect(db.getRecentMessages("R1")).toHaveLength(0);
  });

  it("写入后可取出", () => {
    db.saveMessage({
      room_id: "R1",
      user_id: "U1",
      nickname: "Alice",
      role: "player",
      text: "Hello",
    });
    const msgs = db.getRecentMessages("R1");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.text).toBe("Hello");
    expect(msgs[0]!.role).toBe("player");
    expect(msgs[0]!.nickname).toBe("Alice");
  });

  it("按时间升序返回（旧的在前）", () => {
    db.saveMessage({
      room_id: "R1",
      user_id: "U1",
      nickname: "A",
      role: "player",
      text: "first",
    });
    db.saveMessage({
      room_id: "R1",
      user_id: "U2",
      nickname: "B",
      role: "spectator",
      text: "second",
    });
    const msgs = db.getRecentMessages("R1");
    expect(msgs[0]!.text).toBe("first");
    expect(msgs[1]!.text).toBe("second");
  });

  it("limit 参数只返回最新的 N 条", () => {
    for (let i = 0; i < 5; i++) {
      db.saveMessage({
        room_id: "R1",
        user_id: "U1",
        nickname: "A",
        role: "player",
        text: `msg${i}`,
      });
    }
    const msgs = db.getRecentMessages("R1", 3);
    expect(msgs).toHaveLength(3);
    // 返回最新 3 条（msg2、msg3、msg4），升序排列
    expect(msgs[0]!.text).toBe("msg2");
    expect(msgs[2]!.text).toBe("msg4");
  });

  it("不同房间的消息互相隔离", () => {
    db.createRoom({
      id: "R2",
      board: BOARD,
      player_id: "U2",
      player_name: "Bob",
    });
    db.saveMessage({
      room_id: "R1",
      user_id: "U1",
      nickname: "A",
      role: "player",
      text: "R1 msg",
    });
    db.saveMessage({
      room_id: "R2",
      user_id: "U2",
      nickname: "B",
      role: "player",
      text: "R2 msg",
    });
    expect(db.getRecentMessages("R1")).toHaveLength(1);
    expect(db.getRecentMessages("R2")).toHaveLength(1);
  });
});
