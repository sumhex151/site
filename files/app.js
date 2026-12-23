// files/app.js
"use strict";

(() => {
  const $ = (id) => document.getElementById(id);

  // Device-pixel pinstripe calibration
  let pinstripeFrame = 0;
  function applyPinstripeScale() {
    const scale = (window.devicePixelRatio || 1) * (window.visualViewport?.scale || 1);
    document.documentElement.style.setProperty("--pinstripe-pixel", `${1 / scale}px`);
  }
  function updatePinstripeScale() {
    if (pinstripeFrame) return;
    pinstripeFrame = requestAnimationFrame(() => {
      applyPinstripeScale();
      pinstripeFrame = 0;
    });
  }
  function watchPixelRatio() {
    const resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    resolution.addEventListener(
      "change",
      () => {
        updatePinstripeScale();
        watchPixelRatio();
      },
      { once: true }
    );
  }
  applyPinstripeScale();
  watchPixelRatio();
  window.addEventListener("resize", updatePinstripeScale, { passive: true });
  window.visualViewport?.addEventListener("resize", updatePinstripeScale, { passive: true });

  // Discord modal alert
  const discordTrigger = $("discord-trigger");
  const discordAlert = $("discord-alert");
  const discordCopy = $("discord-copy");
  const discordStatus = $("discord-copy-status");
  let discordClosing = false;
  let discordSession = 0;

  function openDiscordAlert() {
    if (!discordAlert || discordAlert.open || discordClosing) return;
    discordSession++;
    discordCopy.disabled = false;
    discordCopy.textContent = "Copy";
    discordStatus.hidden = true;
    discordStatus.textContent = "";
    discordAlert.classList.remove("is-closing");
    document.documentElement.classList.add("discord-alert-open");
    discordAlert.showModal();
    discordTrigger.setAttribute("aria-expanded", "true");
    discordCopy.focus({ preventScroll: true });
  }

  async function closeDiscordAlert() {
    if (!discordAlert || !discordAlert.open || discordClosing) return;
    discordClosing = true;
    discordSession++;
    discordAlert.classList.add("is-closing");
    await Promise.allSettled(discordAlert.getAnimations().map((animation) => animation.finished));
    discordAlert.close();
    discordAlert.classList.remove("is-closing");
    document.documentElement.classList.remove("discord-alert-open");
    discordTrigger.setAttribute("aria-expanded", "false");
    discordClosing = false;
    discordTrigger.focus({ preventScroll: true });
  }

  async function copyDiscordUsername(username) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(username);
        return;
      } catch {}
    }
    const field = document.createElement("textarea");
    field.value = username;
    field.readOnly = true;
    field.tabIndex = -1;
    field.setAttribute("aria-hidden", "true");
    field.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0";
    discordAlert.append(field);
    let copied = false;
    try {
      field.select();
      field.setSelectionRange(0, username.length);
      copied = document.execCommand("copy");
    } finally {
      field.remove();
    }
    if (!copied) throw new Error("Clipboard unavailable");
  }

  discordTrigger?.addEventListener("click", openDiscordAlert);
  $("discord-cancel")?.addEventListener("click", () => {
    void closeDiscordAlert();
  });
  discordAlert?.addEventListener("cancel", (event) => {
    event.preventDefault();
    void closeDiscordAlert();
  });
  discordAlert?.addEventListener("click", (event) => {
    if (event.target === discordAlert) void closeDiscordAlert();
  });
  discordCopy?.addEventListener("click", async () => {
    if (discordCopy.disabled || discordClosing) return;
    const session = discordSession;
    discordCopy.disabled = true;
    discordStatus.hidden = true;
    try {
      await copyDiscordUsername($("discord-username").textContent.trim());
      if (session === discordSession) {
        discordCopy.textContent = "Copied";
        await new Promise((resolve) => window.setTimeout(resolve, 420));
        if (session === discordSession) await closeDiscordAlert();
      }
    } catch {
      if (session === discordSession) {
        discordStatus.textContent = "Select the username above to copy it";
        discordStatus.hidden = false;
        discordCopy.disabled = false;
        discordCopy.focus({ preventScroll: true });
      }
    }
  });

  // Music player
  const tracks = [
    { title: "incandescense", artist: "ilydima", file: "ilydima - incandescense.mp3", duration: 183 },
    { title: "Scar Doesn't Disappear", artist: "Yume Nikki", file: "Yume Nikki - Scar Doesn't Disappear.mp3", duration: 62 },
  ];

  const audio = $("myaudio");
  const amp = $("music");
  const play = $("play");
  const seek = $("seek");
  const volume = $("volume");
  const mute = $("mute");
  const repeat = $("repeat");
  const shuffle = $("shuffle");
  const message = $("player-message");
  const trackButtons = [...document.querySelectorAll(".playlist-track")];

  let currentTrack = 0;
  let repeatEnabled = true;
  let shuffleEnabled = false;
  let showRemaining = true;
  let isSeeking = false;
  let playbackRequest = 0;
  let shuffleQueue = [];
  const history = [];
  audio.volume = 0.1;

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const total = Math.floor(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  function fillRange(input) {
    const min = Number(input.min) || 0;
    const max = Number(input.max) || 100;
    const ratio = Math.max(0, Math.min(1, (Number(input.value) - min) / (max - min)));
    if (ratio <= 0) {
      input.style.setProperty("--fill", "0px");
      return;
    }
    const thumbRadius = input.id === "seek" ? 8 : 12;
    input.style.setProperty("--fill", `calc(${thumbRadius}px + (100% - ${thumbRadius * 2}px) * ${ratio.toFixed(4)})`);
  }

  function activeDuration() {
    return Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : tracks[currentTrack].duration;
  }

  function formatRightTime(current, duration) {
    return showRemaining
      ? `-${formatTime(Math.max(0, duration - current))}`
      : formatTime(duration);
  }

  function updateProgress() {
    if (isSeeking) return;
    const valid = Number.isFinite(audio.duration) && audio.duration > 0;
    const duration = activeDuration();
    const current = valid ? audio.currentTime : 0;
    seek.disabled = !valid;
    seek.value = valid ? String((current / duration) * 100) : "0";
    seek.setAttribute("aria-valuetext", `${formatTime(current)} of ${formatTime(duration)}`);
    $("elapsed").textContent = formatTime(current);
    $("duration").textContent = formatRightTime(current, duration);
    fillRange(seek);
  }

  function updatePlayState() {
    const playing = !audio.paused && !audio.ended;
    const label = playing ? "Pause" : "Play";
    play.setAttribute("aria-label", label);
    play.title = label;
    $("play-icon").setAttribute("href", playing ? "#i-pause" : "#i-play");
    $("player-state").textContent = playing ? "PLAYING" : audio.currentTime > 0 ? "PAUSED" : "READY";
    amp.classList.toggle("is-playing", playing);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
    }
  }

  async function startPlayback() {
    const request = ++playbackRequest;
    message.textContent = "";
    try {
      if (request !== playbackRequest) return;
      await audio.play();
      if (request !== playbackRequest) return;
      updateMediaMetadata();
    } catch (error) {
      if (request !== playbackRequest || error.name === "AbortError") return;
      message.textContent =
        error.name === "NotAllowedError"
          ? "Playback was blocked by your browser. Press play to try again"
          : "Couldn't play this file. Try another track or reload the page";
      updatePlayState();
      $("player-state").textContent = "ERROR";
    }
  }

  function pausePlayback() {
    playbackRequest++;
    audio.pause();
    updatePlayState();
  }

  function updateTrack() {
    const track = tracks[currentTrack];
    const title = track.artist ? `${track.artist} — ${track.title}` : track.title;
    $("track-title").textContent = track.title;
    $("track-artist").textContent = track.artist;
    $("track-title").title = title;
    $("playlist-position").textContent = `${currentTrack + 1} of ${tracks.length}`;
    audio.setAttribute("aria-label", title);
    trackButtons.forEach((button, index) => {
      const active = index === currentTrack;
      button.classList.toggle("is-current", active);
      if (active) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
    updateMediaMetadata();
  }

  function loadTrack(index, autoplay = false, remember = true) {
    if (remember && index !== currentTrack) history.push(currentTrack);
    if (history.length > 50) history.shift();
    pausePlayback();
    currentTrack = index;
    isSeeking = false;
    audio.src = `files/${encodeURIComponent(tracks[index].file)}`;
    audio.load();
    message.textContent = "";
    updateTrack();
    updateProgress();
    if (autoplay) void startPlayback();
  }

  function newShuffleQueue() {
    const queue = tracks.map((_, index) => index).filter((index) => index !== currentTrack);
    for (let index = queue.length - 1; index > 0; index--) {
      const swap = Math.floor(Math.random() * (index + 1));
      [queue[index], queue[swap]] = [queue[swap], queue[index]];
    }
    return queue;
  }

  function finishPlaylist() {
    updatePlayState();
    $("player-state").textContent = "FINISHED";
  }

  function nextTrack(fromEnded = false) {
    let next;
    if (shuffleEnabled) {
      if (!shuffleQueue.length) {
        if (fromEnded && !repeatEnabled) {
          finishPlaylist();
          return;
        }
        shuffleQueue = newShuffleQueue();
      }
      next = shuffleQueue.shift();
    } else {
      if (fromEnded && !repeatEnabled && currentTrack === tracks.length - 1) {
        finishPlaylist();
        return;
      }
      next = (currentTrack + 1) % tracks.length;
    }
    loadTrack(next, fromEnded || !audio.paused);
  }

  function previousTrack() {
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      updateProgress();
      return;
    }
    const previous = history.length
      ? history.pop()
      : (currentTrack - 1 + tracks.length) % tracks.length;
    loadTrack(previous, !audio.paused, false);
    if (shuffleEnabled) shuffleQueue = newShuffleQueue();
  }

  play.addEventListener("click", () => {
    if (audio.paused) void startPlayback();
    else pausePlayback();
  });
  $("next").addEventListener("click", () => nextTrack());
  $("previous").addEventListener("click", previousTrack);

  trackButtons.forEach((button) =>
    button.addEventListener("click", () => {
      const index = Number(button.dataset.track);
      if (index === currentTrack) {
        if (audio.paused) void startPlayback();
        else pausePlayback();
        return;
      }
      loadTrack(index, true);
      if (shuffleEnabled) shuffleQueue = newShuffleQueue();
    })
  );

  $("duration").addEventListener("click", () => {
    showRemaining = !showRemaining;
    updateProgress();
  });

  seek.addEventListener("pointerdown", () => {
    if (!seek.disabled) isSeeking = true;
  });
  seek.addEventListener("input", () => {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const previewTime = (Number(seek.value) / 100) * audio.duration;
    $("elapsed").textContent = formatTime(previewTime);
    $("duration").textContent = formatRightTime(previewTime, audio.duration);
    fillRange(seek);
    if (!isSeeking) audio.currentTime = previewTime;
  });
  function commitSeek() {
    if (!isSeeking) return;
    isSeeking = false;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      audio.currentTime = (Number(seek.value) / 100) * audio.duration;
    }
    updateProgress();
  }
  seek.addEventListener("pointerup", commitSeek);
  seek.addEventListener("pointercancel", commitSeek);
  seek.addEventListener("change", commitSeek);

  function updateVolume() {
    const percent = audio.muted ? 0 : Math.round(audio.volume * 100);
    volume.value = String(percent);
    $("volume-value").value = `${percent}%`;
    mute.setAttribute("aria-pressed", String(audio.muted));
    mute.setAttribute("aria-label", audio.muted ? "Unmute" : "Mute");
    mute.title = audio.muted ? "Unmute" : "Mute";
    fillRange(volume);
  }

  volume.addEventListener("input", () => {
    audio.volume = Number(volume.value) / 100;
    audio.muted = false;
    updateVolume();
  });
  mute.addEventListener("click", () => {
    audio.muted = !audio.muted;
    updateVolume();
  });
  audio.addEventListener("volumechange", updateVolume);

  repeat.addEventListener("click", () => {
    repeatEnabled = !repeatEnabled;
    repeat.setAttribute("aria-pressed", String(repeatEnabled));
  });
  shuffle.addEventListener("click", () => {
    shuffleEnabled = !shuffleEnabled;
    shuffleQueue = shuffleEnabled ? newShuffleQueue() : [];
    shuffle.setAttribute("aria-pressed", String(shuffleEnabled));
  });

  function updateMediaMetadata() {
    if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
    const track = tracks[currentTrack];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist || "sumhex",
      album: "sumhex",
    });
  }

  if ("mediaSession" in navigator) {
    const handlers = {
      play: () => void startPlayback(),
      pause: pausePlayback,
      previoustrack: previousTrack,
      nexttrack: () => nextTrack(),
      seekto: (event) => {
        if (Number.isFinite(event.seekTime) && Number.isFinite(audio.duration)) {
          audio.currentTime = Math.max(0, Math.min(event.seekTime, audio.duration));
          updateProgress();
        }
      },
    };
    Object.entries(handlers).forEach(([action, handler]) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {}
    });
  }

  ["loadedmetadata", "durationchange", "timeupdate"].forEach((event) =>
    audio.addEventListener(event, updateProgress)
  );
  ["play", "pause"].forEach((event) => audio.addEventListener(event, updatePlayState));
  audio.addEventListener("ended", () => nextTrack(true));
  audio.addEventListener("waiting", () => {
    if (!audio.paused) $("player-state").textContent = "LOADING";
  });
  audio.addEventListener("playing", () => {
    $("player-state").textContent = "PLAYING";
  });
  audio.addEventListener("error", () => {
    message.textContent = "This audio file couldn't be loaded. Try another track";
    updatePlayState();
    $("player-state").textContent = "ERROR";
    seek.disabled = true;
  });

  // Segmented navigation active state
  const navLinks = [...document.querySelectorAll('.navbar a[href^="#"]')];
  function setActiveNav(targetHash) {
    const hash = targetHash || location.hash || "#home";
    navLinks.forEach((link) => {
      if (link.getAttribute("href") === hash) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }
  navLinks.forEach((link) =>
    link.addEventListener("click", () => setActiveNav(link.getAttribute("href")))
  );
  window.addEventListener("hashchange", () => setActiveNav());

  setActiveNav();
  updateVolume();
  updateTrack();
  updateProgress();
})();
