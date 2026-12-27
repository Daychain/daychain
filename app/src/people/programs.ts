// Made by dev/people/programs.ts from integrations/src/connect/targets.ts. Do not change it here: run "bun dev/people/programs.ts".

/** `gives`: "package" is the tools and the skills, "tools" only the tools. `tried`: done with the program itself. `says`: what a person does, where no command can. */
export type Connectable = { id: string; name: string; kind: "claude-code" | "codex" | "claude" | "agent"; gives: "package" | "tools"; tried: boolean; says: string | null }

export const PROGRAMS: readonly Connectable[] = [
  {"id":"claude-code","name":"Claude Code","kind":"claude-code","gives":"package","tried":true,"says":null},
  {"id":"codex","name":"Codex","kind":"codex","gives":"package","tried":true,"says":null},
  {"id":"copilot","name":"Copilot CLI","kind":"agent","gives":"package","tried":true,"says":null},
  {"id":"antigravity","name":"Antigravity","kind":"agent","gives":"package","tried":true,"says":null},
  {"id":"claude-desktop","name":"Claude Desktop","kind":"claude","gives":"tools","tried":false,"says":null},
  {"id":"claude-web","name":"Claude on the web, phone and Cowork","kind":"claude","gives":"tools","tried":false,"says":"Claude's own servers have to reach your factory, so it needs an address on the internet. Open https://claude.ai/customize/connectors, add a custom connector, and give it that address with /mcp at the end. Then sign in on the page of your factory."},
  {"id":"chatgpt","name":"ChatGPT","kind":"agent","gives":"tools","tried":false,"says":"ChatGPT's own servers have to reach your factory, so it needs an address on the internet. In the settings of ChatGPT, turn on the developer mode for plugins, make one from the address of your factory with /mcp at the end, and sign in on the page of your factory."},
  {"id":"opencode","name":"OpenCode","kind":"agent","gives":"tools","tried":true,"says":null},
  {"id":"oh-my-pi","name":"Oh My Pi","kind":"agent","gives":"package","tried":true,"says":null},
  {"id":"zed","name":"Zed","kind":"agent","gives":"tools","tried":true,"says":null},
  {"id":"dsh","name":"DeepSeek Harness","kind":"agent","gives":"tools","tried":true,"says":null},
  {"id":"gemini","name":"Gemini CLI","kind":"agent","gives":"tools","tried":false,"says":null},
  {"id":"cursor","name":"Cursor","kind":"agent","gives":"tools","tried":false,"says":null},
  {"id":"vscode","name":"VS Code","kind":"agent","gives":"tools","tried":false,"says":null},
  {"id":"warp","name":"Warp","kind":"agent","gives":"tools","tried":false,"says":null},
  {"id":"droid","name":"Droid","kind":"agent","gives":"tools","tried":false,"says":null},
  {"id":"pi","name":"pi","kind":"agent","gives":"tools","tried":false,"says":null},
]

/** What any other program that speaks MCP takes in its settings, under a name of its own. */
export const settingsFor = (as: string): string => "{\n  \"mcpServers\": {\n    \"daychain\": {\n      \"command\": \"daychain\",\n      \"args\": [\n        \"mcp\",\n        \"--as\",\n        \"" + as + "\"\n      ]\n    }\n  }\n}"
