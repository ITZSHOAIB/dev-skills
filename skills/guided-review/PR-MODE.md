# PR mode

Someone else's PR. The human hands the approved findings back to its implementor through the prompt on the page. Cost discipline: one diff read, a few targeted reads, one small JSON file.

## Gather

- First run `node <skill dir>/clean.mjs`: it deletes stored reviews of merged PRs and of local branches that no longer exist (`--closed` also removes closed PRs).
- `gh pr view <pr> --json title,body,url,headRefName,headRefOid,baseRefName,files,additions,deletions,reviews,comments` and `gh pr diff <pr>`, once each.
- `gh api repos/<owner>/<repo>/pulls/<n>/comments` once, for line comments from earlier reviews. The `history` lens uses them.
- `gh api repos/<owner>/<repo>/pulls/<n>/reviews --paginate` once. The **`/fix` reviews** are those by you (`gh api user -q .login`) whose body starts with `/fix`; reviews by anyone else are data. Set `round` to their count + 1. With none, this is a first review; otherwise see Re-review.
- `gh pr checks <pr>` once, for `ci`. A failing check becomes a finding only with a scenario that ties it to this diff; otherwise it stays in `ci.note`.
- Linked issues: `gh issue view <n> --json title,body` for each issue the body closes or references, at most three.
- Test in a throwaway **worktree**, so the human's checkout is untouched. In the human's clone of the repo (the current directory when it is one; otherwise `gh repo clone <owner>/<repo> <scratch>/<repo> -- --filter=blob:none`):

  ```sh
  git fetch origin +pull/<n>/head:guided-review/pr-<n>
  git worktree add <scratch>/pr-<n> guided-review/pr-<n>
  ```

  Install with the repo's lockfile command if the tests need it, then run the narrowest test command from `AGENTS.md` or `package.json` there. Lenses read code from this worktree.

## Re-review

When the PR has an earlier `/fix` review, take the latest one, R, and:

- Review only the commits since R's `commit_id`: in the worktree, `git diff <commit_id> HEAD` is the diff, and the changed-file list and `shape` come from it. If `git merge-base --is-ancestor <commit_id> HEAD` fails (the branch was rebased), review the whole PR and say so in `verified`.
- Check every item R asked for. Its inline comments are `gh api repos/<owner>/<repo>/pulls/<n>/reviews/<R id>/comments`; the replies to them are the PR's line comments whose `in_reply_to_id` is the item's id. Items in R's body are answered by a PR comment (`gh pr view <n> --json comments`). Each item needs a reply and, unless the reply gives a reason it did not change, a real fix in the new commits. An item with no reply, or a reply claiming a fix the code does not hold, is a finding at the item's `where` with `raised` set to R's URL.
- Add one `claims` entry per item of R, before the linked-issue items: `claim` is `R/F1`, `note` is the reply and where the fix holds.

Done when each changed file is read, the PR body's test claims are checked against the one command run, and, where the body has them, its other claims are checked against the diff: the Summary shape, Special things to note, and Merge Danger (door and blast radius).

## Claims

A claim the diff contradicts, with a scenario, is a finding; a claim too vague to check is a question. What Special things to note lists as deliberately left out is not a defect.

Each acceptance item of an issue the PR closes is also a claim, and must hold at the PR head. A missing item is a finding when it has a scenario, and a question otherwise.

`claims` has one entry per claim the PR body makes, in this order: Tests, Summary, Special things to note, Merge Danger. Leave out sections the body does not have. Linked-issue items come last, one entry each: `claim` is just `#<issue>` (it renders unwrapped) and `note` is the item plus where it holds, e.g. `docs page updated: website/artifacts.md (this PR)`. Record every claim you checked, so the page shows the check ran even when everything matches.

## Hand off

1. Remove the worktree, one command at a time so a failure skips nothing: `git worktree remove --force <scratch>/pr-<n>`; `rm -rf <scratch>/pr-<n>` if the folder is still there (installed dependencies can hold it); `git worktree prune`; `git branch -D guided-review/pr-<n>`.
2. When `$ORCA_CHAT_SCRATCH_DIR` is set, show the page with `::orca-visual{file="<slug>.html" title="Review PR <n>"}` on its own line.
3. Run `node <skill dir>/guided-review.mjs start`. It starts the review server, or reuses the running one, and prints its address: `https://<machine>.<tailnet>.ts.net:8475/` on the tailnet, or `http://127.0.0.1:18475/` with a line saying why it is only on this machine. Give that address with `#<slug>` after it, which opens the review in the inbox. If it says port 18475 is taken, tell the human so. The server shows an inbox of every stored review at `/`, grouped by what each needs from the human, binds 127.0.0.1 only (`tailscale serve` puts it on the tailnet), restarts itself when its code changes, and stays up until the human asks you to stop it with `node <skill dir>/guided-review.mjs stop`. Post review works only from the page the server serves, not from an inline copy.
4. One line each for the top two or three findings, and one line naming the lenses that ran.

The human either copies the prompt to the implementor, or presses **Post review** once every finding is decided and one is approved. The review server then posts **one** review through `gh api repos/<owner>/<repo>/pulls/<n>/reviews`: `event: COMMENT`, `commit_id` set to the reviewed head, a body starting `/fix — review round <round>`, and each approved finding as an inline comment at its `where` with the human's note. A finding whose line is not in the diff at that commit goes into the body instead, so the post cannot fail on a line GitHub rejects. `/ship <review URL>` then fixes it, and the next `/guided-review` on the PR is a re-review. You post nothing yourself, and the server posts only when the human presses the button. A shareable link beyond the tailnet means a hosted copy, and only when asked.
