import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Box, Text } from "@earendil-works/pi-tui";

const ENTRY = "pi-explanation";
const STATUS = "pi-explanation";

type Block = {
  category: "HARNESS" | "CONTEXT" | "MODEL" | "TOOL" | "ACTION" | "ERROR";
  title: string;
  summary: string;
  details?: string[];
  observed?: boolean;
};

function oneLine(value: unknown, limit = 180): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return (text ?? String(value)).replace(/\s+/g, " ").slice(0, limit);
}

function clipped(value: unknown, limit = 50): string {
  const text = oneLine(value, Number.MAX_SAFE_INTEGER);
  return text.length > limit ? `${text.slice(0, limit)}...` : text;
}

function messageText(message: any): string {
  if (typeof message?.content === "string") return message.content;
  if (!Array.isArray(message?.content)) return "";
  return message.content
    .filter((part: any) => part?.type === "text")
    .map((part: any) => part.text)
    .join("\n");
}

export default function (pi: ExtensionAPI) {
  let enabled = false;
  let requestNumber = 0;

  const emit = (block: Block) => {
    if (!enabled) return;
    pi.appendEntry<Block>(ENTRY, block);
  };

  pi.registerEntryRenderer<Block>(ENTRY, (entry, { expanded, keyHint }, theme) => {
    const data = entry.data;
    if (!data) return new Text(theme.fg("accent", "▌ EXPLAIN · Empty event"), 0, 0);
    const marker = theme.fg("accent", "▌ EXPLAIN");
    const category = theme.fg("accent", theme.bold(data.category));
    const box = new Box(1, 0, (text) => theme.bg("customMessageBg", text));
    box.addChild(new Text(`${marker}  ${category} · ${theme.bold(data.title)}  ${theme.fg("muted", data.summary)}` +
      (expanded ? "" : ` ${theme.fg("dim", `(${keyHint("app.tools.expand", "details")})`)}`), 0, 0));
    if (expanded) {
      (data.details ?? []).forEach((detail, index, details) => {
        const previous = details[index - 1];
        if (index > 0 && !detail.startsWith("* ") && !previous?.startsWith("* ")) {
          box.addChild(new Text("", 0, 0));
        }
        box.addChild(new Text(theme.fg("dim", `  ${detail}`), 0, 0));
      });
      if (data.observed === false) {
        if (data.details?.length) box.addChild(new Text("", 0, 0));
        box.addChild(new Text(theme.fg("warning", "  Inference, not directly observed by Pi's public extension events."), 0, 0));
      }
    }
    return box;
  });

  pi.registerCommand("explanation", {
    description: "Toggle chronological Pi agent-loop explanation blocks",
    handler: async (_args, ctx) => {
      enabled = !enabled;
      ctx.ui.setStatus(STATUS, enabled ? "EXPLAIN on" : undefined);
      ctx.ui.notify(`Explanation blocks ${enabled ? "enabled" : "disabled"}`, "info");
    },
  });

  pi.on("session_start", (_event, ctx) => {
    enabled = false;
    ctx.ui.setStatus(STATUS, undefined);
    emit({ category: "HARNESS", title: "Session started", summary: `Pi · ${ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "model not selected"}`, details: [
      `Mode: ${ctx.mode}; session: ${ctx.sessionManager.getSessionFile() ?? "ephemeral"}`,
      "This extension observes public lifecycle events; it does not change prompts, tools, or agent decisions.",
    ] });
  });

  pi.on("input", (event) => {
    emit({ category: "ACTION", title: "User input", summary: oneLine(event.text, 220), details: [
      `Input source: ${event.source}${event.streamingBehavior ? ` · delivery: ${event.streamingBehavior}` : ""}`,
      "Observed before Pi expands skills and prompt templates.",
    ] });
  });

  pi.on("before_agent_start", (event, ctx) => {
    const options = event.systemPromptOptions;
    const skills = options?.skills ?? [];
    const files = options?.contextFiles ?? [];
    const tools = pi.getAllTools();
    const active = new Set(pi.getActiveTools());
    const model = ctx.model;
    emit({ category: "CONTEXT", title: "Context initialized", summary: `${files.length} instruction/context file(s) · ${skills.length} skill(s) · ${active.size} active tool(s)`, details: [
      `Harness: Pi; model: ${model ? `${model.provider}/${model.id}` : "unknown"}; thinking: ${pi.getThinkingLevel() ?? "unknown"}`,
      `Instruction/context files (${files.length}):`,
      ...(files.length ? files.map((file: any) => `* ${typeof file === "string" ? file : file.path ?? file.name ?? oneLine(file, 100)}`) : ["* none reported"]),
      `Skills available/loaded in prompt (${skills.length}):`,
      ...(skills.length ? skills.map((skill: any) => `* ${skill.name ?? skill.filePath ?? "skill"}${skill.description ? ` — ${clipped(skill.description)}` : ""}`) : ["* none reported"]),
      `Tools (${tools.length}):`,
      ...(tools.length ? tools.map((tool: any) => `* ${active.has(tool.name) ? "active" : "available"} ${tool.name}${tool.description ? ` — ${clipped(tool.description)}` : ""}`) : ["* none reported"]),
      `Sandbox: not exposed by Pi's public extension API; no restriction is inferred.`,
      `Starting input: ${oneLine(event.messageType === "user" ? event.prompt : messageText(event.message), 300)}`,
    ] });
    if (event.messageType === "user") {
      const skill = event.prompt.match(/^\s*\/skill:([^\s]+)/);
      if (skill) emit({ category: "CONTEXT", title: "Skill requested", summary: skill[1], details: ["Observed the user's skill command; public events do not report the skill loader's complete activation rationale."], observed: false });
    }
  });

  pi.on("context", (event, ctx) => {
    requestNumber += 1;
    const counts = event.messages.reduce((acc: Record<string, number>, message: any) => {
      const type = message.role ?? message.customType ?? "other";
      acc[type] = (acc[type] ?? 0) + 1;
      return acc;
    }, {});
    emit({ category: "CONTEXT", title: `Context sent · request ${requestNumber}`, summary: `${event.messages.length} conversation message(s)`, details: [
      `Message types: ${Object.entries(counts).map(([type, count]) => `${type}: ${count}`).join(", ") || "none"}`,
      `Approximate visible text: ${event.messages.reduce((n: number, message: any) => n + messageText(message).length, 0).toLocaleString()} characters; context usage: ${formatContextUsage(ctx.getContextUsage())}.`,
      "Context event is observed before the provider call; Pi may add system prompt/tool declarations afterward.",
    ] });
  });

  pi.on("turn_start", (event) => {
    emit({ category: "MODEL", title: "LLM request", summary: `Turn ${event.turnIndex + 1}`, details: ["Pi is beginning a model request."] });
  });

  pi.on("message_end", (event) => {
    const message = event.message as any;
    if (message.role !== "assistant") return;
    const calls = message.content?.filter?.((part: any) => part.type === "toolCall") ?? [];
    const thinking = message.content?.filter?.((part: any) => part.type === "thinking").map((part: any) => part.thinking ?? part.text).filter(Boolean) ?? [];
    emit({ category: "MODEL", title: calls.length ? "LLM response · tool request" : "LLM response", summary: `${message.provider ?? "provider"}/${message.model ?? "model"}${message.stopReason ? ` · ${message.stopReason}` : ""}`, details: [
      calls.length ? `Requested tools: ${calls.map((call: any) => call.name).join(", ")}` : `Response: ${oneLine(messageText(message), 500) || "no text content"}`,
      ...(thinking.length ? [`Planning/thinking content observed (${thinking.reduce((n: number, text: string) => n + text.length, 0)} characters); not interpreted as a complete explanation of model decisions.`] : []),
      ...(message.usage ? [`Usage: input ${message.usage.input ?? "?"}, output ${message.usage.output ?? "?"}, cache read ${message.usage.cacheRead ?? "?"}; context window ${ctxUsage(message)}`] : []),
    ] });
  });

  pi.on("tool_execution_start", (event) => {
    emit({ category: "TOOL", title: "Tool execution started", summary: event.toolName, details: [
      `Call: ${event.toolCallId}${event.parentToolCallId ? ` · parent ${event.parentToolCallId}` : ""}`,
      `Input: ${oneLine(event.args, 500)}`,
      "Tool selection came from the assistant response; execution is an observed harness event.",
    ] });
  });

  pi.on("tool_execution_end", (event) => {
    const result = event.result as any;
    emit({ category: result?.isError ? "ERROR" : "ACTION", title: result?.isError ? "Tool failed" : "Tool completed", summary: `${event.toolName}${event.durationMs == null ? "" : ` · ${event.durationMs} ms`}`, details: [
      `Call: ${event.toolCallId}; success: ${!result?.isError}`,
      `Result: ${oneLine(result?.content?.map?.((part: any) => part.text ?? "[non-text content]").join(" ") ?? result, 500)}`,
    ] });
  });

  pi.on("tool_result", (event) => {
    if (event.isError) emit({ category: "ERROR", title: "Tool result error", summary: event.toolName, details: [oneLine(event.content, 500)] });
  });

  pi.on("agent_end", (event) => {
    emit({ category: "HARNESS", title: "Agent run ended", summary: event.aborted ? "aborted" : "run complete", details: ["A run ending does not necessarily mean the agent is idle; retries or queued work may follow."] });
  });

  pi.on("agent_settled", (event) => {
    emit({ category: "HARNESS", title: "Agent loop finished", summary: event.aborted ? "aborted" : "settled", details: [event.aborted ? "The run was aborted." : "Pi reports no automatic continuation is pending."] });
  });

  pi.on("model_select", (event) => {
    emit({ category: "HARNESS", title: "Model changed", summary: `${event.model.provider}/${event.model.id}`, details: [`Source: ${event.source}`] });
  });

  pi.on("thinking_level_select", (event) => {
    emit({ category: "HARNESS", title: "Thinking level changed", summary: `${event.previousLevel} → ${event.level}` });
  });

  pi.on("session_compact", (event) => {
    emit({ category: "CONTEXT", title: "Context compacted", summary: event.reason, details: [
      `Summary saved as a compaction entry; automatic retry: ${event.willRetry ? "yes" : "no"}.`,
      "Compaction reduces prior conversation context to make room for further work.",
    ] });
  });

  pi.on("session_compact_failed", (event) => {
    emit({ category: "ERROR", title: "Context compaction failed", summary: event.reason, details: [event.errorMessage ?? (event.aborted ? "Compaction aborted." : "No error details provided."), `Automatic retry: ${event.willRetry ? "yes" : "no"}.`] });
  });
}

function formatContextUsage(usage: { tokens: number | null; contextWindow: number; percent: number | null } | undefined): string {
  if (!usage) return "not reported";
  if (usage.percent != null) return `${usage.tokens ?? "?"}/${usage.contextWindow} tokens (${usage.percent.toFixed(1)}%)`;
  return `${usage.tokens ?? "unknown"}/${usage.contextWindow} tokens`;
}

function ctxUsage(message: any): string {
  return message.usage?.totalTokens != null ? String(message.usage.totalTokens) : "not reported";
}
