---
name: to-epics
description: Turn a PRD, roadmap, or project discussion into a small set of triaged, implementation-ready domain epics with dependency-aware checklist slices, in whatever tracker the project uses (GitHub, GitLab, Jira, Linear, …). Use when the user asks to plan work as epics, reduce ticket clutter, or coordinate work across domains.
disable-model-invocation: true
---

# To Epics

Turn a body of planned work into a compact ticket map that contributors can implement from the ticket bodies. An **epic** is a durable domain outcome. A **slice** is a cohesive, verifiable part of that outcome that can be delivered in one PR or a clearly coordinated set of PRs.

The **tracker** is wherever the project keeps work: GitHub or GitLab issues, Jira, Linear, Azure Boards, or another, or none. Tell which from the roadmap, the links the human gave, and the repo, and reach it with whatever CLI, API, or connector this environment has. Use the tracker's own words and features (issue types, epics, labels, components, fields, milestones, releases, sprints, links). This skill names the outcome, not the commands.

## Workflow

### 1. Gather current context

- Read the referenced PRD, roadmap, ADRs, glossary, repository instructions, relevant source/config/tests, and current tickets.
- Inspect the repository and the tracker: its labels, milestones or releases, ticket types, fields, and dependency features. Treat checked-out files and live tracker state as authoritative over pasted history.
- Identify existing tickets that already cover the work. Extend or link them instead of creating duplicates.
- Separate settled decisions from real unknowns. Resolve settled decisions in the ticket body; make each unknown a bounded research/prototype slice with an owner and decision criterion.

### 2. Shape domain epics

- Group work by durable user or maintainer outcome and domain ownership, not by document chapter, source file, technical layer, or arbitrary phase.
- Separate outcomes that can be delivered and owned independently. Keep tightly coupled work together when splitting it would create coordination overhead.
- Keep the ticket count as small as possible while preserving useful ownership and progress visibility. Do not create one ticket per checklist item.
- Draw dependency waves. Add an edge only when the downstream epic cannot make useful progress until the upstream epic is complete. Put slice-level ordering inside the epic; keep truly independent slices parallel.
- Check for cycles, missing prerequisites, hidden owner actions, release gates, and slices with no clear acceptance evidence.

### 3. Make the first slices implementable

Keep every slice to one line in the epic: its outcome, rough scope, and prerequisites. `/refine` details a slice into its own sub-issue just before it is built, using what the merged slices taught, so nothing is detailed twice or goes stale. When the human wants the first slice ready now, create it as that sub-issue (see `/refine`), stating:

- the user or maintainer outcome;
- the behavior and important edge cases in scope;
- API, markup, compatibility, security, or data constraints that shape the implementation;
- what is deliberately out of scope;
- the tests, host checks, or other evidence that demonstrate completion;
- documentation, changeset, migration, or release work that must accompany it;
- its actual prerequisites and whether it can proceed in parallel.

Write acceptance criteria as observable checks, not aspirations. Replace “add tests” with the behaviors the tests must assert. Replace “works correctly” with the expected result for concrete inputs or states. If a detail cannot be determined from source material, record the question, decision owner, and what work is blocked by the answer.

### 4. Triage each epic

Every epic body must include:

- **Priority and rationale**, using the repository's existing scale where available;
- **Release or milestone** and domain/category;
- **Blocked by** and **unblocks** references;
- **Owner-only actions** such as repository, hosting, or publishing settings;
- **Outcome and context**, including current behavior and why it needs to change;
- **Scope and constraints**;
- **Decisions**: every settled decision in force, one line each with its reason. This is the one list later runs read, so it is edited when a decision changes, never restated elsewhere;
- **Slices**: one checklist line each;
- **Dependencies and sequencing**, **out of scope**, **risks/open questions**;
- **Verification** and a binary epic-level completion condition.

Mark each epic the way the tracker does: a native epic type when it has one, otherwise an `epic` label. Mark it triaged, set its priority, and set its target milestone or release, using the tracker's existing fields and vocabulary. Reuse the existing priority vocabulary. If none exists, define a small scale once in the roadmap and create only the labels or values needed for this work. Do not invent estimates or assignees; state `unestimated` or `unassigned` when that information is not known.

### 5. Choose the tracker shape

