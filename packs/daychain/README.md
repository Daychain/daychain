# The factory in the box

This is what a Daychain factory is when nothing is changed. It is written in the [Open Factory Spec](../../docs/open-factory-spec.md) 0.2.0, in the form the spec calls a shared-source directory. The opinions behind it are in [The Daychain way](../../docs/the-daychain-way.md).

| File | What it is |
|---|---|
| `blueprints/way.yaml` | the steps of the work, and where a person is asked |
| `workers/` | who does each step, and what they are told |
| `settings/standard.yaml` | the limits and protections |
| `runners/` | computers for Node, Python and Rust projects |
| `skills/` | a failing test, handing over, reporting a finding, and eight more: cutting a goal, finding the cases, tracing a change, trying like a customer, designing a screen, updating dependencies, guarding the edges, making skills |
| `scorers/` | three judges of finished work; shown, not run yet |

A project takes it over with an import and changes only what it wants different: [Daychain as a framework](../../docs/framework.md). The program carries a copy of this folder, so nothing is fetched.

No model is named here. The person who uses it chooses.

The text of each worker is the text in `engine/src/context/prompts`, and the skills are those in `engine/skills` and, the eight that come along, in `extend/box/skills`, where each also has its reason and a trial task. They are changed there and never here: `cd factory && RENEW=1 bun test test/box.test.ts` writes them into this folder, and the same test without `RENEW` fails when they differ and names this command. `{{additional_instructions}}` marks where a project's own words go.
