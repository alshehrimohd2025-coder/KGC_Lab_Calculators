# Source and review record

A saved copy of the Uiverse "galaxy" collection (3,802 ready-made UI elements: buttons, cards,
checkboxes, forms, inputs, loaders, notifications, patterns, radio buttons, toggles, tooltips),
kept so it stays available even if the upstream repository changes or is removed.

- Upstream: https://github.com/uiverse-io/galaxy (MIT License, see LICENSE; attribution to the
  original creator and Uiverse.io is appreciated, each file names its author in a comment)
- Archive: `galaxy-adbd2adde0a299a3956ea288fb444ec01891ca41.tar.gz` (upstream commit `adbd2adde0a299a3956ea288fb444ec01891ca41`)
- Copied on: 2026-12-03
- This is a collection of snippets, not a skill, so it is stored compressed and is not loaded.

## Use
    mkdir -p /tmp/galaxy && tar -xzf galaxy-adbd2adde0a299a3956ea288fb444ec01891ca41.tar.gz -C /tmp/galaxy
    grep -rli "Tags:.*toggle" /tmp/galaxy | head        # each file has a "Tags:" comment
Each file is plain HTML plus a <style> block. Check the look at the site's own sizes, right-to-left
layout and colors before using one, and keep the author credit comment.

## Reviewed before saving
- All 3,802 HTML files: no script tags, no JavaScript calls (eval, fetch, storage, cookies), no
  hidden instructions. The only invisible characters are a left-to-right mark, a zero-width space
  and an emoji joiner.
- Links are ordinary social links inside some cards. Three files load a remote image
  (a placeholder image service and a design-tool image); replace them before use.
- 38 files contain a form element with an empty action; none submit anywhere.
