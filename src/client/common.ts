// ─── 类型 ──────────────────────────────────────────────────────────────────

export interface Identity {
  userId: string;
  nickname: string;
}

// 服务端下发的消息（客户端关注的子集）
export type ServerMsg =
  | { type: "room_created"; roomId: string }
  | {
      type: "state";
      board: number[][];
      score: number;
      status: string;
      moveCount: number;
      role?: string;
    }
  | {
      type: "chat";
      userId: string;
      nickname: string;
      role: string;
      text: string;
      ts: number;
    }
  | { type: "chat_history"; messages: ChatRecord[] }
  | {
      type: "spectators";
      count: number;
      list: { userId: string; nickname: string }[];
    }
  | { type: "room_list"; rooms: RoomSummary[] }
  | { type: "error"; msg: string };

export interface ChatRecord {
  id: number;
  user_id: string;
  nickname: string;
  role: string;
  text: string;
  ts: number;
}

export interface RoomSummary {
  id: string;
  status: string;
  score: number;
  moveCount: number;
  playerName: string;
  spectators: number;
}

type MsgHandler = (msg: ServerMsg) => void;

export type Handlers = {
  onOpen?: () => void;
  onClose?: () => void;
  onMessage?: MsgHandler;
} & Partial<Record<`on_${string}`, MsgHandler>>;

// ─── 身份管理 ──────────────────────────────────────────────────────────────

const ADJECTIVES = [
  "慵懒的",
  "机灵的",
  "沉稳的",
  "跳跃的",
  "温柔的",
  "凌厉的",
  "迷糊的",
  "敏捷的",
];
const ANIMALS = [
  "🐼熊猫",
  "🐯虎虎",
  "🦊狐狸",
  "🐨考拉",
  "🦁狮子",
  "🐸青蛙",
  "🦉猫头鹰",
  "🐧企鹅",
  "🐻棕熊",
  "🐺灰狼",
  "🦄独角兽",
  "🦅雄鹰",
];

function randomNickname(): string {
  return (
    ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]! +
    ANIMALS[Math.floor(Math.random() * ANIMALS.length)]!
  );
}

export function getIdentity(): Identity {
  let userId = localStorage.getItem("2048_userId");
  let nickname = localStorage.getItem("2048_nickname");
  if (!userId) {
    userId = crypto.randomUUID();
    localStorage.setItem("2048_userId", userId);
  }
  if (!nickname) {
    nickname = randomNickname();
    localStorage.setItem("2048_nickname", nickname);
  }
  return { userId, nickname };
}

export function setNickname(name: string): void {
  name = name.trim().slice(0, 20);
  if (name) localStorage.setItem("2048_nickname", name);
}

// ─── WebSocket 封装（自动重连 + 消息队列） ────────────────────────────────

export class GameSocket {
  private ws!: WebSocket;
  private queue: object[] = [];
  private reconnectDelay = 1000;
  private identity: Identity;

  constructor(private readonly handlers: Handlers = {}) {
    this.identity = getIdentity();
    this.connect();
  }

  private connect(): void {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}`);

    this.ws.addEventListener("open", () => {
      this.reconnectDelay = 1000;
      this.rawSend({ type: "auth", ...this.identity });
      this.queue.forEach((m) => this.rawSend(m));
      this.queue = [];
      this.handlers.onOpen?.();
    });

    this.ws.addEventListener("message", (e: MessageEvent<string>) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(e.data) as ServerMsg;
      } catch {
        return;
      }
      this.handlers.onMessage?.(msg);
      const key = `on_${msg.type}` as `on_${string}`;
      (this.handlers[key] as MsgHandler | undefined)?.(msg);
    });

    this.ws.addEventListener("close", () => {
      this.handlers.onClose?.();
      setTimeout(() => {
        this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, 10_000);
        this.connect();
      }, this.reconnectDelay);
    });

    this.ws.addEventListener("error", () => {});
  }

  send(msg: object): void {
    if (this.ws.readyState === WebSocket.OPEN) this.rawSend(msg);
    else this.queue.push(msg);
  }

  private rawSend(msg: object): void {
    this.ws.send(JSON.stringify(msg));
  }

  updateNickname(nickname: string): void {
    setNickname(nickname);
    this.identity.nickname = nickname;
    this.send({ type: "auth", ...this.identity });
  }
}
