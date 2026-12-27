# The frontier-scan monitor

A scheduled agent that keeps `docs/frontier-snapshot.md` correct. It runs on Anthropic's servers on the 1st and 15th of
each month at 05:00 UTC, checks prices, models and product features at their sources, and keeps **one** draft pull
request up to date with corrections. If nothing important changed, it does nothing. It never merges.

It is not the `frontier-scan` workflow:

| | Monitor (this page) | Workflow (`scripts/frontier-scan.workflow.mjs`) |
|---|---|---|
| What it does | One agent corrects what has gone out of date | About 100 agents rebuild the whole snapshot |
| When | 1st and 15th, by itself | When you ask for it in a Claude Code session |
| Cost | API wallet, at most about $5 a run | Your Max subscription |

## The parts

| Part | Where |
|---|---|
| Its instructions | `agents/frontier-scan-agent.md`. The copy on `main` is the one that goes live |
| Finding, continuing and saving the one PR | `scripts/frontier_pr.py`, which the agent runs |
| Changing the live settings | `scripts/frontier-monitor.mjs`, which you run |
| Tests for both scripts | `scripts/frontier-monitor.test.mjs` |

The live agent is `agent_01FoF2hJGMYJ5cP6P9v1EbVe` and its schedule is `depl_01Gpjjk7u7H8HJNDzgCDYtL4`.

## What it can and cannot do

`frontier_pr.py` enforces these, whatever the agent decides:

- It looks for an open PR on a `frontier-scan/` branch in this repo and continues it. It only makes a new branch when
  there is none. If GitHub does not answer, it stops.
- It changes only `docs/frontier-snapshot.md`.
- It will not save a change to a category or status in section 3. Those affect ProveIt's verdicts, so the agent suggests
  them in the PR description and you decide.
- If the PR conflicts with `main`, it stops and says so in the run's report.

The agent also has a shell, so these limits guard against mistakes, not against a determined attacker. The GitHub token
is the real boundary: it must reach this repo only. `main` has no branch protection, so nothing on GitHub's side stops
that token pushing to it.

## Cost

Each run has a hard cap of **$5**, set as a budget on the schedule, so two runs a month cost at most about $10. The step
in progress when a run reaches the cap still finishes, so a run can go slightly over. A normal run should cost $2 to $3.
That is an estimate: `status` shows the real figures. Each save also starts the repo's OpenAI review, which is billed
separately.

Raising the cap or running more often needs Claire's approval.

## Changing it

You need Node 22 and an Anthropic API key. Run `npm ci` once, then:

| Command | What it does |
|---|---|
| `node scripts/frontier-monitor.mjs status` | Shows the live settings and what recent runs cost. Changes nothing |
| `node scripts/frontier-monitor.mjs apply` | Puts `main`'s instructions, the model, the cap and a GitHub token live |
| `node scripts/frontier-monitor.mjs test` | Starts one real run, waits, and reports its cost |
| `node scripts/frontier-monitor.mjs pause` | Stops scheduled runs. `unpause` starts them again |

The script asks for keys without showing them, and never stores them. Nothing appears as you paste. If a key is left
empty, the script stops and changes nothing.

**Merging a change to the instructions does not make it live.** The schedule stays on the version it was given until you
run `apply`.

`apply` updates the existing agent and schedule. It makes every check before it changes anything, then reads the live
settings back.

### The GitHub token

`apply` needs a fine-grained token. Create it at <https://github.com/settings/personal-access-tokens/new>:

- **Repository access:** Only select repositories, then `cla1redonald/proveit`
- **Permissions:** Contents, read and write. Pull requests, read and write.

`apply` prints the token's expiry date. When it expires, runs can no longer update the PR. Make a new token and run
`apply` again.

## If something goes wrong

- **No PR after a run:** usually nothing important had changed. Run `status`, then open the run in the Claude Console to
  read its last message.
- **`GitHub API ... returned 401`, or a failed push:** the token has expired or lacks a permission.
- **"Conflicts with main":** resolve it on the PR, or close the PR and the next run starts afresh.
- **`budget_reached`:** the run hit the cap. Whatever it had saved is in the PR.
