# Several slices at once: choosing the lanes

For the main session: at the hand-over, when the owner chooses how many slices may run together. The choice can change at any
time later. The project has the rest in its own files: the rules in `research/plan/delivery-process.md`, section 18, and the steps of a
round, with commands, in `research/delivery/running-slices.md`, "Several slices at once".

- [What a worktree is](#what-a-worktree-is)
- [Three ways of working](#three-ways-of-working)
- [Which slices may run together](#which-slices-may-run-together)
- [What the machine can take](#what-the-machine-can-take)
- [What K6 prepares](#what-k6-prepares)

## What a worktree is

A git worktree is a second working folder of the same repository, with its own branch checked out. Both folders share the history,
so a commit made in one is visible in the other at once, without a push.

Two agents that build in one folder overwrite each other's files, and each one's test run sees the other's half-written code. A
folder and a branch for each slice ends that: every slice is built and tested as if it were alone, and the two meet only in a merge,
which the main session makes with open eyes. Such a slice with its folder, branch, ports and container project is called a **lane**.

## Three ways of working

The setting is `lanes` in `research/delivery/delivery.config.json`. It takes effect with the next round. Lanes belong to one session on one
computer. Several people on several computers are something else, and so is every project with pull requests: there it stays `single`, and
`research/delivery/pull-requests.md` says how the slices are shared out (K6 puts it there).

| `lanes` | At the same time | Good | Costs |
|---|---|---|---|
| `single` | One agent, on one slice, in the main folder | Nothing to merge, the calmest, the smallest use of the allowance | One slice after the other |
| `paired` | The validator of the last slice in the main folder, and the implementer of the next in a worktree that starts from the last slice's commit | Validating no longer holds up building, also when the plan is a chain; one merge a round | A pair moves at the pace of the slower one, and the next slice is built on work that is still being checked |
| `parallel` | Several implementers, a worktree each. Merging and validating stay one at a time | Independent slices are built side by side | More merges, more disk and memory, the allowance goes faster, validators queue |

How to choose, when the owner has no wish of their own:

- **`single`** while the foundations are laid, because everything else rests on them and a validator still changes much there; on a weak
  machine; when the allowance is tight.
- **`paired`** once the foundations stand. It is the usual way.
- **`parallel`** when `next-slices.mjs` keeps naming more slices that fit together than a pair can take, their tests are light, and the
  machine has room. Go back to `paired` when finished slices wait longer for their validator than they took to build.

`maxAgents` is the upper limit for all agents together, validators included.

## Which slices may run together

`node research/plan/next-slices.mjs` decides it by the rules of section 18 and names the reason for every slice it leaves out; `--lanes`
asks what a larger number would give. A pair may be a slice and the one that builds on it. Lanes in `parallel` have to be independent of each
other, because each starts without the others' code. It compares paths, so it is only as good as the write sets. Read the scopes too: two slices can
touch different files and still both change what a screen, a route or a message means. When in doubt, one after the other. A slice
that is hard to place next to any other is often cut the wrong way; [planning.md](planning.md) says how the plan is cut.

## What the machine can take

- **Building gains, testing does not.** Heavy commands take turns through the machine lock, which all worktrees share. A second lane
  saves time while agents read and write; as soon as all of them test, they queue. A waiting run is not a stuck one.
- **Disk.** Each lane has a whole checkout, its installed packages, its build output and its containers' volumes. A package manager that
  links from one common store makes this far cheaper than one that copies.
- **Memory.** Each lane may run a development server, a type checker and containers. Count what one lane needs, leave room for the
  owner's own programs, and set limits for containers. A machine that swaps is slower with two lanes than with one, and its tests fail
  for reasons that are not in the code.
- **The allowance.** Two agents use it up about twice as fast. If it runs out in the middle of a round, everything stops half done; near a
  limit, finish the round and open no new one.

## What K6 prepares

Also when the project starts with `single`, so that the owner can switch later without a repair:

- what "Before the first lane" in the project's `running-slices.md` asks for: the names of the port variables, no fixed ports or
  container names, the lanes' folder left out by every tool;
- write sets cut narrowly enough that slices fit side by side, which is the plan's work in K5.
