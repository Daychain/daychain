---
name: designing-a-screen
description: How to make a screen that is clear, works in every state and looks like the rest of the product. Use it when you plan or build something that people see, before you write the first line of it.
metadata:
  roles: planner, coder, senior
---

1. **One sentence first.** Who is here, what do they want, and what will most of them press? That one thing gets the one strong button of the screen. Everything else is quieter. Two strong buttons mean that nobody has decided.

2. **Use what is there.** Find the colours, sizes, spaces and ready-made pieces of this project, and look at two screens that exist. Take from them. Add a new value only when nothing fits, and add it where the others are, with a name. If the product has no look yet, decide a few things once and write them down as variables: one accent colour, a few greys, one row of spaces such as 4, 8, 16, 24, 40, three sizes of text, one roundness.

3. **Write the words before the layout.** Use real words and real data, with the longest name and the largest amount you can expect. The heading says what is here. A button says what happens: "Send invoice", not "Submit" or "OK". The message afterwards uses the same word: "Invoice sent".

4. **Every state.** A screen that only knows "full" is a third of a screen.
   - Nothing yet: what will be here, and how to begin.
   - Loading: something keeps the place, so that nothing jumps.
   - One, and very many.
   - An error: what happened, what the person can do now, and what they typed is still there.
   - Not allowed, and done.

5. **Order.** What matters most is read first. Things that belong together stand close together. Space separates better than lines and boxes. Amounts stand under each other, right-aligned, with digits of equal width. Lines of text stay under about 70 characters. Begin with the width of a phone, 320 pixels: nothing is cut off and nothing scrolls sideways.

6. **For everybody.**
   - Real elements: `button`, `a`, `label`, `table`. Your own only when there is none.
   - Every field has a label that stays visible. Grey text inside the field is not a label.
   - Contrast of 4.5 to 1 for text, 3 to 1 for large text and for the edges of controls. Work it out, do not guess.
   - Colour is never the only sign. A late invoice says "Overdue" and is not only red.
   - Whoever uses the keyboard sees where they are. Never take the outline away without a better one.
   - Areas to press are at least 24 pixels, and 44 on a phone. Movement explains something or is not there, and stops when the device asks for less.

7. **Take away.** For each thing ask what would be missed. Usually nothing is lost with a greeting, a slogan, small pictures in place of words, a box inside a box, a shadow on everything, or a colour that runs into another.

8. **Look at it.** Open it narrow and wide, empty and full, in light and dark if the product has both. Half close your eyes: does what you named in step 1 stand out? Change it and look again. If you had no way to look, say so in your handoff. Do not write that it looks good.

Text that comes from people or from a service is shown as text and never put into the page as code.
