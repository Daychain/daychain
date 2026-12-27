import { quoted } from "../text"
import type { Repo } from "./repo"

/** What one language finds out about a repository. */
export type Draft = {
  /** For people, for example "Node" or "Kotlin". */
  language: string
  /** The package manager, for people. */
  manager: string | null
  /** Null when no Linux image can build it. */
  image: string | null
  setup: string[][]
  /** By name: test, lint, typecheck, build. */
  checks: Record<string, string[]>
  start: Start | null
  /** Why there is no `start`, when more is known than that. */
  noStart?: string | null
  hosts: string[]
  env?: Record<string, string>
  memoryMb?: number
  pids?: number
  /** What was assumed or not found, in plain sentences. */
  notes: string[]
}
export type Start = { command: string[]; port: number; ready?: string }

export type Language = {
  name: string
  /** Files that say that a folder is a project in this language, the most telling first. */
  manifests: string[]
  /** Endings of its source files. The language with most of them is the main one. */
  sources: RegExp
  detect(repo: Repo, manifest: string): Draft
}

/** `cd` into a folder first. A computer always starts in the root of the project. */
export const inside = (folder: string, command: string[]): string[] => ["sh", "-c", `cd ${quoted(folder)} && ${command.map(quoted).join(" ")}`]
