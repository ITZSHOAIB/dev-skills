# Headless mode

For `/ship`'s review loop: a review with nobody to ask, whose result goes to a file. `/guided-review <PR URL or number> --headless --out <file> [--since <sha> --previous <file>]`.

- **PR only.** Given a git ref, print `headless needs a PR` and stop.
- **Nobody to ask.** Anything you would ask the human becomes a question in the output; never wait for an answer. Questions stop `/ship`'s loop and go to the human.
- **Gather** as in PR mode, worktree included. Also read, from each linked ticket, the comments headed `_From /ship grilling_` or `_From /refine`, and the titles of the repo's ADRs (`docs/adr/`, `docs/decisions/`, `adr/`): these are the decisions a fix must not undo. With `--since` and `--previous`, follow PR mode's Re-review.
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
- `conflicts` names the grill decision or ADR a finding's fix would go against, quoted briefly; empty when none. A finding that would undo a decision is still reported, never dropped: the human settles it.
- A finding from the `security` lens keeps `lens: "security"`, so `/ship` can tell a blocking security finding apart.
- An empty `findings` and `questions` means the round is clean.
