---
name: factory
description: Start a read-only dashboard of what is running where in Orca and what needs you, served on your tailnet so it opens on your phone. Invoke with /factory to start it (or get the link to the running one), /factory stop to stop it.
disable-model-invocation: true
---

# Factory

One page answers "what's going on where, and what needs me?" across every Orca worktree. It reads Orca afresh on each request and refreshes itself every 10 seconds. It changes nothing: the server answers only GET.

`<skill dir>` is the folder holding this SKILL.md. Needs `node` and the `orca` CLI. Tailscale (MagicDNS and HTTPS certificates on) puts it on the tailnet; without it the page is only on this machine.

## Start

Run `node <skill dir>/factory.mjs start`. It reuses a running server, so running it again is safe; the server restarts itself when its code changes. Give the human the URL it prints, and any line before it that explains why the page is only on this machine.

## Stop

On `/factory stop`, run `node <skill dir>/factory.mjs stop` and say it stopped.

## What the page shows

A kanban board with four columns. On a phone they become tabs with counts. Each card names the repo and worktree. Tapping it opens a detail with its PR, its issue, its guided-review page when one is up, and one action. Every action is a link or a copy to the clipboard. `?repo=<name>` filters the board to one repo.

| Column | Shows |
|---|---|
| **Waiting on you** | An agent waiting on input, an unanswered worker question in the orchestration inbox, a hands-free question waiting; headed by the question, longest wait first |
| **Ready for review** | A draft PR with all checks passed |
| **Working** | Each working agent: its task, its last message, and its PR with checks; failing checks first |
| **Done, tidy up** | Worktrees whose PR is merged or closed |

It is served at `https://<this machine>.<tailnet>.ts.net:8477/` (local port 18477). If another `tailscale serve` already holds 8477, start leaves it alone and serves on this machine only.
