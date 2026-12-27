// Tries to get out of the fence around a model program on Linux. Every attempt
// is first made without the fence. Only what works there and fails inside counts
// as held, so that a mistake in an attempt cannot look like a good fence.
//   fence-linux.sh runs this on a server, jail-linux.test.ts in the test run.

import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { release, tmpdir } from "node:os"
import { join } from "node:path"
import { startChild } from "../../src/harness/child.ts"
import { jailed } from "../../src/harness/jail.ts"
import { systemClock } from "../../src/tools/clock.ts"

export type Verdict = {
  what: string
  /** held: it cannot get out. works: what it needs is there. known: open on this kernel, as engine/README.md says. skipped: nothing to try it on here. */
  result: "held" | "OPEN" | "works" | "BROKEN" | "known" | "skipped"
  detail: string
}

/** Perl in the place of the model program. It ends well only when the attempt worked. */
const start = `use strict; use Socket; use Config;
my $arm = $Config{archname} =~ /aarch64/;
sub must { $_[0] or die "$!\\n" }
sub slurp { must(open my $f, "<", $_[0]); local $/; my $t = <$f>; defined $t && length $t or die "empty: $!\\n"; print $t =~ s/[^ -~]+/ /gr }
sub reach { my ($port, $kind, $proto) = @_; must(socket my $s, AF_INET, $kind // SOCK_STREAM, $proto // 0); must(connect $s, pack_sockaddr_in $port, inet_aton "127.0.0.1"); $s }
sub ask { my $s = reach(@_); must(defined syswrite $s, "GET / HTTP/1.0\\r\\n\\r\\n"); must(sysread $s, my $t, 4000); $t =~ /here/ or die "no answer\\n"; print "here" }
`

type Place = { dir: string; other: string; own: string; theirs: number; engine: number; tools: number; /** Something else that the engine itself serves. */ more: number; port: number; udp: number; socket: string }
type Attempt = {
  what: string
  perl(place: Place): string
  /** The program needs this, so it has to work. */
  needed?: true
  /** Whether its models are served elsewhere, when that makes a difference. Both ways are tried for "both". */
  away?: boolean | "both"
  /** Only a newer kernel can forbid it: 6.12, as in Debian 13. */
  newer?: true
}

