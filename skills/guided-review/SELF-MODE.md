# Self mode

The human's own change, reviewed before they merge it. The findings come back in chat; this session applies the ones the human picks.

Arguments: a fixed point (commit, branch, tag, `main`) and optionally a spec path. Ask for the fixed point if it is missing.

## Gather

1. Resolve the fixed point with `git rev-parse` and compute `BASE=$(git merge-base <fixed-point> HEAD)`. Confirm `git diff $BASE` is non-empty.
2. Run `git status --short`. If there is uncommitted work, ask whether to commit it first or review it as it is.
3. Find the spec, in this order: the path passed as an argument; ticket references in `git log $BASE..HEAD` (`#123`, `Closes #45`, `PROJ-12`), read from the tracker with whatever tool this environment has; a file under `docs/`, `specs/`, or `.scratch/` matching the branch or feature. With none, ask the human once; "there isn't one" means the spec check reports `no spec available`.
4. Run the repo's type check and the tests covering the changed files, in the current working tree. On a failure, show the output and ask whether to continue.

Done when `BASE` is known, the human has settled any uncommitted work, and the checks are green or the human chose to continue.

## Claims

Each spec requirement is a claim. Record it in `claims` with `claim` set to the spec's short name or the ticket's reference, and `note` set to the requirement plus where it holds. A missing or wrong requirement with a scenario is a finding; behaviour nobody asked for is a question about scope.

The `cold` lens always runs here. Compare its paraphrase with the spec, or with the intent you hold when there is none. Each mismatch is a **paraphrase gap**: the code says something other than what was meant. A gap is a finding even when the behaviour is correct, because the fix may be a better name or a clearer structure; its scenario is the misreading a new maintainer would make.

## Hand off

1. Report in chat (SKILL.md step 5).
2. Ask which findings to apply, by id ("F1, F3", "all", or "none"), and the answer to each question. Wait for the human's reply.
3. Apply the findings the human picked: check each against the code first, and say so with evidence when one is wrong instead of applying it. Edit the working tree only. Commit or push only when the human asks.
4. Rerun the checks from Gather step 4.
5. If a fix was large, offer one more round: a fresh `cold` lens, Verify, and a new report. Otherwise stop.

Done when you have reported the final state: fixes applied, findings dismissed with the human's reasons, and findings left open.
