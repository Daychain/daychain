---
displayName: Weekly tidying
triggers:
  - { provider: schedule, event: cron_fired, schedule: { name: friday, cron: "0 15 * * 5" } }
x-daychain: { limits: { usdPerRun: 1, runsPerDay: 1 } }
---
Look for one thing that got in somebody's way this week: a slow test, an unclear name, a page nobody can find. Propose a small goal that puts it right.
