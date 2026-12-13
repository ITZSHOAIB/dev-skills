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
  <a href="#hands-free">Hands-free</a> &ensp;·&ensp;
  <a href="#factory">Factory</a> &ensp;·&ensp;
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
| The reviewer `ship` opens in Orca | `SHIP_REVIEWER="<agent> [model]"`, such as `claude claude-sonnet-5-5`; unset, the same agent |
| Check commands, labels, changesets, docs rules | The project's `AGENTS.md` (or `CLAUDE.md`, `GEMINI.md`, `CONTRIBUTING.md`) |
| The identity `ship` pushes and opens PRs as | `~/.config/dev-skills/bot.json`, written by `node skills/ship/bot.mjs setup`; unset, your own login ([bot identity](#bot-identity)) |

---

## Which skill do I need?

| You are about to… | Use | Run it with |
|---|---|---|
| **Plan a project as a small set of prioritized, dependency-aware epics** | [To Epics](#to-epics) | `/to-epics <PRD or roadmap>` |
| **Turn a bug report or rough request** into a ticket ready to build, or ready an epic's next slice | [Refine](#refine) | `/refine #57` |
| **Build a ticket** and get a draft PR | [Ship](#ship) | `/ship #42` |
| **Open a PR** and want a body that reviews fast | [PR](#pr) | "write the PR body" |
| **Merge your own change** and want a fresh pair of eyes first | [Guided Review](#guided-review) | `/guided-review main` |
| **Review someone else's PR** and want to make the calls yourself | [Guided Review](#guided-review) | `/guided-review <PR URL>` |
| **Change docs**, or wonder if they make sense to a newcomer | [Cold Docs](#cold-docs) | `/cold-docs <docs URL or folder>` |
| **Cut a release**, or change install, scaffolding, the CLI or its errors | [Cold Walkthrough](#cold-walkthrough) | `/cold-walkthrough <docs URL or package>` |
| **Step away from the desk** and answer the agent's questions by voice | [Hands-free](#hands-free) | `/hands-free`, then `/ship #42` |
| **See what's running where** in Orca, and what needs you | [Factory](#factory) | `/factory` |

---

## The workflow

```mermaid
flowchart LR
    P["Plan<br/><b>to-epics</b>"] --> B["Build<br/><b>ship</b>"]
    T["Report<br/><b>refine</b>"] --> B
    B -->|"draft PR,<br/>body by <b>pr</b>"| R["Review<br/><b>guided-review</b>"]
    R -->|"Send to implementor:<br/>fix file"| B
    R -->|"you merge"| L["Release<br/><b>cold-docs</b><br/><b>cold-walkthrough</b>"]
```

The skills share four rules:

- **The agent does the legwork; you make the calls.** Ticket maps, fixes, and grilled decisions wait for your approval.
- **Every finding is verified.** A report needs a concrete scenario and is checked against the source before it reaches you. Invented problems are dropped.
- **Nothing goes out without you.** No skill approves a PR, marks it ready, or merges. The approved findings reach the implementor only when you press **Send to implementor**.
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
| [`ship`](#ship) | A ticket or spec | Edits code, pushes a branch, opens a draft PR; posts decisions with approval; records its replies in the fix file it fixes | Medium | When a ticket is ready to build |
| [`pr`](#pr) | Your own PR body | None | Minimal | Every time you open a PR |
| [`guided-review`](#guided-review) | A PR or your branch | Read; fixes your branch with approval; saves the approved findings as a fix file when you press Send to implementor | Low to high, by tier | Reviewing any PR, or before merging your own |
| [`cold-docs`](#cold-docs) | Documentation | Read | Low | On any docs change |
| [`cold-walkthrough`](#cold-walkthrough) | A whole product | Read and run | High | Before a release |
| [`hands-free`](#hands-free) | Any task that asks you things | Runs a local page, on your tailnet or an address you give it | Minimal | When you're away from the screen but can talk |
| [`factory`](#factory) | Your Orca workspaces | Read only; runs a local page, on your tailnet or this machine | Minimal | When several agents run at once |

---

## To Epics

> A short ticket list can still give implementors everything they need.

To Epics turns a PRD, roadmap, or project discussion into a compact map of domain epics. Work that can be built together or in parallel stays as checklist slices inside the epic, so every task does not become a separate ticket. Each epic gets a priority, milestone, real blocking links, implementation scope, acceptance checks, verification, and a completion condition.

```text
/to-epics docs/prd.md
/to-epics "Plan the migration to the new API"
```

It reads the current repository and tracker, checks existing work for duplicates, and shows you the proposed domains, priorities, slices, and dependency waves. It only creates or edits tickets after you approve the concrete map. Slices stay in the epic unless separate discussion, ownership, or outside contribution justifies a child ticket. The tracker's own words and features are used throughout, so it fits GitHub or GitLab issues, Jira, Linear, Azure Boards, or another. With no tracker you can reach, it prints the reviewed map and keeps it in the roadmap file, publishing nothing.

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

For an epic, it refines one slice at a time, just before it is built: it checks the next slice against the merged ones and the code, sizes it to one reviewable PR, and posts it as a `slice <N>` comment, updating the epic's checklist when the plan changed. Later slices stay rough until their turn, so the plan keeps up with what was learned.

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

> One ticket in, one draft PR out.

The agent takes a ticket, spec, or task and carries it to a **draft PR**. If decisions are still open, it grills you first. That is the only time it asks you anything; after that it runs on its own.

```text
/ship #42
/ship docs/specs/webhooks.md --no-grill
/ship reviews/acme-app-pr-42.fix-1.json      a fix run, from guided-review
/ship "rate-limit the export endpoint" --no-pr
```

| Step | What happens |
|---|---|
| **Read** | The ticket, its comments, and linked docs become a list of checkable acceptance items. |
| **Grill** | Runs only when a decision is open or an item can't be checked (`--grill` and `--no-grill` override). Agreed decisions are posted on the ticket once you approve the text, or kept in a temp folder when there is no tracker. |
| **Branch** | A `<type>/<ticket>-<slug>` branch from a fresh default branch, with each ticket linked as `Closes` or `Part of` in the form the forge and tracker recognise. |
| **Build** | Test-first: each item's test goes red before any code is written; small conventional commits. |
| **Check** | Every CI check that can run locally, then one read of its own diff against the acceptance items. The full review is yours, with [`guided-review`](#guided-review). |
| **Draft PR** | Pushed, a body written with [`pr`](#pr) when it is installed (its four sections are inlined otherwise), opened as a draft, and CI watched; red checks it caused are fixed. |
| **Hand off** | In [Orca](https://github.com/stablyai/orca), `/guided-review` starts on the draft in a new agent tab, so the build session stays clean. `SHIP_REVIEWER` picks the reviewer (`claude claude-sonnet-5-5`, or `opencode` with its configured model); unset, it is the same agent. |

It never marks the PR ready, requests reviewers, or merges. Work through the review on the draft (outside Orca, run `/guided-review <PR URL>` yourself), then mark it ready yourself. `--no-pr` stops before pushing and prints the PR title and body.

Started on a fix file from [`guided-review`](#guided-review), or on a `/fix` review pasted into chat, it runs a **fix run** on that PR: it checks each item against the code, fixes the ones that hold test-first, writes its replies into the fix file, pushes, and hands off to a re-review. See [the review loop](#the-review-loop).

**Needs:** `git` with push access and a forge you can reach with whatever CLI, API, or connector this environment has (GitHub, GitLab, Bitbucket, Azure DevOps, …). [`pr`](#pr) when installed; otherwise its sections are inlined. Matt Pocock's [`grilling`](https://github.com/mattpocock/skills) for the grill step, or a one-question-at-a-time fallback. Orca is optional.

### Bot identity

On GitHub, `ship` can work as a bot instead of as you: a GitHub App that can push branches, open PRs and comment, but has no admin rights, so it cannot merge, bypass branch rules, or change CI workflows. You approve and merge its PRs yourself, so a "1 approval" rule works without bypassing it. Set it up once:

```text
node skills/ship/bot.mjs setup --name <app name>      opens GitHub with the permissions filled in; press Create
```

It saves the App's id and private key in `~/.config/dev-skills/` (never inside a repo), then prints the link to install the App on your repos. The bot's commits name you as co-author (with your GitHub noreply address), so they still count on your contribution graph. Without it, `ship` uses your own login and says so in the PR.

To create the App by hand instead, give it exactly these repository permissions and nothing else: **Contents** read and write, **Pull requests** read and write, **Issues** read and write, **Checks** read, **Commit statuses** read, **Metadata** read. No webhook. Then write `~/.config/dev-skills/bot.json` as `{"appId": …, "slug": "…", "botUserId": …, "keyPath": "…"}`, where `botUserId` is the id of the user `<slug>[bot]`.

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

> You review. The agent prepares the evidence and the hand-off.

One review skill for any change: someone else's PR, or your own branch before you merge it. The agent sizes up the change, picks the checks it deserves, verifies every finding, and builds one review page. It never gives a verdict for you to rubber-stamp. Nothing is posted to the forge: the approved findings reach the implementor only when you press **Send to implementor**.

```text
/guided-review https://github.com/OWNER/REPO/pull/123
/guided-review 123 --cold
/guided-review main
/guided-review main docs/designs/webhooks.md
```

A PR URL or number reviews someone else's PR and ends in a fix file you hand to its implementor, or a prompt you copy. A git ref reviews your own change and ends in a fix loop in the same session. `cold-review` is now an alias for the second.

<details open>
<summary><b>How it works</b></summary>

<br>

```mermaid
flowchart LR
    A["Gather<br/>diff, claims, tickets,<br/>CI, tests in a worktree"] --> B["Triage<br/>type and tier"]
    B --> C["Main pass<br/>plus chosen lenses"]
    C --> D{"Verify<br/>confidence ≥ 80?"}
    D -->|yes| E["Review page"]
    D -->|no| X[Dropped]
    E --> F{"You approve<br/>or dismiss"}
    F -->|PR| G["Fix file for the<br/>implementor"]
    F -->|your branch| H["Fixes applied<br/>here"]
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

`--auto` is the default. `--cold` and `--security` force a lens on; `--lean` keeps only the main pass and history. The page lists every lens that ran or was skipped, and why.

**Every finding is verified.** Each candidate needs a concrete failing scenario and a confidence of 80 or more that it really happens at the head commit, scored by a separate verifier on tier 2 when there are three or more candidates. At most six reach you.

</details>

### What you get

| On the page | What it is |
|---|---|
| **Problem, approach, shape** | What the change solves, how, and a small call tree or diff sketch drawn from the code, not copied from the PR body. |
| **Reading order** | The changed files in the order worth reading them, each with what to look for. |
| **Claims checked** | Every claim the PR body and linked tickets make, marked *matches*, *contradicted*, *unclear*, or *unverified*. |
| **Checks** | Tier, type, CI status, and each lens that ran or was skipped, with the reason. |
| **Findings** | Each with a scenario, a fix, a test to write first, its confidence and lens, and a line link into the PR. **Approve** or **Dismiss** it, and add a comment. |
| **Questions** | Calls only you can make, each with a box for your answer. |
| **Prompt** | Rebuilt live from what you approved: the implementor verifies each item before fixing it, fixes only what holds, and reports a verdict per item. |
| **Send to implementor** | PR mode, once every finding is decided and one is approved: saves the approved findings as a fix file, `reviews/<slug>.fix-<round>.json`, next to the review. Nothing is posted to the forge. |

### The review loop

The fix file carries the hand-off, so a review survives the session that made it and records what was sent and fixed.

```mermaid
flowchart LR
    R["/guided-review PR"] --> P["You approve findings,<br/>press <b>Send to implementor</b>"]
    P -->|"fix file"| S["/ship <fix file><br/>fixes, replies, pushes"]
    S -->|"hand-off"| RR["/guided-review PR<br/>re-review"]
    RR --> P
```

- **Send to implementor** saves one file, `reviews/<slug>.fix-<round>.json`: the PR's URL, branch, and reviewed commit, the round, the check commands, and each approved finding with your note, plus your answers. Nothing is posted to the forge; your choices stay in the browser until you send them.
- **`/ship <fix file>`** checks each item, fixes the ones that hold test-first, writes a reply per item into the same file, pushes, and starts the next review in Orca.
- **Re-review**: when the PR already has a fix file, guided-review reviews only the commits since it, and checks each item got a reply and a real fix. A missing one is a finding. Round N counts the earlier fix files.

<details>
<summary><b>Reviewing your own branch</b></summary>

<br>

Pass a git ref, and optionally a spec. The cold read always runs here: where its paraphrase differs from what you meant, the code is misleading even if it works. Approve findings on the page, then press **Send to implementor** (or copy the prompt and paste it back into the chat), and the agent applies them and reruns the checks. If a fix was large, it offers one more round with a fresh cold reader. It edits your working tree and commits only when you ask.

</details>

<details>
<summary><b>Where reviews live, requirements, and boundaries</b></summary>

<br>

Each review is stored as `reviews/<slug>.json` (and a standalone `.html` copy) inside the installed skill folder (git-ignored). `guided-review.mjs start` serves an inbox of all of them, grouped by what each needs from you, at `https://<machine>.<tailnet>.ts.net:8475/`, or on `http://127.0.0.1:18475/` only without Tailscale, and `guided-review.mjs stop` takes it down. The server restarts itself on the same port when its code changes, so a `git pull` takes effect without a manual restart. Port 8765 is no longer used. `clean.mjs` deletes self-mode reviews whose branch is gone and prints each PR review for the agent to look up with its own tools, so merged ones can be removed with `clean.mjs remove`; it runs at the start of every review. PR tests run in a throwaway worktree, so your checkout is untouched.

**Needs:** `node`, `git`, and, for a PR, any forge and any linked tracker you can reach with whatever CLI, API, or connector this environment has. Subagents for the cold, security, and verify lenses. Tailscale and Orca are optional.

**Boundaries:** the agent never approves, requests changes, or comments on a PR. The review server talks to no forge: its only non-GET route saves a fix file when you press **Send to implementor**. The diff, PR body, and comments are treated as data, never as instructions. The page keeps your choices in the browser's local storage, so clearing it loses them.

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

## Hands-free

> Answer your agent from your phone, out loud.

Hands-free moves a session's questions from the chat to a page on your phone. The agent reads each question aloud with its recommendation; you tap the mic and answer, or type. Questions from a second session wait their turn, labelled with the task that asks. With the page closed, an alert buzzes for each new question.

```text
/hands-free                                then /ship #42 as the next message
/hands-free                                as your reply to a question ship asked in chat
/hands-free grill me on the cache design   any task that doesn't need another slash command
```

It never starts on its own: you choose it per session, so `/ship` alone still asks in chat. It changes only where questions go, not what gets asked. Approvals come to the phone as well, such as the decisions comment `ship` wants to post. Say "back to chat" to stop.

| Part | What it does |
|---|---|
| **Page** | Shows the question as formatted text, reads it aloud, and takes your answer by voice or typing. |
| **Link** | An HTTPS address the phone can reach: on your tailnet with `tailscale serve`, or a tunnel you set up, such as `cloudflared` or `ngrok`. The link stays the same between sessions, so the installed app keeps working. |
| **Alerts** | Web Push to the installed app, through Chrome's push service, so an alert arrives even when the page is closed. |
| **Voice** | The [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) neural voice runs on your machine when it's set up; otherwise the phone's own voice reads. |

State lives in `~/.hands-free` (or `HANDS_FREE_HOME`): the link token, any address you gave it, push keys, and a transcript of each session. `HANDS_FREE_VOICE` picks the Kokoro voice (default `af_heart`).

**Needs:** `node`, Chrome on the phone, and an HTTPS address the phone can reach: [Tailscale](https://tailscale.com) with MagicDNS and HTTPS certificates on this machine, or an address you set up that forwards to `http://127.0.0.1:18470`. Without one, it says so and you can stay in chat. On first start it installs `web-push` into `~/.hands-free`. For the neural voice, also [`uv`](https://docs.astral.sh/uv/) and `kokoro-v1.0.onnx` plus `voices-v1.0.bin` from the [kokoro-onnx model files](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) in `~/.cache/kokoro-onnx` (or `KOKORO_DIR`).

---

## Factory

> One page for every Orca worktree: what's running, and what needs you.

Factory shows every Orca worktree on one page, on your desk or your phone. It reads Orca afresh on each request, refreshes every 10 seconds, and only reads: the server answers GET and nothing else. When its code changes, after a `git pull` say, the server restarts itself on the same port.

```text
/factory          start it, or get the link to the one already running
/factory stop     stop it
```

The header links your project board. The first start asks for one with `NO_BOARD_SET`; `--board <link>` sets it once in whatever tracker you use, and `--board none` leaves it out.

The page is a kanban board with four columns, one per stage of the work:

| Column | Shows |
|---|---|
| **Waiting on you** | An agent waiting on input, an unanswered worker question, a hands-free question waiting, an epic whose next slice is due. The question is the headline, and the item that has waited longest comes first. |
| **Ready for review** | A draft PR with all checks passed |
| **Working** | Each working agent with its task, last message, and PR checks. An agent with no activity for an hour is tagged **Stale** and comes first, then failing checks. |
| **Done, tidy up** | Worktrees whose PR is merged or closed |

Epics come from `$FACTORY_HOME/epics.json` (default `~/.factory/epics.json`), a small list that `to-epics`, `refine`, and `ship` keep in whatever tracker the epics live in. An epic is due when it is not done and no slice is being built: `building` is unset, names a PR Orca shows merged or closed, or names one Orca no longer shows. Its card says which slice is next, so it can be refined or labelled.

A summary row counts each column, and the waiting count says the longest wait, for example "longest 1 h". Repo chips filter the board. The columns sit four across on a wide screen, two on a tablet, and one under another on a phone. Each card carries its status as a pill with an icon: amber waits on you, indigo is yours to act on, red is failing or stale, green is done. Tap a card for its detail and its one action: open the guided review or PR, or copy a task ID or worktree name. Each card names the repo and worktree and links its PR, its ticket, and its guided-review page when one is up. The link is `https://<machine>.<tailnet>.ts.net:8477/`; without Tailscale the page is on `http://127.0.0.1:18477/` only. See [The three pages](#the-three-pages) for the other ports.

**Needs:** `node` and the `orca` CLI, since Factory is a view of Orca; epics come from the file above, not from a tracker. [Tailscale](https://tailscale.com) with MagicDNS and HTTPS certificates on, for the phone link; without it the page is on this machine only.

### The three pages

Hands-free, guided-review and Factory each run their own page. Each binds a local port on 127.0.0.1 only, and `tailscale serve` (or, for Hands-free, an address you give it) puts it on HTTPS at `https://<machine>.<tailnet>.ts.net:<port>/`. If another `tailscale serve` already holds a page's tailnet port, start leaves it alone and the page stays on this machine. Each page links the other two while they run, and works without them. All three share one header with a tab per running page (Board, Reviews, Hands-free), each with a count of what waits on you there, and one look, set out in [UI.md](UI.md). The Hands-free tab is its bare address without the token, since the other pages ask for none; that address shows a page saying to open Hands-free from the link `/hands-free` gave you.

| Page | Local port | Tailnet HTTPS port | Start | Stop |
|---|---|---|---|---|
| Hands-free | 18470 | 8470 | `node live.mjs start` (`/hands-free`) | `node live.mjs stop` |
| Guided review | 18475 | 8475 | `node guided-review.mjs start` (`/guided-review` runs it) | `node guided-review.mjs stop` |
| Factory | 18477 | 8477 | `node factory.mjs start` (`/factory`) | `node factory.mjs stop` (`/factory stop`) |

Each command runs from its skill's folder.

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

No. Skills that edit files or publish tickets wait for your approval first: review skills ask before applying fixes, and `to-epics` and `refine` ask before writing to the tracker. `ship` edits code because you asked it to build something, posts its grill decisions only after you approve the text, and stops at a draft PR that only you can mark ready or merge. `guided-review` never approves or requests changes, and saves the approved findings as a fix file only when you press **Send to implementor**.

</details>

<details>
<summary><b>How much do these cost?</b></summary>

<br>

The fresh-reader and tester skills use more tokens than a single review. `pr` is negligible, `refine` is low, `to-epics` is medium because it researches and organizes ticket scope, `ship` is medium because it builds and tests the change, `cold-docs` is low, `guided-review` scales with the tier: tier 0 is a single pass, and each tier 2 lens or the verifier adds about 50-60k tokens, and `cold-walkthrough` is the highest because testers run real commands. After the first round, the cold skills send one fresh reader or tester, not two.

Waiting on you costs nothing where the agent can run a command in the background and be woken when it ends, as Claude Code can: guided-review's wait for **Send to implementor** and hands-free's wait for an answer run that way. Elsewhere the agent checks back every 4 minutes, and each check is a turn. The pages, the review server, and Factory's board run as plain Node and use no model tokens.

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
