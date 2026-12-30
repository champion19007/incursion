// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The AI companies a person can bring their own key for, and one step of a chat with each. A chat's
// history is kept in the company's own message format and only ever added to: all three check that
// the thinking they return comes back unchanged.

import Anthropic, { APIError as AnthropicError } from "@anthropic-ai/sdk";
import OpenAI, { APIError as OpenAIError } from "openai";
import { HttpError } from "../http";

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type TEffort = (typeof EFFORTS)[number];

export type TAgentTool = { name: string; description: string; schema: Record<string, unknown> };
export type TCall = { id: string; name: string; input: unknown };
export type TResult = { id: string; text: string; isError: boolean };
export type TStep = {
  /** What to add to the history. */
  messages: unknown[];
  text: string;
  calls: TCall[];
  stop: "end" | "tools" | "refused" | "cut";
};
type TRequest = {
  key: string;
  model: string;
  effort: TEffort;
  system: string;
  tools: TAgentTool[];
  history: unknown[];
  signal: AbortSignal;
  onText: (text: string) => void;
};
type TProvider = {
  name: string;
  /** Where a person makes a key. */
  keyUrl: string;
  /** Newest and strongest first; `efforts` is what the model accepts. */
  models: { id: string; name: string; efforts: readonly TEffort[] }[];
  /** Asks for the list of models, which is free, to see whether the key works. */
  check: (key: string) => Promise<unknown>;
  results: (results: TResult[]) => unknown[];
  /** The tool calls the history ends with, still waiting for results. */
  pending: (history: unknown[]) => TCall[];
  step: (request: TRequest) => Promise<TStep>;
};

const MAX_OUTPUT_TOKENS = 32_000;

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    // The tool refuses anything that is not an object, and the model reads why.
    return text;
  }
};

// Anthropic

type TClaudeMessage = Anthropic.Beta.BetaMessageParam;

const claudeCalls = (content: TClaudeMessage["content"] | undefined): TCall[] =>
  Array.isArray(content)
    ? content.flatMap((block) =>
        block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : []
      )
    : [];

/** When another model took over part-way, what the first one was still thinking or calling must not be sent back. */
export const afterFallback = <T extends { type: string }>(content: T[]) => {
  const last = content.findLastIndex((block) => block.type === "fallback");
  return content.filter((block, index) => index >= last || block.type === "text" || block.type === "fallback");
};

