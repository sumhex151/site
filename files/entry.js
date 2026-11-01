"use strict";

(() => {
  const root = document.documentElement;
  const gate = document.getElementById("entry-gate");
  const site = document.getElementById("site-content");
  const slider = document.getElementById("entry-unlock");
  const sound = document.getElementById("entry-unlock-sound");
  const time = document.getElementById("entry-time");
  const date = document.getElementById("entry-date");
  const dateFormat = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" });
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let clockTimer = 0;
  let resetFrame = 0;
  let dragging = false;
  let activePointer = null;
  let unlocking = false;

  site.inert = true;
  site.setAttribute("aria-hidden", "true");
  sound.volume = 0.55;

  function updateClock() {
    clearTimeout(clockTimer);
    if (unlocking) return;
    const now = new Date();
    time.textContent = `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`;
    date.textContent = dateFormat.format(now);
    time.dateTime = now.toISOString();
    date.dateTime = now.toISOString();
    clockTimer = window.setTimeout(updateClock, 60000 - Date.now() % 60000 + 30);
  }

  function fitScreen() {
    const width = window.visualViewport?.width || window.innerWidth;
    const height = window.visualViewport?.height || window.innerHeight;
    gate.style.width = `${window.innerWidth}px`;
    gate.style.height = `${window.innerHeight}px`;
    gate.style.setProperty("--entry-scale", Math.max(0.1, Math.min(1, (width - 24) / 380, (height - 24) / 570)));
  }

  function updateProgress(value) {
    slider.value = String(value);
    gate.style.setProperty("--unlock-progress", value / 100);
    slider.setAttribute("aria-valuetext", value === 0 ? "Locked" : `${Math.round(value)}% unlocked`);
  }

  function cancelReset() {
    cancelAnimationFrame(resetFrame);
    resetFrame = 0;
  }

  function resetSlider() {
    if (unlocking) return;
    cancelReset();
    const from = Number(slider.value);
    if (!from || reducedMotion.matches) {
      updateProgress(0);
      return;
    }
    const start = performance.now();
    function step(now) {
      if (unlocking) return;
      const progress = Math.min(1, (now - start) / 240);
      updateProgress(from * Math.pow(1 - progress, 3));
      if (progress < 1) resetFrame = requestAnimationFrame(step);
      else resetFrame = 0;
    }
    resetFrame = requestAnimationFrame(step);
  }

  async function unlock() {
    if (unlocking) return;
    unlocking = true;
    dragging = false;
    activePointer = null;
    cancelReset();
    clearTimeout(clockTimer);
    updateProgress(100);
    slider.setAttribute("aria-valuetext", "Unlocked");
    slider.disabled = true;
    sound.currentTime = 0;
    void sound.play().catch(() => {});
    root.classList.add("is-unlocking");
    root.classList.remove("is-locked");
    document.querySelector('meta[name="theme-color"]').setAttribute("content", "#67b9e5");
    gate.classList.add("is-unlocking");
    await Promise.allSettled(gate.getAnimations({ subtree: true }).map(animation => animation.finished));
    gate.hidden = true;
    site.inert = false;
    site.removeAttribute("aria-hidden");
    root.classList.remove("is-unlocking");
    window.removeEventListener("resize", fitScreen);
    window.visualViewport?.removeEventListener("resize", fitScreen);
    document.removeEventListener("visibilitychange", updateClock);
    window.removeEventListener("pageshow", resetEntry);
    const heading = document.getElementById("welcome-title");
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }

  slider.addEventListener("pointerdown", event => {
    if (unlocking || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) {
      event.preventDefault();
      return;
    }
    const rect = slider.getBoundingClientRect();
    const scale = rect.width / slider.offsetWidth;
    const padding = 3 * scale;
    const thumbWidth = 82 * scale;
    const travel = rect.width - padding * 2 - thumbWidth;
    const thumbLeft = rect.left + padding + travel * Number(slider.value) / 100;
    if (event.clientX < thumbLeft - 8 * scale || event.clientX > thumbLeft + thumbWidth + 8 * scale) {
      event.preventDefault();
      slider.focus({ preventScroll: true });
      return;
    }
    cancelReset();
    dragging = true;
    activePointer = event.pointerId;
    slider.setPointerCapture(event.pointerId);
  });

  slider.addEventListener("input", () => {
    if (unlocking) return;
    cancelReset();
    const value = Number(slider.value);
    updateProgress(value);
    if (value >= 99 && !dragging) void unlock();
  });

  slider.addEventListener("pointerup", event => {
    if (!dragging || unlocking || event.pointerId !== activePointer) return;
    dragging = false;
    activePointer = null;
    if (Number(slider.value) >= 99) void unlock();
    else resetSlider();
  });

  slider.addEventListener("pointercancel", event => {
    if (event.pointerId !== activePointer) return;
    dragging = false;
    activePointer = null;
    resetSlider();
  });

  slider.addEventListener("blur", () => {
    dragging = false;
    activePointer = null;
    resetSlider();
  });

  function resetEntry() {
    if (unlocking) return;
    dragging = false;
    activePointer = null;
    slider.disabled = false;
    cancelReset();
    updateProgress(0);
    updateClock();
    fitScreen();
    requestAnimationFrame(() => {
      if (!unlocking && !dragging) updateProgress(0);
    });
  }

  window.addEventListener("resize", fitScreen, { passive: true });
  window.visualViewport?.addEventListener("resize", fitScreen, { passive: true });
  document.addEventListener("visibilitychange", updateClock);
  window.addEventListener("pageshow", resetEntry);
  resetEntry();
})();
