import type { Action, Command, Frame } from "./protocol";

async function request<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch("/api/solo/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw Object.assign(Error("机台未确认操作"), { status: response.status });
  return response.json();
}
export class Online {
  private stream: EventSource;
  private queue = Promise.resolve();
  private sequence = 0;
  private client = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
    n.toString(16).padStart(8, "0"),
  ).join("");
  connected = false;
  constructor(public frame: Frame) {}
  static async open() {
    const open = async () => new Online(await request<Frame>("open", {}));
    return navigator.locks ? navigator.locks.request("coin-bandit.solo.identity", open) : open();
  }
  watch(update: (frame: Frame) => void, status: () => void) {
    this.sleep();
    const stream = (this.stream = new EventSource("/api/solo/stream"));
    stream.onmessage = (e) => {
      if (this.stream !== stream) return;
      const f: Frame = JSON.parse(e.data);
      this.connected = true;
      this.frame = f;
      update(f);
    };
    stream.onerror = () => {
      if (this.stream === stream) {
        this.connected = false;
        status();
      }
    };
  }
  sleep() {
    this.stream?.close();
    this.stream = undefined;
    this.connected = false;
  }
  send(action: Action, aim?: number) {
    const cmd: Command = { id: this.client + "-" + ++this.sequence, gameId: this.frame.gameId, action, aim };
    const post = async () => {
      try {
        return await request<{ accepted: boolean }>("command", cmd);
      } catch (e) {
        if ((e as { status?: number }).status) throw e;
        return request<{ accepted: boolean }>("command", cmd);
      }
    };
    const result = this.queue.then(post);
    this.queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }
}
