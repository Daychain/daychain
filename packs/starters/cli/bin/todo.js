#!/usr/bin/env node
import { run } from "../src/todo.js"

const { code, text } = run(process.argv.slice(2), process.env.TODO_FILE ?? "todo.json")
if (text) (code ? console.error : console.log)(text)
process.exitCode = code
