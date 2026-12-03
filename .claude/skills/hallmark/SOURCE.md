# Source and review record

A saved copy of the Hallmark design skill, kept so it stays available even if the
upstream repository changes or is removed.

- Upstream: https://github.com/Nutlope/hallmark (MIT License, see LICENSE)
- Copied from: `skills/hallmark` at commit `04977e15f3dfd6ee4b74c887dac3eb52665d6c92`
- Skill version: 2.0.0
- Copied on: 2026-12-03
- Copied the same files the project's own installer copies (SKILL.md, LICENSE,
  references, scripts, agents), without the test fixtures.

## Reviewed before saving
- SKILL.md and references scanned for injected instructions and risky commands: none.
  The only invisible character is a zero-width joiner inside an emoji-matching regex in sloplint.mjs.
- Scripts read for network, process and file access:
  - sloplint.mjs, sloplint-render.mjs, refcheck.mjs: local analysis only, no network.
  - theme.mjs: `photos --save` downloads only from upload.wikimedia.org.
  - imagegen.mjs: sends the image prompt to api.together.xyz, and only when TOGETHER_API_KEY is set.
  - capture.mjs, picture.mjs, sloplint-render.mjs: drive a local headless Chrome through puppeteer-core.
  - install.mjs and install-hook.mjs write only to skill folders and, when asked, to a settings.json.

## Not done
- No hook installed (install-hook.mjs was not run). Nothing runs automatically.
- Do not set TOGETHER_API_KEY, so project text is never sent to an outside image service.
