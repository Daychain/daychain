// Gives a program another day and time. It is loaded before the C library
// (LD_PRELOAD) and knows two numbers: how far the date is from the true one, and
// how much time went by without anybody waiting for it. The second one counts for
// every clock, and whoever waits wakes up when its time has come. Both lie in a
// file that only the machine can write, so they can be moved while it runs.
//
// It needs nothing of its own C library, so one file serves glibc and musl.
//
// The two files beside this one, clock-aarch64.so and clock-x86_64.so, are built
// from it with Zig 0.17.1, in this folder:
//   zig cc -target aarch64-linux-gnu -shared -nostdlib -O2 -s -o clock-aarch64.so clock.c
//   zig cc -target x86_64-linux-gnu -shared -nostdlib -O2 -s -o clock-x86_64.so clock.c
// On 27 December 2026 this gave both files byte for byte, as they are here.

typedef long i64;
struct moment { i64 s, ns; };
struct small { i64 s, us; };

#define NS 1000000000L
#define REALTIME(id) ((id) == 0 || (id) == 5 || (id) == 11)
extern int *__errno_location(void);
extern void *dlsym(void *, const char *);
#define NEXT ((void *)-1L)

#if defined(__x86_64__)
enum { OPENAT = 257, CLOSE = 3, MMAP = 9, GETTIME = 228, NAP = 230 };
static long sys(long n, long a, long b, long c, long d, long e, long f) {
  register long r10 __asm__("r10") = d, r8 __asm__("r8") = e, r9 __asm__("r9") = f;
  __asm__ volatile("syscall" : "=a"(n) : "0"(n), "D"(a), "S"(b), "d"(c), "r"(r10), "r"(r8), "r"(r9) : "rcx", "r11", "memory");
  return n;
}
#elif defined(__aarch64__)
enum { OPENAT = 56, CLOSE = 57, MMAP = 222, GETTIME = 113, NAP = 115 };
static long sys(long n, long a, long b, long c, long d, long e, long f) {
  register long x8 __asm__("x8") = n, x0 __asm__("x0") = a, x1 __asm__("x1") = b, x2 __asm__("x2") = c, x3 __asm__("x3") = d, x4 __asm__("x4") = e, x5 __asm__("x5") = f;
  __asm__ volatile("svc 0" : "+r"(x0) : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4), "r"(x5) : "memory");
  return x0;
}
#endif

enum { DATE, GONE, MOVING };
static const i64 nothing[3] = {0};
static const volatile i64 *place;
static i64 told(int which) {
  if (!place) {
    long file = sys(OPENAT, -100, (long)"/clock/offset", 02000000, 0, 0, 0);
    long at = file < 0 ? -1 : sys(MMAP, 0, 4096, 1, 1, file, 0);
    if (file >= 0) sys(CLOSE, file, 0, 0, 0, 0, 0);
    place = at < 0 && at > -4096 ? nothing : (const volatile i64 *)at;
  }
  return place[which];
}
#define SINCE_START(id) ((id) == 1 || (id) == 4 || (id) == 6 || (id) == 7)
static i64 truth(int id) { struct moment t = {0, 0}; sys(GETTIME, id, (long)&t, 0, 0, 0, 0); return t.s * NS + t.ns; }
static i64 moved(int id) { return REALTIME(id) ? told(DATE) + told(GONE) : SINCE_START(id) ? told(GONE) : 0; }
static i64 shown(int id) { return truth(id) + moved(id); }
static struct moment as_moment(i64 ns) { struct moment t = {ns / NS, ns % NS}; return t; }

int clock_gettime(int id, struct moment *t) {
  long r = sys(GETTIME, id, (long)t, 0, 0, 0, 0);
  if (r < 0) { *__errno_location() = -r; return -1; }
  if (moved(id)) *t = as_moment(t->s * NS + t->ns + moved(id));
  return 0;
}
int gettimeofday(struct small *t, void *zone) {
  (void)zone;
  if (t) { i64 now = shown(0); t->s = now / NS; t->us = now % NS / 1000; }
  return 0;
}
i64 time(i64 *out) { i64 now = shown(0) / NS; if (out) *out = now; return now; }
int timespec_get(struct moment *t, int base) { return base == 1 && clock_gettime(0, t) == 0 ? base : 0; }

// The system wakes nobody because time went by here. So a wait is cut into
// pieces, and after each one it is asked how late it is: once a second, and
// every few milliseconds while time is being moved.
static i64 piece(i64 left) { i64 most = told(MOVING) ? 3000000L : NS; return left < 0 ? 0 : left < most ? left : most; }
#define REAL(gives, name, takes) static gives (*real) takes; if (!real) real = (gives(*) takes)dlsym(NEXT, #name)

// Waits for something to happen or for a length of time.
#define PIECES(long_ns, call) do { \
    i64 end = shown(1) + (long_ns); \
    for (;;) { i64 left = end - shown(1), now = piece(left); int r = call; if (r || left <= now) return r; } \
  } while (0)
