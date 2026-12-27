/** Files that are built into the program: a text as it is, a picture as the path where it can be read. */
declare module "*.md" { const text: string; export default text }
declare module "*.png" { const path: string; export default path }
declare module "*.mjs" { const text: string; export default text }
