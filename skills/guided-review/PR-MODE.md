# PR mode

Someone else's PR, on any forge: GitHub, GitLab, Bitbucket, Azure DevOps, or another (a PR is whatever the forge calls a change request). Reach it with whatever CLI, API, or connector this environment has; this file names what to read, not the commands. The findings are for whoever fixes the PR. Cost discipline: one diff read, a few targeted reads.

## Gather

- From the forge, once each: the PR's title, body, URL, head branch and commit, base branch, changed files with additions and deletions, its earlier reviews and comments, its line comments (the `history` lens uses them), and its checks. A failing check becomes a finding only with a scenario that ties it to this diff; otherwise it is one line in the report (in `verified` when headless).
- When the PR body has a **Review rounds** section (written by `/ship`'s review loop), read it: the `history` lens checks that each finding it lists as fixed holds at the head.
- Linked tickets: the title and body of each ticket the body closes or references, at most three, from whatever tracker holds them.
- Test in a throwaway **worktree**, so the human's checkout is untouched. In the human's clone of the repo (the current directory when it is one; otherwise a partial clone, `--filter=blob:none`, into scratch), fetch the PR's head into a local branch `guided-review/pr-<n>` (the head branch itself, or the forge's PR ref such as `pull/<n>/head` or `merge-requests/<n>/head`), then:

  ```sh
  git worktree add <scratch>/pr-<n> guided-review/pr-<n>
  ```

  Install with the repo's lockfile command if the tests need it, then run the narrowest test command from `AGENTS.md` or `package.json` there. Lenses read code from this worktree.

## Re-review

With `--since <sha> --previous <file>` (headless only; see HEADLESS.md), the previous round's output is R:

- Review only the commits since `<sha>`: in the worktree, `git diff <sha> HEAD` is the diff, and the changed-file list and `shape` come from it. If `git merge-base --is-ancestor <sha> HEAD` fails (the branch was rebased), review the whole PR and say so in `verified`.
- Check every finding in R's `findings`. The builder's answer to each is in R's `replies` (written by `/ship`). Each finding needs a reply and, unless the reply gives a reason it did not change, a real fix in the new commits. A finding with no reply, or a reply claiming a fix the code does not hold, is a finding again at its `where` with `raised` set to `round <R's round>`.
- Add one `claims` entry per finding of R, before the linked-ticket items: `claim` is `R<round>/F1`, `note` is the reply and where the fix holds.

Done when each changed file is read, the PR body's test claims are checked against the one command run, and, where the body has them, its other claims are checked against the diff: the Summary shape, Special things to note, and Merge Danger (door and blast radius).

## Claims

A claim the diff contradicts, with a scenario, is a finding; a claim too vague to check is a question. What Special things to note lists as deliberately left out is not a defect.

Each acceptance item of a ticket the PR closes is also a claim, and must hold at the PR head. A missing item is a finding when it has a scenario, and a question otherwise.

`claims` has one entry per claim the PR body makes, in this order: Tests, Summary, Special things to note, Merge Danger. Leave out sections the body does not have. Linked-ticket items come last, one entry each: `claim` is just the ticket's reference, such as `#42` or `PROJ-12`, and `note` is the item plus where it holds, e.g. `docs page updated: website/artifacts.md (this PR)`. Record every claim you checked, so the report shows the check ran even when everything matches.

## Hand off

1. Remove the worktree, one command at a time so a failure skips nothing: `git worktree remove --force <scratch>/pr-<n>`; `rm -rf <scratch>/pr-<n>` if the folder is still there (installed dependencies can hold it); `git worktree prune`; `git branch -D guided-review/pr-<n>`.
2. Report in chat (SKILL.md step 5). Nothing is posted to the forge: no review, no comment. The human hands the findings to whoever fixes the PR, or pastes them into `/ship` when it is their own.
