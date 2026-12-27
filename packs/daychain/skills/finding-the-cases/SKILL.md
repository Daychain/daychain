---
name: finding-the-cases
description: How to find the inputs that break something, before you write the tests. Use it when you know what should work and need the cases for it, above all with amounts, dates, lists, steps in an order, and text that people type.
metadata:
  roles: tester, coder
---

A test of the usual case finds little, because everybody thinks of that one while they build. Look for the others in this order.

1. **Write down everything the result depends on.** Not only the arguments: also what is stored already, the time, who asks, and what happened before.

2. **Cut each of them where the behaviour changes**, and take the last value before the cut and the first one after it. "Free from 50 euros" needs 49.99 and 50.00. With only 20 and 80, a `>` in place of `>=` stays green. A range has two ends, so it has four such values.

3. **Go through the kinds.**

   | Kind | Values that break things |
   |---|---|
   | Numbers | 0, 1, below zero, the largest allowed and one more, one that does not divide evenly |
   | Lists | none, one, many, two that are equal, already in order, in the opposite order |
   | Text | empty, only spaces, accents and other alphabets, a quote and `<`, a line break, far too long |
   | Dates | the last day of a month, 29 February, the night the clock changes, a minute before midnight elsewhere |
   | Steps | the same one twice, one that is not allowed yet, one after the end |

4. **Put rules together that touch the same result.** Free delivery and an extra for speed are each right alone. Whether both together are right, nobody has asked yet. Take pairs, not everything with everything.

5. **Look for something that is always true** and check it over many inputs: the parts add up to the whole, reading back gives what was written, sorting twice changes nothing. Use a fixed list or a fixed seed, so that the test says the same every time. This finds the cases you did not think of.

6. **Throw out.** For each case, name the mistake that this one catches and no other does. If there is none, leave it out. Ten cases that each mean something are better than forty that nobody reads.

Put the cases into one table in the test: input, expected value, and a few words that say why this case is there. Work out each expected value by hand from the task, never by running the code.

If the task does not say what happens at a cut, do not choose for it. That is a gap in the task. Report it with the exact input: "For exactly 12 instalments the task says allowed in one place and not in the other."
