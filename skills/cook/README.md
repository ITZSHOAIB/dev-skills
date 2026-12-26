# 🔥 Cook

> One ticket in, one reviewed PR out.

It used to be called `ship`: [why it changed](#renamed-from-ship).

```text
/cook #42
/cook docs/specs/webhooks.md
/cook "rate-limit the export endpoint" --no-pr
```

1. **Claim and read.** Assigns the ticket to you (stops if someone else has it) and turns it into checkable acceptance items. For an epic's slice, it reads only the slice and the epic's Decisions.
2. **Grill** you on open decisions, once. This is the only time it asks.
3. **Build** test-first on its own branch: every item's test goes red before any code.
4. **Check** locally, then run the [hard-limit gate](#hard-limits).
5. **Open a draft PR** (with before and after [screenshots](#screenshots) for a UI change), then **review it** headless on another model, up to 3 rounds, fixing what holds. Each round is recorded in the PR body.
6. **Clean round:** the PR is marked ready for you. **Anything needing a decision:** it stays a draft with **Needs you** in the body.

It never approves or merges. Paste findings from your own `/guided-review` and it fixes them on the PR.

**Needs** `git`, a forge CLI (`gh` for GitHub), and [`guided-review`](../guided-review/README.md) for the review loop.

## The reviewer

Set `COOK_REVIEWER` to a one-shot command on a different model, allowed only to read, write its output, and run git, the forge CLI and your tests:

```sh
COOK_REVIEWER='claude -p --model claude-sonnet-5-5 --permission-mode dontAsk --allowedTools="Read,Grep,Glob,Write,Bash(cd:*),Bash(git:*),Bash(gh:*),Bash(node --test:*)"'
```

Keep the `=` after `--allowedTools`. On Windows add the same entries as `PowerShell(…)`, and run with `MSYS_NO_PATHCONV=1` from Git Bash. Unset, it uses a fresh subagent. Quotes inside the value are fine: cook runs it through `eval`, and on Windows it reads your current user setting, so a change needs no app restart.

## Screenshots

For a UI change, the PR body gets before and after shots of each page, desktop and phone, and the accessibility result. Declare the UI in `AGENTS.md` (read from the base branch):

````markdown
```cook-screenshots
when: src/**/*.astro, src/**/*.css
start: pnpm dev --port 4321
url: http://localhost:4321
pages: /, /shows/chernobyl/
setup: pnpm catalogue:pull
a11y: pnpm a11y
```
````

`when` decides what counts as a UI change; `setup` runs after install, for generated data a fresh worktree lacks; the shots come from the repo's own Playwright and live on an orphan `cook-shots` branch, never merged. A failing `a11y` is a red check. Without the block, cook skips this.

## Merge gate

The skill says it never merges; in Claude Code, make that a rule the harness enforces, in `~/.claude/settings.json`:

```json
{ "permissions": { "deny": [
  "Bash(gh pr merge*)", "Bash(gh api *pulls/*/merge*)",
  "Bash(git push * main)", "Bash(git push * main *)", "Bash(git push *:main)", "Bash(git push *:main *)"
] } }
```

## Hard limits

Before pushing, `limits.mjs` measures the real diff and stops at:

| | |
|---|---|
| **Size** | 25 files or 600 lines (tests, fixtures, lockfiles, `dist/`, snapshots and generated files don't count) |
| **Paths only you change** | migrations, auth, permissions, payments, secrets, CI and infra |
| **Dependencies** | any change the grill didn't agree to |

A repo raises them in its `AGENTS.md`. The gate reads this block from the base branch, so a slice can't raise its own limits:

````markdown
```cook-limits
lines: 800
allow-paths: src/bridge/**
```
````

## Renamed from ship

This skill was `/ship` until December 2026. Claude Code now has [its own `/ship`](https://code.claude.com/docs/en/ship-command), which gets a change you already made ready to merge, and it reserves the name. Where that command is available, Claude Code [doesn't load a skill of yours](https://code.claude.com/docs/en/skills#resolve-skills-that-share-a-name) called `ship`, so typing `/ship #42` ran theirs. `cook` is the step's name in [the kitchen line](../../README.md#the-kitchen-line).

**If you installed `ship`:** install again with `npx skills add ITZSHOAIB/dev-skills -g`, remove the old one with `npx skills remove ship -g`, and type `/cook`. Your settings keep working: `SHIP_REVIEWER` and the `ship-limits` and `ship-screenshots` blocks are still read, and the new names are `COOK_REVIEWER`, `cook-limits` and `cook-screenshots`. New screenshots go to a `cook-shots` branch; keep `ship-shots`, since older PRs link to it.

**To keep the name `/ship` for a skill of your own,** Claude Code has [a setting that turns its version off](https://code.claude.com/docs/en/ship-command-troubleshooting#keep-a-custom-%2Fship-or-%2Fsteward-without-renaming).
