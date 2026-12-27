import { expect, test } from "bun:test"
import { outline } from "../../src/context/outline"

const names = (path: string, text: string) => outline(path, text).map(entry => `${entry.name} ${entry.from}-${entry.to}`)

test("TypeScript: declarations, members of a class, and where each ends", () => {
  const text = `import { x } from "y"

/** Saves it. */
export async function save(
  title: string,
): Promise<void> {
  const inner = () => 1
  if (title) {
    inner()
  }
}

// A type.
export type Note = {
  title: string
}
const hidden = 3
const helper = (a: number) => a
export const LIMIT = 5

export class Store<T> extends Base {
  private items: T[] = []
  constructor(private readonly db: Db) {
    super()
  }
  static async open(path: string): Promise<Store<string>> {
    for (const a of []) {
      use(a)
    }
    return new Store(path)
  }
}
export default class App {}
`
  expect(names("a.ts", text)).toEqual(["save 4-11", "Note 14-16", "helper 18-18", "LIMIT 19-19", "Store 21-32", "Store.constructor 23-25", "Store.open 26-31", "App 33-33"])
  expect(outline("a.ts", text)[0]!.text).toBe("export async function save(")
})

test("Python: nested methods, decorators and constants", () => {
  const text = `LIMIT = 3

@dataclass
class Scope:
    name: str

    def check(self):
        def inner():
            pass
        return inner

    async def load(self):
        pass


def encode(value):
    return value
`
  expect(names("a.py", text)).toEqual(["LIMIT 1-1", "Scope 4-13", "Scope.check 7-10", "Scope.load 12-13", "encode 16-17"])
})

test("Rust: methods belong to the type they are implemented for", () => {
  const text = `pub struct Log { size: u64 }

impl<T: Clone> Store for Log {
    fn new(size: u64) -> Self {
        Log { size }
    }
    pub(crate) async fn flush(&self) -> Result<()> {
        Ok(())
    }
}

pub const MAX: u64 = 5;
macro_rules! check { () => {} }
`
  expect(names("a.rs", text)).toEqual(["Log 1-1", "Log 3-10", "Log.new 4-6", "Log.flush 7-9", "MAX 12-12", "check 13-13"])
})

test("Go: functions, methods and types", () => {
  const text = `package main

type Store struct {
	path string
}

func (s *Store) Save(title string) error {
	return nil
}

func main() {
}
`
  expect(names("a.go", text)).toEqual(["Store 3-5", "Store.Save 7-9", "main 11-12"])
})

test("Markdown: a heading holds its smaller headings, and a # inside a code block is no heading", () => {
  const text = "intro\n\n# Guide\ntext\n## Set up\n```sh\n# not a heading\n```\n## Set up\nagain\n# End\n"
  expect(names("a.md", text)).toEqual(["guide 3-10", "set-up 5-8", "set-up-1 9-10", "end 11-12"])
})

test("a hostile line of code or heading takes no time", () => {
  const from = performance.now()
  outline("a.md", "# a" + " ".repeat(200_000) + "b\n")
  outline("a.rs", "impl" + " for x".repeat(50_000) + "\n")
  outline("a.ts", "class A {\n  " + "a(".repeat(200_000) + ";\n}\n")
  expect(performance.now() - from).toBeLessThan(500)
})

test("a language without patterns has no outline", () => {
  expect(outline("a.txt", "function a() {}")).toEqual([])
})
