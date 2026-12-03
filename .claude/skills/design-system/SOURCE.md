# Source and review record

A saved copy of the `design-system` skill from the UI UX Pro Max project, kept so it stays
available even if the upstream repository changes or is removed.

- Upstream: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (MIT License, see LICENSE)
- Copied from: `.claude/skills/design-system` at commit `9ef93c0d87e466c23a5352ca0bc59f10c5fcca9f`
- Project version: 2.15.0
- Copied on: 2026-12-03
- The same upstream commit also supplies these sibling skills: banner-design brand design design-system slides ui-styling ui-ux-pro-max

## Reviewed before saving
- Every SKILL.md and reference file scanned for injected instructions, hidden Unicode and
  risky commands: none found.
- Python and Node scripts read for network, process and secret access:
  - ui-ux-pro-max: local search over bundled CSV data, no network.
  - design (logo, icon, corporate-identity generators): call Google Gemini, Atlas Cloud,
    MuAPI or UberLLM image APIs, and only when the matching API key is set. They read keys
    from the environment or from ~/.claude/.env and ~/.claude/skills/.env.
  - design-system/fetch-background.py: builds Pexels search links and image URLs.
  - ui-styling/shadcn_add.py: runs the shadcn command-line tool in a project on request.
  - brand and design-system scripts: local file processing and calls to sibling Node scripts.

## Not done
- No API key was created or stored. Do not set one: generating images sends the prompt, which
  may describe the plant or site, to an outside service.
- No hooks were installed; nothing runs automatically.
