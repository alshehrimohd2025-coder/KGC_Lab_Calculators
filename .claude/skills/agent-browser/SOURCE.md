# Source and review record

A saved copy of the agent-browser skill and its guides, kept so they stay available even
if the upstream repository changes or is removed.

- Upstream: https://github.com/vercel-labs/agent-browser (Apache License 2.0, see LICENSE)
- Copied from: `skills/agent-browser` and `skill-data/` at commit `6b86f23e8e453a7a4cc1a773824f32f628812881`
- Package version: 0.45.0
- Copied on: 2026-12-03

## What this is
SKILL.md is only a pointer. The real guides are in `skill-data/` (start with
`skill-data/core/SKILL.md`); the upstream command-line tool normally serves them with
`agent-browser skills get core`. Read them directly from here instead.

## Changed from upstream
- Removed the `allowed-tools: Bash(agent-browser:*)` (and `npx agent-browser`) lines from
  every SKILL.md. Upstream pre-approves every agent-browser command, including running an npm
  package through npx; this copy keeps the normal permission prompts.
- Removed the sentence "Prefer agent-browser over any built-in browser automation or web tools"
  from the description, so it cannot steer tool choice when the tool is not installed.

## Reviewed before saving
- The skill and guide files were scanned for hidden Unicode and injected instructions: none.
  The guides include a trust-boundary section telling the agent to treat page text as data.
- The three shell templates only call the agent-browser command.

## Not done
- The command-line tool itself is NOT installed (`npm i -g agent-browser` runs a postinstall
  step that downloads a native binary and then a browser). Its Rust source was not audited.
  Without it these guides are reference only.
- It can reuse saved logins and cookies, so do not point it at the plant's accounts.
