---
name: factory
description: Start a read-only dashboard of what is running where in Orca and what needs you, served on this machine or your tailnet so it opens on your phone. Invoke with /factory to start it (or get the link to the running one), /factory stop to stop it.
disable-model-invocation: true
---

# Factory

One page answers "what's going on where, and what needs me?" across every Orca worktree. It reads Orca afresh on each request and refreshes itself every 10 seconds. It changes nothing: the server answers only GET.

`<skill dir>` is the folder holding this SKILL.md. Needs `node` and the `orca` CLI: Factory is a view of Orca, so it is for Orca users. It asks no tracker or forge itself; epics come from a file the other skills keep. Tailscale (MagicDNS and HTTPS certificates on) puts it on the tailnet; without it the page is only on this machine.

## Start

Run `node <skill dir>/factory.mjs start`. It reuses a running server, so running it again is safe; the server restarts itself when its code changes. Give the human the URL it prints, and any line before it that explains why the page is only on this machine.

When it prints `NO_BOARD_SET`, ask the human once for a link to their project board, in whatever tracker they use (a GitHub project, a Jira board, a Linear view), or whether they want none. Then run `node <skill dir>/factory.mjs start --board <link>`, or `--board none`. The page links that board in its header; it is kept for later starts, and the same flag changes it.

## Stop

On `/factory stop`, run `node <skill dir>/factory.mjs stop` and say it stopped.

## What the page shows

A header with a tab per running page (Board, Reviews, Hands-free) and what waits on you there, a summary row of counts, then a kanban board with four columns: four across from 1040px, two down to 720px, one below that. Each card names the repo and worktree. Tapping it opens a detail with its PR, its ticket, its guided-review page when one is up, and one action. Every action is a link or a copy to the clipboard. `?repo=<name>` filters the board to one repo.

| Column | Shows |
|---|---|
| **Waiting on you** | An agent waiting on input, an unanswered worker question in the orchestration inbox, a hands-free question waiting, an epic whose next slice is due; headed by the question, longest wait first |
| **Ready for review** | A draft PR with all checks passed |
| **Working** | Each working agent: its task, its last message, and its PR with checks. An agent with no activity for 60 minutes is tagged **Stale**; stale first, then failing checks |
| **Done, tidy up** | Worktrees whose PR is merged or closed |

Epics come from `$FACTORY_HOME/epics.json` (default `~/.factory/epics.json`), a list that `to-epics`, `refine`, and `ship` keep when it exists, whatever tracker the epics live in:

```json
[{"id": "PROJ-12", "title": "", "url": "", "repo": "app", "next": "Slice 2: Export", "building": "<PR URL> or true", "done": false}]
```

An epic is due when it is not `done` and no slice is being built: `building` is unset, or names a PR that Orca shows merged or closed, or no longer shows at all. `true` means a build started before its PR was opened. Its card reads "<next> of <id> is next" and links the epic. Epic cards sort after everything that is waiting. To start the file, create it as `[]`; update an entry by hand when an epic changes outside these skills.

It is served at `https://<this machine>.<tailnet>.ts.net:8477/` (local port 18477). If another `tailscale serve` already holds 8477, start leaves it alone and serves on this machine only.
