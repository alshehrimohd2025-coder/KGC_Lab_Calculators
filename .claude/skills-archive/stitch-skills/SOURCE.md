# Source and review record

A saved copy of the Google Stitch skills, kept so they stay available even if the upstream
repository changes or is removed.

- Upstream: https://github.com/google-labs-code/stitch-skills (Apache License 2.0, see LICENSE)
- Copied from: `plugins/` at commit `347cd50212b2a293fadb84f106f5f5b79fabf4d8`
- Copied on: 2026-12-03
- 16 skills in three plugins: stitch-design, stitch-build, stitch-utilities

## Stored here, not active
These skills need the Stitch MCP server (https://stitch.googleapis.com/mcp) and a Stitch API key,
neither of which is set up. They are kept in `.claude/skills-archive/`, which is not loaded, so
they do not add noise to every session. To use one, copy its folder
(`plugins/<plugin>/skills/<name>`) to `.claude/skills/<name>` after connecting the MCP server.

## Changed from upstream
- Removed the `allowed-tools` block from every SKILL.md. Upstream pre-approves unrestricted
  Bash, Read, Write and web_fetch plus every Stitch MCP tool; this copy keeps the normal prompts.

## Reviewed before saving
- Skill files and scripts scanned for hidden Unicode, injected instructions and risky commands: none.
- No MCP server config, hook or install-time script is shipped.
- upload_to_stitch.py sends a file and an API key only to stitch.googleapis.com over https, refuses
  other hosts and credentials in the URL, and does not follow redirects.
- fetch-stitch.sh and download-stitch-asset.sh accept https URLs only.
- extract-live-url.mjs opens any http(s) page in headless Chrome (puppeteer, not bundled).
- No key was created or stored. Do not paste a Stitch key into chat.
