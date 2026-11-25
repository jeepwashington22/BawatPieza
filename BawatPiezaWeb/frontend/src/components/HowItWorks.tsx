"use client";

import { useEffect, useRef, type ComponentType } from "react";
import { TILT, YAW, Z } from "./HeroTileScroll";

export type HowStep = {
  n: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  body: string;
};

const TILE_FADE_MS = 500; // the tile shows first...
const TEXT_AT = 650; // ...then the heading and cards animate in after it

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const CLOSED_W = 517;
const CLOSED_H = 300;
const CLOSED_CY = -31;

/* A tall section can never be 35% visible on a short screen (a phone held sideways, say),
   so the trigger is "35% of the section OR 40% of the screen, whichever is smaller". */
const NEED = 0.35;
const THRESHOLDS = Array.from({ length: 21 }, (_, i) => i / 20);
const isEnough = (e: IntersectionObserverEntry) =>
  e.intersectionRatio >= NEED ||
  e.intersectionRect.height >= Math.min(e.boundingClientRect.height * NEED, window.innerHeight * 0.4);
const isLeaving = (e: IntersectionObserverEntry) =>
  e.intersectionRect.height < Math.min(e.boundingClientRect.height * 0.2, window.innerHeight * 0.2);

/** Where the closed tile parks inside #how. WhatsInsideScroll imports this too, so both stay in step.
    `center` is the tile's centre in px from the top of the section; because the section is about one
    screen tall, that is also its position on screen when the section is in view. */
export function howTileLayout(how: HTMLElement) {
  const hw = how.clientWidth;
  const hh = how.clientHeight;
  const head = how.querySelector<HTMLElement>(".hw-head");
  const steps = how.querySelector<HTMLElement>(".hw-steps");
  if (hw < 1024) {
    // phones and tablets: heading + swipeable cards take what they need, the tile gets what is left above
    const room = window.innerHeight - (head?.offsetHeight ?? 120) - (steps?.offsetHeight ?? 200) - 40;
    const area = Math.max(170, Math.min(hw * 0.85, 440, room));
    // Keep scrollbar visibility changes from resizing the tile.
    const scaleWidth = Math.max(hw, window.innerWidth);
    return {
      hw,
      hh,
      area,
      scale: Math.min((scaleWidth * 0.74) / CLOSED_W, (area * 0.6) / CLOSED_H),
      center: area / 2,
    };
  }
  // desktop: fit the tile in the gap between the heading and the glass row, so short windows can't overlap them
  const top = head ? head.offsetTop + head.offsetHeight : hh * 0.25;
  const bottom = steps ? steps.offsetTop : hh * 0.8;
  const gap = Math.max(hh * 0.3, bottom - top);
  const roomy = gap >= (hh * 0.46) / 0.95; // plenty of space: keep the original look
  return {
    hw,
    hh,
    area: 0,
    scale: Math.min((hw * 0.5) / CLOSED_W, Math.min(hh * 0.46, gap * 0.95) / CLOSED_H),
    center: roomy ? hh * 0.47 : top + gap / 2,
  };
}

