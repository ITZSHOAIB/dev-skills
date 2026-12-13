# 👀 Cold Docs

> Docs that make sense to you can still lose every newcomer.

```text
/cold-docs https://example.com/docs
/cold-docs ./docs
```

1. Two **fresh readers** with no context read your docs as newcomers, starting on different pages.
2. They report where they got stuck, what contradicts, and which terms were never explained.
3. Your agent **checks each gap against the source** and drops the invented ones.
4. You approve the fixes; one new reader re-reads the changed pages, up to 3 rounds.

Cheap: run it on any docs change. Readers don't run anything; for that, use [Cold Walkthrough](../cold-walkthrough/README.md).

**Needs** an agent that can start subagents, such as Claude Code.
