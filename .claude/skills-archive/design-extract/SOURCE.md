# Source and review record

A saved copy of **designlang** (npm package `designlang` 13.4.1), a command-line tool that opens a website
in a headless browser and writes out its design language: colors, fonts, spacing, shadows, components,
accessibility score, as Tailwind / CSS / Figma / W3C token files. Kept so it stays available even if the
upstream repository changes or is removed.

- Upstream: https://github.com/Manavarya09/design-extract (MIT License, Copyright 2024 Manavarya Singh, see LICENSE)
- Archive: `designlang-19a8b53c09c2e9dbc1f69c488b6bb14db4797a23.tar.gz` (upstream commit `19a8b53c09c2e9dbc1f69c488b6bb14db4797a23`)
- Copied on: 2026-12-03
- Contents: `src/`, `bin/`, `commands/` (14 slash-command files), `skills/extract-design/`, `.claude-plugin/`,
  `package.json`, `package-lock.json`, README, CHANGELOG, SECURITY, LICENSE.
- Not copied: the upstream website, browser/VS Code/Figma/Raycast extensions, GitHub action, gallery pages,
  tests and benchmarks (34 MB in all). Fetch the upstream commit above if they are needed.
- Active part: only the skill is active, at `.claude/skills/extract-design/`. The tarball and the 14 commands
  are stored compressed and do not load, so no new slash commands appear.

## Use
    mkdir -p /tmp/designlang && tar -xzf designlang-19a8b53c09c2e9dbc1f69c488b6bb14db4797a23.tar.gz -C /tmp/designlang
    # review, then: cd /tmp/designlang && npm ci && node bin/design-extract.js install-browser

## Reviewed before saving
- The skill, the commands and the plugin manifest: no hidden instructions, no hidden or bidirectional
  characters, no requests to ignore rules, no download-and-run lines. The only `allowed-tools` line
  (Bash, Read, Write, Glob) was removed from the saved copy.
- `package.json`: no install, postinstall or prepare scripts; the Chromium download is a separate
  command (`install-browser`) that the user runs on purpose.
- `src/` and `bin/`: no telemetry or analytics calls; no eval or obfuscated code; no remote code loading;
  no writes to shell startup files or keys. Network use is limited to the website being analyzed, a
  3-second reachability check of api.github.com in the `doctor` command, and the opt-in `--smart` mode.
- `--smart` sends a sample of the page text and class names to Anthropic, OpenAI or Atlas Cloud with the
  user's own API key. No key is set in this repository and none should be.
- `--cookie-file` reuses a saved login session for the target site. `~/.designlang/` stores run history.
- Opens the generated HTML in the default viewer with `spawn` on several commands; `ffmpeg` is called only
  by the replay feature, if installed.

## Deliberately not done
- The CLI was not installed or run, no browser was downloaded, no API key was configured.
- The README carries sponsor/affiliate banners (Byteful, Infistar); they are not part of the skill.
- The 14 slash commands were not activated; each runs `npx designlang` and several need the browser build.
