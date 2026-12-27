// The whole program with the stand-in for the service in it: what the tests on a real Linux install. Everything else is as it is shipped.
if (process.argv[2] === "serve") (await import("./service")).serve("0.1.0")
else await import("../../src/program")

export {}
