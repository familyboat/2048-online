import type { Board, Direction, MoveResult, SpawnedTile } from "./types.js";

const SIZE = 4;

function createBoard(): Board {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
}

export function cloneBoard(board: Board): Board {
  return board.map((row) => [...row]);
}

function getEmpties(board: Board): [number, number][] {
  const empties: [number, number][] = [];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if ((board[r][c] === 0)) empties.push([r, c]);
    }
  }
  return empties;
}

function spawnTile(board: Board): SpawnedTile | null {
  const empties = getEmpties(board);
  if (empties.length === 0) return null;
  const [r, c] = empties[Math.floor(Math.random() * empties.length)];
  const value = (Math.random() < 0.9 ? 2 : 4) as 2 | 4;
  board[r][c] = value;
  return { r, c, value };
}

function slideLeft(row: number[]): { row: number[]; score: number } {
  const nums = row.filter((v) => v !== 0);
  let score = 0;
  for (let i = 0; i < nums.length - 1; i++) {
    if (nums[i] === nums[i + 1]) {
      nums[i] *= 2;
      score += nums[i];
      nums.splice(i + 1, 1);
    }
  }
  while (nums.length < SIZE) {
    nums.push(0);
  }
  return { row: nums, score };
}

/**
 * 顺时针旋转 90°
 */
function rotateCW(board: Board): Board {
  return board[0].map((_, c) => board.map((row) => row[c]).reverse());
}

/**
 * 逆时针旋转 90°
 */
function rotateCCW(board: Board): Board {
  return board[0].map((_, c) => board.map((row) => row[row.length - 1 - c]));
}

/**
 * 执行一次移动。
 *
 * @returns MoveResult - board 含新生成块； moved 为 false 时棋盘不变
 */
export function move(board: Board, dir: Direction): MoveResult {
  let b = cloneBoard(board);

  if (dir === "right") {
    b = b.map((row) => [...row].reverse());
  } else if (dir === "up") {
    b = rotateCCW(b);
  } else if (dir === "down") {
    b = rotateCW(b);
  }

  let totalScore = 0;
  const slid = b.map((row) => {
    const { row: newRow, score } = slideLeft(row);
    totalScore += score;
    return newRow;
  });

  let result: Board;
  if (dir === "right") {
    result = slid.map((row) => [...row].reverse());
  } else if (dir === "up") {
    result = rotateCW(slid);
  } else if (dir === "down") {
    result = rotateCCW(slid);
  } else {
    result = slid;
  }

  const moved = !result.every((row, r) =>
    row.every((v, c) => v === board[r][c]),
  );
  const spawned = moved ? spawnTile(result) : null;

  return { board: result, score: totalScore, moved, spawned };
}

export function isGameOver(board: Board): boolean {
  if (getEmpties(board).length > 0) return false;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (c + 1 < SIZE && board[r][c] === board[r][c + 1]) return false;
      if (r + 1 < SIZE && board[r][c] === board[r + 1][c]) return false;
    }
  }
  return true;
}

export function hasWon(board: Board): boolean {
  return board.some((row) => row.some((v) => v >= 2048));
}

export function initGame(): Board {
  const board = createBoard();
  spawnTile(board);
  spawnTile(board);
  return board;
}
