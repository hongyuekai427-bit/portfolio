import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Repo } from "../lib/github";
import { gradientColors, gradientFor, langColor } from "../lib/github";
import { DockGlyph } from "./icons";

interface DockProps {
  repos: Repo[];
  active: number;
  onSelect: (index: number) => void;
  compact?: boolean;
}

const BASE = 60;
const COMPACT_BASE = 46;
// index-distance -> scale (per spec)
const SCALES = [1.6, 1.3, 1.1];
const SPRING = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const TOUCH_QUERY = "(hover: none), (pointer: coarse)";

export default function Dock({ repos, active, onSelect, compact = false }: DockProps) {
  const tileRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [hovered, setHovered] = useState<number | null>(null);
  const [glowX, setGlowX] = useState<number | null>(null);
  const [spacing, setSpacing] = useState<number[]>([]);
  const [linkX, setLinkX] = useState<number | null>(null);
  const [isTouch, setIsTouch] = useState(
    () => typeof window !== "undefined" && window.matchMedia(TOUCH_QUERY).matches
  );

  const base = compact ? COMPACT_BASE : BASE;
  const gap = compact ? 8 : 10;
  const canMagnify = !compact && !isTouch;

  // react to input-method changes (e.g. tablet pairing a mouse)
  useEffect(() => {
    const mq = window.matchMedia(TOUCH_QUERY);
    const onChange = (e: MediaQueryListEvent) => setIsTouch(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const scaleAt = (d: number) => SCALES[d] ?? 1;

  // batch magnification writes into one frame per pointer move
  const rafRef = useRef(0);
  const lastXRef = useRef(0);
  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const magnifySoon = (clientX: number) => {
    lastXRef.current = clientX;
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      magnify(lastXRef.current);
    });
  };

  const magnify = (clientX: number) => {
    const tiles = tileRefs.current;
    // find icon nearest to the cursor
    let anchor = -1;
    let best = Infinity;
    tiles.forEach((el, i) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      const d = Math.abs(clientX - (r.left + r.width / 2));
      if (d < best) {
        best = d;
        anchor = i;
      }
    });

    const next = tiles.map((_, i) =>
      anchor < 0 ? 0 : ((base * (scaleAt(Math.abs(i - anchor)) - 1)) / 2) * 0.9
    );
    if (next.some((v, i) => Math.abs(v - (spacing[i] ?? 0)) > 0.4)) setSpacing(next);

    tiles.forEach((el, i) => {
      if (!el) return;
      const s = anchor < 0 ? 1 : scaleAt(Math.abs(i - anchor));
      const lift = (s - 1) * base * 0.4;
      el.style.transform = `scale(${s}) translateY(${-lift}px)`;
      el.style.zIndex = s > 1.05 ? "30" : "";
      // counter-scale the indicator dot so it stays crisp and centered
      const dot = el.querySelector<HTMLElement>("[data-dot]");
      if (dot) {
        const b = el.getAttribute("aria-current") === "true" ? 1.15 : 0.7;
        dot.style.transform = `translateX(-50%) scale(${(b / s).toFixed(3)})`;
      }
    });

    const wrap = tileRefs.current[0]?.parentElement;
    if (wrap) {
      const r = wrap.getBoundingClientRect();
      setGlowX(clientX - r.left);
    }
  };

  const settle = () => {
    setSpacing([]);
    setGlowX(null);
    setHovered(null);
    tileRefs.current.forEach((el) => {
      if (!el) return;
      el.style.transform = "";
      el.style.zIndex = "";
      const dot = el.querySelector<HTMLElement>("[data-dot]");
      if (dot) {
        const b = el.getAttribute("aria-current") === "true" ? 1.15 : 0.7;
        dot.style.transform = `translateX(-50%) scale(${b})`;
      }
    });
  };

  // measure the active icon so the tether line can find its card
  useLayoutEffect(() => {
    const el = tileRefs.current[active];
    if (el) setLinkX(el.offsetLeft + el.offsetWidth / 2);
  }, [active, repos, compact]);

  // tactile pop feedback for touch devices (no magnification there)
  const tapPop = (el: HTMLElement) => {
    if (!isTouch || !el.animate) return;
    el.animate(
      [{ transform: "scale(1)" }, { transform: "scale(0.82)" }, { transform: "scale(1)" }],
      { duration: 320, easing: SPRING }
    );
  };

  const [linkColor] = gradientColors(gradientFor(active));

  const renderTile = (repo: Repo, i: number) => {
    const gradient = gradientFor(i);
    const [c1] = gradientColors(gradient);
    const isActive = i === active;
    const extra = spacing[i] ?? 0;

    return (
      <button
        key={repo.html_url}
        ref={(el) => {
          tileRefs.current[i] = el;
        }}
        type="button"
        title={repo.name}
        aria-label={`${repo.name}${isActive ? " (active)" : ""}`}
        aria-current={isActive}
        onClick={(e) => {
          tapPop(e.currentTarget);
          onSelect(i);
        }}
        onMouseEnter={canMagnify ? () => setHovered(i) : undefined}
        className="relative shrink-0 cursor-pointer rounded-[14px] outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70 active:brightness-125"
        style={{
          width: base,
          height: base,
          background: gradient,
          marginLeft: i === 0 ? extra : gap * 0.5 + extra,
          marginRight: gap * 0.5 + extra,
          transformOrigin: "bottom center",
          transition: `transform 300ms ${SPRING}, margin 300ms ${SPRING}, filter 300ms ease, box-shadow 300ms ease`,
          filter: isActive ? "brightness(1.16) saturate(1.12)" : undefined,
          boxShadow: isActive
            ? `0 0 0 2px #05070f, 0 0 0 4px ${c1}, 0 12px 30px -8px ${c1}aa`
            : "0 8px 22px -10px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,255,255,0.35)",
        }}
      >
        {/* pulsing halo behind the active icon */}
        {isActive && (
          <span
            aria-hidden="true"
            className="dock-ping absolute -inset-1.5 -z-10 rounded-[18px]"
            style={{ background: c1, filter: "blur(6px)" }}
          />
        )}

        {/* glass overlay */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[14px]"
          style={{
            background:
              "linear-gradient(to bottom, rgba(255,255,255,0.4), rgba(255,255,255,0.06) 45%, rgba(0,0,0,0.06))",
          }}
        />

        {/* glyph */}
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          style={{ color: "rgba(7,10,22,0.82)" }}
        >
          <DockGlyph index={i} className={compact ? "h-5 w-5" : "h-6.5 w-6.5"} />
        </span>

        {/* active indicator dot */}
        <span
          aria-hidden="true"
          data-dot=""
          className="absolute -bottom-2.5 left-1/2 h-1 w-1 rounded-full transition-all duration-300"
          style={{
            background: isActive ? "#eaeef8" : "rgba(234,238,248,0.25)",
            transform: `translateX(-50%) scale(${isActive ? 1.15 : 0.7})`,
            boxShadow: isActive ? "0 0 8px rgba(234,238,248,0.85)" : "none",
          }}
        />

        {/* tooltip (inverse-scaled so it stays crisp while magnified) */}
        {canMagnify && (
          <span
            className={`glass pointer-events-none absolute bottom-[calc(100%+16px)] left-1/2 z-40 whitespace-nowrap rounded-lg px-3 py-1.5 text-center transition-all duration-150 ${
              hovered === i ? "opacity-100" : "opacity-0"
            }`}
            style={{
              transform: `translateX(-50%) scale(${hovered === i ? 1 / scaleAt(0) : 0.9})`,
              transformOrigin: "bottom center",
            }}
          >
            <span className="block font-display text-xs font-bold text-mist-100">{repo.name}</span>
            <span className="mt-0.5 flex items-center justify-center gap-1.5 font-mono text-[9px] tracking-wider text-mist-500 uppercase">
              {repo.language && (
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: langColor(repo.language) }}
                />
              )}
              {repo.language ?? "repo"}
            </span>
          </span>
        )}
      </button>
    );
  };

  const nav = (
    <nav
      aria-label="Repository dock"
      onMouseMove={canMagnify ? (e) => magnifySoon(e.clientX) : undefined}
      onMouseLeave={canMagnify ? settle : undefined}
      className="relative flex items-end rounded-[20px] py-3"
      style={{
        padding: "12px 20px",
        background: "rgba(255,255,255,0.1)",
        border: "1px solid rgba(255,255,255,0.2)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        boxShadow:
          "0 30px 70px -22px rgba(0,0,0,0.85), 0 4px 18px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.22)",
      }}
    >
      {/* cursor-following glow */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[20px]"
        style={{
          opacity: glowX === null ? 0 : 1,
          transition: "opacity 250ms ease",
          background: `radial-gradient(110px circle at ${glowX ?? 0}px 60%, rgba(255,255,255,0.16), transparent 70%)`,
        }}
      />

      {/* dotted tether from the active icon up to its card */}
      {linkX !== null && (
        <span
          aria-hidden="true"
          className="dock-link pointer-events-none absolute z-0"
          style={
            {
              left: linkX,
              bottom: "calc(100% - 4px)",
              width: 2,
              height: 54,
              "--link-c": linkColor,
            } as CSSProperties
          }
        />
      )}

      {repos.map(renderTile)}
    </nav>
  );

  return compact ? (
    <div className="no-scrollbar max-w-[92vw] overflow-x-auto rounded-[26px] px-1 py-1">{nav}</div>
  ) : (
    nav
  );
}
