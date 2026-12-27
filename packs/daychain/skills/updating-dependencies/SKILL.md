---
name: updating-dependencies
description: How to bring packages up to date without breaking the product or letting something bad in. Use it when a task raises a version, adds or removes a package, or when a security notice names one.
metadata:
  roles: coder, senior, rescuer
---

1. **Begin green.** Run the check before you touch anything. If it fails now, that comes first. The lock file says what is really installed; the other file only says what was asked for.

2. **Never take a version from memory.** Look it up where the project gets its packages. If you cannot reach that place, say which versions you could not look up, and stop there. A version that you think you remember may not exist, or may be old.

3. **Make three piles.**
   - A security hole that concerns this product: now, and alone.
   - Small steps, where only the last or the middle number changes: together in one change.
   - Large steps, where the first number changes, or the middle one while the first is 0: one at a time.

4. **Read what changed**, for every version between ours and the new one. Look for removed, renamed, default, requires. Then search our code for each use and compare. A default that changed is the worst kind: nothing fails, and the product does something else. When a default matters to us, write the value out in our code.

5. **Is it still the same package?** Look before you take it:
   - it has been out for at least a week, unless it closes a hole;
   - the same people publish it;
   - it does not suddenly run a program while it is installed;
   - it does not bring along packages that have nothing to do with it;
   - the name is right, letter by letter, and the licence still fits.

   If one of these is odd, keep the old version and report it. This is how bad code gets into good products.

6. **Before you add one**, ask whether twenty lines of our own would do. Every package is something that somebody has to keep up to date from now on.

7. **Change it with the package manager.** Never edit the lock file by hand. Both files belong in the same change. Read what is different in the lock file: is there anything that nobody asked for?

8. **Afterwards**, run the check and try one place where the package is really used. If no test covers that place, write that test before the update, with the old version.

9. **A notice about a hole** says how bad it could be somewhere. What counts is whether we use that part and whether somebody outside can reach it. If the step that closes it is small, take it either way. Never silence a notice without a reason and a date.

10. **If it breaks**, do not work around it in ten places. Go back to the old version and say what stands in the way.

Hand over one line for each package: from, to, what is different for us, and how you know. Name those you held back as well, with the reason and what would settle it.
