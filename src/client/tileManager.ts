// 类型
export type Board = number[][];
export type Direction = "left" | "right" | "up" | "down";

export interface SpawnInfo {
  r: number;
  c: number;
  value: number;
}

/**
 * 单个 tile 的滑动信息
 */
interface TileSlide {
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  value: number; // 合并前的值？
  /**true = 该 tile 参与合并后消失（被“吸收”的一方） */
  isMergeVictim: boolean;
}

// 动画偏好（持久化到 localStorage）

const PREF_KEY = "2048_anim";

export function isAnimEnabled(): boolean {
  return localStorage.getItem(PREF_KEY) !== "0";
}
export function setAnimEnabled(on: boolean): void {
  localStorage.setItem(PREF_KEY, on ? "1" : "0");
}

// 移动轨迹计算（纯函数）

/**
 * 对单行执行左移，同时追踪每个 tile 的起止位置。
 * lineIdx 在水平时为行号，垂直时为列号（用于回填 fromRow）。
 */
function slideRowTracked(
  row: number[],
  lineIdx: number,
): { result: number[]; slides: TileSlide[] } {
  const tiles = row.flatMap((v, c) => (v ? [{ v, c }] : []));
  const result = new Array<number>(4).fill(0);
  const slides: TileSlide[] = [];
  let wp = 0,
    i = 0;

  while (i < tiles.length) {
    if (i + 1 < tiles.length && tiles[i].v === tiles[i + 1].v) {
      result[wp] = tiles[i].v * 2;
      slides.push({
        fromRow: lineIdx,
        fromCol: tiles[i].c,
        toRow: lineIdx,
        toCol: wp,
        value: tiles[i].v,
        isMergeVictim: false,
      });
      slides.push({
        fromRow: lineIdx,
        fromCol: tiles[i + 1].c,
        toRow: lineIdx,
        toCol: wp,
        value: tiles[i + 1].v,
        isMergeVictim: true,
      });

      wp++;
      i += 2;
    } else {
      result[wp] = tiles[i].v;
      slides.push({
        fromRow: lineIdx,
        fromCol: tiles[i].c,
        toRow: lineIdx,
        toCol: wp,
        value: tiles[i].v,
        isMergeVictim: false,
      });

      wp++;
      i++;
    }
  }

  return { result, slides };
}

/**
 * 根据 prevBoard + direction，计算所有 tile 的滑动轨迹。
 * 不依赖服务端，完全在客户端重算（确保与服务端逻辑一致）
 */
export function computeSlides(prevBoard: Board, dir: Direction): TileSlide[] {
  const SIZE = 4;
  const all: TileSlide[] = [];

  if (dir === "left" || dir === "right") {
    for (let r = 0; r < SIZE; r++) {
      const row = dir === "right" ? [...prevBoard[r]].reverse() : prevBoard[r];
      const { slides } = slideRowTracked(row, r);
      if (dir === "right") {
        slides.forEach((s) => {
          s.fromCol = SIZE - 1 - s.fromCol;
          s.toCol = SIZE - 1 - s.toCol;
        });
      }
      all.push(...slides);
    }
  } else {
    // up / down：把列当行处理
    for (let c = 0; c < SIZE; c++) {
      const col = prevBoard.map((row) => row[c]);
      const line = dir === "down" ? [...col].reverse() : col;
      const { slides } = slideRowTracked(line, c); // lineIdx = 列号

      slides.forEach((s) => {
        // slideRowTracked 里 rowIdx=c（列号），fromCol/toCol 是该列内的行索引
        const origFrom = dir === "down" ? SIZE - 1 - s.fromCol : s.fromCol;
        const origTo = dir === "down" ? SIZE - 1 - s.toCol : s.toCol;
        all.push({
          fromRow: origFrom,
          fromCol: c,
          toRow: origTo,
          toCol: c,
          value: s.value,
          isMergeVictim: s.isMergeVictim,
        });
      });
    }
  }

  return all;
}

// TileManager

/**
 * tile DOM　元素的内部记录
 */
interface TileRecord {
  id: number;
  el: HTMLElement;
  row: number;
  col: number;
}

const SLIDE_MS = 100;
const SPAWN_MS = 80;

export class TileManager {
  private records: Map<number, TileRecord> = new Map();
  private nextId = 0;
  private _busy = false;

  constructor(private readonly grid: HTMLElement) {
    this.buildBackground();
  }

