/**
 * Adapters: one function per API shape, each turning Ivy's request into the
 * provider's own call and the provider's answer back into one shape.
 *
 * In:  system text, prompt text, whether JSON is wanted (and its schema),
 *      a cap on the reply's length, a time limit.
 * Out: the reply's text and the tokens used, or a ProviderError of a kind the
 *      waterfall understands (errors.ts).
 *
 * Adapters never retry: the waterfall decides what happens after a failure
 * (next key, bench this one). So the Claude SDK runs with maxRetries: 0.
 */
import Anthropic from "@anthropic-ai/sdk";
import { ProviderError, classifyHttp, retryAfterFrom } from "./errors.ts";
import { providerInfo, type ProviderInfo } from "./providers.ts";

export type GenerateRequest = {
  system: string;
  prompt: string;
  /** Ask for one JSON object back. */
  json: boolean;
  /** The JSON Schema of that object (Claude uses it for structured output; others get it in the prompt). */
  schema?: Record<string, unknown>;
  maxTokens: number;
  /** low | medium | high: how hard models that think should think (Claude only). */
  effort: "low" | "medium" | "high";
  timeoutMs: number;
};

export type GenerateResult = { text: string; inputTokens: number; outputTokens: number };

export type KeyForCall = { provider: string; model: string; apiKey: string; baseUrl: string | null };

export async function generate(key: KeyForCall, req: GenerateRequest): Promise<GenerateResult> {
  const info = providerInfo(key.provider);
  const baseUrl = (key.baseUrl ?? info.baseUrl).replace(/\/+$/, "");
  if (info.adapter === "anthropic") return claude(key, baseUrl, req);
  if (info.adapter === "gemini") return gemini(key, baseUrl, req);
  return openaiShape(key, info, baseUrl, req);
}

// ---------------------------------------------------------------------------
// Claude, through the official SDK
// ---------------------------------------------------------------------------

/** Claude models that take output_config.effort (older ones reject it). */
const TAKES_EFFORT = /^claude-(opus|sonnet|haiku|fable|mythos)-5|^claude-opus-4-[5-8]|^claude-sonnet-4-6/;
/** Claude models with the server-side fallback for refusals (the API re-runs a declined request on a suitable model). */
const HAS_FALLBACKS = /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5-1|fable-5-2)$/;

async function claude(key: KeyForCall, baseUrl: string, req: GenerateRequest): Promise<GenerateResult> {
  const client = new Anthropic({ apiKey: key.apiKey, baseURL: baseUrl, maxRetries: 0, timeout: req.timeoutMs });
  const outputConfig: Anthropic.Beta.BetaOutputConfig = {};
  if (TAKES_EFFORT.test(key.model)) outputConfig.effort = req.effort;
  if (req.json && req.schema) outputConfig.format = { type: "json_schema", schema: forStructuredOutput(req.schema) };
  const fallback = HAS_FALLBACKS.test(key.model);

  let message: Anthropic.Beta.BetaMessage;
  try {
    message = await client.beta.messages.create({
      model: key.model,
      max_tokens: req.maxTokens,
      system: req.system,
      messages: [{ role: "user", content: req.prompt }],
      ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
  } catch (error) {
    throw fromClaudeError(error);
  }

  // Check why it stopped before reading the content.
  if (message.stop_reason === "refusal") throw new ProviderError("refused", "Claude declined to answer.");
  if (message.stop_reason === "max_tokens") throw new ProviderError("cut_short", "The reply reached the length cap.");
  const text = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  if (!text.trim()) throw new ProviderError("empty", "Claude answered with no text.");
  return { text, inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens };
}

/**
 * Structured output accepts the core of JSON Schema but not limits such as
 * maxLength or minimum. Those are taken out here; the waterfall still checks
 * them on the answer (tasks.ts checkShape), as it does for every provider.
 */
const UNSUPPORTED = new Set(["maxLength", "minLength", "maximum", "minimum", "exclusiveMaximum", "exclusiveMinimum", "multipleOf", "maxItems", "pattern", "format"]);
function forStructuredOutput(schema: unknown): Record<string, unknown> {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (node && typeof node === "object") {
      return Object.fromEntries(Object.entries(node).filter(([k]) => !UNSUPPORTED.has(k)).map(([k, v]) => [k, k === "properties" ? Object.fromEntries(Object.entries(v as object).map(([pk, pv]) => [pk, strip(pv)])) : strip(v)]));
    }
    return node;
  };
  return strip(schema) as Record<string, unknown>;
}

function fromClaudeError(error: unknown): ProviderError {
  // Most specific first: the timeout class is a kind of connection error.
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError("timeout", "Claude took too long.");
  if (error instanceof Anthropic.APIConnectionError) return new ProviderError("network", `Couldn't reach Claude: ${error.message}`);
  if (error instanceof Anthropic.RateLimitError) {
    return new ProviderError("rate_limit", error.message.slice(0, 300), {
      status: 429,
      retryAfterSeconds: retryAfterFrom(error.headers, undefined, error.message),
    });
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new ProviderError("key_rejected", error.message.slice(0, 300), { status: error.status });
  }
  if (error instanceof Anthropic.APIError && typeof error.status === "number") {
    return classifyHttp(error.status, error.message, retryAfterFrom(error.headers, undefined, error.message));
  }
  return new ProviderError("network", error instanceof Error ? error.message : String(error));
}

// ---------------------------------------------------------------------------
// The REST adapters share one way of calling and reading errors
// ---------------------------------------------------------------------------

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") throw new ProviderError("timeout", "The provider took too long.");
    throw new ProviderError("network", `Couldn't reach the provider: ${(error as Error).message}`);
  }
  const raw = await res.text();
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(raw) : undefined;
  } catch {
    parsed = undefined;
  }
  if (!res.ok) {
    const message = errorMessage(parsed) ?? (raw.slice(0, 300) || `HTTP ${res.status}`);
    throw classifyHttp(res.status, message, retryAfterFrom(res.headers, parsed, message));
  }
  if (parsed === undefined) throw new ProviderError("server", "The provider's answer wasn't JSON.");
  return parsed;
}

