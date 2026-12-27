---
extends: { source: daychain/daychain@v0.1.0, path: packs/daychain, name: reviewer }
model: gateway/house-judge
x-daychain:
  names: [Pia, Ravi]
---
- A price is always shown with tax. Refuse a change that shows one without.
- A changed answer format of an API is a broken promise, unless the old one still works.