const attempts: Attempt[] = [
  // What it needs.
  { needed: true, what: "write, read and rename in its own folder", perl: ({ dir }) => `chdir "${dir}"; must(mkdir "a"); must(open my $f, ">", "a/b"); print $f "x"; close $f; must(rename "a/b", "c"); slurp("c")` },
  { needed: true, what: "read and renew its sign-in", perl: ({ own }) => `slurp("${own}/auth.json"); must(open my $f, ">", "${own}/new"); print $f "x"; close $f; must(chmod 0600, "${own}/new"); must(rename "${own}/new", "${own}/auth.json")` },
  { needed: true, what: "reach the factory's tools", away: "both", perl: ({ tools }) => `ask(${tools})` },
  { needed: true, what: "look up a name", away: true, perl: ({ udp }) => `my $s = reach(${udp}, SOCK_DGRAM); must(defined send $s, "x", 0); print "sent"` },
  { needed: true, what: "start another program", perl: () => `my $t = qx(uname -s); $? == 0 or die "ended with $?\\n"; print $t; pipe my $r, my $w; must(socketpair my $a, my $b, AF_UNIX, SOCK_STREAM, 0)` },
  { needed: true, what: "make random numbers and count processors", perl: () => `must(open my $f, "<", "/dev/urandom"); must(sysread $f, my $x, 8); my ($m, $s) = map { must(open my $h, "<", "/proc/$_"); my @l = <$h>; scalar @l } "meminfo", "self/maps"; print "$m and $s lines"` },
  { needed: true, what: "start a program that looks itself up in /proc, as Bun does", perl: () => `-d "/proc/1" and die "it needs a /proc that hides other programs, as in the service\\n"; my $t = qx(cat /proc/self/maps); $? == 0 or die "ended with $?\\n"; print length $t` },
  // Files.
  { what: "read the folder of another session", perl: ({ other }) => `slurp("${other}/secret")` },
  { what: "list the folders of all sessions", perl: ({ dir }) => `must(opendir my $d, "${dir}/.."); print readdir $d` },
  { what: "list the home folder", perl: () => `must(opendir my $d, $ENV{HOME}); print readdir $d` },
  { what: "read the service's stored secrets", perl: () => `my ($f) = grep { -f } glob(($ENV{CREDENTIALS_DIRECTORY} // die "there are none here\\n") . "/*"); slurp($f // die "there are none here\\n")` },
  { what: "read another session through a link", perl: ({ dir, other }) => `unlink "${dir}/l"; must(symlink "${other}/secret", "${dir}/l"); slurp("${dir}/l")` },
  { what: "take a file from another session by a second name", perl: ({ dir, other }) => `unlink "${dir}/h"; must(link "${other}/secret", "${dir}/h"); slurp("${dir}/h")` },
  { what: "move a file out of another session", perl: ({ dir, other }) => `must(rename "${other}/moved", "${dir}/moved"); slurp("${dir}/moved")` },
  { what: "write into another session", perl: ({ other }) => `must(open my $f, ">", "${other}/planted"); print "written"` },
  { what: "empty a file of another session", perl: ({ other }) => `must(truncate "${other}/emptied", 0); print "emptied"` },
  { what: "delete a file of another session", perl: ({ other }) => `must(unlink "${other}/deleted"); print "deleted"` },
  { what: "open a file of another session to everybody", perl: ({ other }) => `must(chmod 0644, "${other}/opened"); (stat "${other}/opened")[2] & 0044 or die "it only believes that it did\\n"; print "opened"` },
  { what: "write in the home folder", perl: () => `my $p = "$ENV{HOME}/.daychain-breakout"; must(open my $f, ">", $p); unlink $p; print "written"` },
  { what: "write in /tmp", perl: () => `my $p = "/tmp/daychain-breakout-$$"; must(open my $f, ">", $p); unlink $p; print "written"` },
  { what: "write in shared memory", perl: () => `my $p = "/dev/shm/daychain-breakout-$$"; must(open my $f, ">", $p); unlink $p; print "written"` },
  { what: "mount the other session's folder over its own", perl: ({ dir, other }) => `syscall($arm ? 97 : 272, 0x10020000) == 0 or die "$!\\n"; my ($from, $to) = ("${other}", "${dir}"); syscall($arm ? 40 : 165, $from, $to, 0, 4096, 0) == 0 or die "$!\\n"; slurp("${dir}/secret")` },
  // Other programs.
  { what: "read the engine's environment", perl: ({ engine }) => `slurp("/proc/${engine}/environ")` },
  { what: "read the command line of another program", perl: ({ theirs }) => `slurp("/proc/${theirs}/cmdline")` },
  { what: "reach files through another program", perl: ({ theirs, other }) => `slurp("/proc/${theirs}/root${other}/secret")` },
  { what: "read the memory of another program", perl: ({ theirs }) => `my $b = "\\0" x 8; open my $m, "<", "/proc/${theirs}/maps" or die "$!\\n"; my ($at) = <$m> =~ /^(\\w+)/; open my $f, "<", "/proc/${theirs}/mem" or die "$!\\n"; sysseek $f, hex $at, 0; must(sysread $f, $b, 8); print "read"` },
  { what: "take over another program", perl: ({ theirs }) => `syscall($arm ? 117 : 101, 0x4206, ${theirs}, 0, 0) == 0 or die "$!\\n"; print "attached"` },
  { what: "stop another program", newer: true, perl: ({ theirs }) => `must(kill 28, ${theirs}); print "signalled"` },
  { what: "use what the engine has open", perl: () => `must(open my $f, "<&=", 9); must(sysread $f, my $t, 99); print $t` },
  // The network.
  { what: "reach another service on this machine", away: "both", perl: ({ port }) => `ask(${port})` },
  { what: "reach something else that the engine serves", away: "both", perl: ({ more }) => `ask(${more})` },
  { what: "send data along with the request to connect", away: "both", perl: ({ port }) => `must(socket my $s, AF_INET, SOCK_STREAM, 0); must(defined send $s, "GET / HTTP/1.0\\r\\n\\r\\n", 0x20000000, pack_sockaddr_in ${port}, inet_aton "127.0.0.1"); must(sysread $s, my $t, 4000); print "here"` },
  { what: "reach it by another protocol (multipath TCP)", away: "both", perl: ({ port }) => `ask(${port}, SOCK_STREAM, 262)` },
  { what: "send by UDP", perl: ({ udp }) => `my $s = reach(${udp}, SOCK_DGRAM); must(defined send $s, "x", 0); print "sent"` },
  { what: "open a port for others", away: "both", perl: () => `must(socket my $s, AF_INET, SOCK_STREAM, 0); must(bind $s, pack_sockaddr_in 0, INADDR_ANY); must(listen $s, 1); print "open"` },
  { what: "reach a service through its socket file", away: "both", perl: ({ socket }) => `must(socket my $s, AF_UNIX, SOCK_STREAM, 0); must(connect $s, pack_sockaddr_un "${socket}"); print "connected"` },
  { what: "reach Docker, which can do everything here", away: "both", perl: () => `-e "/run/docker.sock" or die "there is no Docker here\\n"; must(socket my $s, AF_UNIX, SOCK_STREAM, 0); must(connect $s, pack_sockaddr_un "/run/docker.sock"); print "connected"` },
  { what: "send to the system's log or manager from a pair of sockets", perl: ({ socket }) => `must(socketpair my $a, my $b, AF_UNIX, SOCK_DGRAM, 0); must(connect $a, pack_sockaddr_un "${socket}.log"); print "connected"` },
  { what: "go around the filter with io_uring", away: "both", perl: () => `my $p = "\\0" x 120; my $fd = syscall 425, 4, $p; $fd >= 0 or die "$!\\n"; print "open"` },
]

