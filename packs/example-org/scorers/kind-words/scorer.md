---
name: Kind words
description: Whether texts for customers follow the house style.
stages: [build]
labels:
  - { value: kind, score: 1, description: Every new text follows the house style. }
  - { value: stiff, score: 0, description: At least one text blames the reader or cannot be understood. }
passingScore: 1
samplingRate: 10
---
Read only the texts that a customer sees in this change. Compare them with the house style. When there are none, answer `kind`.
