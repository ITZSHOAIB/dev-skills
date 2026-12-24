# 🥄 Guided Review

> You review. The agent brings the evidence.

```text
/guided-review https://github.com/OWNER/REPO/pull/123
/guided-review main                    your own branch, before you merge
/guided-review 123 --cold              force a lens on
```

1. **Gather** the diff, the PR's claims, linked tickets and CI, and run the tests in a throwaway worktree.
2. **Triage** sets how deep to go: docs and small changes get one pass; new modules, public APIs and risky paths get extra lenses (`history`, `cold`, `security`).
3. **Verify** every candidate: it needs a concrete failing scenario and 80+ confidence, or it's dropped.
4. **Report in chat:** at most six findings with a fix and a test each, your open questions, and every PR claim marked *matches*, *contradicted* or *unclear*.

On your own branch, name the findings to apply (`F1, F3`, `all`) and it fixes them here. It never approves, comments, or posts anything.

`--headless --out <file>` is for [`cook`](../cook/README.md)'s review loop: same review, JSON out, nobody asked. See [HEADLESS.md](HEADLESS.md).

**Needs** `git`, a forge CLI for PRs, and subagents for the extra lenses.
