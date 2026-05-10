import { describe, it, expect } from "vitest";
import { computeSlides } from "../client/tileManager.js";

// ─── 辅助 ─────────────────────────────────────────────────────────────────

type Board = number[][];

/** 从 slides 里找特定起点的记录 */
const from = (slides: ReturnType<typeof computeSlides>, r: number, c: number) =>
  slides.find((s) => s.fromRow === r && s.fromCol === c);

/** 返回所有非原地移动的 slides（fromPos ≠ toPos） */
const actualMoves = (slides: ReturnType<typeof computeSlides>) =>
  slides.filter((s) => s.fromRow !== s.toRow || s.fromCol !== s.toCol);

// ─── left ─────────────────────────────────────────────────────────────────

describe("computeSlides — left", () => {
  it("单个 tile 从右移到最左", () => {
    const board: Board = [
      [0, 0, 0, 2],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "left");
    const s = from(slides, 0, 3)!;
    expect(s).toBeDefined();
    expect(s.toRow).toBe(0);
    expect(s.toCol).toBe(0);
    expect(s.isMergeVictim).toBe(false);
  });

  it("原地不动时 from === to", () => {
    const board: Board = [
      [2, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "left");
    expect(actualMoves(slides)).toHaveLength(0);
  });

  it("合并：primary 不是 victim，victim 滑到同一目标", () => {
    const board: Board = [
      [2, 2, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "left");
    const primary = from(slides, 0, 0)!;
    const victim = from(slides, 0, 1)!;

    expect(primary).toBeDefined();
    expect(victim).toBeDefined();

    // 合并到 col 0
    expect(primary.toCol).toBe(0);
    expect(victim.toCol).toBe(0);

    expect(primary.isMergeVictim).toBe(false);
    expect(victim.isMergeVictim).toBe(true);
  });

  it("[2,2,2,2] → 两对合并，两个 victim", () => {
    const board: Board = [
      [2, 2, 2, 2],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "left");
    const row0 = slides.filter((s) => s.fromRow === 0);
    const victims = row0.filter((s) => s.isMergeVictim);

    expect(victims).toHaveLength(2);

    // 第一对合并到 col 0，第二对合并到 col 1
    const v1 = from(slides, 0, 1)!;
    const v2 = from(slides, 0, 3)!;
    expect(v1.toCol).toBe(0);
    expect(v2.toCol).toBe(1);
  });

  it("[2,2,2,_] → 只有前两个合并", () => {
    const board: Board = [
      [2, 2, 2, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "left");
    const row0 = slides.filter((s) => s.fromRow === 0);
    const victims = row0.filter((s) => s.isMergeVictim);

    expect(victims).toHaveLength(1);
    expect(victims[0]!.fromCol).toBe(1); // (0,1) 是 victim
    expect(victims[0]!.toCol).toBe(0); // 合并到 col 0

    // (0,2) 的 2 滑到 col 1
    const third = from(slides, 0, 2)!;
    expect(third.toCol).toBe(1);
    expect(third.isMergeVictim).toBe(false);
  });

  it("各行独立产生 slides", () => {
    const board: Board = [
      [0, 2, 0, 0],
      [0, 0, 4, 0],
      [0, 0, 0, 8],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "left");

    expect(from(slides, 0, 1)?.toCol).toBe(0);
    expect(from(slides, 1, 2)?.toCol).toBe(0);
    expect(from(slides, 2, 3)?.toCol).toBe(0);
    // 第 4 行没有 tile，没有 slides
    expect(slides.filter((s) => s.fromRow === 3)).toHaveLength(0);
  });
});

// ─── right ────────────────────────────────────────────────────────────────

describe("computeSlides — right", () => {
  it("单个 tile 从左移到最右", () => {
    const board: Board = [
      [2, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "right");
    const s = from(slides, 0, 0)!;
    expect(s.toCol).toBe(3);
    expect(s.isMergeVictim).toBe(false);
  });

  it("合并到最右，victim 来自左侧", () => {
    const board: Board = [
      [2, 0, 0, 2],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "right");

    // (0,3) 是 primary（不动，驻留在 col 3）
    const primary = from(slides, 0, 3)!;
    expect(primary.toCol).toBe(3);
    expect(primary.isMergeVictim).toBe(false);

    // (0,0) 是 victim（向右滑到 col 3 并消失）
    const victim = from(slides, 0, 0)!;
    expect(victim.toCol).toBe(3);
    expect(victim.isMergeVictim).toBe(true);
  });

  it("[2,2,2,2] → 两对，合并到 col 3 和 col 2", () => {
    const board: Board = [
      [2, 2, 2, 2],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "right");
    const row0 = slides.filter((s) => s.fromRow === 0);
    const victims = row0.filter((s) => s.isMergeVictim);

    expect(victims).toHaveLength(2);
    // (0,2) 合并到 col 3 作为 victim
    expect(from(slides, 0, 2)?.toCol).toBe(3);
    expect(from(slides, 0, 2)?.isMergeVictim).toBe(true);
  });

  it("已靠右对齐不产生实际移动", () => {
    const board: Board = [
      [0, 0, 2, 4],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "right");
    expect(actualMoves(slides)).toHaveLength(0);
  });
});

// ─── up ───────────────────────────────────────────────────────────────────

describe("computeSlides — up", () => {
  it("单个 tile 从底部移到顶部", () => {
    const board: Board = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [2, 0, 0, 0],
    ];
    const slides = computeSlides(board, "up");
    const s = from(slides, 3, 0)!;
    expect(s.toRow).toBe(0);
    expect(s.toCol).toBe(0);
    expect(s.isMergeVictim).toBe(false);
  });

  it("列内相邻等值合并到顶部", () => {
    const board: Board = [
      [2, 0, 0, 0],
      [2, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "up");

    const primary = from(slides, 0, 0)!;
    const victim = from(slides, 1, 0)!;

    expect(primary.toRow).toBe(0);
    expect(primary.isMergeVictim).toBe(false);
    expect(victim.toRow).toBe(0);
    expect(victim.isMergeVictim).toBe(true);
  });

  it("各列独立：列 0 和列 2 各有不同的 slide", () => {
    const board: Board = [
      [0, 0, 0, 0],
      [2, 0, 4, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "up");

    // col 0: (1,0) → (0,0)
    expect(from(slides, 1, 0)?.toRow).toBe(0);
    expect(from(slides, 1, 0)?.toCol).toBe(0);
    // col 2: (1,2) → (0,2)
    expect(from(slides, 1, 2)?.toRow).toBe(0);
    expect(from(slides, 1, 2)?.toCol).toBe(2);
  });

  it("已靠顶对齐不产生实际移动", () => {
    const board: Board = [
      [2, 4, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "up");
    expect(actualMoves(slides)).toHaveLength(0);
  });
});

// ─── down ─────────────────────────────────────────────────────────────────

describe("computeSlides — down", () => {
  it("单个 tile 从顶部移到底部", () => {
    const board: Board = [
      [2, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "down");
    const s = from(slides, 0, 0)!;
    expect(s.toRow).toBe(3);
    expect(s.toCol).toBe(0);
  });

  it("列内等值合并到底部", () => {
    const board: Board = [
      [2, 0, 0, 0],
      [2, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "down");

    // (1,0) 是 primary（靠近底，不是 victim），合并到 row 3
    const primary = from(slides, 1, 0)!;
    expect(primary.toRow).toBe(3);
    expect(primary.isMergeVictim).toBe(false);

    // (0,0) 是 victim
    const victim = from(slides, 0, 0)!;
    expect(victim.toRow).toBe(3);
    expect(victim.isMergeVictim).toBe(true);
  });

  it("[2,2,2,2]（纵向）→ 两对，合并到 row 3 和 row 2", () => {
    const board: Board = [
      [2, 0, 0, 0],
      [2, 0, 0, 0],
      [2, 0, 0, 0],
      [2, 0, 0, 0],
    ];
    const slides = computeSlides(board, "down");
    const col0 = slides.filter((s) => s.fromCol === 0);
    const victims = col0.filter((s) => s.isMergeVictim);

    expect(victims).toHaveLength(2);
    // 两个 victim 都滑向底部的两格
    const destRows = victims.map((s) => s.toRow).sort((a, b) => a - b);
    expect(destRows).toEqual([2, 3]);
  });

  it("已靠底对齐不产生实际移动", () => {
    const board: Board = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [2, 4, 0, 0],
    ];
    const slides = computeSlides(board, "down");
    expect(actualMoves(slides)).toHaveLength(0);
  });
});

// ─── 边界 & 综合 ──────────────────────────────────────────────────────────

describe("computeSlides — 边界 & 综合", () => {
  it("空棋盘不产生任何 slide", () => {
    const board: Board = Array.from({ length: 4 }, () => Array(4).fill(0));
    expect(computeSlides(board, "left")).toHaveLength(0);
    expect(computeSlides(board, "right")).toHaveLength(0);
    expect(computeSlides(board, "up")).toHaveLength(0);
    expect(computeSlides(board, "down")).toHaveLength(0);
  });

  it("满格无合并的棋盘：slides 数量等于非零 tile 数（16 个），且无实际移动", () => {
    const board: Board = [
      [2, 4, 8, 16],
      [32, 64, 128, 256],
      [512, 1024, 2, 4],
      [8, 16, 32, 64],
    ];
    const slides = computeSlides(board, "left");
    // 每个 tile 都已靠左，无需移动
    expect(actualMoves(slides)).toHaveLength(0);
    // 但每个非零 tile 都有 slide 记录（from === to）
    expect(slides).toHaveLength(16);
  });

  it("slide 记录中 value 与原棋盘对应格的值一致", () => {
    const board: Board = [
      [0, 4, 0, 8],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "left");
    for (const s of slides) {
      expect(s.value).toBe(board[s.fromRow]![s.fromCol]);
    }
  });

  it("复杂棋盘：victim 的目标位置 equals primary 的目标位置", () => {
    const board: Board = [
      [4, 0, 4, 0],
      [0, 2, 0, 2],
      [8, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const slides = computeSlides(board, "left");

    // row 0: (0,0) 和 (0,2) 的 4 合并
    const r0primary = from(slides, 0, 0)!;
    const r0victim = from(slides, 0, 2)!;
    expect(r0primary.toCol).toBe(r0victim.toCol); // 相同目标列
    expect(r0victim.isMergeVictim).toBe(true);

    // row 1: (1,1) 和 (1,3) 的 2 合并
    const r1primary = from(slides, 1, 1)!;
    const r1victim = from(slides, 1, 3)!;
    expect(r1primary.toCol).toBe(r1victim.toCol);
    expect(r1victim.isMergeVictim).toBe(true);
  });
});
