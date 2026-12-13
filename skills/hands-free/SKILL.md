---
name: hands-free
description: Move this session's questions to your phone — the agent asks out loud, you answer by voice or typing, and an alert buzzes when the page is closed. Invoke with /hands-free [task]; send /ship as the next message.
disable-model-invocation: true
---

# Hands-free

From `/hands-free` until this session's task ends, every question for the human goes to their phone instead of the chat. The human is away from the screen, somewhere they can listen. Whatever skill or task is running still decides _what_ to ask; this skill only decides _where_.

`<skill dir>` is the folder holding this SKILL.md, and `live` below means `node <skill dir>/live.mjs`. Needs `node`, Chrome on the phone, and an HTTPS address the phone can reach: Tailscale with MagicDNS and HTTPS certificates on this machine, or one the human sets up (see Start). The neural voice is optional (`uv` and the Kokoro model files, see the README); without it the phone's own voice reads.

## 1. Start

Run `live start` and give the human the link it prints, once.

When it prints `NO_PHONE_ADDRESS`, ask the human in chat, once: either turn on Tailscale, or give an `https://` address that forwards to `http://127.0.0.1:18470` on this machine (a tunnel such as `cloudflared` or `ngrok`, or their own reverse proxy), or stay in chat. With an address, run `live start --url <address>`; it is kept for later sessions, and `live start --url tailscale` goes back to the tailnet. If start fails any other way, say why in one line and keep asking in chat. Then carry on:

- **A task is already running** (for example, `/hands-free` sent as the reply to a ship question): resume it where it stopped, starting by asking the waiting question on the phone.
- **`/hands-free` came with a task:** start that task now.
- **Neither:** wait for the next message.

When the human asks to go back to chat, on the phone or in chat, run `live stop` and ask the rest in chat.

## 2. Ask on the phone

Ask every question you would have put in chat with `live ask "<question>" --rec "<your recommendation>" --from "<task, e.g. ship #42>"`, adding `--title` and one `--option` per choice when the question has choices, and use the answer it prints.

- **One question per ask.** When a skill asks in rounds, such as grilling's numbered frontier, ask that round's questions one after another, in order.
- **Give a title and the choices when there are some.** `--title "<a few words>"` heads the question, and the question text explains it. Pass each choice as its own `--option "<choice>"`, not as a list in the question, so the phone shows them as buttons and the human can tap one or say its number. `--rec 2` recommends the second choice. The answer printed is the choice's text, or the human's own words.
- **Write to be heard:** one or two plain sentences, or a title and a short paragraph or two when the decision needs it. Light markdown (bold, `inline code`, a short list) shows on screen and is read without its symbols. A fenced block shows on screen and is not read. No tables.
- **`--from` names the task.** Another session may be asking too; its questions wait their turn.
- **On `NO_ANSWER_YET <id>`,** the human is away; keep waiting, since they answer every question. When your agent can run a command in the background and wake you when it ends, run `live wait <id> --for 120` that way, so the wait costs no turns. Otherwise run `live wait <id>` in the foreground; it returns after about 4 minutes, and you run it again on each `NO_ANSWER_YET`.
- **Approvals go to the phone too.** For text the human must approve before you post it, such as ship's decisions comment, say what it is in one sentence, put the full text in a fenced block, and recommend posting it or what to change.

## 3. Report milestones

Run `live say "<one sentence>"` at milestones the human would want to hear while away: grilling done, build started, checks green or red, PR opened.

## 4. Stop

When the task that needed the human ends, run `live stop`. It prints the transcript path. If it says another session still has a question waiting, the server stays up for that session; you are done.
