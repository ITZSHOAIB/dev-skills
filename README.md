<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
    <img src="assets/hero-light.svg" alt="A restaurant kitchen: order #42 on the ticket rail, steaks on a flaming grill, a plated dish under a heat lamp, three tasting spoons, and a service bell mid-ding." width="100%">
  </picture>
</p>

<h3 align="center">Agent skills that run your dev work like a good kitchen.<br>The agent cooks. You call the pass.</h3>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-38bdf8.svg?style=flat-square" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/skills-8-6fd3ff.svg?style=flat-square" alt="8 skills">
  <img src="https://img.shields.io/badge/works%20with-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20OpenCode-f59e0b.svg?style=flat-square" alt="Works with Claude Code, Codex and OpenCode">
</p>

<p align="center"><b><a href="#quick-start">Quick start</a></b> · <a href="#the-skills">Skills</a> · <a href="#the-kitchen-line">The kitchen line</a> · <a href="#house-rules">House rules</a></p>

<p align="center">
  <img src="assets/cook-demo.gif" alt="A /cook run: claim ticket #7, six grill questions answered with 'yes to all', two tests fail first, the code is cooked, 28 unit and 4 end-to-end tests pass, the gate says ok, a draft PR, a clean review round on another model, and PR #23 is ready for the human to merge." width="820">
  <br>
  <sub>One real <code>/cook</code> run (it was called <code>/ship</code> then), condensed: <a href="https://github.com/ITZSHOAIB/to-mcp-app/pull/23">to-mcp-app#7 → PR #23</a>. You speak twice: at the grill and at the pass.</sub>
</p>

## Quick start

```sh
npx skills add ITZSHOAIB/dev-skills -g
```

> **`/ship` is now `/cook`.** Claude Code added [its own `/ship`](https://code.claude.com/docs/en/ship-command) and reserves the name, so ours no longer loaded there. [What changed, and how to update](skills/cook/README.md#renamed-from-ship).

Then open a new agent session and try one:

```text
/cook "add a --version flag" --no-pr     build something small, test-first
/guided-review main                      a fresh pair of eyes on your branch
```

## The kitchen line

```mermaid
flowchart LR
    A["🧾 Order<br/><b>to-epics</b> · <b>refine</b>"] --> B["🔥 Cook<br/><b>cook</b>"]
    B --> C["🥄 Taste ×3<br/><b>guided-review</b>"]
    C -->|"not yet"| B
    C -->|"needs a call"| D
    C -->|"clean"| D["🔔 You merge"]
```

You speak twice: when the order is taken (open decisions), and at the pass (the merge). Everything in between runs on its own.

## The skills

<table>
<tr>
<td width="50%" valign="top">

### 🧾 [To Epics](skills/to-epics/README.md)
Turns a PRD into a few domain epics with one-line slices.<br>
`/to-epics docs/prd.md`

</td>
<td width="50%" valign="top">

### 🔪 [Refine](skills/refine/README.md)
Turns a report, or an epic's next slice, into a ticket ready to build.<br>
`/refine #57`

</td>
</tr>
<tr>
<td valign="top">

### 🔥 [Cook](skills/cook/README.md)
Builds a ticket test-first, opens a PR, reviews it until clean.<br>
`/cook #42`

</td>
<td valign="top">

### 🥄 [Guided Review](skills/guided-review/README.md)
Reviews a PR or your branch; only verified findings reach you.<br>
`/guided-review <PR or branch>`

</td>
</tr>
<tr>
<td valign="top">

### 📝 [PR](skills/pr/README.md)
Writes a PR body that reviews in a minute. Runs on its own.<br>
`"write the PR body"`

</td>
<td valign="top">

### 👀 [Cold Docs](skills/cold-docs/README.md)
Newcomer readers try your docs and report where they got lost.<br>
`/cold-docs ./docs`

</td>
</tr>
<tr>
<td valign="top">

### 🧪 [Cold Walkthrough](skills/cold-walkthrough/README.md)
Fresh testers install and use your product from the docs alone.<br>
`/cold-walkthrough my-package`

</td>
<td valign="top">

### ⚙️ Works with
Claude Code, Codex (`$cook`), OpenCode, any [Agent Skills](https://agentskills.io) agent.<br>
`cold-review` is an alias for `guided-review`.

</td>
</tr>
<tr>
<td colspan="2" valign="top">

### 🍽️ [Design Page](skills/design-page/README.md)
Outside the kitchen line: designs a page people understand in seconds, from real design references and three working samples.<br>
`/design-page the landing page`

</td>
</tr>
</table>

## House rules

- 🔔 **Only you merge.** No skill approves or merges. `cook` stops for you on anything that needs a decision.
- 🔎 **Every finding is verified** against the source before it reaches you; invented ones are dropped.
- 📏 **Small slices.** `cook` claims its ticket and [stops a diff](skills/cook/README.md#hard-limits) too big to review or touching what only you should change.
- 🐟 **Fresh eyes** where context blinds: the cold skills send zero-context readers, then check what they say ([Elephant-Goldfish Model](https://github.com/google/elephant-goldfish-model)).

Why it works this way: [My Light Software Factory: AI Agents Ship, I Decide](https://sohab.dev/blog/light-ai-software-factory-human-in-the-loop), by [Sohab Sk](https://sohab.dev).

---

<sub>Built on ideas from [Matt Pocock's skills](https://github.com/mattpocock/skills), [Anthropic's code-review plugin](https://claude.com/plugins/code-review), [obra's superpowers](https://github.com/obra/superpowers) and [HumanLayer's skills](https://github.com/humanlayer/skills). `design-page` packages a technique shared by [Smith Gajjar](https://github.com/smithg09). Installed with the [Vercel Skills CLI](https://github.com/vercel-labs/skills). [MIT](LICENSE).</sub>
