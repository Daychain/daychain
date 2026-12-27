// Every tab type the app has. A screen has a folder with a file `tabs.tsx`, which says what the screen offers, and that
// file is found here by itself: see shell/README.md.

import { registerPages } from "./actions"

import.meta.glob("./*/tabs.tsx", { eager: true })
registerPages()
