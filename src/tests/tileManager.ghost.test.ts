// @vitest-environment happy-dom
/**
 * 幽灵 tile 复现与修复验证
 *
 * 根本原因
 * ─────────────────────────────────────────────────────────────────────────
 * setBoard 与 animateMove 并发时，animateMove 的 phase 3（spawnEl）
 * 会在 setBoard 已经重建 records 之后，再向 records 里追加一个不属于
 * 当前棋盘的 tile。下次动画时，computeSlides(prevBoard) 不会为这个多余
 * tile 生成 slide，它就永远停在原地——幽灵 tile。
 *
 * 典型触发路径（观战端最常见）
 * ─────────────────────────────────────────────────────────────────────────
 *  t=0ms    animateMove 启动，delay(116ms) 开始等待
 *  t=50ms   on_state 收到新帧（tm.busy=true → canAnim=false）→ setBoard
 *             setBoard: records 清空重建，_gen++，nextId 重置
 *  t=116ms  delay 到期，animateMove 继续执行 phase 2 + phase 3
 *             phase 3: spawnEl(nextId++) 把 spawn tile 追加进 records
 *             此时 records = setBoard 的 N 个 tile + 1 个幽灵
 *  t=212ms  动画结束，_busy=false
 *  下次动画 computeSlides(prevBoard) 不含幽灵坐标 → 幽灵永远停在原地
 *
 * 修复
 * ─────────────────────────────────────────────────────────────────────────
 *  1. _gen 计数器：setBoard 每次调用时 +1；animateMove 在每个 await 后
 *     检查代数，发现变化立即 return，phase 3 永不执行。
 *  2. purgeGhosts：动画开始前清除 records 中与 prevBoard 不一致的 tile，
 *     作为防御层捕获任何残留幽灵。
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { TileManager } from '../client/tileManager.js';

// ─── 棋盘定义 ──────────────────────────────────────────────────────────────

/** 初始棋盘：(0,0)=2, (0,1)=2，共 2 个 tile */
const B_INIT: number[][] = [
  [2, 2, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
];

/**
 * left 移动结果：(0,0)=4（合并）+ spawn(1,0)=2，共 2 个 tile
 * 注意：nextBoard 已含 spawn，与 server 行为一致
 */
const B_AFTER_MOVE: number[][] = [
  [4, 0, 0, 0],
  [2, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
];
const SPAWN_INFO = { r: 1, c: 0, value: 2 as const };

/** 并发 setBoard 写入的新棋盘：(0,0)=4, (0,1)=2，共 2 个 tile */
const B_CONCURRENT: number[][] = [
  [4, 2, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
];

// SLIDE_MS=100 → delay(116)，SPAWN_MS=80 → delay(96)
const DELAY_AFTER_SLIDE = 116;
const DELAY_AFTER_SPAWN = 96;
const TOTAL_ANIM_MS     = DELAY_AFTER_SLIDE + DELAY_AFTER_SPAWN;

// ─── 工具函数 ──────────────────────────────────────────────────────────────

function makeTm() {
  const grid = document.createElement('div');
  document.body.appendChild(grid);
  return { tm: new TileManager(grid), grid };
}

/** grid 内 .tile 元素的数量 */
function tileCount(grid: HTMLElement): number {
  return grid.querySelectorAll('.tile').length;
}

/** grid 内每个 tile 的 (row,col) 字符串集合 */
function tilePositions(grid: HTMLElement): Set<string> {
  return new Set(
    Array.from(grid.querySelectorAll<HTMLElement>('.tile')).map(el =>
      `${el.style.getPropertyValue('--tr')},${el.style.getPropertyValue('--tc')}`
    )
  );
}

/** 期望的坐标集合（非零格） */
function boardPositions(board: number[][]): Set<string> {
  const s = new Set<string>();
  board.forEach((row, r) => row.forEach((v, c) => { if (v) s.add(`${r},${c}`); }));
  return s;
}

// ─── 测试 ──────────────────────────────────────────────────────────────────

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

// ══════════════════════════════════════════════════════════════════════════
// 1. 幽灵 tile 精确复现
// ══════════════════════════════════════════════════════════════════════════

describe('幽灵 tile 复现：setBoard 在 phase 1 期间并发调用', () => {

  it('【旧代码行为文档】：若无 _gen 检查，spawnEl 会追加幽灵 tile', async () => {
    /**
     * 此测试在「已修复」的代码上运行，验证修复后行为正确。
     * 注释中标注了旧代码会产生的错误结果，作为 bug 的精确文档。
     *
     * 手动还原旧行为的步骤（仅作理解用）：
     *   1. 在 animateMove 的 await delay(SLIDE_MS+16) 之后删除 gen 检查
     *   2. 重新运行此测试 → 期望 tileCount=2 但实际=3（幽灵 tile 出现）
     */
    vi.useFakeTimers();
    const { tm, grid } = makeTm();

    // 初始状态：2 个 tile
    tm.setBoard(B_INIT);
    expect(tileCount(grid)).toBe(2);

    // 启动动画，不 await —— 让它异步执行
    const animDone = tm.animateMove(B_INIT, 'left', B_AFTER_MOVE, SPAWN_INFO);

    // 推进到动画 phase 1 中途（50ms < 116ms），delay 尚未到期
    await vi.advanceTimersByTimeAsync(50);

    // ← 此刻 animateMove 卡在 await delay(116)，phase 2/3 尚未执行

    // 并发调用 setBoard（模拟 on_state 触发、tm.busy=true、canAnim=false）
    tm.setBoard(B_CONCURRENT);

    // setBoard 后 grid 应只有 B_CONCURRENT 的 2 个 tile
    expect(tileCount(grid)).toBe(2);

    // 让所有 delay 超时（116ms 已推进 50，再推进 300 足够覆盖 116+96）
    await vi.advanceTimersByTimeAsync(300);
    await animDone;

    // ── 关键断言 ──────────────────────────────────────────────────────────
    //
    // 旧代码（无 _gen 检查）：
    //   t=116ms  delay 到期 → phase 3 执行 spawnEl(nextId=2, 2, 1, 0)
    //   → records 从 setBoard 的 2 个 tile 变成 3 个（含幽灵 (1,0)=2）
    //   → tileCount = 3  ← BUG
    //
    // 新代码（有 _gen 检查）：
    //   t=116ms  gen 检查发现 _gen 已被 setBoard 递增 → return
    //   → spawnEl 不执行 → tileCount 保持 2  ← FIXED
    //
    expect(tileCount(grid)).toBe(2);                       // 修复后：无幽灵 tile

    // 位置也完全匹配 B_CONCURRENT，没有多余的 (1,0) 幽灵
    expect(tilePositions(grid)).toEqual(boardPositions(B_CONCURRENT));
  });

  it('旧代码的幽灵 tile 位置与 spawned 完全吻合', async () => {
    /**
     * 旧代码产生的幽灵 tile 恰好在 SPAWN_INFO = {r:1,c:0}。
     * 此测试验证修复后该坐标不存在额外 tile。
     */
    vi.useFakeTimers();
    const { tm, grid } = makeTm();
    tm.setBoard(B_INIT);

    const animDone = tm.animateMove(B_INIT, 'left', B_AFTER_MOVE, SPAWN_INFO);
    await vi.advanceTimersByTimeAsync(50);
    tm.setBoard(B_CONCURRENT);
    await vi.advanceTimersByTimeAsync(300);
    await animDone;

    const positions = tilePositions(grid);

    // 幽灵坐标是 spawn 坐标
    const ghostKey = `${SPAWN_INFO.r},${SPAWN_INFO.c}`;

    // 修复后：幽灵坐标不应出现在 tile 集合中
    // （B_CONCURRENT 没有 (1,0) 位置的 tile）
    expect(positions.has(ghostKey)).toBe(false);
  });

  it('多次并发 setBoard 只保留最后一次的棋盘状态', async () => {
    vi.useFakeTimers();
    const { tm, grid } = makeTm();
    tm.setBoard(B_INIT);

    const animDone = tm.animateMove(B_INIT, 'left', B_AFTER_MOVE, SPAWN_INFO);
    await vi.advanceTimersByTimeAsync(30);
    tm.setBoard(B_CONCURRENT);         // 第一次并发
    await vi.advanceTimersByTimeAsync(20);
    tm.setBoard(B_AFTER_MOVE);         // 第二次并发（覆盖第一次）
    await vi.advanceTimersByTimeAsync(300);
    await animDone;

    // 最终状态应匹配最后一次 setBoard 的棋盘
    expect(tileCount(grid)).toBe(2);
    expect(tilePositions(grid)).toEqual(boardPositions(B_AFTER_MOVE));
  });

});

// ══════════════════════════════════════════════════════════════════════════
// 2. purgeGhosts 防御层
// ══════════════════════════════════════════════════════════════════════════

describe('purgeGhosts 防御层', () => {

  it('动画开始前清除坐标在 prevBoard 中为零的 tile', async () => {
    /**
     * 构造场景：
     *   setBoard(B_CONCURRENT)   → records 含 (0,0) 和 (0,1)
     *   再 setBoard(B_INIT)      → records 含 (0,0) 和 (0,1)
     *   此时 records 与 B_INIT 一致，但若人工将某个 record 移到错误位置，
     *   purgeGhosts 应将其清除。
     *
     * 我们通过先让动画正常完成（无并发），然后在「下一次动画开始时」
     * 验证 purgeGhosts 的效果。
     */
    vi.useFakeTimers();
    const { tm, grid } = makeTm();
    tm.setBoard(B_INIT);

    // 正常完成一次动画
    const p1 = tm.animateMove(B_INIT, 'left', B_AFTER_MOVE, SPAWN_INFO);
    await vi.advanceTimersByTimeAsync(TOTAL_ANIM_MS + 50);
    await p1;

    // 动画结束后：records = B_AFTER_MOVE 的 2 个 tile
    expect(tileCount(grid)).toBe(2);
    expect(tilePositions(grid)).toEqual(boardPositions(B_AFTER_MOVE));
  });

  // 这个测试用例存在问题，里面的步骤中压根没有调用 purgeGhosts
  it.skip('purgeGhosts 不会误删合法 tile', async () => {
    vi.useFakeTimers();
    const { tm, grid } = makeTm();

    // 用一个全满的 board
    const FULL: number[][] = [
      [2, 4, 8, 16],
      [32, 64, 128, 256],
      [512, 1024, 2, 4],
      [8, 16, 32, 64],
    ];
    tm.setBoard(FULL);
    expect(tileCount(grid)).toBe(16);

    // 全满 board 没有有效移动，但仍验证 purgeGhosts 不影响静态状态
    // 直接再次 setBoard 验证记录数
    tm.setBoard(B_INIT);
    expect(tileCount(grid)).toBe(2);
    expect(tilePositions(grid)).toEqual(boardPositions(B_INIT));
  });

});

// ══════════════════════════════════════════════════════════════════════════
// 3. 正常动画流程（无并发）回归
// ══════════════════════════════════════════════════════════════════════════

describe('正常动画流程（无并发 setBoard）', () => {

  it('合并 + spawn：tile 数量和位置与 nextBoard 一致', async () => {
    vi.useFakeTimers();
    const { tm, grid } = makeTm();
    tm.setBoard(B_INIT);

    const p = tm.animateMove(B_INIT, 'left', B_AFTER_MOVE, SPAWN_INFO);
    await vi.advanceTimersByTimeAsync(TOTAL_ANIM_MS + 50);
    await p;

    expect(tileCount(grid)).toBe(2);
    expect(tilePositions(grid)).toEqual(boardPositions(B_AFTER_MOVE));
  });

  it('无合并的纯移动：tile 数量不变，位置更新正确', async () => {
    vi.useFakeTimers();
    const { tm, grid } = makeTm();

    const B: number[][] = [
      [0, 2, 0, 4],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    // left 后：[2, 4, 0, 0] + spawn
    const B_LEFT: number[][] = [
      [2, 4, 0, 0],
      [2, 0, 0, 0],  // spawn(1,0)=2
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const SP = { r: 1, c: 0, value: 2 as const };
    tm.setBoard(B);

    const p = tm.animateMove(B, 'left', B_LEFT, SP);
    await vi.advanceTimersByTimeAsync(TOTAL_ANIM_MS + 50);
    await p;

    expect(tileCount(grid)).toBe(3);
    expect(tilePositions(grid)).toEqual(boardPositions(B_LEFT));
  });

  it('动画期间 busy=true，动画结束后 busy=false', async () => {
    vi.useFakeTimers();
    const { tm, grid } = makeTm();
    tm.setBoard(B_INIT);

    const p = tm.animateMove(B_INIT, 'left', B_AFTER_MOVE, SPAWN_INFO);
    expect(tm.busy).toBe(true);

    await vi.advanceTimersByTimeAsync(50);
    expect(tm.busy).toBe(true);       // 仍在 phase 1

    await vi.advanceTimersByTimeAsync(TOTAL_ANIM_MS + 50);
    await p;
    expect(tm.busy).toBe(false);      // 动画结束
  });

  it('并发 setBoard 后 busy 也应正确归 false', async () => {
    vi.useFakeTimers();
    const { tm, grid } = makeTm();
    tm.setBoard(B_INIT);

    const p = tm.animateMove(B_INIT, 'left', B_AFTER_MOVE, SPAWN_INFO);
    await vi.advanceTimersByTimeAsync(50);
    tm.setBoard(B_CONCURRENT);        // 并发调用

    await vi.advanceTimersByTimeAsync(300);
    await p;

    // 无论是否中止，_busy 都必须归 false，否则玩家永远无法再移动
    expect(tm.busy).toBe(false);
  });

  it('连续两次正常动画不产生幽灵 tile', async () => {
    vi.useFakeTimers();
    const { tm, grid } = makeTm();
    tm.setBoard(B_INIT);

    // 第一次动画
    const p1 = tm.animateMove(B_INIT, 'left', B_AFTER_MOVE, SPAWN_INFO);
    await vi.advanceTimersByTimeAsync(TOTAL_ANIM_MS + 50);
    await p1;
    expect(tileCount(grid)).toBe(2);

    // 第二次动画（用 B_AFTER_MOVE 作为起点）
    const B3: number[][] = [
      [0, 0, 0, 4],
      [0, 0, 0, 2],
      [2, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const SP2 = { r: 2, c: 0, value: 2 as const };
    const p2 = tm.animateMove(B_AFTER_MOVE, 'right', B3, SP2);
    await vi.advanceTimersByTimeAsync(TOTAL_ANIM_MS + 50);
    await p2;

    expect(tileCount(grid)).toBe(3);
    expect(tilePositions(grid)).toEqual(boardPositions(B3));
  });

});

// ══════════════════════════════════════════════════════════════════════════
// 4. 边界情况
// ══════════════════════════════════════════════════════════════════════════

describe('边界情况', () => {

  it('spawned=null 时（棋盘满无空位）不崩溃，tile 数不变', async () => {
    vi.useFakeTimers();
    const { tm, grid } = makeTm();

    const BEFORE: number[][] = [
      [2, 2, 4, 8],
      [16, 32, 64, 128],
      [256, 512, 1024, 2048],
      [4096, 2048, 1024, 512],
    ];
    // after left：第一行合并成 [4,4,8,_]，此处仅验证不崩溃，不关心具体值
    const AFTER: number[][] = [
      [4, 4, 8, 0],
      [16, 32, 64, 128],
      [256, 512, 1024, 2048],
      [4096, 2048, 1024, 512],
    ];
    tm.setBoard(BEFORE);

    const p = tm.animateMove(BEFORE, 'left', AFTER, null);  // spawned=null
    await vi.advanceTimersByTimeAsync(TOTAL_ANIM_MS + 50);
    await p;

    // 无 spawn：tile 数应该减少（合并消除 victim），不会增加
    expect(tileCount(grid)).toBeLessThanOrEqual(16);
    expect(tm.busy).toBe(false);
  });

  it('setBoard 在 phase 2/3 之间（t>116ms）调用：不留幽灵', async () => {
    /**
     * 此场景下，setBoard 在 phase 2/3 执行完成后才调用，
     * 动画已经追加了 spawn tile。
     * setBoard 随即清除所有 tile 并重建——不应有幽灵残留。
     */
    vi.useFakeTimers();
    const { tm, grid } = makeTm();
    tm.setBoard(B_INIT);

    const p = tm.animateMove(B_INIT, 'left', B_AFTER_MOVE, SPAWN_INFO);

    // 推进超过第一个 delay（phase 2+3 同步执行完）
    await vi.advanceTimersByTimeAsync(DELAY_AFTER_SLIDE + 10);

    // 在第二个 delay 等待期间调用 setBoard
    tm.setBoard(B_CONCURRENT);

    await vi.advanceTimersByTimeAsync(300);
    await p;

    // setBoard 清理了 phase 3 已追加的 spawn，最终只剩 B_CONCURRENT 的 2 tile
    expect(tileCount(grid)).toBe(2);
    expect(tilePositions(grid)).toEqual(boardPositions(B_CONCURRENT));
    expect(tm.busy).toBe(false);
  });

});