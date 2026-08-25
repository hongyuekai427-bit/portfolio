import { useState } from "react";
import type { CSSProperties } from "react";
import type { Repo } from "../lib/github";
import { formatCount, gradientColors, langColor, timeAgo } from "../lib/github";
import { ArrowUpRightIcon, ClockIcon, ForkIcon, StarIcon } from "./icons";

interface RepoCardProps {
  repo: Repo;
  gradient: string;
  width: string;
  index: number;
  total: number;
  isActive: boolean;
  style: CSSProperties;
  enterFrom: number;
  enterDelay: number;
  onSelect: (index: number) => void;
  showProgress: boolean;
  progressPaused: boolean;
  progressKey: string;
  onCycleEnd: () => void;
}

const AUTOPLAY_SECONDS = 4.8;

export default function RepoCard({
  repo,
  gradient,
  width,
  index,
  total,
  isActive,
  style,
  enterFrom,
  enterDelay,
  onSelect,
  showProgress,
  progressPaused,
  progressKey,
  onCycleEnd,
}: RepoCardProps) {
  const [c1, c2] = gradientColors(gradient);
  const topics = repo.topics ?? [];
  const lang = langColor(repo.language);
  const [avatarFailed, setAvatarFailed] = useState(false);

  return (
    <article
      aria-hidden={!isActive}
      onClick={() => {
        if (!isActive) onSelect(index);
      }}
      style={{
        ...style,
        width,
        cursor: isActive ? "default" : "pointer",
        border: "1px solid transparent",
        background: `linear-gradient(rgba(12,17,34,0.55), rgba(9,13,27,0.62)) padding-box, ${gradient} border-box`,
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        boxShadow: isActive
          ? `0 36px 90px -32px ${c1}70, 0 18px 50px -24px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,255,255,0.09)`
          : "0 18px 40px -24px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.06)",
      }}
      className="group absolute top-1/2 left-1/2 h-[356px] rounded-[24px] outline-none sm:h-[398px]"
    >
      {/* breathing glow behind the active card */}
      {isActive && (
        <span
          aria-hidden="true"
          className="card-breathe pointer-events-none absolute -inset-6 -z-10 rounded-[34px] blur-2xl"
          style={{
            background: `radial-gradient(62% 62% at 50% 45%, ${c1}59, ${c2}24 62%, transparent 78%)`,
          }}
        />
      )}

      {/* entrance wrapper — cascades in from the card's own side */}
      <div
        className="card-enter absolute inset-0"
        style={
          {
            "--in-x": `${enterFrom}px`,
            animationDelay: `${enterDelay}ms`,
          } as CSSProperties
        }
      >
        {/* ghost initial */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-7 -right-2 font-display text-[150px] leading-none font-extrabold text-white/[0.045] select-none"
        >
          {repo.name.charAt(0).toUpperCase()}
        </span>

        {/* gloss highlight */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[24px]"
          style={{
            background:
              "linear-gradient(165deg, rgba(255,255,255,0.14), rgba(255,255,255,0.03) 34%, transparent 55%)",
          }}
        />

        {/* liquid gradient sheen on hover */}
        <span
          aria-hidden="true"
          className="liquid-layer pointer-events-none absolute inset-0 rounded-[24px] opacity-0 transition-opacity duration-500 group-hover:opacity-[0.15]"
          style={{
            backgroundImage: `linear-gradient(115deg, ${c1}, transparent 30%, ${c2} 55%, transparent 80%, ${c1})`,
          }}
        />

        <div className="relative flex h-full flex-col p-6 sm:p-7">
          {/* header */}
          <div className="flex items-start gap-4">
            <span
              className="gloss relative mt-0.5 flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[14px] font-display text-lg font-bold"
              style={{
                background: gradient,
                color: "rgba(7,10,22,0.8)",
                boxShadow: `0 8px 22px -8px ${c1}aa`,
              }}
            >
              {repo.name.charAt(0).toUpperCase()}
              {repo.avatar_url && !avatarFailed && (
                <img
                  src={repo.avatar_url}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  onError={() => setAvatarFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
            </span>

            <div className="min-w-0 flex-1">
              <h2
                className="truncate font-display text-[21px] leading-tight font-bold tracking-tight text-mist-100 sm:text-[23px]"
                title={repo.name}
              >
                {repo.name}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {repo.language ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-2.5 py-0.5 font-mono text-[10px] font-medium tracking-wider text-mist-100 uppercase">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: lang, boxShadow: `0 0 8px ${lang}88` }}
                    />
                    {repo.language}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 font-mono text-[10px] tracking-wider text-mist-500 uppercase">
                    <span className="h-2 w-2 rounded-full bg-mist-500/60" />
                    Unknown
                  </span>
                )}
                <span className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-mist-500 uppercase">
                  <ClockIcon className="h-3 w-3" />
                  {timeAgo(repo.updated_at)}
                </span>
              </div>
            </div>

            <span className="glass shrink-0 rounded-md px-2 py-1 font-mono text-[10px] tracking-widest text-mist-300">
              {String(index + 1).padStart(2, "0")}/{String(total).padStart(2, "0")}
            </span>
          </div>

          {/* description + topics */}
          <div className="mt-4 min-h-0 flex-1">
            {repo.description ? (
              <p
                className="line-clamp-3 text-[13.5px] leading-relaxed break-words text-mist-300 sm:text-sm"
                title={repo.description}
              >
                {repo.description}
              </p>
            ) : (
              <p className="text-sm text-mist-500/70 italic">No description available</p>
            )}

            {topics.length > 0 && (
              <div className="mt-3.5 flex flex-wrap gap-1.5">
                {topics.slice(0, 3).map((topic) => (
                  <span
                    key={topic}
                    className="max-w-[9rem] truncate rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] tracking-wide text-mist-300"
                    title={topic}
                  >
                    {topic}
                  </span>
                ))}
                {topics.length > 3 && (
                  <span className="rounded-full border border-white/10 px-2.5 py-1 font-mono text-[10px] text-mist-500">
                    +{topics.length - 3} more
                  </span>
                )}
              </div>
            )}
          </div>

          {/* footer */}
          <div className="mt-4 flex items-center gap-4 border-t border-white/[0.07] pt-4">
            <span className="flex items-center gap-1.5 font-mono text-[12px] font-medium text-amber-300">
              <StarIcon className="h-3.5 w-3.5" />
              {formatCount(repo.stargazers_count)}
            </span>
            <span className="flex items-center gap-1.5 font-mono text-[12px] font-medium text-mist-300">
              <ForkIcon className="h-3.5 w-3.5" />
              {formatCount(repo.forks_count)}
            </span>

            <a
              href={repo.html_url}
              target="_blank"
              rel="noreferrer"
              tabIndex={isActive ? 0 : -1}
              aria-label={`View ${repo.name} on GitHub`}
              className={`group/btn ml-auto inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-display text-xs font-bold text-ink-950 transition-all duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-white/70 active:scale-95 ${
                isActive ? "" : "pointer-events-none"
              }`}
              style={{ background: gradient, boxShadow: `0 8px 22px -8px ${c1}bb` }}
            >
              View Project
              <ArrowUpRightIcon className="h-3.5 w-3.5 transition-transform duration-200 group-hover/btn:translate-x-0.5 group-hover/btn:-translate-y-0.5" />
            </a>
          </div>
        </div>

        {/* autoplay progress */}
        {showProgress && isActive && (
          <span className="absolute inset-x-5 bottom-2 h-[3px] overflow-hidden rounded-full bg-white/[0.06]">
            <span
              key={progressKey}
              onAnimationEnd={onCycleEnd}
              className="card-progress block rounded-full"
              style={{
                background: gradient,
                animationDuration: `${AUTOPLAY_SECONDS}s`,
                animationPlayState: progressPaused ? "paused" : "running",
                boxShadow: `0 0 12px ${c1}aa`,
              }}
            />
          </span>
        )}

        {/* bottom gradient bleed */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 rounded-b-[24px] opacity-[0.07]"
          style={{ background: `linear-gradient(to top, ${c1}, transparent)` }}
        />
      </div>
    </article>
  );
}
