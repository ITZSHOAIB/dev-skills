# 🧾 To Epics

> A few epics, not a hundred tickets.

```text
/to-epics docs/prd.md
/to-epics "plan the migration to the new API"
```

It reads the repo and tracker, then proposes a few **domain epics**, each with a priority, real blockers, a **Decisions** section, and one line per slice. Nothing is published until you approve the map.

Slices stay one line each until [`refine`](../refine/README.md) turns the next one into a sub-issue, just before it's built. The epic has no comment thread, so every run reads only the decisions in force.

**Needs** a tracker you can reach (GitHub, GitLab, Jira, Linear…), or none: then it prints the map.
