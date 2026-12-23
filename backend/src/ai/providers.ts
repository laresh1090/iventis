/**
 * The ten AI providers Ivy can use (D-64), and which adapter talks to each.
 *
 * Three adapters cover all ten:
 *   anthropic  Claude, through Anthropic's official SDK (@anthropic-ai/sdk)
 *   gemini     Google's Gemini REST API
 *   openai     the "chat completions" shape that OpenAI made and eight
 *              providers copy: OpenAI itself, Grok (xAI), Groq, Mistral,
 *              Cerebras, OpenRouter, GitHub Models and SambaNova
 *
 * Adding an eleventh provider that speaks the OpenAI shape is one entry here,
 * no new code. Models are not listed: the team types the model id when adding
 * a key (`npm run ai:keys -- add`), exactly as the provider spells it, so a
 * new model never needs a code change.
 */
export type AdapterKind = "anthropic" | "gemini" | "openai";

export type ProviderInfo = {
  name: string;
  adapter: AdapterKind;
  /** The provider's usual API address; a key may override it (ai_credentials.base_url). */
  baseUrl: string;
  /** openai adapter only: the provider accepts response_format {type: "json_object"}. */
  jsonMode?: boolean;
  /** openai adapter only: the request field that caps the reply's length. */
  maxTokensField?: "max_tokens" | "max_completion_tokens";
  /** Extra headers the provider asks for. */
  headers?: Record<string, string>;
  /** Where the team gets a key (for the build guide and `ai:keys providers`). */
  keysAt: string;
};

export const PROVIDERS = {
  anthropic: { name: "Claude (Anthropic)", adapter: "anthropic", baseUrl: "https://api.anthropic.com", keysAt: "https://platform.claude.com/settings/keys" },
  openai: { name: "OpenAI", adapter: "openai", baseUrl: "https://api.openai.com/v1", jsonMode: true, maxTokensField: "max_completion_tokens", keysAt: "https://platform.openai.com/api-keys" },
  gemini: { name: "Google Gemini", adapter: "gemini", baseUrl: "https://generativelanguage.googleapis.com", keysAt: "https://aistudio.google.com/apikey" },
  xai: { name: "Grok (xAI)", adapter: "openai", baseUrl: "https://api.x.ai/v1", jsonMode: true, keysAt: "https://console.x.ai" },
  groq: { name: "Groq", adapter: "openai", baseUrl: "https://api.groq.com/openai/v1", jsonMode: true, keysAt: "https://console.groq.com/keys" },
  mistral: { name: "Mistral", adapter: "openai", baseUrl: "https://api.mistral.ai/v1", jsonMode: true, keysAt: "https://console.mistral.ai/api-keys" },
  cerebras: { name: "Cerebras", adapter: "openai", baseUrl: "https://api.cerebras.ai/v1", jsonMode: true, keysAt: "https://cloud.cerebras.ai" },
  openrouter: {
    name: "OpenRouter",
    adapter: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    jsonMode: false, // depends on the model behind it, so we ask for JSON in the prompt only
    headers: { "X-Title": "Iventis" },
    keysAt: "https://openrouter.ai/keys",
  },
  github: { name: "GitHub Models", adapter: "openai", baseUrl: "https://models.github.ai/inference", jsonMode: true, keysAt: "https://github.com/settings/tokens" },
  sambanova: { name: "SambaNova", adapter: "openai", baseUrl: "https://api.sambanova.ai/v1", jsonMode: false, keysAt: "https://cloud.sambanova.ai/apis" },
} satisfies Record<string, ProviderInfo>;

export type ProviderId = keyof typeof PROVIDERS;

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

export function isProvider(id: string): id is ProviderId {
  return Object.hasOwn(PROVIDERS, id);
}

export function providerInfo(id: string): ProviderInfo {
  if (!isProvider(id)) throw new Error(`Unknown AI provider "${id}"`);
  return PROVIDERS[id];
}
