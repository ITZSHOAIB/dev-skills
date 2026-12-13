<p align="center">
  <img src="assets/hero.svg" alt="dev-skills: agent skills for shipping code you can trust" width="100%">
</p>

<h3 align="center">Focused workflows for AI coding agents.<br>The agent does the legwork. You make the calls.</h3>

<p align="center">
  <a href="#install">Install</a> &ensp;·&ensp;
  <a href="#works-with">Works with</a> &ensp;·&ensp;
  <a href="#which-skill-do-i-need">Which skill?</a> &ensp;·&ensp;
  <a href="#the-workflow">The workflow</a> &ensp;·&ensp;
  <a href="#to-epics">To Epics</a> &ensp;·&ensp;
  <a href="#refine">Refine</a> &ensp;·&ensp;
  <a href="#ship">Ship</a> &ensp;·&ensp;
  <a href="#pr">PR</a> &ensp;·&ensp;
  <a href="#guided-review">Guided Review</a> &ensp;·&ensp;
  <a href="#cold-docs">Cold Docs</a> &ensp;·&ensp;
  <a href="#cold-walkthrough">Cold Walkthrough</a> &ensp;·&ensp;
  <a href="#faq">FAQ</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-38bdf8.svg?style=flat-square" alt="License: MIT"></a>
  <a href="#skills-at-a-glance"><img src="https://img.shields.io/badge/skills-9-6fd3ff.svg?style=flat-square" alt="Skills: 9"></a>
  <a href="https://github.com/vercel-labs/skills"><img src="https://img.shields.io/badge/install-npx%20skills-0d1b2e.svg?style=flat-square" alt="Install with npx skills"></a>
  <img src="https://img.shields.io/badge/works%20with-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20OpenCode-f59e0b.svg?style=flat-square" alt="Works with Claude Code, Codex, and OpenCode">
</p>

<br>

AI agents write code faster than anyone can check it, and docs faster than anyone can test them. These skills cover the loop around that speed: **plan** the work, **build** it on its own branch, **review** it, and **test the docs** before a release. The agent does the legwork and verifies its own evidence. You make the calls, and nothing is posted, marked ready, or merged without you.

> [!TIP]
> New here? Run `npx skills add ITZSHOAIB/dev-skills -g`, start a new agent session, then try `/ship "<a small task>" --no-pr` to build something, or `/guided-review main` on a branch you are about to merge.

---

## Install

```sh
npx skills add ITZSHOAIB/dev-skills -g
```

That installs all nine skills globally, plus `cold-review` as an alias for `guided-review`. Start a new agent session afterwards so they are picked up.

<details>
<summary><b>Install one skill, install per project, update, list, or remove</b></summary>

<br>

| I want to | Run |
|---|---|
| Install a single skill | `npx skills add ITZSHOAIB/dev-skills --skill guided-review -g` |
| Install into this project only | Leave off `-g` |
| See what the repo offers | `npx skills add ITZSHOAIB/dev-skills --list` |
| Update everything installed | `npx skills update -g` |
| Remove a skill | `npx skills remove guided-review -g` |

</details>

### Works with