/** The message inside the usual error shapes: {error: {message}}, {error: "..."}, {message}, or a list of those. */
function errorMessage(body: unknown): string | undefined {
  const first = Array.isArray(body) ? body[0] : body;
  const b = first as { error?: unknown; message?: unknown } | undefined;
  if (!b) return undefined;
  if (typeof b.error === "string") return b.error;
  const inner = b.error as { message?: unknown; status?: unknown } | undefined;
  if (inner && typeof inner.message === "string") return typeof inner.status === "string" ? `${inner.status}: ${inner.message}` : inner.message;
  if (typeof b.message === "string") return b.message;
  return undefined;
}

/** For providers without a schema setting: the schema goes at the end of the prompt. */
function withSchemaInPrompt(req: GenerateRequest): string {
  if (!req.json) return req.prompt;
  const schema = req.schema ? `\n\nReply with ONLY one JSON object matching this JSON Schema, and nothing else:\n${JSON.stringify(req.schema)}` : "\n\nReply with ONLY one JSON object, and nothing else.";
  return req.prompt + schema;
}

// ---------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

async function gemini(key: KeyForCall, baseUrl: string, req: GenerateRequest): Promise<GenerateResult> {
  const body = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: [{ role: "user", parts: [{ text: withSchemaInPrompt(req) }] }],
    generationConfig: {
      // Gemini's thinking models spend part of this cap on thinking, so leave room.
      maxOutputTokens: req.maxTokens * 4,
      ...(req.json ? { responseMimeType: "application/json" } : {}),
    },
  };
  const url = `${baseUrl}/v1beta/models/${encodeURIComponent(key.model)}:generateContent`;
  const data = (await postJson(url, { "x-goog-api-key": key.apiKey }, body, req.timeoutMs)) as GeminiResponse;

  if (data.promptFeedback?.blockReason) throw new ProviderError("refused", `Gemini blocked the request (${data.promptFeedback.blockReason}).`);
  const candidate = data.candidates?.[0];
  const finish = candidate?.finishReason;
  if (finish && ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(finish)) {
    throw new ProviderError("refused", `Gemini stopped (${finish}).`);
  }
  if (finish === "MAX_TOKENS") throw new ProviderError("cut_short", "The reply reached the length cap.");
  const text = (candidate?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");
  if (!text.trim()) throw new ProviderError("empty", "Gemini answered with no text.");
  const usage = data.usageMetadata ?? {};
  return {
    text,
    inputTokens: usage.promptTokenCount ?? 0,
    outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
  };
}

// ---------------------------------------------------------------------------
// The OpenAI shape (OpenAI, Grok, Groq, Mistral, Cerebras, OpenRouter, GitHub Models, SambaNova)
// ---------------------------------------------------------------------------

type ChatResponse = {
  choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

async function openaiShape(key: KeyForCall, info: ProviderInfo, baseUrl: string, req: GenerateRequest): Promise<GenerateResult> {
  const body: Record<string, unknown> = {
    model: key.model,
    messages: [
      { role: "system", content: req.system },
      { role: "user", content: withSchemaInPrompt(req) },
    ],
    [info.maxTokensField ?? "max_tokens"]: req.maxTokens,
  };
  if (req.json && info.jsonMode) body.response_format = { type: "json_object" };

  const data = (await postJson(
    `${baseUrl}/chat/completions`,
    { authorization: `Bearer ${key.apiKey}`, ...(info.headers ?? {}) },
    body,
    req.timeoutMs,
  )) as ChatResponse;

  const choice = data.choices?.[0];
  if (choice?.message?.refusal) throw new ProviderError("refused", `The model declined: ${choice.message.refusal.slice(0, 200)}`);
  if (choice?.finish_reason === "content_filter") throw new ProviderError("refused", "The provider's filter stopped the reply.");
  if (choice?.finish_reason === "length") throw new ProviderError("cut_short", "The reply reached the length cap.");
  const text = choice?.message?.content ?? "";
  if (!text.trim()) throw new ProviderError("empty", "The model answered with no text.");
  return { text, inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0 };
}
