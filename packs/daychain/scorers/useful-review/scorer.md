---
name: Useful review
description: Whether the author could act on the review without asking anything.
workers: [reviewer, signer]
labels:
  - { value: useful, score: 1, description: "Every finding is a real defect with a place and an example, or the yes says what was looked at." }
  - { value: noisy, score: 0.5, description: Some findings are preferences or cannot be acted on. }
  - { value: misleading, score: 0, description: "It refuses for something that is not wrong, or lets a defect through that is visible in the change." }
passingScore: 0.8
samplingRate: 20
---
Read the task, the agreed numbers, the change and the review.

1. For each finding, check its example against the change. If it does not go wrong as described, answer `misleading`.
2. Go through the agreed numbers yourself. If one is plainly not met and the review says yes, answer `misleading`.
3. If a finding has no place, no example, or is about taste, answer `noisy`.

A short yes is fine when the change is good. More findings do not make a better review.
