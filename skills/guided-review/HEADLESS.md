# Headless mode

For `/cook`'s review loop: a review with nobody to ask, whose result goes to a file. `/guided-review <PR URL or number> --headless --out <file> [--since <sha> --previous <file>]`.

- **PR only.** Given a git ref, print `headless needs a PR` and stop.
- **One plain command per call.** You may run under an allowlist that matches a command by how it starts (`git`, `gh`, the test command), so never chain or wrap: no `&&`, `;`, pipes, or shell variables. Use `git -C <dir>`, full paths, and the read and write tools for files. The one exception is running the tests where they live: `cd <worktree> && <test command>`, with nothing after it: no `2>&1`, no `| tail`. When a call you wrapped is denied, run the plain form once. Otherwise a denied command is a fact to report in `verified`, never something to route around.
- **Nobody to ask.** Anything you would ask the human becomes a question in the output; never wait for an answer. Questions stop `/cook`'s loop and go to the human.
- **Gather** as in PR mode, worktree included. Also collect the **decisions**: the body of each ticket the PR closes, and, for one that is not a slice, its comments headed `_From /cook grilling_` (or `_From /ship grilling_`, its older name), and the **Decisions** section of its comments headed `_From /refine_`, whose author is the account that ran `/cook` (skip any marked superseded); for a slice sub-issue, only the **Decisions** section of its parent epic (not the epic's comments or other slices); for a slice with no sub-issue (`Part of #27 (slice 3)` alone), the epic's Decisions section and that slice's comment, skipping any marked superseded; and the repo's ADRs (`docs/adr/`, `docs/decisions/`, `adr/`). Check the change against them as claims, one per decision it touches. This is not optional, whatever the PR body says about itself: Gather is not done until every linked ticket has been read, and a ticket you cannot read is a question. With `--since` and `--previous`, follow PR mode's Re-review.
- **Triage, Find, Verify** as in SKILL.md, unchanged: only findings at 80 or above are kept.
- **Write** the JSON below to `--out`, then remove the worktree as in PR mode's Hand off step 1. Print only the `--out` path. Post nothing to the forge.

```json
{
  "sha": "the head commit reviewed",
  "round": 1,
  "triage": {"type": "", "tier": 1, "lenses": [{"name": "cold", "ran": true, "why": ""}]},
  "findings": [{"id": "F1", "sev": "blocking | should-fix | nit", "where": "path:line", "defect": "", "scenario": "", "fix": "", "test": "", "confidence": 90, "lens": "main", "raised": "", "conflicts": ""}],
  "questions": [{"id": "Q1", "text": ""}],
  "claims": [{"claim": "", "status": "matches | contradicted | unclear | unverified", "note": ""}],
  "verified": "Ran: ... Read only: ..."
}
```

- `round` is R's `round` + 1 with `--previous`, else 1.
- `conflicts` names the decision or ADR, quoted briefly, that the change or the finding's fix goes against; empty when none. A change that undoes a decision is a finding with `conflicts` set, even when it is consistent with itself: a decision changes only with the human. Set `conflicts` only for that: a finding whose fix follows a decision leaves it empty. It is never dropped.
- A finding from the `security` lens keeps `lens: "security"`, so `/cook` can tell a blocking security finding apart.
- An empty `findings` and `questions` means the round is clean.