static int ms(i64 ns) { return (ns + 999999) / 1000000; }
int poll(void *files, unsigned long n, int timeout) {
  REAL(int, poll, (void *, unsigned long, int));
  if (timeout <= 0) return real(files, n, timeout);
  PIECES(timeout * 1000000L, real(files, n, ms(now)));
}
int epoll_wait(int e, void *events, int n, int timeout) {
  REAL(int, epoll_wait, (int, void *, int, int));
  if (timeout <= 0) return real(e, events, n, timeout);
  PIECES(timeout * 1000000L, real(e, events, n, ms(now)));
}
int epoll_pwait(int e, void *events, int n, int timeout, const void *mask) {
  REAL(int, epoll_pwait, (int, void *, int, int, const void *));
  if (timeout <= 0) return real(e, events, n, timeout, mask);
  PIECES(timeout * 1000000L, real(e, events, n, ms(now), mask));
}
int epoll_pwait2(int e, void *events, int n, const struct moment *t, const void *mask) {
  REAL(int, epoll_pwait2, (int, void *, int, const struct moment *, const void *));
  struct moment part;
  if (!t || t->s > 1000000000L) return real(e, events, n, t, mask);
  PIECES(t->s * NS + t->ns, (part = as_moment(now), real(e, events, n, &part, mask)));
}
int ppoll(void *files, unsigned long n, const struct moment *t, const void *mask) {
  REAL(int, ppoll, (void *, unsigned long, const struct moment *, const void *));
  struct moment part;
  if (!t || t->s > 1000000000L) return real(files, n, t, mask);
  PIECES(t->s * NS + t->ns, (part = as_moment(now), real(files, n, &part, mask)));
}
// Every call writes its answer over the question, so the question is kept.
typedef struct { i64 part[16]; } files;
int select(int n, files *in, files *out, files *bad, struct small *t) {
  REAL(int, select, (int, files *, files *, files *, struct small *));
  if (!t || n > 1024 || t->s > 1000000000L) return real(n, in, out, bad, t);
  int words = (n + 63) / 64; files *all[3] = {in, out, bad}, asked[3]; struct small part;
  for (int i = 0; i < 3; i++) for (int w = 0; all[i] && w < words; w++) asked[i].part[w] = all[i]->part[w];
  i64 end = shown(1) + t->s * NS + t->us * 1000;
  for (;;) {
    i64 left = end - shown(1), now = piece(left);
    for (int i = 0; i < 3; i++) for (int w = 0; all[i] && w < words; w++) all[i]->part[w] = asked[i].part[w];
    part.s = now / NS; part.us = (now % NS + 999) / 1000;
    int r = real(n, in, out, bad, &part);
    if (r || left <= now) { left = end - shown(1); if (left < 0) left = 0; t->s = left / NS; t->us = left % NS / 1000; return r; }
  }
}

static int nap(i64 end, int id, struct moment *left) {
  for (;;) {
    i64 rest = end - shown(id), now = piece(rest); struct moment part = as_moment(now);
    if (rest <= 0) return 0;
    long r = sys(NAP, 1, 0, (long)&part, 0, 0, 0);
    if (r < 0) { rest = end - shown(id); if (left) *left = as_moment(rest < 0 ? 0 : rest); return -r; }
  }
}
int clock_nanosleep(int id, int flags, const struct moment *t, struct moment *left) {
  i64 all = t->s * NS + t->ns;
  return flags & 1 ? nap(all, id, 0) : nap(shown(1) + all, 1, left);
}
int nanosleep(const struct moment *t, struct moment *left) {
  int why = t->s < 0 || t->ns < 0 || t->ns >= NS ? 22 : nap(shown(1) + t->s * NS + t->ns, 1, left);
  if (why) *__errno_location() = why;
  return why ? -1 : 0;
}
unsigned sleep(unsigned s) { struct moment left = {0, 0}; return nap(shown(1) + s * NS, 1, &left) ? left.s + (left.ns > 0) : 0; }
int usleep(unsigned us) { return nap(shown(1) + us * 1000L, 1, 0) ? -1 : 0; }

// Waits until a moment. A date is a large number and the time since the machine
// started a small one, so what was meant can be told apart.
#define LATE 110
#define UNTIL(name, takes, gives, woke) \
  int name takes { \
    REAL(int, name, takes); \
    if (!t) return real gives; \
    const struct moment *asked = t; int id = asked->s < 1000000000L ? 1 : 0; struct moment own; t = &own; \
    for (;;) { \
      i64 left = asked->s * NS + asked->ns - shown(id), now = piece(left); own = as_moment(truth(id) + now); \
      int r = real gives, late = r == LATE || (r == -1 && *__errno_location() == LATE); \
      if (!late || left <= now) return r; \
      woke \
    } \
  }
// Nobody may lose a call that comes between two pieces, so whoever waits for one is woken for nothing, which every such wait has to expect.
UNTIL(pthread_cond_timedwait, (void *c, void *m, const struct moment *t), (c, m, t), return 0;)
UNTIL(pthread_cond_clockwait, (void *c, void *m, int clock, const struct moment *t), (c, m, clock, t), return 0;)
UNTIL(pthread_mutex_timedlock, (void *m, const struct moment *t), (m, t), )
UNTIL(sem_timedwait, (void *m, const struct moment *t), (m, t), )
UNTIL(sem_clockwait, (void *m, int clock, const struct moment *t), (m, clock, t), )
