# 🧪 Cold Walkthrough

> The quickstart isn't done until a stranger finishes it.

```text
/cold-walkthrough https://example.com/docs/quickstart
/cold-walkthrough my-package
```

1. Two **fresh testers** (a developer, or a coding agent given only your docs URL) install and use the product in empty folders, timed.
2. Your agent **verifies every report** against the source; a feature on `main` but not yet released is one finding, not five.
3. You approve the fixes; a brand-new tester re-runs it and compares the minutes, up to 3 rounds.

Testers never ask for or paste secrets, and stop at any step that needs one. Run it before a release, or after changing install, the CLI or its errors.

**Needs** an agent that can start subagents, and an outcome reachable without secrets.
