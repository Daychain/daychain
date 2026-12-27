import assert from "node:assert/strict"
import { request } from "node:http"
import { after, before, test } from "node:test"
import { greeting } from "../public/greeting.js"
import { server } from "../server.js"

let port
before(() => new Promise(done => server.listen(0, () => { port = server.address().port; done() })))
after(() => server.close())

/** Sends the path as it is. fetch() would tidy it up first. */
const get = (path, method = "GET") => new Promise((done, fail) => {
  request({ port, path, method }, response => {
    let body = ""
    response.setEncoding("utf8").on("data", part => { body += part }).on("end", () => done({ status: response.statusCode, type: response.headers["content-type"], body }))
  }).on("error", fail).end()
})

test("the page is there, with everything it needs", async () => {
  const page = await get("/")
  assert.equal(page.status, 200)
  assert.match(page.type, /^text\/html/)
  assert.match(page.body, /<h1>It works\.<\/h1>/)
  for (const [, file] of page.body.matchAll(/(?:href|src)="([^"]+)"/g)) assert.equal((await get(`/${file}`)).status, 200, file)
})

test("what is not there is said plainly", async () => {
  assert.equal((await get("/nothing.html")).status, 404)
  assert.equal((await get("/%")).status, 400)
  assert.equal((await get("/", "POST")).status, 405)
})

test("only the public folder can be read", async () => {
  for (const path of ["/../package.json", "/%2e%2e/package.json", "/..%2fpackage.json"]) assert.equal((await get(path)).status, 404, path)
})

test("the greeting fits the time of day", () => {
  assert.deepEqual([3, 9, 15, 21].map(greeting), ["Good night.", "Good morning.", "Good afternoon.", "Good evening."])
})
