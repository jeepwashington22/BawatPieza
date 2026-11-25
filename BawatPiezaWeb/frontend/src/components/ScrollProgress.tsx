"use client";

import { useEffect, useRef } from "react";

/**
 * Thin progress bar fixed to the bottom of the screen that tracks how far down the page you are.
 *
 * Built for phones: the bar only moves with `transform: scaleX()` (GPU compositor, no layout or paint),
 * the page height is cached and refreshed by a ResizeObserver (never read inside the scroll handler),
 * and updates are batched into one requestAnimationFrame per frame. The % label is only written to the
 * DOM when the whole number changes.
 */
export default function ScrollProgress() {
  const barRef = useRef<HTMLDivElement>(null);
  const pctRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const bar = barRef.current;
    const pct = pctRef.current;
    if (!bar || !pct) return;

    let max = 1; // scrollable distance, cached
    let raf = 0;
    let lastPct = -1;
    let hideTimer = 0;

    const measure = () => {
      max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    };

    const paint = () => {
      raf = 0;
      const p = Math.min(1, Math.max(0, window.scrollY / max));
      bar.style.transform = `scaleX(${p.toFixed(4)})`;
      const whole = Math.round(p * 100);
      if (whole !== lastPct) {
        lastPct = whole;
        pct.textContent = `${whole}%`;
      }
    };

    const onScroll = () => {
      // show the % label while scrolling, fade it shortly after; the bar stays as a position marker
      pct.classList.remove("is-hidden");
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => pct.classList.add("is-hidden"), 1400);
      if (!raf) raf = requestAnimationFrame(paint);
    };

    measure();
    paint();
    pct.classList.add("is-hidden");

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measure);
    const ro = new ResizeObserver(() => {
      measure();
      if (!raf) raf = requestAnimationFrame(paint);
    });
    ro.observe(document.body);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.clearTimeout(hideTimer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measure);
      ro.disconnect();
    };
  }, []);

  return (
    <>
      <div
        className="scroll-progress"
        role="progressbar"
        aria-label="Page scroll progress"
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div ref={barRef} className="scroll-progress-bar" />
      </div>
      <span ref={pctRef} className="scroll-progress-pct" aria-hidden="true">
        0%
      </span>
    </>
  );
}