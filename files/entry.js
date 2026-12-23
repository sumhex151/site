// files/entry.js
"use strict";

(() => {
  const SCREEN_W = 320;
  const SCREEN_H = 480;
  const TRACK_INSET = 3;
  const KNOB_W = 68;
  const MAX_TRAVEL = 280 - TRACK_INSET * 2 - KNOB_W - 2; // 204px logical travel
  const FADE_SPAN = 0.3;
  const SLIDE_BACK_MS = 300;

  const root = document.documentElement;
  const gate = document.getElementById("entry-gate");
  const site = document.getElementById("site-content");
  const track = document.getElementById("entry-unlock");
  const sound = document.getElementById("entry-unlock-sound");
  const time = document.getElementById("entry-time");
  const date = document.getElementById("entry-date");
  if (!gate || !site || !track) return;

  const dateFormat = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let clockTimer = 0;
  let slideBackFrame = 0;
  let knobX = 0;
  let grabOffset = null;
  let activePointer = null;
  let unlocking = false;

  site.inert = true;
  site.setAttribute("aria-hidden", "true");
  if (sound) sound.volume = 0.55;

  function bezier(t, x1, x2) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let u = t;
    for (let i = 0; i < 8; i++) {
      const x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u - t;
      const d = 3 * (1 - u) * (1 - u) * x1 + 6 * (1 - u) * u * (x2 - x1) + 3 * u * u * (1 - x2);
      if (Math.abs(d) < 1e-6) break;
      u -= x / d;
    }
    return 3 * (1 - u) * u * u + u * u * u;
  }
  const easeOut = (t) => bezier(t, 0, 0.58);

  function updateClock() {
    clearTimeout(clockTimer);
    if (unlocking) return;
    const now = new Date();
    time.textContent = `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`;
    date.textContent = dateFormat.format(now);
    time.dateTime = now.toISOString();
    date.dateTime = now.toISOString();
    clockTimer = window.setTimeout(updateClock, 60000 - (Date.now() % 60000) + 30);
  }

  function fitScreen() {
    const vw = window.visualViewport?.width || window.innerWidth;
    const vh = window.visualViewport?.height || window.innerHeight;
    const maxScale = vw >= 720 && vh >= 620 ? 1.125 : 1;
    const scale = Math.max(0.2, Math.min(maxScale, (vw - 24) / SCREEN_W, (vh - 24) / SCREEN_H));
    gate.style.setProperty("--entry-scale", scale.toFixed(4));
  }

  function setKnob(px) {
    knobX = Math.max(0, Math.min(MAX_TRAVEL, px));
    const progress = knobX / MAX_TRAVEL;
    const percent = Math.round(progress * 100);
    const labelAlpha = Math.max(0, Math.min(1, 1 - progress / FADE_SPAN));
    track.style.setProperty("--knob-x", `${knobX.toFixed(2)}px`);
    track.style.setProperty("--label-alpha", labelAlpha.toFixed(3));
    track.setAttribute("aria-valuenow", String(percent));
    track.setAttribute("aria-valuetext", percent === 0 ? "Locked" : `${percent}% unlocked`);
  }

  function cancelSlideBack() {
    if (slideBackFrame) {
      cancelAnimationFrame(slideBackFrame);
      slideBackFrame = 0;
    }
  }

  function slideBack() {
    if (unlocking) return;
    cancelSlideBack();
    const from = knobX;
    if (from <= 0 || reducedMotion.matches) {
      setKnob(0);
      return;
    }
    const start = performance.now();
    function step(now) {
      if (unlocking) return;
      const t = Math.min(1, (now - start) / SLIDE_BACK_MS);
      setKnob(from + (0 - from) * easeOut(t));
      if (t < 1) slideBackFrame = requestAnimationFrame(step);
      else slideBackFrame = 0;
    }
    slideBackFrame = requestAnimationFrame(step);
  }

  async function unlock() {
    if (unlocking) return;
    unlocking = true;
    grabOffset = null;
    activePointer = null;
    track.classList.remove("is-dragging");
    cancelSlideBack();
    clearTimeout(clockTimer);
    setKnob(MAX_TRAVEL);
    track.setAttribute("aria-valuetext", "Unlocked");
    track.removeAttribute("tabindex");

    if (sound) {
      sound.currentTime = 0;
      void sound.play().catch(() => {});
    }

    root.classList.add("is-unlocking");
    root.classList.remove("is-locked");
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#7b92ae");
    gate.classList.add("is-unlocking");

    await Promise.allSettled(
      gate.getAnimations({ subtree: true }).map((animation) => animation.finished)
    );

    gate.hidden = true;
    site.inert = false;
    site.removeAttribute("aria-hidden");
    root.classList.remove("is-unlocking");

    window.removeEventListener("resize", fitScreen);
    window.visualViewport?.removeEventListener("resize", fitScreen);
    document.removeEventListener("visibilitychange", updateClock);
    window.removeEventListener("pageshow", resetEntry);

    const heading = document.getElementById("welcome-title");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    }
  }

  function toLogicalX(clientX) {
    const rect = track.getBoundingClientRect();
    const scale = rect.width / track.offsetWidth || 1;
    return (clientX - rect.left) / scale - TRACK_INSET;
  }

  track.addEventListener("pointerdown", (event) => {
    if (unlocking || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) {
      return;
    }
    event.preventDefault();
    const localX = toLogicalX(event.clientX);
    if (localX < knobX - 8 || localX > knobX + KNOB_W + 8) {
      return;
    }
    cancelSlideBack();
    grabOffset = localX - knobX;
    activePointer = event.pointerId;
    track.classList.add("is-dragging");
    try {
      track.setPointerCapture(event.pointerId);
    } catch {}
  });

  track.addEventListener("pointermove", (event) => {
    if (grabOffset === null || unlocking || event.pointerId !== activePointer) return;
    if (event.pointerType === "mouse" && event.buttons === 0) {
      finishDrag(event);
      return;
    }
    setKnob(toLogicalX(event.clientX) - grabOffset);
  });

  function finishDrag(event) {
    if (grabOffset === null || (event && event.pointerId !== undefined && event.pointerId !== activePointer)) {
      return;
    }
    grabOffset = null;
    activePointer = null;
    track.classList.remove("is-dragging");
    if (knobX >= MAX_TRAVEL * 0.96) void unlock();
    else slideBack();
  }

  track.addEventListener("pointerup", finishDrag);
  track.addEventListener("pointercancel", finishDrag);
  track.addEventListener("lostpointercapture", finishDrag);
  window.addEventListener("blur", () => finishDrag());

  track.addEventListener("keydown", (event) => {
    if (unlocking) return;
    if (event.key === "Enter" || event.key === " " || event.key === "End") {
      event.preventDefault();
      void unlock();
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      cancelSlideBack();
      const next = knobX + MAX_TRAVEL * 0.25;
      if (next >= MAX_TRAVEL * 0.96) void unlock();
      else setKnob(next);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown" || event.key === "Home") {
      event.preventDefault();
      slideBack();
    }
  });

  function resetEntry() {
    if (unlocking) return;
    grabOffset = null;
    activePointer = null;
    track.classList.remove("is-dragging");
    track.tabIndex = 0;
    cancelSlideBack();
    setKnob(0);
    updateClock();
    fitScreen();
  }

  window.addEventListener("resize", fitScreen, { passive: true });
  window.visualViewport?.addEventListener("resize", fitScreen, { passive: true });
  document.addEventListener("visibilitychange", updateClock);
  window.addEventListener("pageshow", resetEntry);
  resetEntry();
})();
