---
name: failing-test-first
description: How to write a test that fails for the right reason before the code exists. Use it when you write or repair tests, and when you fix a bug that no test caught.
metadata:
  roles: tester, coder, senior, rescuer
---

A test is worth keeping only if it fails when the behaviour is missing. Prove that before you hand it over.

1. Take one acceptance point. Say in one sentence what someone using the product would see when it works. That sentence is the test's name.
2. Test through the door the user comes through: the public function, the command, the HTTP route. Do not reach into private state. A test tied to internals breaks when someone tidies up and stays green when the product breaks.
3. Choose inputs that tell a right implementation from a lazy one. For each test, name one wrong implementation that would still pass. If you can name one, change the input or add a case. The usual ones:
   - returns a fixed value: use two different inputs with different answers;
   - ignores an argument: change only that argument;
   - handles one item but not none or many: test 0, 1 and 3;
   - swallows the error: check the message or status, and that nothing was changed.
4. Run it. It must fail now, on the assertion, with a message that names the missing behaviour. A failure on an import, a typo or a missing fixture proves nothing. Fix that and run it again.
5. Keep it steady. No sleeping, no real clock, no network, no order between tests, no shared files. Pass the time in. Wait for a condition, not for a duration.
6. For a bug: reproduce it with the exact input from the report first, and check that the test fails the way the report says.

Do not write a test that repeats the implementation, checks that a mock was called when you could check the result, or accepts anything (`toBeTruthy`, "does not throw") where an exact value is known.

When you hand over, give the command, the failing line it printed, and which acceptance point each test covers. If a point cannot be tested, say which one and why.
