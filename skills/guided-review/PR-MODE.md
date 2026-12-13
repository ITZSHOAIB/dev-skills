# PR mode

Someone else's PR, on any forge: GitHub, GitLab, Bitbucket, Azure DevOps, or another (a PR is whatever the forge calls a change request). Reach it with whatever CLI, API, or connector this environment has; this file names what to read, not the commands. The human hands the approved findings back to its implementor from the page. Cost discipline: one diff read, a few targeted reads, one small JSON file.

## Gather

- First run `node <skill dir>/clean.mjs`. It removes self-mode reviews whose branch is gone, and prints `PR <slug> <url>` for each stored PR review. Look up each of those PRs' state once; run `node <skill dir>/clean.mjs remove <slug>...` for the merged ones (and the closed ones when the human asks).
- From the forge, once each: the PR's title, body, URL, head branch and commit, base branch, changed files with additions and deletions, its earlier reviews and comments, its line comments (the `history` lens uses them), and its checks. A failing check becomes a finding only with a scenario that ties it to this diff; otherwise it stays in `ci.note`.
- Set `round` to the number of fix files this PR already has (`reviews/<slug>.fix-<n>.json` in the skill folder; the slug is `<owner>-<repo>-pr-<n>`) + 1. With none, this is a first review; otherwise see Re-review.
- Linked tickets: the title and body of each ticket the body closes or references, at most three, from whatever tracker holds them.
- Test in a throwaway **worktree**, so the human's checkout is untouched. In the human's clone of the repo (the current directory when it is one; otherwise a partial clone, `--filter=blob:none`, into scratch), fetch the PR's head into a local branch `guided-review/pr-<n>` (the head branch itself, or the forge's PR ref such as `pull/<n>/head` or `merge-requests/<n>/head`), then:

  ```sh
  git worktree add <scratch>/pr-<n> guided-review/pr-<n>
  ```

  Install with the repo's lockfile command if the tests need it, then run the narrowest test command from `AGENTS.md` or `package.json` there. Lenses read code from this worktree.

## Re-review

When the PR has an earlier fix file, take the latest one, R, and:

- Review only the commits since R's `sha`: in the worktree, `git diff <sha> HEAD` is the diff, and the changed-file list and `shape` come from it. If `git merge-base --is-ancestor <sha> HEAD` fails (the branch was rebased), review the whole PR and say so in `verified`.
- Check every item in R's `items`. The implementor's answer to each is in R's `replies` (written by `/ship`), or, when someone else fixed it, in the PR's comments. Each item needs a reply and, unless the reply gives a reason it did not change, a real fix in the new commits. An item with no reply, or a reply claiming a fix the code does not hold, is a finding at the item's `where` with `raised` set to `round <R's round>`.
- Add one `claims` entry per item of R, before the linked-ticket items: `claim` is `R<round>/F1`, `note` is the reply and where the fix holds.

Done when each changed file is read, the PR body's test claims are checked against the one command run, and, where the body has them, its other claims are checked against the diff: the Summary shape, Special things to note, and Merge Danger (door and blast radius).

## Claims

A claim the diff contradicts, with a scenario, is a finding; a claim too vague to check is a question. What Special things to note lists as deliberately left out is not a defect.

Each acceptance item of a ticket the PR closes is also a claim, and must hold at the PR head. A missing item is a finding when it has a scenario, and a question otherwise.

`claims` has one entry per claim the PR body makes, in this order: Tests, Summary, Special things to note, Merge Danger. Leave out sections the body does not have. Linked-ticket items come last, one entry each: `claim` is just the ticket's reference, such as `#42` or `PROJ-12` (it renders unwrapped), and `note` is the item plus where it holds, e.g. `docs page updated: website/artifacts.md (this PR)`. Record every claim you checked, so the page shows the check ran even when everything matches.

## Hand off

1. Remove the worktree, one command at a time so a failure skips nothing: `git worktree remove --force <scratch>/pr-<n>`; `rm -rf <scratch>/pr-<n>` if the folder is still there (installed dependencies can hold it); `git worktree prune`; `git branch -D guided-review/pr-<n>`.
2. When `$ORCA_CHAT_SCRATCH_DIR` is set, show the page with `::orca-visual{file="<slug>.html" title="Review PR <n>"}` on its own line.
3. Run `node <skill dir>/guided-review.mjs start`. It starts the review server, or reuses the running one, and prints its address: `https://<machine>.<tailnet>.ts.net:8475/` on the tailnet, or `http://127.0.0.1:18475/` with a line saying why it is only on this machine. Give that address with `#<slug>` after it, which opens the review in the inbox. If it says port 18475 is taken, tell the human so. The server shows an inbox of every stored review at `/`, grouped by what each needs from the human, binds 127.0.0.1 only (`tailscale serve` puts it on the tailnet), restarts itself when its code changes, and stays up until the human asks you to stop it with `node <skill dir>/guided-review.mjs stop`. Send to implementor works only from the page the server serves, not from an inline copy.
4. One line each for the top two or three findings, and one line naming the lenses that ran.
5. Wait for the hand-off. It prints the fix file's path once the human presses **Send to implementor**, which needs every finding decided and one approved. Reading the page takes the human a while, so when your agent can run a command in the background and wake you when it ends, run `node <skill dir>/guided-review.mjs wait <slug> --for 120` that way, so the wait costs no turns. Otherwise run it without `--for` in the foreground; it prints `NO_HANDOFF_YET <slug>` after about 4 minutes, and you run it again. On a `NO_HANDOFF_YET` from the long wait, start it once more. Stop waiting when the human says so in chat.
6. Deliver it. With `--implementor`, send that agent session the message `/ship <fix file path>` with whatever this environment has for messaging another session (for `orca:<session id>`, the `orca` CLI). Without one, or when it cannot be reached, give the human that line to hand to whoever implements the PR. Say where it went.

The fix file holds the approved findings with the human's notes and answers, the PR's URL, branch, and reviewed commit, the round, and the check commands. `/ship <fix file>` fixes them and writes its replies into the same file, and the next `/guided-review` on the PR is a re-review. Nothing is posted to the forge: no review, no comment. The human can still copy the prompt from the page instead, for an implementor outside this machine. A shareable link beyond the tailnet means a hosted copy, and only when asked.
