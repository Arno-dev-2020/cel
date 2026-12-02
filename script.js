"use strict";

// Personalize her name here (e.g. "Maya"), or pass ?name=Maya in the URL.
// Leave empty ("") for "made you this very normal card" / "happy birthday".
const RECIPIENT_NAME = "";

const JUMPSCARE_DURATION_MS = 3200;
const JUMPSCARE_FALLBACK_MAX_MS = 3800;
const DEFAULT_AUDIO_DURATION_SEC = 22;

const GIF_SLIDES = [
  { file: "yeah this is dog i wanted to wish you a happy birthday.gif", weight: 5.0 },
  { file: "funny dog  runnig to you.gif", weight: 3.0 },
  { file: "dog-dance.gif", weight: 3.0 },
  { file: "happy-birthday-happy-birthday-dog.gif", weight: 3.0 },
  { file: "mybean.gif", weight: 3.0 },
  { file: "old lady teeth come out.gif", weight: 5.0 },
];

const TOTAL_SLIDE_WEIGHT = GIF_SLIDES.reduce((sum, slide) => sum + slide.weight, 0);
const SLIDE_THRESHOLDS = (() => {
  let cumulative = 0;
  return GIF_SLIDES.map((slide) => {
    cumulative += slide.weight / TOTAL_SLIDE_WEIGHT;
    return cumulative;
  });
})();

const stageInvite = document.getElementById("stage-invite");
const stageJumpscare = document.getElementById("stage-jumpscare");
const stageMontage = document.getElementById("stage-montage");

const inviteHeading = document.getElementById("invite-heading");
const montageHeading = document.getElementById("montage-heading");
const triggerButtons = document.querySelectorAll("[data-trigger-prank]");
const replayBtn = document.getElementById("replay-btn");

const jumpscareVideo = document.getElementById("jumpscare-video");
const birthdayAudio = document.getElementById("birthday-audio");

const gifStage = document.getElementById("gif-stage");
const progressDotsContainer = document.getElementById("progress-dots");
const finaleBlock = document.getElementById("finale-block");
const confettiCanvas = document.getElementById("confetti-canvas");
const themeColorMeta = document.querySelector('meta[name="theme-color"]');

const gifSlides = [];
const progressDots = [];

let currentStage = "invite";
let jumpscareTimerId = null;
let jumpscareFallbackTimerId = null;
let montageRafId = null;
let montageStartMs = 0;
let activeGifIndex = -1;

function resolveRecipientName() {
  const params = new URLSearchParams(window.location.search);
  const queryName = params.get("name");
  const candidate = (queryName !== null ? queryName : RECIPIENT_NAME).trim();
  return candidate.slice(0, 32);
}

function applyRecipientPersonalization() {
  const name = resolveRecipientName();
  if (name) {
    inviteHeading.textContent = `made you this very normal card, ${name}`;
    montageHeading.textContent = `happy birthday ${name}`;
    document.title = `happy birthday ${name}`;
  } else {
    inviteHeading.textContent = "made you this very normal card";
    montageHeading.textContent = "happy birthday";
    document.title = "happy birthday";
  }
}

function toAssetUrl(filename) {
  return `./${encodeURIComponent(filename)}`;
}

function setThemeColor(color) {
  if (themeColorMeta) {
    themeColorMeta.setAttribute("content", color);
  }
}

function setStageVisibility(targetStage) {
  const stages = [
    { name: "invite", el: stageInvite },
    { name: "jumpscare", el: stageJumpscare },
    { name: "montage", el: stageMontage },
  ];

  for (const { name, el } of stages) {
    const isActive = name === targetStage;
    el.classList.toggle("is-visible", isActive);
    el.setAttribute("aria-hidden", isActive ? "false" : "true");
    if (isActive) {
      el.removeAttribute("inert");
    } else {
      el.setAttribute("inert", "");
    }
  }
}

function preloadAssets() {
  GIF_SLIDES.forEach(({ file }, index) => {
    const img = document.createElement("img");
    img.src = toAssetUrl(file);
    img.alt = `Birthday celebration animation ${index + 1}`;
    img.className = "gif-slide";
    img.loading = "eager";
    img.decoding = "async";
    img.fetchPriority = index === 0 ? "high" : "low";
    img.draggable = false;

    gifStage.appendChild(img);
    gifSlides.push(img);

    if (typeof img.decode === "function") {
      img.decode().catch(() => {});
    }

    const dot = document.createElement("span");
    dot.className = "progress-dot";
    progressDotsContainer.appendChild(dot);
    progressDots.push(dot);
  });

  jumpscareVideo.load();
  birthdayAudio.load();
}