export default function HowItWorks({
  steps = [],
  stageRef,
  camRef,
  sceneRef,
}: {
  steps: HowStep[];
  stageRef?: React.RefObject<HTMLDivElement | null>;
  camRef?: React.RefObject<HTMLDivElement | null>;
  sceneRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef?.current;
    const cam = camRef?.current;
    const scene = sceneRef?.current;

    if (!section || !cam || !scene) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shadow = scene.querySelector<HTMLElement>(".t3-shadow");

    const one = (role: string) => scene.querySelector<HTMLElement>(`[data-role="${role}"]`);
    const zPlate = Z.plate[0];
    const zCopper = Z.copper[0];
    const zMech = Z.mech[0];
    const zFrame = Z.frame[0];

    /* Keep the tile on its own GPU layer only while it is on screen. A permanent will-change on a
       preserve-3d tree with dozens of faces eats phone GPU memory and causes the stutter. */
    const gpuOn = () => {
      cam.style.willChange = "transform, opacity";
      scene.style.willChange = "transform";
    };
    const gpuOff = () => {
      cam.style.willChange = "auto";
      scene.style.willChange = "auto";
    };

    const place = (el: HTMLElement | null, z: number) => {
      if (el) el.style.transform = `translate3d(0,0,${z}px)`;
    };

    /* The tile is shared with WhatsInsideScroll, which opens it up into an exploded view.
       Without the fall hiding things, any leftover exploded state would now be visible here,
       so every time this section shows the tile we put every layer back in the CLOSED form. */
    const applyClosed = () => {
      for (const role of ["plate", "copper", "mech", "frame", "gear", "gear2", "spindle"]) {
        const el = one(role);
        if (el) el.style.opacity = "";
      }

      place(one("plate"), zPlate);
      place(one("copper"), zCopper);
      place(one("mech"), zMech);
      place(one("frame"), zFrame);

      const gear = one("gear");
      const gear2 = one("gear2");
      if (gear) gear.style.transform = "translate3d(-45px,-45px,15px) rotateZ(0deg)";
      if (gear2) gear2.style.transform = "translate3d(-44px,-44px,13px) rotateZ(0deg)";

      const spindle = one("spindle");
      if (spindle) {
        const base = zMech + 16;
        const k = Math.max(0.05, (zCopper - base) / 60);
        spindle.style.transform = `translate3d(0,0,${base}px) scale3d(1,1,${k.toFixed(4)})`;
      }

      const kRod = Math.max(0.05, (zPlate - 8) / 100);
      for (const rod of Array.from(scene.querySelectorAll<HTMLElement>('[data-role="rod"]'))) {
        rod.style.transform = `translate3d(0,0,8px) scale3d(1,1,${kRod.toFixed(4)})`;
      }
    };

    applyClosed();

    let vw = 1;
    let vh = 1;
    let scale = 1; // one size: the tile just sits there
    let fallDist = 0; // only used to park the tile off-screen while hidden
    let center = 0; // where the tile's centre sits, px from the top of the section

    const measure = () => {
      const L = howTileLayout(section);
      vw = L.hw;
      vh = L.hh;
      scale = L.scale;
      center = L.center;
      // CSS reads this so the reserved band is exactly as tall as the tile area
      section.style.setProperty("--hw-area", `${L.area.toFixed(0)}px`);
      fallDist = center + 150 * scale + 40;
    };

    // air: 1 = parked above the screen (hidden), 0 = in place. settle: final yaw turn (0..1).
    const pose = (air: number, settle: number) => {
      const sh = stage?.clientHeight || vh; // the shared tile layer is one screen tall
      const y = center - 0.5 * sh - CLOSED_CY * scale - fallDist * air;
      cam.style.transform = `translate3d(0px, ${y.toFixed(2)}px, 0) scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, ${scale.toFixed(4)})`;

      const sy = sh * 0.5 + y + CLOSED_CY * scale;
      if (stage) stage.style.perspectiveOrigin = `${(vw / 2).toFixed(1)}px ${(sy - sh * 0.05).toFixed(1)}px`;

      cam.style.opacity = smooth(clamp01((sy - 60) / 90)).toFixed(3);

      const yaw = lerp(YAW[0], YAW[1], settle) + 70 * air;
      scene.style.transform = `rotateX(${TILT}deg) rotateZ(${yaw.toFixed(3)}deg)`;
      if (shadow) shadow.style.opacity = smooth(clamp01(1 - air * 1.4)).toFixed(3);
    };

    measure();

    let rafId = 0;
    let resetTimer = 0;
    let textTimer = 0;
    let settleTimers: number[] = [];
    let state: "idle" | "in" = "idle";
    let inView = false;

    const stopAnim = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      window.clearTimeout(resetTimer);
      window.clearTimeout(textTimer);
      settleTimers.forEach((t) => window.clearTimeout(t));
      settleTimers = [];
    };

    const hideNow = () => {
      stopAnim();
      cam.style.transition = "none";
      section.classList.remove("is-in", "is-play");
      pose(1, 0);
      gpuOff();
      state = "idle";
    };

    // No fall here any more: the tile is simply there when the section comes into view.
    // The falling moment now belongs to the WhatsInsideScroll section.
    const play = () => {
      hideNow();
      gpuOn();
      applyClosed(); // always show the closed tile, whatever the exploded view left behind
      measure(); // fresh size, so the tile never appears at a stale scale

      if (reduceMotion) {
        section.classList.add("is-play", "is-in");
        pose(0, 1);
        state = "in";
        return;
      }

      // 1) the tile (and the big wordmark behind it) show first
      section.classList.add("is-play");
      void cam.offsetHeight; // flush the hidden state so the fade really transitions
      cam.style.transition = `opacity ${TILE_FADE_MS}ms ease`;
      state = "in";

      // keep the tile pinned to its final size while the section settles (fonts, late layout).
      // A handful of timed re-measures instead of measuring every frame: measure() reads layout,
      // and forcing a reflow 60 times a second is what made phones stutter.
      for (const ms of [60, 200, 450, 800, 1150]) {
        settleTimers.push(
          window.setTimeout(() => {
            if (state !== "in") return;
            measure();
            pose(0, 1);
          }, ms),
        );
      }

      // 2) only then the heading and the cards animate in
      textTimer = window.setTimeout(() => section.classList.add("is-in"), TEXT_AT);
    };

    const exit = () => {
      if (state === "idle") return;
      stopAnim();
      state = "idle";
      section.classList.remove("is-in", "is-play");
      if (reduceMotion) {
        hideNow();
        return;
      }
      cam.style.transition = "opacity 450ms ease";
      cam.style.opacity = "0";
      resetTimer = window.setTimeout(hideNow, 520);
    };

    pose(1, 0);

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (isEnough(e)) {
            inView = true;
            if (state === "idle") play();
          } else if (isLeaving(e)) {
            inView = false;
            // Only hide the tile when scrolling UP out of the section into the Hero
            if (e.boundingClientRect.top > 0) {
              exit();
            }
          }
        }
      },
      { threshold: THRESHOLDS },
    );
    io.observe(section);

    const onVisibility = () => {
      if (document.visibilityState === "visible" && inView && state === "idle") play();
    };
    document.addEventListener("visibilitychange", onVisibility);

    let resizeRaf = 0;
    const onResize = () => {
      if (resizeRaf) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        measure();
        if (state === "in") pose(0, 1);
        else if (state === "idle") pose(1, 0);
      });
    };
    window.addEventListener("resize", onResize);
    const ro = new ResizeObserver(onResize);
    ro.observe(section);
    document.fonts?.ready.then(onResize);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.clearTimeout(resetTimer);
      window.clearTimeout(textTimer);
      settleTimers.forEach((t) => window.clearTimeout(t));
      document.removeEventListener("visibilitychange", onVisibility);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section id="how" ref={sectionRef} className="hw-section">
      {/* same big background mark as the hero, sits behind the tile */}
      <div className="hw-wordmark" aria-hidden="true">
        <span className="textmark-shine">BAWATPIEZA</span>
      </div>

      <div className="hw-head">
        <div className="hw-head-l">
          <span className="hw-eyebrow">How it works</span>
          <h2 className="hw-title">
            One footstep, <span className="hw-title-accent">two harvesting paths.</span>
          </h2>
        </div>
        <p className="hw-lead">
          Every footfall presses a piezoelectric stack, while a small dynamo underneath a weatherproof plate
          captures the rest.
        </p>
      </div>

      <div className="hw-steps">
        {steps?.map(({ n, icon: Icon, title, body }, i) => (
          <article key={n} className="hw-card" style={{ ["--i" as string]: i, ["--r" as string]: steps.length - 1 - i }}>
            <div className="hw-card-top">
              <span className="hw-card-icon">
                <Icon aria-hidden="true" />
              </span>
              <span className="hw-card-n">{n}</span>
            </div>
            <h3>{title}</h3>
            <p>{body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}