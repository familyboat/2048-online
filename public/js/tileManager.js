// 动画偏好（持久化到 localStorage）
const PREF_KEY = "2048_anim";
export function isAnimEnabled() {
    return localStorage.getItem(PREF_KEY) !== "0";
}
export function setAnimEnabled(on) {
    localStorage.setItem(PREF_KEY, on ? "1" : "0");
}
// 移动轨迹计算（纯函数）
/**
 * 对单行执行左移，同时追踪每个 tile 的起止位置。
 * lineIdx 在水平时为行号，垂直时为列号（用于回填 fromRow）。
 */
function slideRowTracked(row, lineIdx) {
    const tiles = row.flatMap((v, c) => (v ? [{ v, c }] : []));
    const result = new Array(4).fill(0);
    const slides = [];
    let wp = 0, i = 0;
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
        }
        else {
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
export function computeSlides(prevBoard, dir) {
    const SIZE = 4;
    const all = [];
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
    }
    else {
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
const SLIDE_MS = 100;
const SPAWN_MS = 80;
export class TileManager {
    constructor(grid) {
        this.grid = grid;
        this.records = new Map();
        this.nextId = 0;
        this._busy = false;
        /**
         * 代数计数器。
         * 每次 setBoard 调用时递增。animateMove 在每个 await 后检查代数，
         * 发现已被 setBoard 中断则立即终止，不执行后续阶段。
         * 这是解决"幽灵 tile"的核心机制：防止中断后的动画继续向 records 写入数据。
         */
        this._gen = 0;
        this.buildBackground();
    }
    get busy() {
        return this._busy;
    }
    // 背景格
    buildBackground() {
        for (let i = 0; i < 16; i++) {
            const bg = document.createElement("div");
            bg.className = "cell-bg";
            this.grid.appendChild(bg);
        }
    }
    // ── 立即渲染 ─────────────────────────────────────────────────────────────
    setBoard(board) {
        this._gen++; // ← 通知所有进行中的动画中止
        for (const rec of this.records.values())
            rec.el.remove();
        this.records.clear();
        this.nextId = 0;
        for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 4; c++) {
                const v = board[r][c];
                if (v)
                    this.spawnEl(this.nextId++, v, r, c);
            }
        }
    }
    // 带动画的移动
    async animateMove(prevBoard, dir, nextBoard, spawned) {
        this._busy = true;
        const gen = this._gen; // 快照当前代数，用于后续检查
        // ── 防御层：清除幽灵 tile ─────────────────────────────────────────────
        // 幽灵 tile = records 里存在，但 prevBoard 对应位置为空的 tile。
        // 正常流程不应出现，但 setBoard 与动画并发时可能残留。
        // 在构建 posMap 前先清理，保证 records 与 prevBoard 严格对应。
        this.purgeGhosts(prevBoard);
        // ── 阶段 1：构建 posMap，触发 CSS 滑动 ───────────────────────────────
        const slides = computeSlides(prevBoard, dir);
        // 用动画开始时的位置快照构建查找表（slides 过程中 rec.row/col 会被修改）
        const posMap = new Map();
        for (const rec of this.records.values()) {
            posMap.set(`${rec.row},${rec.col}`, rec);
        }
        console.assert(posMap.size === slides.length, '视图中的 tile 数量应该和模型中的 slide 数量一致');
        // 预计算合并目标位置集合（O(n)，避免 O(n²) 嵌套）
        const victimDests = new Set(slides
            .filter(s => s.isMergeVictim)
            .map(s => `${s.toRow},${s.toCol}`));
        const victims = [];
        for (const slide of slides) {
            const rec = posMap.get(`${slide.fromRow},${slide.fromCol}`);
            if (!rec) {
                throw new Error(`slide tile 应该有一对一的 rec；slide info：row - ${slide.fromRow}, col - ${slide.fromCol}`);
            } // 理论上不应发生（purgeGhosts 后）
            rec.row = slide.toRow;
            rec.col = slide.toCol;
            rec.el.style.setProperty('--tr', String(slide.toRow));
            rec.el.style.setProperty('--tc', String(slide.toCol));
            if (slide.isMergeVictim) {
                rec.el.style.zIndex = '0';
                victims.push(rec);
            }
        }
        await delay(SLIDE_MS + 16);
        // ── 代数检查：若 setBoard 在滑动期间被调用，则中止 ───────────────────
        if (this._gen !== gen) {
            this._busy = false;
            return;
        }
        // ── 阶段 2：处理合并 ─────────────────────────────────────────────────
        for (const rec of victims) {
            rec.el.remove();
            this.records.delete(rec.id);
        }
        for (const rec of this.records.values()) {
            const key = `${rec.row},${rec.col}`;
            if (victimDests.has(key)) {
                const newVal = nextBoard[rec.row][rec.col];
                this.updateValue(rec.el, newVal);
                this.popAnim(rec.el);
            }
        }
        // ── 阶段 3：生成新 tile ───────────────────────────────────────────────
        if (spawned) {
            const el = this.spawnEl(this.nextId++, spawned.value, spawned.r, spawned.c);
            el.classList.add('tile-spawn');
            el.addEventListener('animationend', () => el.classList.remove('tile-spawn'), { once: true });
        }
        await delay(SPAWN_MS + 16);
        // ── 代数检查：若 setBoard 在 spawn 期间被调用，则中止 ────────────────
        if (this._gen !== gen) {
            this._busy = false;
            return;
        }
        this._busy = false;
    }
    // 内部工具
    /**
     * 清除 records 中与 prevBoard 不一致的幽灵 tile：
     *   - prevBoard 对应位置为 0（空）→ 该 tile 不应存在，移除
     *   - 同一坐标出现多个 record（posMap 会丢弃其中一个）→ 保留值匹配的，移除其余
     */
    purgeGhosts(prevBoard) {
        // Pass 1：移除坐标超出棋盘范围或该位置在 prevBoard 中为空的 tile
        for (const [id, rec] of this.records.entries()) {
            const boardVal = prevBoard[rec.row][rec.col] ?? 0;
            if (boardVal === 0) {
                rec.el.remove();
                this.records.delete(id);
            }
        }
        // Pass 2：检测同一坐标的重复 record（只保留最后一个，移除其他）
        const seen = new Map(); // "row,col" → id
        for (const [id, rec] of this.records.entries()) {
            const key = `${rec.row},${rec.col}`;
            if (seen.has(key)) {
                // 当前 id 重复——移除较早插入的那个
                const prevId = seen.get(key);
                const prevRec = this.records.get(prevId);
                prevRec.el.remove();
                this.records.delete(prevId);
            }
            seen.set(key, id);
        }
    }
    spawnEl(id, value, row, col) {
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
    updateValue(el, value) {
        el.textContent = String(value);
        if (value > 2048) {
            el.removeAttribute("data-v");
            el.setAttribute("data-super", "");
        }
        else {
            el.setAttribute("data-v", String(value));
            el.removeAttribute("data-super");
        }
    }
    popAnim(el) {
        el.classList.remove("tile-merge");
        // 强制 reflow 让动画可以重复触发
        void el.offsetWidth;
        el.classList.add("tile-merge");
        el.addEventListener("animationend", () => el.classList.remove("tile-merge"), {
            once: true,
        });
    }
}
function delay(ms) {
    return new Promise((res) => setTimeout(res, ms));
}
