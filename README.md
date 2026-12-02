# pi-explanation

A Pi extension that makes the agent loop visible as chronological, expandable **▌ EXPLAIN** blocks in the chat. The blocks use the theme accent (blue in many themes), are persisted as TUI-only session entries, and are not added to the model's conversation. The extension observes events only: it does not change prompts, tool calls, results, or agent decisions.

## Install

Install this directory as a Pi package, or copy `extension.ts` into `.pi/extensions/` (or `~/.pi/agent/extensions/`). For local development, run Pi with `pi -e ./extension.ts` from this repository.

Explanation mode starts disabled each session. Use `/explanation` to toggle future blocks on or off; turn it on when you want to see blocks. Existing entries remain in the session.

## What it shows

- Session startup and the active model/thinking level.
- Context initialization: reported instruction files, skills, tools, and the user's starting input.
- Before each model request: conversation message counts and approximate visible-text size.
- Assistant responses, requested tools, observable thinking-block presence, and reported usage.
- Tool execution inputs/results, errors, and durations.
- Agent-run completion, settlement, and context compaction.

Expand a block with Pi's normal tool/message expand shortcut to see details. Blocks are observation records, not generated summaries. Text marked as inference is not guaranteed by a public lifecycle event.

## Limits

Pi's public extension API does not expose sandbox permission details, an exact token count at the `context` event, or a complete skill activation rationale. The extension says when these facts are unavailable instead of inventing them. Skills and context files are reported from `before_agent_start` system-prompt options; skill requests are separately noted when a `/skill:name` input is directly observed. Provider-level request internals are not captured. Tool inputs/results may contain sensitive project data, so use the extension only in trusted projects and sessions.
