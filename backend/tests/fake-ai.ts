/**
 * A stand-in for the AI providers, for tests only. One small server answers
 * the three API shapes Ivy's adapters speak:
 *
 *   POST /anthropic/v1/messages                          Claude (the SDK adds /v1/messages)
 *   POST /gemini/v1beta/models/<model>:generateContent   Gemini
 *   POST /openai/chat/completions                        the OpenAI shape
 *
 * Tests give each made-up API key a script: a list of replies used one after
 * another (the last one repeats). A reply is the model's text, or a failure:
 * an HTTP status (with headers or a body), a refusal, a delay. Every request
 * is recorded, so tests can check what was sent.
 *
 * Keys in tests point at it with base_url, e.g. http://127.0.0.1:4610/openai.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";

export type FakeReply = {
  /** The model's text (the default is {"ok": true}). */
  text?: string;
  status?: number;
  headers?: Record<string, string>;
  /** Raw error body for a failing status. */
  body?: unknown;
  delayMs?: number;
  refusal?: boolean;
  /** Stopped at the length cap. */
  cutShort?: boolean;
  inputTokens?: number;
  outputTokens?: number;
};

export type FakeRequest = { shape: "anthropic" | "gemini" | "openai"; path: string; key: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> };

export const FAKE_AI_PORT = 4610; // 4599 is the fake Paystack, 4600 the practice platform
export const fakeUrl = (shape: "anthropic" | "gemini" | "openai") => `http://127.0.0.1:${FAKE_AI_PORT}/${shape}`;

export function fakeAi(port = FAKE_AI_PORT) {
  const scripts = new Map<string, FakeReply[]>();
  const used = new Map<string, number>();
  const requests: FakeRequest[] = [];
  let server: Server;

  const read = (req: IncomingMessage) =>
    new Promise<Record<string, unknown>>((resolve) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data ? JSON.parse(data) : {}));
    });

  function nextReply(key: string): FakeReply {
    const script = scripts.get(key) ?? [{}];
    const i = used.get(key) ?? 0;
    used.set(key, i + 1);
    return script[Math.min(i, script.length - 1)]!;
  }

  function success(shape: FakeRequest["shape"], reply: FakeReply, model: string) {
    const text = reply.text ?? '{"ok": true}';
    const input = reply.inputTokens ?? 100;
    const output = reply.outputTokens ?? 20;
    if (shape === "anthropic") {
      return {
        id: "msg_fake",
        type: "message",
        role: "assistant",
        model,
        content: reply.refusal ? [] : [{ type: "text", text }],
        stop_reason: reply.refusal ? "refusal" : reply.cutShort ? "max_tokens" : "end_turn",
        stop_sequence: null,
        stop_details: reply.refusal ? { type: "refusal", category: null, explanation: null } : null,
        usage: { input_tokens: input, output_tokens: output },
      };
    }
    if (shape === "gemini") {
      return reply.refusal
        ? { promptFeedback: { blockReason: "SAFETY" } }
        : {
            candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: reply.cutShort ? "MAX_TOKENS" : "STOP" }],
            usageMetadata: { promptTokenCount: input, candidatesTokenCount: output },
          };
    }
    return {
      id: "chatcmpl-fake",
      object: "chat.completion",
      model,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: reply.refusal ? null : text, refusal: reply.refusal ? "I can't help with that." : null },
          finish_reason: reply.cutShort ? "length" : "stop",
        },
      ],
      usage: { prompt_tokens: input, completion_tokens: output },
    };
  }

  async function handle(req: IncomingMessage): Promise<{ status: number; headers: Record<string, string>; body: unknown }> {
    const url = new URL(req.url ?? "/", "http://x");
    const body = await read(req);
    let shape: FakeRequest["shape"];
    let key: string;
    let model = String(body.model ?? "");
    if (url.pathname === "/anthropic/v1/messages") {
      shape = "anthropic";
      // The SDK sends the key as x-api-key or as "Authorization: Bearer", depending on its version.
      key = String(req.headers["x-api-key"] ?? String(req.headers.authorization ?? "").replace(/^Bearer /, ""));
    } else if (url.pathname.startsWith("/gemini/v1beta/models/")) {
      shape = "gemini";
      key = String(req.headers["x-goog-api-key"] ?? "");
      model = decodeURIComponent(url.pathname.split("/models/")[1]!.split(":")[0]!);
    } else if (url.pathname === "/openai/chat/completions") {
      shape = "openai";
      key = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
    } else {
      return { status: 404, headers: {}, body: { error: { message: "Not found" } } };
    }
    requests.push({ shape, path: url.pathname, key, headers: req.headers, body });
    const reply = nextReply(key);
    if (reply.delayMs) await new Promise((r) => setTimeout(r, reply.delayMs));
    if (reply.status && reply.status >= 400) {
      const message = reply.status === 429 ? "Rate limit reached. Please try again later." : `Error ${reply.status}`;
      const errorBody =
        reply.body ??
        (shape === "anthropic"
          ? { type: "error", error: { type: reply.status === 429 ? "rate_limit_error" : "api_error", message } }
          : { error: { message, code: reply.status } });
      return { status: reply.status, headers: reply.headers ?? {}, body: errorBody };
    }
    return { status: 200, headers: reply.headers ?? {}, body: success(shape, reply, model) };
  }

  return {
    requests,
    /** Sets what a key answers, in order; the last reply repeats. */
    script(key: string, replies: FakeReply[]) {
      scripts.set(key, replies);
      used.set(key, 0);
    },
    /** Forgets every script and request. */
    reset() {
      scripts.clear();
      used.clear();
      requests.length = 0;
    },
    callsFor(key: string) {
      return requests.filter((r) => r.key === key);
    },
    start: () =>
      new Promise<void>((resolve) => {
        server = createServer((req, res) => {
          handle(req)
            .then(({ status, headers, body }) => {
              res.writeHead(status, { "content-type": "application/json", ...headers });
              res.end(JSON.stringify(body));
            })
            .catch((e) => {
              res.writeHead(500);
              res.end(String(e));
            });
        }).listen(port, "127.0.0.1", () => resolve());
      }),
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
