// Daychain's own list of services: one JSON file for each, tried or described from
// the pages of the service. It is part of the program and changes with a release.

import type { Entry, ResolvedConnector } from "../../contract"
import atlassian from "./atlassian.json"
import awsKnowledge from "./aws-knowledge.json"
import buildkite from "./buildkite.json"
import cloudflareDocs from "./cloudflare-docs.json"
import context7 from "./context7.json"
import deepwiki from "./deepwiki.json"
import exa from "./exa.json"
import figma from "./figma.json"
import github from "./github.json"
import gitlab from "./gitlab.json"
import grafana from "./grafana.json"
import huggingface from "./huggingface.json"
import linear from "./linear.json"
import microsoftLearn from "./microsoft-learn.json"
import neon from "./neon.json"
import notion from "./notion.json"
import npm from "./npm.json"
import osv from "./osv.json"
import sentry from "./sentry.json"
import stripe from "./stripe.json"
import supabase from "./supabase.json"
import terraform from "./terraform.json"
import vercel from "./vercel.json"

const all = [atlassian, awsKnowledge, buildkite, cloudflareDocs, context7, deepwiki, exa, figma, github, gitlab, grafana, huggingface, linear, microsoftLearn, neon, notion, npm, osv, sentry, stripe, supabase, terraform, vercel]
export const catalogue: readonly Entry[] = all as unknown as Entry[]

/** Whether an address belongs to an entry. Where the owner fills in the host, the path has to be the same. */
function matches(start: string, url: URL): boolean {
  const [, host = "", path = "/"] = /^https?:\/\/([^/]+)([^?]*)/.exec(start) ?? []
  if (host === "{host}") return path.length > 1 && url.pathname === path
  return new RegExp(`^${host.split(/\{[^}]*\}/).map(part => part.replace(/[.*+?^$()|[\]\\]/g, "\\$&")).join("[^.]+")}$`).test(url.hostname)
}

/**
 * What it is called for people. Anybody can answer at the path of a kind of server that everybody runs for themselves, so the name of
 * the kind alone would say too much. Its address stands first, unless it is the one that the makers run.
 */
export function titleOf(connector: Pick<ResolvedConnector, "from" | "url" | "image">, name: string): string {
  const entry = entryOf(connector), host = connector.url === null ? "" : new URL(connector.url).hostname
  if (!entry) return name
  return !entry.start.url?.includes("{host}") || MAKERS_OWN.has(host) ? entry.title : `${host} (set up as ${entry.title})`
}
const MAKERS_OWN = new Set(["gitlab.com"])

/**
 * What Daychain knows about a connector, by its address or its program. `from` only chooses between two for the same place:
 * whoever leaves it out does not get rid of what is known, and whoever writes the name of a trusted one does not get its trust.
 */
export function entryOf(connector: Pick<ResolvedConnector, "from" | "url" | "image">): Entry | null {
  const image = connector.image?.name.split("@")[0], url = connector.url === null ? null : new URL(connector.url)
  const found = image ? catalogue.filter(entry => entry.start.image?.name.split("@")[0] === image) : url ? catalogue.filter(entry => entry.start.url !== undefined && !entry.start.image && matches(entry.start.url, url)) : []
  return found.find(entry => entry.name === connector.from) ?? found[0] ?? null
}