const anthropic: TProvider = {
  name: "Anthropic",
  keyUrl: "https://platform.claude.com/settings/keys",
  models: [
    { id: "claude-opus-5-6", name: "Claude Opus 5.6", efforts: EFFORTS },
    { id: "claude-fable-5-2", name: "Claude Fable 5.2", efforts: EFFORTS },
    { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", efforts: EFFORTS },
    { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", efforts: EFFORTS },
  ],
  check: (apiKey) => new Anthropic({ apiKey }).models.list({ limit: 1 }),
  results: (results) => [
    {
      role: "user",
      content: results.map(({ id, text, isError }) => ({
        type: "tool_result",
        tool_use_id: id,
        content: text,
        is_error: isError,
      })),
    } satisfies TClaudeMessage,
  ],
  pending: (history) => {
    const last = history.at(-1) as TClaudeMessage | undefined;
    return last?.role === "assistant" ? claudeCalls(last.content) : [];
  },
  step: async ({ key, model, effort, system, tools, history, signal, onText }) => {
    const stream = new Anthropic({ apiKey: key }).beta.messages.stream(
      {
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        output_config: { effort },
        cache_control: { type: "ephemeral" },
        system,
        tools: tools.map(({ name, description, schema }) => ({
          name,
          description,
          input_schema: schema as Anthropic.Beta.BetaTool.InputSchema,
        })),
        messages: history as TClaudeMessage[],
        // When a safety check stops an answer, Anthropic's recommended model answers instead. Haiku has none.
        ...(model.startsWith("claude-haiku")
          ? {}
          : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
      },
      { signal }
    );
    stream.on("text", onText);
    const message = await stream.finalMessage();
    const content = afterFallback(message.content) as Anthropic.Beta.BetaContentBlockParam[];
    return {
      messages: content.length > 0 ? [{ role: "assistant", content } satisfies TClaudeMessage] : [],
      text: content.map((block) => (block.type === "text" ? block.text : "")).join(""),
      calls: claudeCalls(content),
      stop:
        message.stop_reason === "end_turn"
          ? "end"
          : message.stop_reason === "tool_use"
            ? "tools"
            : message.stop_reason === "refusal"
              ? "refused"
              : "cut",
    };
  },
};

// OpenAI. The Responses API: the current models take tools and reasoning together only there.

type TOpenAiItem = OpenAI.Responses.ResponseInputItem;

const openAiCalls = (items: unknown[]): TCall[] =>
  (items as TOpenAiItem[]).flatMap((item) =>
    item.type === "function_call" ? [{ id: item.call_id, name: item.name, input: parsed(item.arguments) }] : []
  );

const openai: TProvider = {
  name: "OpenAI",
  keyUrl: "https://platform.openai.com/api-keys",
  models: [
    { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", efforts: EFFORTS },
    { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", efforts: EFFORTS },
    { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", efforts: EFFORTS },
    { id: "gpt-6-luna", name: "GPT-6 Luna", efforts: EFFORTS },
  ],
  check: (apiKey) => new OpenAI({ apiKey }).models.list(),
  results: (results) =>
    results.map(({ id, text }) => ({ type: "function_call_output", call_id: id, output: text }) satisfies TOpenAiItem),
  pending: (history) => {
    const answered = new Set(
      (history as TOpenAiItem[]).flatMap((item) => (item.type === "function_call_output" ? [item.call_id] : []))
    );
    return openAiCalls(history).filter((call) => !answered.has(call.id));
  },
  step: async ({ key, model, effort, system, tools, history, signal, onText }) => {
    const events = await new OpenAI({ apiKey: key }).responses.create(
      {
        model,
        max_output_tokens: MAX_OUTPUT_TOKENS,
        reasoning: { effort },
        instructions: system,
        // Nothing is kept at OpenAI; the reasoning comes back encrypted in the output instead.
        store: false,
        stream: true,
        tools: tools.map(({ name, description, schema }) => ({
          type: "function",
          name,
          description,
          parameters: schema,
          strict: false,
        })),
        input: history as TOpenAiItem[],
      },
      { signal }
    );
    let response: OpenAI.Responses.Response | undefined;
    for await (const event of events) {
      if (event.type === "response.output_text.delta") onText(event.delta);
      else if (event.type === "response.completed" || event.type === "response.incomplete") response = event.response;
      else if (event.type === "response.failed")
        throw new HttpError(502, "ai_error", event.response.error?.message ?? "OpenAI could not answer.");
      else if (event.type === "error") throw new HttpError(502, "ai_error", event.message);
    }
    if (!response) throw new HttpError(502, "ai_error", "OpenAI's answer was cut off.");
    const parts = response.output.flatMap((item) => (item.type === "message" ? item.content : []));
    const calls = openAiCalls(response.output);
    return {
      messages: response.output,
      text: parts.map((part) => (part.type === "output_text" ? part.text : "")).join(""),
      calls,
      stop: parts.some((part) => part.type === "refusal")
        ? "refused"
        : response.status !== "completed"
          ? "cut"
          : calls.length > 0
            ? "tools"
            : "end",
    };
  },
};

// Google, through the OpenAI library as Google documents it.

type TGoogleMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;
const GOOGLE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";
const googleClient = (apiKey: string) => new OpenAI({ apiKey, baseURL: GOOGLE_URL });

const googleCalls = (message: TGoogleMessage | undefined): TCall[] =>
  message?.role === "assistant"
    ? (message.tool_calls ?? []).flatMap((call) =>
        call.type === "function"
          ? [{ id: call.id, name: call.function.name, input: parsed(call.function.arguments) }]
          : []
      )
    : [];

const google: TProvider = {
  name: "Google",
  keyUrl: "https://aistudio.google.com/apikey",
  models: [
    { id: "gemini-4-carbon", name: "Gemini 4 Carbon", efforts: ["low", "medium", "high"] },
    { id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low", "medium", "high", "xhigh"] },
    { id: "gemini-helium", name: "Gemini Helium", efforts: ["low", "medium", "high", "xhigh"] },
    { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", efforts: ["low", "medium", "high", "xhigh"] },
  ],
  check: (key) => googleClient(key).models.list(),
  results: (results) =>
    results.map(({ id, text }) => ({ role: "tool", tool_call_id: id, content: text }) satisfies TGoogleMessage),
  pending: (history) => googleCalls(history.at(-1) as TGoogleMessage | undefined),
  // ponytail: not streamed, so each answer arrives whole. Google signs its tool calls in a field the
  // library's streaming does not know, and refuses the next step when the signature is missing.
  step: async ({ key, model, effort, system, tools, history, signal, onText }) => {
    const { choices } = await googleClient(key).chat.completions.create(
      {
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        reasoning_effort: effort,
        messages: [{ role: "system", content: system }, ...(history as TGoogleMessage[])],
        tools: tools.map(({ name, description, schema }) => ({
          type: "function",
          function: { name, description, parameters: schema },
        })),
      },
      { signal }
    );
    const choice = choices[0];
    if (!choice) throw new HttpError(502, "ai_error", "Google gave no answer.");
    const message = choice.message as TGoogleMessage;
    const calls = googleCalls(message);
    const text = choice.message.content ?? "";
    if (text) onText(text);
    return {
      messages: [message],
      text,
      calls,
      stop:
        choice.finish_reason === "length"
          ? "cut"
          : choice.finish_reason === "content_filter"
            ? "refused"
            : calls.length > 0
              ? "tools"
              : "end",
    };
  },
};

export const PROVIDERS = { anthropic, openai, google };
export type TProviderId = keyof typeof PROVIDERS;

/** Whether this names an AI company the agent can use. */
export const isProvider = (id: unknown): id is TProviderId => typeof id === "string" && Object.hasOwn(PROVIDERS, id);

/** The model with this id and the company that offers it. */
export const findModel = (id: unknown) => {
  for (const [provider, { models }] of Object.entries(PROVIDERS)) {
    const model = models.find((one) => one.id === id);
    if (model) return { provider: provider as TProviderId, model };
  }
  return null;
};

/** What to tell the person when a company's API refuses, or null when the fault is ours. */
export const providerError = (error: unknown, name: string): HttpError | null => {
  if (error instanceof HttpError) return error;
  if (!(error instanceof AnthropicError || error instanceof OpenAIError)) return null;
  // Their text for a refused key can repeat part of the key, so it is not passed on.
  // Google answers 400 to a wrong key.
  if (
    error.status === 401 ||
    error.status === 403 ||
    (error.status === 400 && /valid api key|api key not valid/i.test(error.message))
  )
    return new HttpError(400, "ai_key_refused", `${name} refused this key. Check it, or make a new one.`);
  if (error.status === 429)
    return new HttpError(429, "ai_busy", `${name} says this key is over its limit or out of credit. Try again later.`);
  if (error.status === undefined) return new HttpError(502, "ai_unreachable", `${name} could not be reached.`);
  return new HttpError(502, "ai_error", `${name} answered with an error: ${error.message.slice(0, 300)}`);
};
