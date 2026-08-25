import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import type { Repo } from "./lib/github";
import {
  CACHE_TTL,
  RateLimitError,
  fetchRepos,
  gradientColors,
  gradientFor,
  readRepoCache,
  sanitizeUsername,
  timeAgo,
  writeRepoCache,
} from "./lib/github";
import Dock from "./components/Dock";
import RepoCard from "./components/RepoCard";
import {
  AlertIcon,
  ArrowRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  GithubIcon,
  LogoMark,
  PauseIcon,
  PlayIcon,
  RetryIcon,
} from "./components/icons";

const DEFAULT_USER = "hongyuekai427-bit";
const QUICK_PICKS = ["hongyuekai427-bit", "gaearon", "sindresorhus", "EvanYou", "kentcdodds"];
const CAPACITY_OPTIONS = [5, 10, 15];
const SKELETON_HEIGHTS = [36, 44, 52, 56, 52, 44, 36];

/* Carousel progression — scale / opacity / blur / cumulative spread (% of card width) */
const SCALES = [1, 0.85, 0.7, 0.55, 0.55];
const OPACITIES = [1, 0.7, 0.5, 0.3, 0];
const BLURS = [0, 2, 4.5, 7, 9];
const SPREADS = [0, 80, 62, 55, 52];

function cardStyle(d: number, maxDepth: number, count: number): CSSProperties {
  const ad = Math.min(Math.abs(d), 4);
  let offset = 0;
  for (let k = 1; k <= ad; k++) offset += SPREADS[k];
  offset *= (count <= 3 ? 1.14 : 1) * Math.sign(d); // wider spacing for tiny sets
  const hidden = Math.abs(d) > maxDepth;
  return {
    transform: `translate(-50%, -50%) translateX(${offset}%) rotateY(${
      d * -14
    }deg) scale(${SCALES[ad]})`,
    opacity: hidden ? 0 : OPACITIES[ad],
    zIndex: 40 - ad * 10,
    filter:
      ad === 0
        ? "none"
        : `blur(${BLURS[ad]}px) saturate(${1 - ad * 0.12}) brightness(${1 - ad * 0.07})`,
    transition: `transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.45s ease, filter 0.45s ease`,
    willChange: "transform",
  };
}