  get busy() {
    return this._busy;
  }

  // 背景格
  private buildBackground() {
    for (let i = 0; i < 16; i++) {
      const bg = document.createElement("div");
      bg.className = "cell-bg";
      this.grid.appendChild(bg);
    }
  }

  // 立即渲染（初始状态、动画关闭时）
  setBoard(board: Board) {
    // 清楚所有现有 tile
    for (const rec of this.records.values()) rec.el.remove();
    this.records.clear();
    this.nextId = 0;

    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const v = board[r][c];
        if (v) this.spawnEl(this.nextId++, v, r, c);
      }
    }
  }

  // 带动画的移动
  async animateMove(
    prevBoard: Board,
    dir: Direction,
    nextBoard: Board,
    spawned: SpawnInfo | null,
  ): Promise<void> {
    this._busy = true;

    const slides = computeSlides(prevBoard, dir);
    // 建立 "fromRow,fromCol" → record 的快照（避免 DOM 位置更新后错乱）
    const posMap = new Map<string, TileRecord>();
    for (const rec of this.records.values()) {
      posMap.set(`${rec.row},${rec.col}`, rec);
    }

    // ── 阶段 1：触发 CSS 滑动 ─────────────────────────────────────────────
    const victims: TileRecord[] = [];

    for (const slide of slides) {
      const rec = posMap.get(`${slide.fromRow},${slide.fromCol}`);
      if (!rec) continue;

      rec.row = slide.toRow;
      rec.col = slide.toCol;
      rec.el.style.setProperty("--tr", String(slide.toRow));
      rec.el.style.setProperty("--tc", String(slide.toCol));

      if (slide.isMergeVictim) {
        rec.el.style.zIndex = "0"; // 让被吸收的 tile 沉到底层
        victims.push(rec);
      }
    }

    await delay(SLIDE_MS + 16); // 等滑动完成（+16ms 留给浏览器一帧）

    // ── 阶段 2：处理合并 ──────────────────────────────────────────────────
    // 移除 victim tiles
    for (const rec of victims) {
      rec.el.remove();
      this.records.delete(rec.id);
    }

    // 更新合并后的 tile 值并播放 pop 动画
    const mergeDestSet = new Set(
      slides
        .filter(
          (s) =>
            !s.isMergeVictim &&
            slides.some(
              (s2) =>
                s2.isMergeVictim &&
                s2.toRow === s.toRow &&
                s2.toCol === s.toCol,
            ),
        )
        .map((s) => `${s.toRow},${s.toCol}`),
    );

    for (const rec of this.records.values()) {
      const key = `${rec.row},${rec.col}`;
      if (mergeDestSet.has(key)) {
        const newVal = nextBoard[rec.row]![rec.col]!;
        this.updateValue(rec.el, newVal);
        this.popAnim(rec.el);
      }
    }

    // ── 阶段 3：生成新 tile ────────────────────────────────────────────────
    if (spawned) {
      const el = this.spawnEl(
        this.nextId++,
        spawned.value,
        spawned.r,
        spawned.c,
      );
      el.classList.add("tile-spawn");
      el.addEventListener(
        "animationend",
        () => el.classList.remove("tile-spawn"),
        { once: true },
      );
    }

    await delay(SPAWN_MS + 16);
    this._busy = false;
  }

  // 内部工具
  private spawnEl(
    id: number,
    value: number,
    row: number,
    col: number,
  ): HTMLElement {
    const el = document.createElement("div");
    el.className = "tile";
    el.style.setProperty("--tr", String(row));
    el.style.setProperty("--tc", String(col));
    this.updateValue(el, value);
    this.grid.appendChild(el);
    this.records.set(id, {
      id,
      el,
      row,
      col,
    });
    return el;
  }

  private updateValue(el: HTMLElement, value: number) {
    el.textContent = String(value);
    if (value > 2048) {
      el.removeAttribute("data-v");
      el.setAttribute("data-super", "");
    } else {
      el.setAttribute("data-v", String(value));
      el.removeAttribute("data-super");
    }
  }

  private popAnim(el: HTMLElement) {
    el.classList.remove("tile-merge");
    // 强制 reflow 让动画可以重复触发
    void el.offsetWidth;
    el.classList.add("tile-merge");
    el.addEventListener(
      "animationend",
      () => el.classList.remove("tile-merge"),
      {
        once: true,
      },
    );
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}