function setActiveGif(index) {
  if (index === activeGifIndex) {
    return;
  }
  activeGifIndex = index;

  gifSlides.forEach((img, idx) => {
    img.classList.toggle("is-active", idx === index);
  });

  progressDots.forEach((dot, idx) => {
    dot.classList.toggle("is-active", idx === index);
    dot.classList.toggle("is-done", idx < index);
  });
}

function getSlideIndexForProgress(progress) {
  for (let i = 0; i < SLIDE_THRESHOLDS.length; i += 1) {
    if (progress < SLIDE_THRESHOLDS[i]) {
      return i;
    }
  }
  return GIF_SLIDES.length - 1;
}

/* ===========================
   Lightweight Canvas Confetti
   =========================== */
const confetti = (() => {
  const ctx = confettiCanvas ? confettiCanvas.getContext("2d") : null;
  const palette = ["#e86f95", "#f6a6b2", "#ffd166", "#b8a4f9", "#7fd8be", "#f4978e"];
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let width = 0;
  let height = 0;
  let particles = [];
  let rafId = null;
  let lastFrameMs = 0;
  let emitting = false;

  function resize() {
    if (!confettiCanvas || !ctx) {
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    confettiCanvas.width = Math.floor(width * dpr);
    confettiCanvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function createParticle(originX, originY, burstMode) {
    const angle = burstMode
      ? -Math.PI / 2 + (Math.random() - 0.5) * 1.4
      : Math.PI / 2 + (Math.random() - 0.5) * 0.45;
    const speed = burstMode ? 240 + Math.random() * 440 : 90 + Math.random() * 140;

    return {
      x: originX,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      w: 6 + Math.random() * 6,
      h: 4 + Math.random() * 5,
      color: palette[Math.floor(Math.random() * palette.length)],
      rotation: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 8,
      gravity: burstMode ? 520 : 180,
      drag: burstMode ? 0.985 : 0.995,
      alpha: 0.95,
    };
  }

  function spawnBurst() {
    if (prefersReducedMotion.matches || !width || !height) {
      return;
    }
    const count = width < 600 ? 68 : 95;
    for (let i = 0; i < count; i += 1) {
      const originX =
        i % 3 === 0 ? width * 0.15 : i % 3 === 1 ? width * 0.85 : width * 0.5;
      const originY = height * (0.28 + Math.random() * 0.14);
      particles.push(createParticle(originX, originY, true));
    }
  }

  function frame(nowMs) {
    if (!ctx) {
      return;
    }
    const dt = Math.min((nowMs - lastFrameMs) / 1000, 0.05);
    lastFrameMs = nowMs;

    ctx.clearRect(0, 0, width, height);

    if (emitting && !prefersReducedMotion.matches && particles.length < 110 && Math.random() < 0.45) {
      particles.push(createParticle(Math.random() * width, -12, false));
    }

    const nextParticles = [];
    for (const p of particles) {
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vr * dt;

      if (p.y < height + 24) {
        if (p.y > height * 0.85) {
          p.alpha = Math.max(0, p.alpha - dt * 1.4);
        }
        if (p.alpha > 0.02) {
          nextParticles.push(p);
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }
    }

    particles = nextParticles;

    if (emitting || particles.length > 0) {
      rafId = window.requestAnimationFrame(frame);
    } else {
      rafId = null;
    }
  }

  function start() {
    resize();
    emitting = !prefersReducedMotion.matches;
    spawnBurst();
    if (!rafId && !prefersReducedMotion.matches) {
      lastFrameMs = performance.now();
      rafId = window.requestAnimationFrame(frame);
    }
  }

  function taper() {
    emitting = false;
  }

  function stop() {
    emitting = false;
    particles = [];
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (ctx) {
      ctx.clearRect(0, 0, width, height);
    }
  }

  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", resize);

  return { start, taper, stop };
})();

/* ===========================
   3-Step Flow Orchestration
   =========================== */
function unlockAudioInsideGesture() {
  birthdayAudio.muted = true;
  birthdayAudio.volume = 0.8;

  try {
    const unlockPromise = birthdayAudio.play();
    if (unlockPromise && typeof unlockPromise.then === "function") {
      unlockPromise
        .then(() => {
          if (currentStage === "jumpscare") {
            birthdayAudio.pause();
            birthdayAudio.currentTime = 0;
            birthdayAudio.muted = false;
          }
        })
        .catch(() => {
          birthdayAudio.muted = false;
        });
    }
  } catch {
    birthdayAudio.muted = false;
  }
}

function clearJumpscareTimers() {
  window.clearTimeout(jumpscareTimerId);
  jumpscareTimerId = null;
  window.clearTimeout(jumpscareFallbackTimerId);
  jumpscareFallbackTimerId = null;
  jumpscareVideo.removeEventListener("playing", onJumpscarePlaying);
}

function onJumpscarePlaying() {
  if (currentStage !== "jumpscare") {
    return;
  }
  window.clearTimeout(jumpscareTimerId);
  jumpscareTimerId = window.setTimeout(() => {
    finishJumpscareAndStartMontage();
  }, JUMPSCARE_DURATION_MS);
}

function triggerJumpscare() {
  if (currentStage !== "invite") {
    return;
  }
  currentStage = "jumpscare";

  clearJumpscareTimers();
  setThemeColor("#000000");
  setStageVisibility("jumpscare");

  unlockAudioInsideGesture();

  jumpscareVideo.muted = false;
  jumpscareVideo.volume = 1;
  jumpscareVideo.currentTime = 0;

  jumpscareVideo.addEventListener("playing", onJumpscarePlaying, { once: true });
  jumpscareFallbackTimerId = window.setTimeout(() => {
    finishJumpscareAndStartMontage();
  }, JUMPSCARE_FALLBACK_MAX_MS);

  try {
    const playPromise = jumpscareVideo.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {});
    }
  } catch {
    // Ignore autoplay exceptions; fallback timer advances cleanly to Step 3.
  }
}

function finishJumpscareAndStartMontage() {
  if (currentStage !== "jumpscare") {
    return;
  }

  clearJumpscareTimers();
  jumpscareVideo.pause();
  try {
    jumpscareVideo.currentTime = 0;
  } catch {
    // Ignore seek reset errors if metadata wasn't ready.
  }

  startMontage();
}

function getMontageDurationSec() {
  if (Number.isFinite(birthdayAudio.duration) && birthdayAudio.duration > 0) {
    return birthdayAudio.duration;
  }
  return DEFAULT_AUDIO_DURATION_SEC;
}

function tickMontage() {
  if (currentStage !== "montage") {
    return;
  }

  const totalDuration = getMontageDurationSec();
  const audioPlaying = !birthdayAudio.paused && birthdayAudio.currentTime > 0;
  const elapsed = audioPlaying
    ? birthdayAudio.currentTime
    : (performance.now() - montageStartMs) / 1000;

  const progress = Math.min(Math.max(elapsed / totalDuration, 0), 0.9999);
  const nextIndex = getSlideIndexForProgress(progress);
  setActiveGif(nextIndex);

  if (elapsed >= totalDuration) {
    showFinale();
    return;
  }

  montageRafId = window.requestAnimationFrame(tickMontage);
}

function startMontage() {
  currentStage = "montage";

  setThemeColor("#fff3f7");
  finaleBlock.classList.remove("is-visible");
  finaleBlock.setAttribute("aria-hidden", "true");
  progressDotsContainer.classList.remove("is-hidden");

  setStageVisibility("montage");
  activeGifIndex = -1;
  setActiveGif(0);

  confetti.start();

  birthdayAudio.muted = false;
  birthdayAudio.volume = 0.8;
  try {
    birthdayAudio.currentTime = 0;
    const audioPromise = birthdayAudio.play();
    if (audioPromise && typeof audioPromise.catch === "function") {
      audioPromise.catch(() => {});
    }
  } catch {
    // Timer fallback still drives the 22s GIF montage.
  }

  montageStartMs = performance.now();
  if (montageRafId !== null) {
    window.cancelAnimationFrame(montageRafId);
  }
  montageRafId = window.requestAnimationFrame(tickMontage);
}

function showFinale() {
  if (currentStage !== "montage") {
    return;
  }
  currentStage = "finale";

  if (montageRafId !== null) {
    window.cancelAnimationFrame(montageRafId);
    montageRafId = null;
  }

  setActiveGif(GIF_SLIDES.length - 1);
  progressDotsContainer.classList.add("is-hidden");
  finaleBlock.classList.add("is-visible");
  finaleBlock.setAttribute("aria-hidden", "false");
  confetti.taper();
}

function resetToInvite() {
  clearJumpscareTimers();

  if (montageRafId !== null) {
    window.cancelAnimationFrame(montageRafId);
    montageRafId = null;
  }

  confetti.stop();

  jumpscareVideo.pause();
  birthdayAudio.pause();
  try {
    jumpscareVideo.currentTime = 0;
    birthdayAudio.currentTime = 0;
  } catch {
    // Ignore seek reset errors.
  }

  finaleBlock.classList.remove("is-visible");
  finaleBlock.setAttribute("aria-hidden", "true");
  progressDotsContainer.classList.remove("is-hidden");

  currentStage = "invite";
  setThemeColor("#fdf5f7");
  setStageVisibility("invite");
}

function init() {
  applyRecipientPersonalization();
  preloadAssets();
  setStageVisibility("invite");

  triggerButtons.forEach((btn) => {
    btn.addEventListener("click", triggerJumpscare);
  });

  birthdayAudio.addEventListener("ended", showFinale);
  replayBtn.addEventListener("click", resetToInvite);
}

init();