/* Rate-limit panel — counts down to GitHub's reset and auto-retries at zero. */
function RateLimitPanel({ resetAt, onRetry }: { resetAt: number; onRetry: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const retried = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const remain = Math.max(0, Math.ceil((resetAt - now) / 1000));
  const mm = String(Math.floor(remain / 60)).padStart(2, "0");
  const ss = String(remain % 60).padStart(2, "0");

  useEffect(() => {
    if (remain === 0 && !retried.current) {
      retried.current = true;
      onRetry();
    }
  }, [remain, onRetry]);

  return (
    <div className="rise mx-auto w-full max-w-md" role="alert">
      <div className="glass flex flex-col items-center gap-4 rounded-[20px] px-8 py-10 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full border border-amber-300/25 bg-amber-300/10 text-amber-300">
          <ClockIcon className="h-6 w-6" />
        </span>
        <p className="font-display text-xl font-bold">Rate limit reached</p>
        <p className="text-sm leading-relaxed text-mist-300">
          GitHub's API is cooling down. The dock will retry automatically when the
          window resets.
        </p>
        <p
          className="font-mono text-3xl font-bold tracking-[0.2em] text-cyan-300 tabular-nums"
          aria-live="polite"
        >
          {mm}:{ss}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 flex items-center gap-2 rounded-[10px] border border-white/12 bg-white/[0.06] px-5 py-2.5 font-display text-sm font-bold text-mist-100 outline-none transition-all duration-200 hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/[0.1] focus-visible:ring-2 focus-visible:ring-cyan-300/70 active:scale-95"
        >
          <RetryIcon className="h-4 w-4" />
          Retry now
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [input, setInput] = useState(DEFAULT_USER);
  const [user, setUser] = useState<string | null>(null);
  const [pendingUser, setPendingUser] = useState(DEFAULT_USER);
  const [allRepos, setAllRepos] = useState<Repo[]>([]);
  const [maxRepos, setMaxRepos] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rateLimit, setRateLimit] = useState<number | null>(null);
  const [cacheInfo, setCacheInfo] = useState<{ ts: number } | null>(null);
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(
    () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  const [stageHover, setStageHover] = useState(false);
  const [vw, setVw] = useState(() => window.innerWidth);
  const [cycleKey, setCycleKey] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);

  const repos = useMemo(() => allRepos.slice(0, maxRepos), [allRepos, maxRepos]);
  const count = repos.length;

  /* responsive layout */
  const isMobile = vw < 640;
  const isTablet = vw < 1024;
  const maxDepth = isMobile ? 1 : isTablet ? 2 : 3; // side cards per side
  const cardWidth = isMobile
    ? "min(340px, 86vw)"
    : isTablet
      ? "min(500px, 58vw)"
      : "min(560px, 46vw)";

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      clearTimeout(t);
      t = setTimeout(() => setVw(window.innerWidth), 140); // debounced
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      clearTimeout(t);
    };
  }, []);

  const load = useCallback(async (raw: string) => {
    const username = sanitizeUsername(raw);
    if (!username) {
      setError("Type a GitHub username first — letters, numbers, hyphens.");
      setLoading(false);
      return;
    }
    setInput(username);
    setPendingUser(username);
    setLoading(true);
    setError(null);
    setRateLimit(null);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // serve fresh cache instantly when available (5-minute TTL)
    const cached = readRepoCache(username);
    if (cached && Date.now() - cached.ts < CACHE_TTL) {
      setAllRepos(cached.repos);
      setUser(username);
      setActive(0);
      setCacheInfo({ ts: cached.ts });
      setLoading(false);
      return;
    }

    try {
      const fresh = await fetchRepos(username, controller.signal);
      writeRepoCache(username, fresh);
      setAllRepos(fresh);
      setUser(username);
      setActive(0);
      setCacheInfo(null);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      if (err instanceof RateLimitError) {
        setAllRepos([]);
        setUser(null);
        setRateLimit(Math.max(err.resetAt, Date.now() + 1000));
      } else {
        // network/API failure — fall back to stale cache if we have any
        const stale = readRepoCache(username);
        if (stale) {
          setAllRepos(stale.repos);
          setUser(username);
          setActive(0);
          setCacheInfo({ ts: stale.ts });
          setError(null);
        } else {
          setAllRepos([]);
          setUser(null);
          setError((err as Error).message);
        }
      }
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(DEFAULT_USER);
    return () => abortRef.current?.abort();
  }, [load]);

  // keep active in range when capacity shrinks
  useEffect(() => {
    if (count > 0 && active >= count) setActive(0);
  }, [count, active]);

  const step = useCallback(
    (dir: 1 | -1) => {
      if (count === 0) return;
      setActive((a) => (a + dir + count) % count);
    },
    [count]
  );

  // keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  // pointer parallax for ambient orbs
  useEffect(() => {
    let raf = 0;
    let lastX = 0;
    let lastY = 0;
    const onMove = (e: MouseEvent) => {
      lastX = e.clientX;
      lastY = e.clientY;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const x = (lastX / window.innerWidth - 0.5) * 2;
        const y = (lastY / window.innerHeight - 0.5) * 2;
        rootRef.current?.style.setProperty("--par-x", x.toFixed(3));
        rootRef.current?.style.setProperty("--par-y", y.toFixed(3));
      });
    };
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void load(input);
  };

  const cyclicDelta = (i: number) => {
    if (count <= 1) return 0;
    const half = Math.floor(count / 2);
    return ((((i - active) % count) + count + half) % count) - half;
  };

  const ready = !loading && !error && count > 0;
  const [ac1, ac2] = count > 0 ? gradientColors(gradientFor(active)) : ["#00d4ff", "#0099ff"];

  return (
    <div
      ref={rootRef}
      className="relative flex min-h-screen flex-col overflow-x-clip bg-ink-950 font-body text-mist-100"
    >
      {/* ---------- ambient background ---------- */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="bg-grid absolute inset-0" />
        <div
          className="orb-wrap"
          style={{
            top: "-190px",
            left: "-140px",
            transform:
              "translate3d(calc(var(--par-x,0)*30px), calc(var(--par-y,0)*22px), 0)",
          }}
        >
          <div className="orb orb-a" />
        </div>
        <div
          className="orb-wrap"
          style={{
            top: "-140px",
            right: "-120px",
            transform:
              "translate3d(calc(var(--par-x,0)*-24px), calc(var(--par-y,0)*18px), 0)",
          }}
        >
          <div className="orb orb-b" />
        </div>
        <div
          className="orb-wrap"
          style={{
            bottom: "-220px",
            left: "16%",
            transform:
              "translate3d(calc(var(--par-x,0)*20px), calc(var(--par-y,0)*-26px), 0)",
          }}
        >
          <div className="orb orb-c" />
        </div>
        <div
          className="orb-wrap"
          style={{
            bottom: "-120px",
            right: "10%",
            transform:
              "translate3d(calc(var(--par-x,0)*-18px), calc(var(--par-y,0)*-14px), 0)",
          }}
        >
          <div className="orb orb-d" />
        </div>
        <div className="bg-noise absolute inset-0" />
      </div>

      {/* ---------- header ---------- */}
      <header className="relative z-10 flex items-center justify-between px-5 pt-5 pb-3 sm:px-8">
        <div className="flex items-center gap-3">
          <span
            className="gloss relative flex h-10 w-10 items-center justify-center rounded-[12px] text-ink-950"
            style={{ background: "linear-gradient(135deg, #00d4ff, #0099ff)" }}
          >
            <LogoMark className="h-5.5 w-5.5" />
          </span>
          <div>
            <p className="font-display text-lg leading-none font-extrabold tracking-tight">
              GitDock
            </p>
            <p className="mt-1 font-mono text-[9px] tracking-[0.28em] text-mist-500 uppercase">
              github repo dock
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <p className="hidden items-center gap-1.5 font-mono text-[11px] text-mist-500 md:flex">
            <span className="text-mist-300">GET</span> /users/
            <span className="font-bold text-cyan-300">{user ?? "…"}</span>/repos
            <span className="caret -mb-0.5 inline-block h-3.5 w-[7px] bg-cyan-300/80" />
          </p>
          <a
            href={user ? `https://github.com/${user}` : "https://github.com"}
            target="_blank"
            rel="noreferrer"
            aria-label="View profile on GitHub"
            className="glass flex h-9 w-9 items-center justify-center rounded-[10px] text-mist-300 transition-all duration-200 hover:-translate-y-0.5 hover:text-white"
          >
            <GithubIcon className="h-4.5 w-4.5" />
          </a>
        </div>
      </header>

      {/* ---------- console bar ---------- */}
      <section className="relative z-10 px-5 sm:px-8">
        <form
          onSubmit={onSubmit}
          className="glass flex flex-wrap items-center gap-2 rounded-[16px] p-2"
        >
          <label className="flex min-w-[220px] flex-1 items-center gap-2 rounded-[10px] border border-white/[0.07] bg-black/25 px-3.5 transition-colors duration-200 focus-within:border-cyan-300/50">
            <span className="font-mono text-sm font-bold text-cyan-300">@</span>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="github username"
              spellCheck={false}
              autoComplete="off"
              aria-label="GitHub username"
              className="w-full bg-transparent py-2.5 text-sm text-mist-100 outline-none placeholder:text-mist-500/60"
            />
          </label>

          <div className="flex items-center gap-1 px-1">
            <span className="mr-1 hidden font-mono text-[9px] tracking-[0.22em] text-mist-500 uppercase sm:block">
              capacity
            </span>
            {CAPACITY_OPTIONS.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setMaxRepos(v)}
                aria-pressed={maxRepos === v}
                className={`rounded-[8px] px-2.5 py-1.5 font-mono text-[11px] font-bold transition-all duration-200 ${
                  maxRepos === v
                    ? "bg-cyan-300/15 text-cyan-300 shadow-[inset_0_0_0_1px_rgba(0,212,255,0.35)]"
                    : "text-mist-500 hover:bg-white/[0.05] hover:text-mist-100"
                }`}
              >
                {v}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="group flex items-center gap-2 rounded-[10px] px-5 py-2.5 font-display text-sm font-bold text-ink-950 transition-all duration-200 active:scale-95 disabled:opacity-60"
            style={{ background: "linear-gradient(135deg, #00d4ff, #0099ff)" }}
          >
            Dock it
            <ArrowRightIcon className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
          </button>
        </form>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-mono text-[9px] tracking-[0.24em] text-mist-500 uppercase">
            try
          </span>
          {QUICK_PICKS.map((pick) => (
            <button
              key={pick}
              type="button"
              onClick={() => void load(pick)}
              className={`rounded-full border px-3 py-1 text-xs transition-all duration-200 hover:-translate-y-0.5 ${
                user === pick
                  ? "border-cyan-300/50 bg-cyan-300/10 text-cyan-300"
                  : "border-white/10 text-mist-300 hover:border-white/25 hover:text-white"
              }`}
            >
              {pick}
            </button>
          ))}
          <p
            role="status"
            aria-live="polite"
            className="ml-auto hidden font-mono text-[10px] tracking-wider text-mist-500 sm:block"
          >
            {loading
              ? `querying api.github.com/users/${pendingUser}…`
              : cacheInfo
                ? `${count} repos · served from cache · ${timeAgo(new Date(cacheInfo.ts).toISOString())}`
                : ready
                  ? `${count} repos · forks filtered · sorted by update`
                  : rateLimit
                    ? "rate limited — countdown running"
                    : "awaiting a valid handle"}
          </p>
        </div>
      </section>

      {/* ---------- stage ---------- */}
      <main
        className="relative z-10 flex min-h-0 flex-1 flex-col justify-center px-4 py-4 sm:px-8"
        onMouseEnter={() => setStageHover(true)}
        onMouseLeave={() => setStageHover(false)}
        onTouchStart={(e) => {
          touchX.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          if (Math.abs(dx) > 48) step(dx < 0 ? 1 : -1);
          touchX.current = null;
        }}
      >
        {loading ? (
          <div className="rise mx-auto flex w-full max-w-xl flex-col items-center gap-7">
            <div className="glass flex flex-col items-center gap-4 rounded-[20px] px-10 py-9">
              <span className="relative h-14 w-14">
                <span className="absolute inset-0 animate-spin rounded-full border-2 border-white/10 border-t-cyan-300" />
                <span
                  className="absolute inset-2 animate-spin rounded-full border-2 border-white/5 border-b-[#ff6b6b]"
                  style={{ animationDirection: "reverse", animationDuration: "1.5s" }}
                />
                <span className="absolute inset-[22px] animate-pulse rounded-full bg-cyan-300/70" />
              </span>
              <p className="font-display text-lg font-bold">Docking @{pendingUser}…</p>
              <p className="font-mono text-[10px] tracking-[0.22em] text-mist-500 uppercase">
                fetching · filtering forks · sorting by update
              </p>
            </div>
            <div className="flex items-end gap-2 opacity-70" aria-hidden="true">
              {SKELETON_HEIGHTS.map((h, i) => (
                <span
                  key={i}
                  className="shimmer w-12 rounded-[14px] border border-white/[0.06]"
                  style={{ height: h, animationDelay: `${i * 90}ms` }}
                />
              ))}
            </div>
          </div>
        ) : rateLimit ? (
          <RateLimitPanel resetAt={rateLimit} onRetry={() => void load(input)} />
        ) : count === 0 && user ? (
          <div className="rise mx-auto w-full max-w-md" role="status">
            <div className="glass flex flex-col items-center gap-4 rounded-[20px] px-8 py-10 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-mist-500">
                <GithubIcon className="h-6 w-6" />
              </span>
              <p className="font-display text-xl font-bold">No public repositories yet</p>
              <p className="text-sm leading-relaxed text-mist-300">
                @{user} hasn't published any originals — forks are filtered out of the
                dock. Try another handle from the quick picks.
              </p>
            </div>
          </div>
        ) : error ? (
          <div className="rise mx-auto w-full max-w-md">
            <div className="glass flex flex-col items-center gap-4 rounded-[20px] px-8 py-10 text-center" role="alert">
              <span className="flex h-14 w-14 items-center justify-center rounded-full border border-amber-300/25 bg-amber-300/10 text-amber-300">
                <AlertIcon className="h-6 w-6" />
              </span>
              <p className="font-display text-xl font-bold">Dock jammed</p>
              <p className="text-sm leading-relaxed text-mist-300">{error}</p>
              <button
                type="button"
                onClick={() => void load(input)}
                className="mt-1 flex items-center gap-2 rounded-[10px] border border-white/12 bg-white/[0.06] px-5 py-2.5 font-display text-sm font-bold text-mist-100 transition-all duration-200 hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/[0.1] active:scale-95"
              >
                <RetryIcon className="h-4 w-4" />
                Retry
              </button>
            </div>
          </div>
        ) : (
          <div key={`${user}-${maxRepos}`} className="rise">
            {/* carousel */}
            <div
              className="relative"
              style={{ perspective: "1700px" }}
              aria-roledescription="carousel"
              aria-label={user ? `${user} repositories` : "repositories"}
            >
              <button
                type="button"
                onClick={() => step(-1)}
                aria-label="Previous repository"
                className="glass absolute top-1/2 left-0 z-40 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-mist-300 outline-none transition-all duration-200 hover:scale-110 hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-300/70 active:scale-95 sm:left-3"
              >
                <ChevronLeftIcon className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => step(1)}
                aria-label="Next repository"
                className="glass absolute top-1/2 right-0 z-40 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-mist-300 outline-none transition-all duration-200 hover:scale-110 hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-300/70 active:scale-95 sm:right-3"
              >
                <ChevronRightIcon className="h-5 w-5" />
              </button>

              <div className="relative mx-auto h-[372px] w-full max-w-[900px] sm:h-[430px]">
                {/* spotlight layers, tinted by the active card's gradient */}
                <div
                  aria-hidden="true"
                  className="absolute top-[-70px] left-1/2 z-0 h-[340px] w-[300px] -translate-x-1/2 blur-2xl sm:w-[460px]"
                  style={{
                    background: `linear-gradient(to bottom, ${ac1}2b, transparent 85%)`,
                    clipPath: "polygon(50% 0, 100% 100%, 0 100%)",
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute top-1/2 left-1/2 z-0 h-[440px] w-[min(700px,94vw)] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
                  style={{
                    background: `radial-gradient(closest-side, ${ac1}38, ${ac2}1a 55%, transparent 78%)`,
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute bottom-[2%] left-1/2 z-0 h-20 w-[min(600px,84vw)] -translate-x-1/2 rounded-[100%] blur-2xl"
                  style={{
                    background: `radial-gradient(closest-side, ${ac1}45, transparent 75%)`,
                  }}
                />

                {repos.map((repo, i) => {
                  const d = cyclicDelta(i);
                  return (
                    <RepoCard
                      key={repo.html_url}
                      repo={repo}
                      gradient={gradientFor(i)}
                      width={cardWidth}
                      index={i}
                      total={count}
                      isActive={i === active}
                      style={cardStyle(d, maxDepth, count)}
                      enterFrom={Math.max(-190, Math.min(190, d * 76))}
                      enterDelay={Math.min(Math.abs(d) * 85, 420)}
                      onSelect={setActive}
                      showProgress={playing}
                      progressPaused={stageHover}
                      progressKey={`${user}-${maxRepos}-${active}-${cycleKey}`}
                      onCycleEnd={() => {
                        setCycleKey((c) => c + 1);
                        step(1);
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* control strip */}
            <div className="mt-4 flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                aria-label={playing ? "Pause autoplay" : "Resume autoplay"}
                aria-pressed={playing}
                className="glass flex h-9 w-9 items-center justify-center rounded-full text-mist-300 outline-none transition-all duration-200 hover:scale-110 hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-300/70 active:scale-95"
              >
                {playing ? (
                  <PauseIcon className="h-3.5 w-3.5" />
                ) : (
                  <PlayIcon className="h-3.5 w-3.5" />
                )}
              </button>

              <div className="flex items-center gap-1.5">
                {repos.map((repo, i) => (
                  <button
                    key={repo.html_url}
                    type="button"
                    onClick={() => setActive(i)}
                    aria-label={`Go to ${repo.name}`}
                    aria-current={i === active}
                    className="h-1.5 rounded-full outline-none transition-all duration-300 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-cyan-300/70"
                    style={{
                      width: i === active ? 26 : 8,
                      opacity: i === active ? 1 : 0.45,
                      background: gradientFor(i),
                      boxShadow: i === active ? "0 0 10px rgba(0,212,255,0.4)" : "none",
                    }}
                  />
                ))}
              </div>

              <p className="hidden font-mono text-[10px] tracking-wider text-mist-500 lg:block">
                {playing ? (stageHover ? "autoplay paused" : "auto-cycling") : "autoplay off"}
              </p>
            </div>
          </div>
        )}
      </main>

      {/* ---------- dock ---------- */}
      <footer className="relative z-10 flex flex-col items-center gap-3 px-4 pt-1 pb-6">
        {ready ? (
          <>
            <Dock repos={repos} active={active} onSelect={setActive} compact={isMobile} />
            <p className="hidden font-mono text-[9.5px] tracking-[0.18em] text-mist-500/80 uppercase sm:block">
              hover to magnify · ←/→ to navigate · spotlight follows the active card
            </p>
          </>
        ) : (
          <p className="font-mono text-[9.5px] tracking-[0.18em] text-mist-500/60 uppercase">
            the dock loads once repos arrive
          </p>
        )}
      </footer>
    </div>
  );
}
