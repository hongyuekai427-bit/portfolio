export interface Repo {
  name: string;
  description: string | null;
  html_url: string;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  updated_at: string;
  topics: string[];
  fork: boolean;
  avatar_url: string;
}

/** Thrown when the GitHub API asks us to back off — carries the reset timestamp. */
export class RateLimitError extends Error {
  resetAt: number;
  constructor(resetAt: number) {
    super("rate_limited");
    this.name = "RateLimitError";
    this.resetAt = resetAt;
  }
}

/* ---------------- localStorage cache (5-minute TTL) ---------------- */

export const CACHE_TTL = 5 * 60 * 1000;

const cacheKey = (username: string) => `gitdock:repos:${username.toLowerCase()}`;

interface CacheEntry {
  ts: number;
  repos: Repo[];
}

export function readRepoCache(username: string): CacheEntry | null {
  try {
    const raw = localStorage.getItem(cacheKey(username));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry;
    if (!parsed || typeof parsed.ts !== "number" || !Array.isArray(parsed.repos)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeRepoCache(username: string, repos: Repo[]): void {
  try {
    localStorage.setItem(cacheKey(username), JSON.stringify({ ts: Date.now(), repos }));
  } catch {
    /* storage full or blocked — caching is best-effort */
  }
}

/** The fixed 10-stop palette — assigned to repos cyclically by index. */
export const GRADIENTS = [
  "linear-gradient(135deg, #00d4ff, #0099ff)", // blue/cyan
  "linear-gradient(135deg, #ff6b6b, #ff8e53)", // coral/orange
  "linear-gradient(135deg, #a18cd1, #fbc2eb)", // purple/pink
  "linear-gradient(135deg, #84fab0, #8fd3f4)", // green/teal
  "linear-gradient(135deg, #667eea, #764ba2)", // indigo/violet
  "linear-gradient(135deg, #f093fb, #f5576c)", // pink/rose
  "linear-gradient(135deg, #4facfe, #00f2fe)", // cyan/blue
  "linear-gradient(135deg, #fa709a, #fee140)", // pink/yellow
  "linear-gradient(135deg, #30cfd0, #330867)", // teal/purple
  "linear-gradient(135deg, #a8edea, #fed6e3)", // mint/pink
];

export function gradientFor(index: number): string {
  return GRADIENTS[((index % GRADIENTS.length) + GRADIENTS.length) % GRADIENTS.length];
}

/** Pull the two hex stops out of a gradient string — used for glows and accents. */
export function gradientColors(gradient: string): [string, string] {
  const matches = gradient.match(/#[0-9a-fA-F]{6}/g);
  if (!matches || matches.length === 0) return ["#00d4ff", "#0099ff"];
  return [matches[0], matches[1] ?? matches[0]];
}

export async function fetchRepos(
  username: string,
  signal?: AbortSignal,
  perPage = 20
): Promise<Repo[]> {
  const url = `https://api.github.com/users/${encodeURIComponent(
    username
  )}/repos?sort=updated&per_page=${perPage}`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: "application/vnd.github+json" },
  });

  if (!res.ok) {
    if (res.status === 404) throw new Error(`@${username} doesn't exist on GitHub.`);
    if (res.status === 403 || res.status === 429) {
      const reset = res.headers.get("x-ratelimit-reset");
      if (reset) throw new RateLimitError(Number(reset) * 1000);
      throw new Error("GitHub API rate limit reached — give it a minute and retry.");
    }
    throw new Error(`GitHub responded with ${res.status}. Try again.`);
  }

  const data = (await res.json()) as Array<Record<string, unknown>>;
  // keep originals only — forks are filtered out; fields are normalized
  return data
    .filter((repo) => repo.fork === false)
    .map((repo) => ({
      name: String(repo.name ?? "unnamed"),
      description: typeof repo.description === "string" ? repo.description : null,
      html_url: String(repo.html_url ?? "#"),
      language: typeof repo.language === "string" ? repo.language : null,
      stargazers_count: Number(repo.stargazers_count ?? 0),
      forks_count: Number(repo.forks_count ?? 0),
      updated_at: String(repo.updated_at ?? new Date().toISOString()),
      topics: Array.isArray(repo.topics) ? (repo.topics as string[]) : [],
      fork: false,
      avatar_url:
        (repo.owner as { avatar_url?: string } | undefined)?.avatar_url ?? "",
    }));
}

const LANG_COLORS: Record<string, string> = {
  JavaScript: "#f1e05a",
  TypeScript: "#3178c6",
  Python: "#3572a5",
  Go: "#00add8",
  Rust: "#dea584",
  Ruby: "#e0656d",
  Java: "#b07219",
  Kotlin: "#a97bff",
  Swift: "#f05138",
  C: "#8f95a3",
  "C++": "#f34b7d",
  "C#": "#4ec96b",
  PHP: "#7b86c2",
  Shell: "#89e051",
  HTML: "#e34c26",
  CSS: "#9c63c8",
  Vue: "#41b883",
  Svelte: "#ff3e00",
  Dart: "#00b4ab",
  "Jupyter Notebook": "#da5b0b",
  Lua: "#6d8fd4",
  Zig: "#ec915c",
  Nix: "#9db4ff",
  Makefile: "#a2b6cd",
  Dockerfile: "#61a8dd",
  Astro: "#ff5a03",
  MDX: "#fcb32c",
};

export function langColor(language: string | null): string {
  return (language && LANG_COLORS[language]) || "#8b93a7";
}

export function timeAgo(iso: string): string {
  const seconds = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  const units: Array<[number, string]> = [
    [31536000, "y"],
    [2592000, "mo"],
    [604800, "w"],
    [86400, "d"],
    [3600, "h"],
    [60, "m"],
  ];
  for (const [secs, label] of units) {
    if (seconds >= secs) return `${Math.floor(seconds / secs)}${label} ago`;
  }
  return "just now";
}

export function formatCount(n: number): string {
  if (n >= 1000) {
    const v = n / 1000;
    return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10}k`;
  }
  return String(n);
}

export function sanitizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9-]/g, "");
}