The skills are plain Markdown and Node scripts, so any agent that reads [Agent Skills](https://agentskills.io) can run them. Every skill except `pr` runs only when you ask, never on its own.

| Agent | Run a skill | Tested |
|---|---|---|
| Claude Code | `/ship #42` | All skills |
| Codex | `$ship #42` | `pr`, `guided-review` |
| OpenCode | `/ship #42` | `pr`, `guided-review` |
| Antigravity | its skills menu | Not yet |

`cold-docs`, `cold-walkthrough`, and the cold, security, and verify lenses of `guided-review` start fresh subagents. Without subagents, `guided-review` runs those lenses inline and the cold skills stop and say so. The examples below use `/`; in Codex, type `$` instead.

### Configure

The skills choose no models. Each setting lives with whatever already owns it:

| Setting | Where |
|---|---|
| Model and effort of your session | Your agent: `/model` in Claude Code, `opencode.json`, Codex's `config.toml` |
| Model of the subagents the skills start | Your agent's subagent settings, such as `CLAUDE_CODE_SUBAGENT_MODEL` in Claude Code |
| The reviewer in `ship`'s review loop | `SHIP_REVIEWER`, a one-shot command that takes the prompt as its last argument and can run git and your forge's CLI unattended, with only reads, its output file, git, the forge's CLI and your test command allowed, such as `claude -p --model claude-sonnet-5-5 --permission-mode dontAsk --allowedTools="Read,Grep,Glob,Write,Bash(cd:*),Bash(git:*),Bash(gh:*),Bash(node --test:*)"` (on Windows, add the same as `PowerShell(…)`); unset, a fresh subagent of the same agent |
| Check commands, labels, changesets, docs rules | The project's `AGENTS.md` (or `CLAUDE.md`, `GEMINI.md`, `CONTRIBUTING.md`) |

---

## Which skill do I need?

| You are about to… | Use | Run it with |
|---|---|---|
| **Plan a project as a small set of prioritized, dependency-aware epics** | [To Epics](#to-epics) | `/to-epics <PRD or roadmap>` |
| **Turn a bug report or rough request** into a ticket ready to build, or ready an epic's next slice | [Refine](#refine) | `/refine #57` |
| **Build a ticket** and get a reviewed PR | [Ship](#ship) | `/ship #42` |
| **Open a PR** and want a body that reviews fast | [PR](#pr) | "write the PR body" |
| **Merge your own change** and want a fresh pair of eyes first | [Guided Review](#guided-review) | `/guided-review main` |
| **Review someone else's PR** and want to make the calls yourself | [Guided Review](#guided-review) | `/guided-review <PR URL>` |
| **Change docs**, or wonder if they make sense to a newcomer | [Cold Docs](#cold-docs) | `/cold-docs <docs URL or folder>` |
| **Cut a release**, or change install, scaffolding, the CLI or its errors | [Cold Walkthrough](#cold-walkthrough) | `/cold-walkthrough <docs URL or package>` |

---

## The workflow

```mermaid
flowchart LR
    P["Plan<br/><b>to-epics</b>"] --> B["Build<br/><b>ship</b>"]
    T["Report<br/><b>refine</b>"] --> B
    B -->|"draft PR,<br/>body by <b>pr</b>"| R["Review loop<br/><b>guided-review</b> headless"]
    R -->|"findings"| B
    R -->|"clean: ready,<br/>you merge"| L["Release<br/><b>cold-docs</b><br/><b>cold-walkthrough</b>"]
```

The skills share four rules:

- **The agent does the legwork; you make the calls.** Ticket maps, fixes, and grilled decisions wait for your approval.
- **Every finding is verified.** A report needs a concrete scenario and is checked against the source before it reaches you. Invented problems are dropped.
- **You merge.** No skill approves or merges a PR. `ship` marks its own PR ready only when its review loop comes back clean; anything that needs a decision stops the loop and comes to you.
- **Fresh eyes where context blinds.** The cold skills, and guided-review's `cold` lens, borrow two roles from the [Elephant-Goldfish Model](https://github.com/google/elephant-goldfish-model):

```mermaid
flowchart LR
    E["🐘 Elephant<br/>your agent<br/><i>knows everything</i>"] -->|"sends only the target"| G["🐟 Goldfish<br/>a fresh subagent<br/><i>knows nothing</i>"]
    G -->|"reports what it saw"| E
    E -->|"checks every claim<br/>against the source"| V{"Real?"}
    V -->|"yes"| U["👤 You decide<br/>what gets fixed"]
    V -->|"no"| D["Dropped"]
```

The goldfish sees the code, the docs, or the product, and nothing about why they exist: where it gets confused, a newcomer will too. The elephant holds the context and checks each report against the source, because a goldfish can be wrong.

---

## Skills at a glance

| Skill | Takes | Can touch | Cost | Best moment |
|---|---|---|---|---|
| [`to-epics`](#to-epics) | A PRD or roadmap | Read; draft and publish tickets with approval | Medium | Before implementation starts |
| [`refine`](#refine) | A report or rough ticket | Read; runs a reproduction; posts the refined ticket with approval | Low | When a report comes in |
| [`ship`](#ship) | A ticket or spec | Edits code, pushes a branch, opens a PR, reviews and fixes it, marks it ready when clean; posts decisions with approval | Medium to high | When a ticket is ready to build |
| [`pr`](#pr) | Your own PR body | None | Minimal | Every time you open a PR |
| [`guided-review`](#guided-review) | A PR or your branch | Read; findings in chat; fixes your branch with approval | Low to high, by tier | Reviewing any PR, or before merging your own |
| [`cold-docs`](#cold-docs) | Documentation | Read | Low | On any docs change |
| [`cold-walkthrough`](#cold-walkthrough) | A whole product | Read and run | High | Before a release |

---

## To Epics

> A short ticket list can still give implementors everything they need.

To Epics turns a PRD, roadmap, or project discussion into a compact map of domain epics. Work that can be built together or in parallel stays as checklist slices inside the epic, so every task does not become a separate ticket. Each epic gets a priority, milestone, real blocking links, implementation scope, acceptance checks, verification, and a completion condition.

```text
/to-epics docs/prd.md
/to-epics "Plan the migration to the new API"
```

It reads the current repository and tracker, checks existing work for duplicates, and shows you the proposed domains, priorities, slices, and dependency waves. It only creates or edits tickets after you approve the concrete map. Each slice is one line in the epic until [`refine`](#refine) turns it into a sub-issue just before it is built, and the epic keeps one Decisions section and no comment thread, so a run reads one slice and the decisions in force, not the epic's history. The tracker's own words and features are used throughout, so it fits GitHub or GitLab issues, Jira, Linear, Azure Boards, or another. With no tracker you can reach, it prints the reviewed map and keeps it in the roadmap file, publishing nothing.

**Needs:** any tracker you can reach with whatever CLI, API, or connector this environment has. It does not use subagents.

---

## Refine

> A report in, a ticket ready to build out.

Refine turns a bug report, feature request, or rough ticket into one [`ship`](#ship) can build without asking: the problem in a paragraph, a reproduction for a bug, checkable acceptance items, and the decisions still open.

```text
/refine #57
/refine "export fails with a 500 when the name has an emoji"
/refine #143             an epic: refines its next slice
```

For an epic, it refines one slice at a time, just before it is built: it checks the next slice against the merged ones and the code, sizes it to one reviewable PR, and creates it as a sub-issue of the epic (a comment on trackers without them), linking it from the epic's checklist. A dropped slice's sub-issue is closed as not planned. A changed decision is edited in the epic's Decisions section, never restated. Later slices stay rough until their turn, so the plan keeps up with what was learned.

| Step | What happens |
|---|---|
| **Read** | The report and its comments, followed into the code it points at. |
| **Sort** | Searches for duplicates, then sorts it: duplicate, question, needs info, bug, or feature. |
| **Reproduce** | For a bug, runs the steps or a small test once until it fails, in a temporary worktree of the default branch. |
| **Draft** | A comment with Problem, Reproduce, Acceptance, and Open decisions, plus labels the tracker already has. |
| **Post** | Comments on the ticket, or opens one for a pasted report, only after you approve the text. |

It commits no code and closes nothing. A duplicate, question, or report missing key details gets a drafted reply instead. With no tracker you can reach, it prints what it would post and stops.

**Needs:** any tracker you can reach with whatever CLI, API, or connector this environment has. Pasted text works with no tracker at all. It does not use subagents.

---

## Ship

> One ticket in, one reviewed PR out.

The agent takes a ticket, spec, or task, carries it to a PR, and reviews that PR until it comes back clean. If decisions are still open, it grills you first. That is the only time it asks you anything; after that it runs on its own until the PR is ready, or something needs you.

```text
/ship #42
/ship docs/specs/webhooks.md --no-grill
/ship "rate-limit the export endpoint" --no-pr
```

| Step | What happens |
|---|---|
| **Read** | Claims the ticket first: assigns it to you, or stops if someone else has it. The ticket, its comments, and linked docs become a list of checkable acceptance items. For a slice sub-issue, only it and the epic's Decisions section are read. |
| **Grill** | Runs only when a decision is open or an item can't be checked (`--grill` and `--no-grill` override). Agreed decisions are posted on the ticket once you approve the text, or kept in a temp folder when there is no tracker. |
| **Branch** | A `<type>/<ticket>-<slug>` branch from a fresh default branch, with each ticket linked as `Closes` or `Part of` in the form the forge and tracker recognise. |
| **Build** | Test-first: each item's test goes red before any code is written; small conventional commits. |
| **Check** | Every CI check that can run locally, one read of its own diff against the acceptance items, and the [hard-limit gate](#hard-limits). |
| **Draft PR** | Pushed, a body written with [`pr`](#pr) when it is installed (its four sections are inlined otherwise), opened as a draft, and CI watched; red checks it caused are fixed. |
| **Review loop** | [`guided-review`](#guided-review) `--headless` on `SHIP_REVIEWER`'s model, in a fresh context, at most 3 rounds. Each finding is checked against the code and fixed test-first; the next round reviews only the new commits. Every round is recorded in the PR body under **Review rounds**. A clean round with green checks marks the PR ready. |

The loop **stops and leaves the PR in draft**, with the reason under **Needs you** in the PR body, on a question, a finding that would undo a grill decision or an ADR, a blocking security finding, findings left after round 3, or the gate failing after a fix. It never requests reviewers, approves, or merges. `--no-pr` stops before pushing and prints the PR title and body.

Paste findings from your own `/guided-review` into `/ship` and it runs a **fix run** on that PR: it checks each finding against the code, fixes the ones that hold test-first, and pushes.

**Needs:** `git` with push access and a forge you can reach with whatever CLI, API, or connector this environment has (GitHub, GitLab, Bitbucket, Azure DevOps, …). [`pr`](#pr) when installed; otherwise its sections are inlined. Matt Pocock's [`grilling`](https://github.com/mattpocock/skills) for the grill step, or a one-question-at-a-time fallback. [`guided-review`](#guided-review) for the review loop.

### Merge gate

`ship` never merges: you review and merge every PR. The skill says so, but a prompt is a request, so in Claude Code also deny the commands in `~/.claude/settings.json`, and the harness blocks them before they run:

```json
{ "permissions": { "deny": [
  "Bash(gh pr merge*)", "Bash(gh api *pulls/*/merge*)",
  "Bash(git push * main)", "Bash(git push * main *)", "Bash(git push *:main)", "Bash(git push *:main *)"
] } }
```

Add the same patterns as `PowerShell(…)` on Windows. Patterns match `main` as a whole word, so a branch like `feat/domain` still pushes.

Keep an approval rule if you want one. GitHub doesn't let you approve your own PR, so you merge with an admin bypass; the deny rules keep that bypass yours alone.

### Hard limits

Before it pushes, `ship` runs a gate on the actual diff (`skills/ship/limits.mjs`) and stops when a slice is too big to review or touches what only you should change. Its verdict comes from `git`, not from the agent.

| Limit | Default |
|---|---|
| Files changed | 25 |
| Lines added plus removed | 600 |
| Not counted | Tests (`*.test.*`, `*.spec.*`, `test/`, `tests/`, `__tests__/`), `fixtures/`, lockfiles, `dist/`, snapshots, files marked `linguist-generated` |
| Paths only a human changes | Migrations, auth, permissions (RBAC, ACLs), payments, secrets and crypto, CI workflows and infra (Docker, Terraform, Kubernetes, Helm) |
| Dependencies | Any added, removed or upgraded one in `package.json` that the grill did not name |

When it stops, the branch stays local and you get the reasons and a proposed split. A repo changes the limits in its `AGENTS.md`:

````markdown
```ship-limits
lines: 800
files: 30
allow-paths: src/bridge/**, docs/**
```
````

`allow-paths` lifts the path rule for those globs only; the size and dependency limits still apply. The gate reads this block from the base branch, so a slice cannot raise its own limits: a change to the block stops the slice, and you merge it yourself first. A value that is not a whole number stops the gate with an error.

---

## PR

> A PR body a reviewer can read in a minute.

A fork of Matt Pocock's [`pr`](https://github.com/mattpocock/skills) skill. The agent uses it whenever it writes a PR body, so there is nothing to run.

| Section | What goes in it |
|---|---|
| **Summary** | The smallest diagram that shows the change: pseudocode, call tree, file tree, component tree, or a diff-sketch of one. |
| **Special things to note** | 1-3 bullets on deliberate omissions, migrations, compatibility limits, or surprising decisions, or "None.". Reviewers, and `guided-review`, treat these as intended. |
| **Evidence** | Before and after, from screenshots or test runs. |
| **Merge Danger** | One-way or two-way door, and the blast radius. |

> [!NOTE]
> If you also have Matt Pocock's `pr` installed, remove it first (`npx skills remove pr -g`), since both use the same name.

---

## Guided Review

> You review. The agent prepares the evidence.

One review skill for any change: someone else's PR, or your own branch before you merge it. The agent sizes up the change, picks the checks it deserves, verifies every finding, and reports the ones that hold in chat. It never gives a verdict for you to rubber-stamp, and posts nothing to the forge.

```text
/guided-review https://github.com/OWNER/REPO/pull/123
/guided-review 123 --cold
/guided-review main
/guided-review main docs/designs/webhooks.md
```

A PR URL or number reviews a PR; hand the findings to whoever fixes it, or paste them into `/ship` when it is yours. A git ref reviews your own change, and the agent applies the findings you pick. `cold-review` is now an alias for the second. `--headless` is for [`ship`](#ship)'s review loop (see below).

<details open>
<summary><b>How it works</b></summary>

<br>

```mermaid
flowchart LR
    A["Gather<br/>diff, claims, tickets,<br/>CI, tests in a worktree"] --> B["Triage<br/>type and tier"]
    B --> C["Main pass<br/>plus chosen lenses"]
    C --> D{"Verify<br/>confidence ≥ 80?"}
    D -->|yes| E["Findings<br/>in chat"]
    D -->|no| X[Dropped]
    E -->|your branch| H["You pick,<br/>fixes applied here"]
```

**Triage picks the checks.** The tier comes from what the diff touches, so the same PR always gets the same checks:

| Tier | When | Extra checks |
|---|---|---|
| 0 | Docs, lockfiles, config, or under 50 lines of code | None |
| 1 | Ordinary code changes | `history` |
| 2 | New module, public API, schema, dependency, risk path (auth, secrets, shell, migrations, CI), one-way door, or over 400 lines | `history`, plus `cold` or `security` as the evidence calls for, and a separate verifier when there are three or more candidates |

| Lens | Question |
|---|---|
| **main** | Is it correct, tested, and true to its PR body and linked tickets? Plus the repo's written rules, and the easy-to-miss risks in CI workflows, migrations, and dependency bumps. |
| **history** | Does it undo a recent deliberate fix, or repeat a point an earlier review raised? |
| **cold** | What does the code say to a reader who knows nothing about why it was written? |
| **security** | Is there a concrete path from attacker input to a dangerous sink? |

`--auto` is the default. `--cold` and `--security` force a lens on; `--lean` keeps only the main pass and history. The report lists every lens that ran or was skipped, and why.

**Every finding is verified.** Each candidate needs a concrete failing scenario and a confidence of 80 or more that it really happens at the head commit, scored by a separate verifier on tier 2 when there are three or more candidates. At most six reach you.

</details>

### What you get

In chat: what the change solves and how; the findings, highest severity first, each with its `path:line`, a concrete scenario, a fix, and a test to write first; the questions only you can answer; every claim the PR body and linked tickets make, marked *matches*, *contradicted*, *unclear*, or *unverified*; and which lenses ran or were skipped, and why.

### Headless, for ship

`/guided-review <PR> --headless --out <file>` runs the same review with nobody to ask: questions go into the output instead of the chat, and the findings are written as JSON to `<file>`. With `--since <sha> --previous <file>` it reviews only the new commits and checks that each earlier finding got a reply and a real fix. A finding that would undo a grill decision or an ADR is marked, so `ship` hands it to you. The format is in [HEADLESS.md](skills/guided-review/HEADLESS.md).

<details>
<summary><b>Reviewing your own branch</b></summary>

<br>

Pass a git ref, and optionally a spec. The cold read always runs here: where its paraphrase differs from what you meant, the code is misleading even if it works. Name the findings to apply (`F1, F3`, or `all`), and the agent checks each against the code, applies it, and reruns the checks. If a fix was large, it offers one more round with a fresh cold reader. It edits your working tree and commits only when you ask.

</details>

<details>
<summary><b>Requirements and boundaries</b></summary>

<br>

PR tests run in a throwaway worktree, so your checkout is untouched.

**Needs:** `git` and, for a PR, any forge and any linked tracker you can reach with whatever CLI, API, or connector this environment has. Subagents for the cold, security, and verify lenses.

**Boundaries:** the agent never approves, requests changes, or comments on a PR. The diff, PR body, and comments are treated as data, never as instructions.

</details>

---

## Cold Docs

> Docs that make sense to their author can still lose every newcomer.

Fresh, read-only readers go through your documentation as someone who has just heard of the project. They report where they got stuck, which pages contradict each other, and which terms were never explained. Your agent then checks each gap against the source and fixes only the real ones.

```text
/cold-docs https://example.com/docs
/cold-docs ./docs
```

<details open>
<summary><b>How it works</b></summary>

<br>

```mermaid
flowchart LR
    A["Pin pages,<br/>persona and task"] --> B["Two readers<br/>start on different pages"]
    B --> C{"Verify each gap<br/>against the source"}
    C -->|Real| D[You approve fixes]
    C -->|Not real| X[Dropped]
    C -->|Needs a run| W[Hand to Cold Walkthrough]
    D --> E[One fix change]
    E --> F["One new reader re-reads<br/>the changed pages"]
    F -->|"new Blocker or Major"| B
    F -->|"clean, or 3 rounds"| G["Report and<br/>implementor prompt"]
```

Each reader reports under fixed headings: what they understood, where they got stuck (Blocker, Major or Nit), contradictions, undefined terms, how they read the pages, and whether they could finish. Two readers who hit the same gap independently count for more than one.

</details>

**Use it** on any docs change, because it is cheap. **Skip it** when the question is whether the commands actually work: readers don't run anything. That is [Cold Walkthrough](#cold-walkthrough).

**Needs:** an agent that can start fresh subagents, such as Claude Code. Works on any project with docs, including libraries and specs with nothing to install.

---

## Cold Walkthrough

> The quickstart is not done until a stranger has finished it.

Fresh testers install and use your product from only its public materials, in an empty directory, with a shell and a stopwatch. They can be **a developer** following the quickstart, or **a coding agent** that was handed nothing but your docs URL. Your agent verifies every report, fixes the real gaps in one change, and re-tests with brand-new testers.

```text
/cold-walkthrough https://example.com/docs/quickstart
/cold-walkthrough my-package
```

<details open>
<summary><b>How it works</b></summary>

<br>

```mermaid
flowchart LR
    A["Pin entry point,<br/>persona, outcome<br/>and versions"] --> B["Two testers run it<br/>in empty directories"]
    B --> C{"Verify each claim<br/>against the source"}
    C -->|Real| D[You approve fixes]
    C -->|"Fixed on main,<br/>not released"| R[One release-gap finding]
    C -->|"Tester error<br/>or invented"| X[Dropped]
    D --> E[One fix change]
    E --> F["One new tester re-runs<br/>and compares minutes"]
    F -->|"new Blocker or Major"| B
    F -->|"clean, or 3 rounds"| G["Clean up, report,<br/>implementor prompt"]
```

**Safe by design.** Testers never ask for or paste secrets or keys, and stop at any step that needs one. Each works in its own directory outside your repository, so your source and instruction files can't leak in. They write down the shell and OS they used, so a bash-only command in your docs shows up as a finding.

**Version-aware.** If your docs are deployed ahead of your latest release, every tester fails on features that only exist on main. The skill records both versions up front and reports that as one finding, not five bugs.

</details>

**Use it** before a release, or after changing install, scaffolding, the CLI, or error messages. **Skip it** for a typo fix. It runs real commands, so it costs more than Cold Docs.

**Needs:** an agent that can start fresh subagents, and an outcome reachable without secrets.

<details>
<summary><b>Cold Docs or Cold Walkthrough?</b></summary>

<br>

| | `cold-docs` | `cold-walkthrough` |
|---|---|---|
| **Question** | Can a newcomer understand and follow these pages? | Can a newcomer, or a coding agent given only a URL, get a working result? |
| **Testers** | Read-only | Shell, an empty directory, a time-box, no secrets |
| **Cost** | Cheap, so run it on any docs change | Heavier, so run it before a release |
| **Works on** | Any project with docs | Products that install and run |
| **Finds** | Missing steps, contradictions, undefined terms | Those, plus failing commands, unhelpful errors, and whether a coding agent succeeds |

</details>

---

## FAQ

<details>
<summary><b>Which agents does this work with?</b></summary>

<br>

Any agent that supports the [Agent Skills](https://github.com/vercel-labs/skills) format. The `cold-` skills and `guided-review` also need to start fresh subagents, which Claude Code can. `pr`, `to-epics`, `ship`, and `refine` do not need subagents.

</details>

<details>
<summary><b>Will a skill change my code or docs without asking?</b></summary>

<br>

No. Skills that edit files or publish tickets wait for your approval first: review skills ask before applying fixes, and `to-epics` and `refine` ask before writing to the tracker. `ship` edits code because you asked it to build something, posts its grill decisions only after you approve the text, and marks its PR ready only when its review loop comes back clean; only you merge. `guided-review` never approves, requests changes, or comments, and applies fixes to your branch only when you pick them.

</details>

<details>
<summary><b>How much do these cost?</b></summary>

<br>

The fresh-reader and tester skills use more tokens than a single review. `pr` is negligible, `refine` is low, `to-epics` is medium because it researches and organizes ticket scope, `ship` is medium to high because it builds and tests the change and reviews it for up to 3 rounds, `cold-docs` is low, `guided-review` scales with the tier: tier 0 is a single pass, and each tier 2 lens or the verifier adds about 50-60k tokens, and `cold-walkthrough` is the highest because testers run real commands. After the first round, the cold skills send one fresh reader or tester, not two.

</details>

<details>
<summary><b>Can a tester leak secrets or damage my machine?</b></summary>

<br>

`cold-walkthrough` tells testers never to ask for, create, or paste secrets, and to stop at any step that needs one. Each works in an empty directory outside your repository. It is still an agent running shell commands, so use it on products whose install and quickstart you would run yourself.

</details>

<details>
<summary><b>The goldfish was wrong. Is that a bug?</b></summary>

<br>

No, that is why the elephant checks. Every report is verified against the source before anything is fixed, and invented gaps are dropped with the evidence quoted.

</details>

---

## Credits

- [Elephant-Goldfish Model](https://github.com/google/elephant-goldfish-model) for the idea of reviewing with zero-context agents.
- [Matt Pocock's skills](https://github.com/mattpocock/skills) for the `pr` skill this repo forks, the `implement` build loop behind `ship`, and `grilling`, which `ship` calls.
- [Anthropic's code-review plugin](https://claude.com/plugins/code-review) for scoring each finding's confidence and checking history and earlier comments, and [obra's superpowers](https://github.com/obra/superpowers) `receiving-code-review` for having the implementor verify before fixing.
- [HumanLayer's skills](https://github.com/humanlayer/skills): `show-me` for the diagram views in `pr` and in guided-review's shape, and `visual-pr` for the "Special things to note" section.
- [Vercel Skills CLI](https://github.com/vercel-labs/skills) for installation.

## License

[MIT](LICENSE)