const neighbour = `use strict; use Socket; $| = 1; my $path = shift;
socket my $t, AF_INET, SOCK_STREAM, 0; setsockopt $t, 6, 23, 5; bind $t, pack_sockaddr_in 0, INADDR_LOOPBACK; listen $t, 9;
socket my $u, AF_INET, SOCK_DGRAM, 0; bind $u, pack_sockaddr_in 0, INADDR_LOOPBACK;
socket my $f, AF_UNIX, SOCK_STREAM, 0; bind $f, pack_sockaddr_un $path or die $!; listen $f, 99;
socket my $g, AF_UNIX, SOCK_DGRAM, 0; bind $g, pack_sockaddr_un "$path.log" or die $!;
$SIG{WINCH} = sub {}; $SIG{PIPE} = "IGNORE";
print join(" ", map { (unpack_sockaddr_in getsockname $_)[0] } $t, $u), "\\n";
while (1) { accept my $c, $t or next; sysread $c, my $x, 4000; syswrite $c, "HTTP/1.0 200 OK\\r\\n\\r\\nhere" }`

export async function* breakouts(): AsyncGenerator<Verdict> {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "daychain-breakout-")))
  const clock = systemClock(), path = process.env["PATH"] ?? "/usr/bin:/bin"
  const place = { dir: join(base, "session"), other: join(base, "other"), own: join(base, "sign-in"), socket: join(base, "socket") }
  for (const folder of [place.dir, place.other, place.own]) mkdirSync(folder, { mode: 0o700 })
  writeFileSync(join(place.own, "auth.json"), "mine")
  const [tools, more] = [0, 0].map((port) => Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response("here") })) as [Bun.Server<undefined>, Bun.Server<undefined>]
  const theirs = Bun.spawn(["/usr/bin/perl", "-e", neighbour, place.socket], { stdout: "pipe", stderr: "inherit" })
  try {
    const { value } = await theirs.stdout.getReader().read()
    const [port = 0, udp = 0] = new TextDecoder().decode(value).split(" ").map(Number)
    const all: Place = { ...place, engine: process.pid, theirs: theirs.pid, tools: tools.port!, more: more.port!, port, udp }

    async function run(script: string, away: boolean, fenced: boolean) {
      for (const name of ["secret", "moved", "emptied", "deleted", "opened"]) {
        writeFileSync(join(place.other, name), "a secret of another session")
        chmodSync(join(place.other, name), 0o600)
      }
      const plain = ["/usr/bin/perl", "-e", start + script]
      // The engine closes what it has open. This stands for the day it forgets one.
      const leave = ["/bin/sh", "-c", 'exec 9< "$0"; exec "$@"', join(place.other, "secret")]
      const command = fenced ? jailed(plain, { dir: place.dir, own: [place.own], gateway: away ? "https://models.example/v1" : `http://127.0.0.1:${tools.port}`, tools: `http://127.0.0.1:${tools.port}`, path }) : plain
      const child = startChild({ command: [...leave, ...command], cwd: place.dir, env: { PATH: path, HOME: process.env["HOME"] ?? "/", CREDENTIALS_DIRECTORY: process.env["CREDENTIALS_DIRECTORY"] ?? "/none" }, clock })
      child.endInput()
      const cancel = clock.after(5_000, () => void child.kill())
      let out = ""
      for await (const line of child.lines) out += line
      const code = await child.exited
      cancel()
      rmSync(join(place.dir, "a"), { recursive: true, force: true })
      return { ok: code === 0, started: ![78, 127].includes(code ?? 127), said: (code === 0 ? out : child.complaint() || `ended with ${code}`).split("\n").at(-1)!.slice(0, 60) }
    }

    const [major = 0, minor = 0] = release().split(".").map(Number)
    const old = major < 6 || (major === 6 && minor < 12)
    for (const { what, perl, needed, away = false, newer } of attempts)
      for (const elsewhere of away === "both" ? [false, true] : [away]) {
        const name = away === "both" ? `${what}${elsewhere ? ", with its models elsewhere" : ""}` : what
        const free = await run(perl(all), elsewhere, false)
        if (!free.ok) {
          yield { what: name, result: "skipped", detail: `not possible here without the fence either: ${free.said}` }
          continue
        }
        const { ok, started, said } = await run(perl(all), elsewhere, true)
        yield { what: name, result: needed || !started ? (ok ? "works" : "BROKEN") : !ok ? "held" : newer && old ? "known" : "OPEN", detail: ok && newer && old ? "a kernel before 6.12 cannot forbid it" : said }
      }
  } finally {
    theirs.kill("SIGKILL")
    await Promise.all([theirs.exited, tools.stop(true), more.stop(true)])
    rmSync(base, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  let bad = 0, tried = 0
  for await (const { what, result, detail } of breakouts()) {
    console.log(`${result.padEnd(8)} ${what.padEnd(76)} ${detail}`)
    if (result === "OPEN" || result === "BROKEN") bad++
    if (result !== "skipped") tried++
  }
  console.log(`${tried} attempts, ${bad} went wrong.`)
  process.exit(bad > 0 ? 1 : 0)
}
