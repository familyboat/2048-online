// ─── 类型 ──────────────────────────────────────────────────────────────────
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
function randomNickname() {
    return (ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)] +
        ANIMALS[Math.floor(Math.random() * ANIMALS.length)]);
}
export function getIdentity() {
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
export function setNickname(name) {
    name = name.trim().slice(0, 20);
    if (name)
        localStorage.setItem("2048_nickname", name);
}
// ─── WebSocket 封装（自动重连 + 消息队列） ────────────────────────────────
export class GameSocket {
    constructor(handlers = {}) {
        this.handlers = handlers;
        this.queue = [];
        this.reconnectDelay = 1000;
        this.identity = getIdentity();
        this.connect();
    }
    connect() {
        const proto = location.protocol === "https:" ? "wss" : "ws";
        this.ws = new WebSocket(`${proto}://${location.host}`);
        this.ws.addEventListener("open", () => {
            this.reconnectDelay = 1000;
            this.rawSend({ type: "auth", ...this.identity });
            this.queue.forEach((m) => this.rawSend(m));
            this.queue = [];
            this.handlers.onOpen?.();
        });
        this.ws.addEventListener("message", (e) => {
            let msg;
            try {
                msg = JSON.parse(e.data);
            }
            catch {
                return;
            }
            this.handlers.onMessage?.(msg);
            const key = `on_${msg.type}`;
            this.handlers[key]?.(msg);
        });
        this.ws.addEventListener("close", () => {
            this.handlers.onClose?.();
            setTimeout(() => {
                this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, 10000);
                this.connect();
            }, this.reconnectDelay);
        });
        this.ws.addEventListener("error", () => { });
    }
    send(msg) {
        if (this.ws.readyState === WebSocket.OPEN)
            this.rawSend(msg);
        else
            this.queue.push(msg);
    }
    rawSend(msg) {
        this.ws.send(JSON.stringify(msg));
    }
    updateNickname(nickname) {
        setNickname(nickname);
        this.identity.nickname = nickname;
        this.send({ type: "auth", ...this.identity });
    }
}