- One ticket per epic, its slices one checklist line each, in the tracker's checklist syntax. A slice becomes a sub-issue (child ticket) only when `/refine` readies it to build; never create them up front.
- The epic has no comment thread: decisions are edited into its Decisions section, and a slice's detail lives in its sub-issue.
- Use the tracker's native dependency links when it has them. Otherwise include `Blocked by: <ref>` in the blocked epic and describe the limitation in the roadmap.
- Keep ticket bodies self-contained, in the tracker's formatting (Markdown, or Jira's wiki markup). Link supporting docs only when they are committed and accessible to implementors; repeat the decision or requirement that is essential to implementation.

### 6. Review before publishing

Present the proposed domains, priorities, slice counts, dependency waves, open decisions, and owner-only actions. Ask whether the boundaries, priorities, and gates are right. Show a representative full epic body when the user has not established the desired level of detail.

Do not create or edit tickets, labels, milestones, or public roadmap links until the user approves the concrete map, unless the user has already authorized publishing this exact map in the current conversation. If approval arrives, publish that reviewed map without asking again.

### 7. Publish and connect

- Create or reuse the epic type or label, the triage and priority markers, and the milestone or release.
- Create tickets in dependency order so each blocker has a real tracker ID before adding edges.
- Put the goal, context, in-scope work, slice checklist, sequencing, acceptance evidence, out-of-scope items, risks, and completion criteria in each ticket.
- Add native dependency links with the identifier the tracker requires (some want an internal ID, not the visible key). Do not infer an edge from ordering alone.
- Update the roadmap to a concise priority/wave index linking to the tickets.
- With no tracker you can reach, print the reviewed map, keep it in the roadmap file, and publish nothing.

- If Factory's epics file exists (`$FACTORY_HOME/epics.json`, default `~/.factory/epics.json`), add one entry per epic so its board can say when a slice is due: `{"id": "<tracker ref>", "title": "", "url": "", "repo": "<repo folder name>", "next": "Slice 1: <title>"}`. Keep detailed implementation scope in the epic bodies, product rationale in the PRD, and durable technical decisions in ADRs.

### 8. Verify the published map

Re-read every ticket and confirm:

- each epic has the required triage metadata and correct milestone;
- every slice is one rendered checklist line, and the epic has a Decisions section;
- priority in the body agrees with its label and roadmap;
- dependency direction matches the slice sequencing and contains no cycles;
- no ticket relies on an inaccessible document or contradicts another ticket;
- roadmap links resolve and every intended epic appears exactly once.

Report the ticket links, priority/dependency map, verification performed, and any tracker limitation. Do not claim the epic is complete because its ticket was created; it is complete only when its stated slices and owner actions are done.

## Triage guidance

Use the repository's priority scale. If none exists, a compact default is:

- **P0:** foundational critical-path work that blocks most delivery;
- **P1:** release-critical capability or gate;
- **P2:** required downstream work that follows a prerequisite.

Priority describes the epic's overall urgency. Explain mixed-priority owner tasks in the body rather than mislabeling the whole epic.

## Slice delivery

- A PR closes its slice's sub-issue (`Closes #<slice>`) and names the epic (`Part of <epic ref> (slice <N>)`), in whatever form the tracker links PRs to tickets.
- Tick a slice only after its PR merges and its acceptance evidence is present. Close the epic only after every required slice and owner action is complete.

## Epic body template

```markdown
## Triage
- **Priority:** [level and rationale]
- **Milestone:** [release]
- **Blocked by:** [tickets or none]
- **Unblocks:** [tickets or none]
- **Owner-only actions:** [actions or none]
- **Category:** [domain]

## Outcome
[Observable domain outcome]

## Context
[User/maintainer problem, current behavior, and why it matters]

## Scope and constraints
[Included behavior, API/markup/security constraints]

## Decisions
- [One settled decision in force, with its reason]

## Slices
- [ ] Slice 1: [Outcome]. [Rough scope and prerequisites, one line.]
- [ ] Slice 2: [Outcome]. [Rough scope and prerequisites, one line.]

## Dependencies and sequencing
[Cross-epic blockers, within-epic order, parallel work, and why each gate is real]

## Out of scope and risks
[Nearby work excluded; material risks/open questions, owner, and next step]

## Verification
[Specific commands, fixtures/hosts, docs, and release evidence]

## Completion
[Binary whole-epic completion condition]

## Slice delivery
`/refine` turns the next slice into a sub-issue just before it is built; its PR closes that sub-issue. Tick a line after merge and evidence. Decisions change here, not in comments.
```
