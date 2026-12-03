# Source and review record

A saved copy of the Impeccable design skill, kept here so it stays available
even if the upstream repository changes or is removed.

- Upstream: https://github.com/pbakaus/impeccable (Apache License 2.0, see LICENSE and NOTICE.md)
- Copied from: `.claude/skills/impeccable` at commit `69b9fe284c5f6566bb6766bb6c87e6ee12ea0ce5`
- Skill version: 4.13.1 (engine 0.1.35)
- Copied on: 2026-12-03

## Reviewed before saving
- Instruction files, launcher and browser helper scripts read in full or pattern-scanned:
  no hidden Unicode, no injected instructions, no credential or network exfiltration;
  the live-browser helper talks to localhost only.
- `scripts/impeccable` downloads a compiled engine from the project's GitHub releases
  and verifies it against `scripts/engine-checksums.txt` before running it.

## Deliberately not included
- The compiled engine binary (not downloaded; the skill has a documented fallback that
  reads PRODUCT.md and DESIGN.md directly).
- The upstream Claude Code hooks (`.claude/settings.json`): nothing runs automatically.

## If the engine is ever run
- Do not sign in to the Impeccable account; account sync is the only path that uploads.
- Set `IMPECCABLE_NO_TELEMETRY=1` and `DO_NOT_TRACK=1` first to turn off anonymous usage pings.
