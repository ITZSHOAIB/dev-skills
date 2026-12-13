# 📝 PR

> A PR body a reviewer reads in a minute.

The agent uses it whenever it writes a PR body; there's nothing to run. Four sections:

| | |
|---|---|
| **Summary** | the smallest picture of the change: a call tree, a file tree, or a diff sketch |
| **Special things to note** | 1–3 deliberate choices a reviewer would otherwise flag |
| **Evidence** | before and after: test runs or screenshots |
| **Merge Danger** | one-way or two-way door, and the blast radius |

A fork of [Matt Pocock's `pr`](https://github.com/mattpocock/skills). If you have his installed, remove it first (`npx skills remove pr -g`): they share a name.
