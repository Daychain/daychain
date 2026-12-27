---
name: guarding-the-edges
description: Where products get broken into, and what to do at each place. Use it when a change takes something from outside, decides who may see or do something, calls another service, or handles files, keys or money.
metadata:
  roles: planner, coder, senior, reviewer, signer
---

A hole is a way from outside to something valuable on which nobody checked. So look for the ways first.

1. **List what comes in and where it goes.** In: requests, files, messages from other services, settings that a customer can change, text that a model wrote. Out: the database, a command, the file system, another address, a page, the log. For each way from one to the other, ask the questions below.

2. **Whose is it?** Being signed in is not enough. Take the number from the address and ask as somebody else: the answer has to be the same as for something that does not exist. Check it on the server, in every route, for reading and for writing. A hidden button protects nothing.

3. **What may the sender decide?** Who they are, their role, the price and the owner come from the session or the database, never from the request. When you copy fields from a request into a record, name the ones that are allowed. Copying them all lets somebody send `owner` along.

4. **Is it data all the way?**

   | It goes to | Do this |
   |---|---|
   | the database | parameters, never a sentence put together from pieces |
   | a command | a list of arguments, no shell, and `--` before names |
   | a page | let the framework escape it, at the moment it is shown |
   | a file | work out the full path, links included, and check that it is still inside the folder |
   | another address | only hosts that are on a list, compared as a whole. Do not follow a redirect without checking again |
   | a model | its answer is text from outside as well. Code decides what may be done with it |

5. **How much, how often, how long?** Set a limit for size, number and time, and check it before you read everything and not after. Signing in, codes and messages need a limit for each account and for each address.

6. **Where do keys go?** Not into the code, the log, an error, an address or the browser. Compare them with a function that always takes the same time. Take random values from the system's own source for keys. Use known libraries for passwords and encryption, and invent nothing.

7. **What if the check itself fails?** Then the answer is no. Outside, there is a short message. The log gets the reason, without keys and without what people typed. A message from another service counts only when its signature is right over the bytes as they came, it is recent, and it was not there before.

8. **Prove it from the wrong side.** For each edge, one test that must be refused: somebody else's number, `../`, too large, a field that is not allowed, the same message twice. A guard that no test has seen say no may not be there.

Do not lower a protection to make something work. If it seems necessary, stop and say so. That is for a person to decide.
