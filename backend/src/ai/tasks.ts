/**
 * Tasks: everything Ivy asks an AI is a "task", written as a small markdown
 * document (one per file in src/ai/tasks/). Code only ever says
 * runTask("event_brief", vars); the words sent to the AI live in the task file,
 * so they can be read and improved without touching code.
 *
 * A task file looks like this:
 *
 *   ---
 *   key: event_brief          the name code uses
 *   version: 1                raise it when the words change: cached answers of the old version are not reused
 *   mode: json                json (one JSON object back) or text
 *   effort: low               low | medium | high: how hard thinking models should think
 *   max_tokens: 500           cap on the reply's length
 *   metered: false            true = counts towards the workspace's monthly allowance
 *   cache_hours: 12           keep the answer for the same facts this long (0 = never)
 *   sensitive: false          true = paid keys only (free tiers may train on what they're sent)
 *   budget_seconds: 30        the whole waterfall must finish within this
 *   prefer: gemini, groq      try these providers first within each tier (optional)
 *   required_keys: a, b       json mode: the answer must have these keys
 *   ---
 *   ## System
 *   Who the AI is and the rules it must follow.
 *   ## Prompt
 *   The request, with {{name}} where a value goes in.
 *   ## Schema
 *   ```json
 *   { the JSON Schema of the answer (json mode) }
 *   ```
 *
 * The files are .ts files that export the markdown as a string (not .md
 * files read from disk), so Next.js bundles them with the code and nothing
 * has to be found on disk at run time.
 */
import pingTask from "./tasks/ping.ts";
import eventBriefTask from "./tasks/event-brief.ts";
import askStepTask from "./tasks/ask-step.ts";
import eventPlanTask from "./tasks/event-plan.ts";
import writeCopyTask from "./tasks/write-copy.ts";
import debriefChangesTask from "./tasks/debrief-changes.ts";

export type TaskDef = {
  key: string;
  version: number;
  mode: "json" | "text";
  effort: "low" | "medium" | "high";
  maxTokens: number;
  metered: boolean;
  cacheHours: number;
  sensitive: boolean;
  budgetMs: number;
  prefer: string[];
  requiredKeys: string[];
  system: string;
  prompt: string;
  schema: Record<string, unknown> | undefined;
  /** The {{names}} the prompt and system text use. */
  vars: string[];
};

export function parseTask(source: string): TaskDef {
  const front = source.match(/^\s*---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!front) throw new Error("A task must start with a --- front matter block.");
  const meta = new Map<string, string>();
  for (const line of front[1]!.split(/\r?\n/)) {
    const m = line.match(/^([a-z_]+):\s*(.*?)\s*$/);
    if (m) meta.set(m[1]!, m[2]!);
  }
  const sections = new Map<string, string>();
  const parts = front[2]!.split(/^## +/m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf("\n");
    sections.set(part.slice(0, nl).trim().toLowerCase(), part.slice(nl + 1).trim());
  }

  const key = meta.get("key");
  if (!key) throw new Error("A task needs a key.");
  const fail = (msg: string) => new Error(`Task "${key}": ${msg}`);
  const mode = meta.get("mode") ?? "text";
  if (mode !== "json" && mode !== "text") throw fail(`mode must be json or text, not "${mode}".`);
  const effort = meta.get("effort") ?? "low";
  if (effort !== "low" && effort !== "medium" && effort !== "high") throw fail(`effort must be low, medium or high.`);
  const num = (name: string, fallback: number) => {
    const raw = meta.get(name);
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) throw fail(`${name} must be a number.`);
    return n;
  };
  const bool = (name: string) => meta.get(name) === "true";
  const list = (name: string) => (meta.get(name) ?? "").split(",").map((s) => s.trim()).filter(Boolean);

  const system = sections.get("system");
  const prompt = sections.get("prompt");
  if (!system || !prompt) throw fail("needs a ## System and a ## Prompt section.");

  let schema: Record<string, unknown> | undefined;
  const schemaText = sections.get("schema");
  if (schemaText) {
    const json = schemaText.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    try {
      schema = JSON.parse(json);
    } catch {
      throw fail("the ## Schema section isn't valid JSON.");
    }
  }
  if (mode === "json" && !schema) throw fail("json mode needs a ## Schema section.");

  const vars = [...new Set([...`${system}\n${prompt}`.matchAll(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g)].map((m) => m[1]!))];
  return {
    key,
    version: num("version", 1),
    mode,
    effort,
    maxTokens: num("max_tokens", 800),
    metered: bool("metered"),
    cacheHours: num("cache_hours", 0),
    sensitive: bool("sensitive"),
    budgetMs: num("budget_seconds", 30) * 1000,
    prefer: list("prefer"),
    requiredKeys: list("required_keys"),
    system,
    prompt,
    schema,
    vars,
  };
}

/** Puts the values into {{name}} places. Strings go in as they are; anything else as JSON. */
export function fill(text: string, vars: Record<string, unknown>): string {
  return text.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_, name: string) => {
    const v = vars[name];
    return typeof v === "string" ? v : JSON.stringify(v, null, 2);
  });
}

const SOURCES = [pingTask, eventBriefTask, askStepTask, eventPlanTask, writeCopyTask, debriefChangesTask];
const TASKS = new Map(SOURCES.map((s) => parseTask(s)).map((t) => [t.key, t]));

/** Adds a task at run time. For tests; real tasks are files in src/ai/tasks/ listed in SOURCES. */
export function registerTask(source: string): TaskDef {
  const task = parseTask(source);
  TASKS.set(task.key, task);
  return task;
}

export function getTask(key: string): TaskDef {
  const task = TASKS.get(key);
  if (!task) throw new Error(`Unknown AI task "${key}"`);
  return task;
}

export function taskKeys(): string[] {
  return [...TASKS.keys()];
}

/**
 * Reads the JSON object out of a reply. Models sometimes wrap it in ```json
 * fences or add a sentence before it, so take the outermost {...}.
 */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON object in the reply");
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Checks a parsed answer against the task: an object, every required key
 * present, and each property of the schema of the right JSON type (strings
 * are strings, enums hold an allowed value...). Returns what's wrong, or null.
 */
export function checkShape(task: TaskDef, value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "the answer isn't a JSON object";
  const obj = value as Record<string, unknown>;
  for (const k of task.requiredKeys) if (!(k in obj)) return `"${k}" is missing`;
  const props = (task.schema?.properties ?? {}) as Record<string, { type?: string; enum?: unknown[]; maxLength?: number }>;
  for (const [k, spec] of Object.entries(props)) {
    if (!(k in obj)) continue;
    const v = obj[k];
    const type = Array.isArray(v) ? "array" : v === null ? "null" : typeof v === "number" && Number.isInteger(v) && spec.type === "integer" ? "integer" : typeof v;
    if (spec.type && spec.type !== type) return `"${k}" should be ${spec.type}, not ${type}`;
    if (spec.enum && !spec.enum.includes(v)) return `"${k}" must be one of ${spec.enum.join(", ")}`;
    if (spec.maxLength && typeof v === "string" && v.length > spec.maxLength) return `"${k}" is longer than ${spec.maxLength} characters`;
  }
  return null;
}
