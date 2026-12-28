// Logical canvas resolution (16:9)
const CANVAS_WIDTH = 1280;
const CANVAS_HEIGHT = 720;

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

// Level configuration (Level 1 = single target, Level 2 = dual-target split-lane)
const LEVELS = {
  1: {
    name: "Alpine Calibration",
    windScale: 0.15,
    holdRequired: 1.5, // seconds of steady alignment to complete
    dualTarget: false,
    guideHint: "Aim the scope at the glowing SUMMIT beacon to align the laser.",
  },
  2: {
    name: "Crosswind Challenge",
    windScale: 1.0,
    holdRequired: 1.6, // per target
    timeLimit: 60, // seconds countdown
    dualTarget: true,
    guideHint: "Split-lane active: lock both Target A and Target B before time runs out!",
  },
};

// Laser targets (Level 1 uses A only; Level 2 requires both A and B)
const TARGETS = [
  { id: "A", x: 1070, baseY: 197, y: 197, radius: 18, hold: 0, locked: false },
  { id: "B", x: 1070, baseY: 315, y: 315, radius: 18, hold: 0, locked: false },
];

// Core game state
const gameState = {
  width: CANVAS_WIDTH,
  height: CANVAS_HEIGHT,
  initialized: false,
  running: false,
  mode: "title", // "title" | "playing" | "complete"
  level: 1,
  levelTimer: 0,
  alignHold: 0,
  progress: 0,
  lastTime: 0,
  elapsedTime: 0,
  cableOffset: 0,
  sheaveAngle: 0,
  cableSpeed: 0.14, // progress per second along the full route (0..1)
};

// UI elements
const ui = {
  hud: document.getElementById("gameHud"),
  level: document.getElementById("hudLevel"),
  timer: document.getElementById("hudTimer"),
  progressText: document.getElementById("hudProgressText"),
  progressBar: document.getElementById("hudProgressBar"),
  titleScreen: document.getElementById("titleScreen"),
  instructionsScreen: document.getElementById("instructionsScreen"),
  startBtn: document.getElementById("startBtn"),
  restartBtn: document.getElementById("restartBtn"),
  instructionsBtn: document.getElementById("instructionsBtn"),
  closeInstructionsBtn: document.getElementById("closeInstructionsBtn"),
  controlsBar: document.getElementById("controlsBar"),
  victoryScreen: document.getElementById("victoryScreen"),
  victoryEyebrow: document.getElementById("victoryEyebrow"),
  victoryTitle: document.getElementById("victoryTitle"),
  victoryStats: document.getElementById("victoryStats"),
  nextLevelBtn: document.getElementById("nextLevelBtn"),
  replayLevelBtn: document.getElementById("replayLevelBtn"),
  soundBtn: document.getElementById("soundBtn"),
};

// Lightweight Web Audio API synthesizer (no external files required)
const AUDIO = {
  ctx: null,
  muted: false,
  droneOsc: null,
  droneGain: null,
};

function ensureAudio() {
  if (!AUDIO.ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    AUDIO.ctx = new AudioCtx();
  }
  if (AUDIO.ctx.state === "suspended") {
    AUDIO.ctx.resume().catch(() => {});
  }
  return AUDIO.ctx;
}

function startAmbientDrone() {
  const ctx = ensureAudio();
  if (!ctx || AUDIO.droneOsc) return;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = 110; // calm alpine hum
  gain.gain.value = AUDIO.muted ? 0 : 0.025;

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();

  AUDIO.droneOsc = osc;
  AUDIO.droneGain = gain;
}

function toggleSound() {
  AUDIO.muted = !AUDIO.muted;
  ui.soundBtn.textContent = AUDIO.muted ? "🔇 Muted" : "🔊 Sound";
  if (AUDIO.droneGain && AUDIO.ctx) {
    AUDIO.droneGain.gain.setTargetAtTime(AUDIO.muted ? 0 : 0.025, AUDIO.ctx.currentTime, 0.08);
  }
}

function playTone(freq, duration, type = "sine", volume = 0.08, endFreq = null) {
  if (AUDIO.muted) return;
  const ctx = ensureAudio();
  if (!ctx) return;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (endFreq !== null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), ctx.currentTime + duration);
  }

  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + duration);
}

function playMirrorClick() {
  playTone(520, 0.09, "triangle", 0.07, 680);
}

function playLaserToggle(active) {
  playTone(active ? 320 : 540, 0.12, "sine", 0.06, active ? 760 : 220);
}

function playTargetLock() {
  playTone(660, 0.14, "sine", 0.08);
  setTimeout(() => playTone(880, 0.22, "sine", 0.08), 90);
}

function playVictorySound() {
  playTone(523.25, 0.18, "triangle", 0.09);
  setTimeout(() => playTone(659.25, 0.18, "triangle", 0.09), 120);
  setTimeout(() => playTone(783.99, 0.32, "triangle", 0.09), 240);
}

function playFailSound() {
  playTone(260, 0.28, "sawtooth", 0.05, 160);
}

// Gondola cabins moving along the catenary route (0 = BASE, 1 = SUMMIT)
const GONDOLAS = [
  { progress: 0.18, direction: 1, color: "#dc2626", accent: "#fef2f2", swayPhase: 0 },
  { progress: 0.72, direction: -1, color: "#0284c7", accent: "#e0f2fe", swayPhase: Math.PI },
];

// Theodolite transit scope anchored on the BASE platform
const THEODOLITE = {
  x: 138,
  y: 422,
  angle: -0.32, // radians (negative = aiming upward/right)
  minAngle: -1.15,
  maxAngle: 0.45,
  barrelLength: 44,
  rayLength: 1200,
};

// Laser viaduct beam state & target receiver on the SUMMIT side
const LASER = {
  active: false,
  pulseOffset: 0,
  aligned: false,
  blockedBy: null, // null | "gondola" | "tower"
  bounces: 0,
  isStraight: false,
  maxBounces: 6,
  target: { x: 1070, y: 197, radius: 18 },
};

// Crosswind system state & drifting streak particles
const WIND = {
  strength: 0, // -1 (left/down gust) to +1 (right/up gust)
  cableSway: 0, // dynamic sag offset applied to cables
  baseTargetY: 197,
};

const WIND_STREAKS = Array.from({ length: 18 }, (_, i) => ({
  x: (i * 83) % CANVAS_WIDTH,
  y: 120 + ((i * 59) % 440),
  len: 36 + (i % 4) * 18,
  speed: 140 + (i % 5) * 45,
}));

// Rotating mirror panels suspended over the chasm (1-4 or click to toggle +45°)
// Level 1 shows mirrors 1-2; Level 2 unlocks all 4 for multi-bounce paths.
const MIRRORS = [
  { id: 1, x: 520, y: 315, baseY: 315, halfLength: 38, angle: -Math.PI / 4, targetAngle: -Math.PI / 4, hitFlash: 0, levelMin: 1 },
  { id: 2, x: 785, y: 235, baseY: 235, halfLength: 38, angle: Math.PI / 4, targetAngle: Math.PI / 4, hitFlash: 0, levelMin: 1 },
  { id: 3, x: 640, y: 175, baseY: 175, halfLength: 36, angle: 0, targetAngle: 0, hitFlash: 0, levelMin: 2 },
  { id: 4, x: 855, y: 355, baseY: 355, halfLength: 36, angle: -Math.PI / 4, targetAngle: -Math.PI / 4, hitFlash: 0, levelMin: 2 },
];

function getActiveMirrors() {
  return MIRRORS.filter((m) => gameState.level >= m.levelMin);
}

const pointer = {
  x: 640,
  y: 260,
  active: false,
};

const keys = {
  aimUp: false,
  aimDown: false,
  fine: false,
};

// Aerial tramway anchor points (left station -> mid tower -> right station)
const TRAMWAY = {
  leftStation: { x: 0, y: 455, width: 210, height: 22 },
  rightStation: { x: 1055, y: 295, width: 225, height: 22 },
  leftTower: { x: 195, topY: 365, baseY: 500 },
  midTower: { x: 640, topY: 285, baseY: 720 },
  rightTower: { x: 1070, topY: 205, baseY: 340 },
};

const CLOUDS = [
  { x: 160, y: 110, scale: 1.0, speed: 6 },
  { x: 480, y: 80, scale: 1.25, speed: 4.5 },
  { x: 860, y: 130, scale: 0.9, speed: 7 },
  { x: 1140, y: 95, scale: 1.1, speed: 5 },
];

/**
 * Configure the canvas internal resolution and handle device pixel ratio
 * so lines and text stay sharp on high-DPI displays.
 */
function configureCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = CANVAS_WIDTH * dpr;
  canvas.height = CANVAS_HEIGHT * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/**
 * Update game logic.
 * @param {number} dt - Delta time in seconds since the previous frame.
 */
function update(dt) {
  gameState.elapsedTime += dt;

  // Drift clouds
  for (const cloud of CLOUDS) {
    cloud.x += cloud.speed * dt;
    if (cloud.x > gameState.width + 120) {
      cloud.x = -120;
    }
  }

  // Animate haul cable & rotating sheaves
  gameState.cableOffset = (gameState.cableOffset + dt * 58) % 28;
  gameState.sheaveAngle += dt * 3.2;

  // Crosswind gusts scaled by level (Level 1 stays calm)
  const levelCfg = LEVELS[gameState.level] || LEVELS[1];
  const rawWind =
    Math.sin(gameState.elapsedTime * 0.75) * 0.65 +
    Math.sin(gameState.elapsedTime * 1.9 + 1.2) * 0.35;
  WIND.strength = rawWind * levelCfg.windScale;
  WIND.cableSway = WIND.strength * 14;

  for (const s of WIND_STREAKS) {
    s.x += (WIND.strength * s.speed + (WIND.strength >= 0 ? 55 : -55)) * dt;
    s.y += Math.sin(gameState.elapsedTime * 2 + s.x * 0.01) * 12 * dt;
    if (s.x > gameState.width + 80) s.x = -80;
    if (s.x < -80) s.x = gameState.width + 80;
  }

  // Adjust laser receivers & suspended mirrors slightly with cable sway
  TARGETS[0].y = TARGETS[0].baseY + WIND.cableSway * 0.55;
  TARGETS[1].y = TARGETS[1].baseY - WIND.cableSway * 0.45;
  LASER.target.y = TARGETS[0].y;
  for (let i = 0; i < MIRRORS.length; i++) {
    const m = MIRRORS[i];
    m.y = m.baseY + WIND.cableSway * (i === 0 ? 0.6 : -0.45);
  }

  // Keyboard fine-aiming for the theodolite
  if (gameState.mode === "playing") {
    const aimSpeed = keys.fine ? 0.3 : 1.1; // rad/s (Shift for fine alignment)
    if (keys.aimUp) THEODOLITE.angle -= aimSpeed * dt;
    if (keys.aimDown) THEODOLITE.angle += aimSpeed * dt;
    THEODOLITE.angle = Math.max(THEODOLITE.minAngle, Math.min(THEODOLITE.maxAngle, THEODOLITE.angle));

    // Smoothly interpolate mirror panel rotation toward target 45° step
    for (const m of MIRRORS) {
      const diff = m.targetAngle - m.angle;
      m.angle += diff * Math.min(1, dt * 12);
      if (Math.abs(diff) < 0.001) m.angle = m.targetAngle;
      m.hitFlash = Math.max(0, m.hitFlash - dt * 4);
    }

    // Animate laser beam energy pulses & trace reflections
    LASER.pulseOffset = (LASER.pulseOffset + dt * 160) % 48;
    const trace = traceLaserPath();
    LASER.aligned = trace.aligned;
    LASER.blockedBy = trace.blockedBy;
    LASER.bounces = trace.bounces;
    LASER.isStraight = trace.aligned && trace.bounces === 0;

    // Steady alignment locks each active target and fills level progress
    const cfg = LEVELS[gameState.level] || LEVELS[1];
    const activeTargets = getActiveTargets();

    for (const t of activeTargets) {
      if (t.locked) continue;
      if (LASER.active && trace.hitTargetId === t.id) {
        t.hold = Math.min(cfg.holdRequired, t.hold + dt);
        if (t.hold >= cfg.holdRequired) {
          t.locked = true;
          playTargetLock();
        }
      } else {
        t.hold = Math.max(0, t.hold - dt * 0.6);
      }
    }

    const totalHold = activeTargets.reduce((sum, t) => sum + (t.locked ? cfg.holdRequired : t.hold), 0);
    const totalReq = activeTargets.length * cfg.holdRequired;
    gameState.alignHold = totalHold;
    gameState.progress = Math.round((totalHold / totalReq) * 100);

    if (activeTargets.every((t) => t.locked)) {
      completeLevel();
    }
  }

  // Move gondolas smoothly back and forth between BASE and SUMMIT
  for (const g of GONDOLAS) {
    g.progress += g.direction * gameState.cableSpeed * dt;
    if (g.progress >= 1) {
      g.progress = 1;
      g.direction = -1;
    } else if (g.progress <= 0) {
      g.progress = 0;
      g.direction = 1;
    }
  }

  // Update active level timer & check countdown limit
  if (gameState.mode === "playing") {
    const cfg = LEVELS[gameState.level] || LEVELS[1];
    gameState.levelTimer += dt;
    if (cfg.timeLimit && gameState.levelTimer >= cfg.timeLimit) {
      gameState.levelTimer = cfg.timeLimit;
      failLevel();
    }
    updateHud();
  }
}

function formatTime(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function updateHud() {
  const cfg = LEVELS[gameState.level] || LEVELS[1];
  ui.level.textContent = String(gameState.level);
  if (cfg.timeLimit) {
    const remaining = Math.max(0, cfg.timeLimit - gameState.levelTimer);
    ui.timer.textContent = formatTime(remaining);
    ui.timer.style.color = remaining <= 15 ? "#f87171" : "#f8fafc";
  } else {
    ui.timer.textContent = formatTime(gameState.levelTimer);
    ui.timer.style.color = "#f8fafc";
  }
  ui.progressText.textContent = `${gameState.progress}%`;
  ui.progressBar.style.width = `${gameState.progress}%`;
}

function resetGondolas() {
  GONDOLAS[0].progress = 0;
  GONDOLAS[0].direction = 1;
  GONDOLAS[1].progress = 1;
  GONDOLAS[1].direction = -1;
}

function rotateMirror(mirror) {
  mirror.targetAngle += Math.PI / 4; // +45 degrees per switch toggle
  playMirrorClick();
}

function startLevel(levelNumber) {
  startAmbientDrone();
  const level = LEVELS[levelNumber] ? levelNumber : 1;
  gameState.mode = "playing";
  gameState.level = level;
  gameState.levelTimer = 0;
  gameState.alignHold = 0;
  gameState.progress = 0;
  LASER.active = true;
  LASER.aligned = false;
  resetTargets();
  resetGondolas();
  updateHud();

  ui.titleScreen.classList.add("hidden");
  ui.instructionsScreen.classList.add("hidden");
  ui.victoryScreen.classList.add("hidden");
  ui.hud.classList.remove("hidden");
  ui.controlsBar.classList.remove("hidden");
}

function startGame() {
  startLevel(1);
}

function restartGame() {
  startLevel(gameState.level);
}

function nextLevel() {
  startLevel(gameState.level + 1);
}

function completeLevel() {
  gameState.mode = "complete";
  gameState.progress = 100;
  updateHud();

  const cfg = LEVELS[gameState.level] || LEVELS[1];
  const pathLabel = cfg.dualTarget
    ? "Both Targets A & B Locked"
    : LASER.isStraight
    ? "Straight Path"
    : `Reflected (${LASER.bounces} bounce${LASER.bounces === 1 ? "" : "s"})`;
  const timeText = cfg.timeLimit
    ? `Remaining: ${formatTime(Math.max(0, cfg.timeLimit - gameState.levelTimer))}`
    : `Time: ${formatTime(gameState.levelTimer)}`;

  ui.victoryEyebrow.textContent = "Alignment Locked";
  ui.victoryEyebrow.style.color = "#4ade80";
  ui.victoryTitle.textContent = `Level ${gameState.level} Complete!`;
  ui.victoryStats.textContent = `${timeText} · ${pathLabel}`;

  const hasNext = Boolean(LEVELS[gameState.level + 1]);
  ui.nextLevelBtn.classList.toggle("hidden", !hasNext);
  if (hasNext) {
    ui.nextLevelBtn.textContent = `Proceed to Level ${gameState.level + 1}`;
  }
  ui.victoryScreen.classList.remove("hidden");
  playVictorySound();
}

function failLevel() {
  gameState.mode = "complete";
  updateHud();
  ui.victoryEyebrow.textContent = "Mission Failed";
  ui.victoryEyebrow.style.color = "#f87171";
  ui.victoryTitle.textContent = `Time Up — Level ${gameState.level}`;
  ui.victoryStats.textContent = "Targets were not locked in time. The crosswind closed the crossing.";
  ui.nextLevelBtn.classList.add("hidden");
  ui.victoryScreen.classList.remove("hidden");
  playFailSound();
}

function showInstructions() {
  ui.titleScreen.classList.add("hidden");
  ui.instructionsScreen.classList.remove("hidden");
}

function closeInstructions() {
  ui.instructionsScreen.classList.add("hidden");
  if (gameState.mode === "title") {
    ui.titleScreen.classList.remove("hidden");
  }
}

function drawSky() {
  const { width, height } = gameState;

  const sky = ctx.createLinearGradient(0, 0, 0, height);
  if (gameState.level >= 2) {
    // Dramatic storm-dusk alpine palette for Level 2
    sky.addColorStop(0, "#0b132b");
    sky.addColorStop(0.38, "#1c2541");
    sky.addColorStop(0.7, "#3a506b");
    sky.addColorStop(1, "#6b819e");
  } else {
    sky.addColorStop(0, "#102a43");
    sky.addColorStop(0.32, "#2b6cb0");
    sky.addColorStop(0.62, "#7cc4fa");
    sky.addColorStop(1, "#e6f4ff");
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Soft alpine sun glow
  const sunX = 960;
  const sunY = 125;
  const glow = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 160);
  glow.addColorStop(0, "rgba(255, 250, 224, 0.95)");
  glow.addColorStop(0.25, "rgba(255, 243, 196, 0.45)");
  glow.addColorStop(1, "rgba(255, 243, 196, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 160, 0, Math.PI * 2);
  ctx.fill();
}

function drawClouds() {
  ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
  for (const c of CLOUDS) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.scale, c.scale);
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.arc(24, -8, 28, 0, Math.PI * 2);
    ctx.arc(54, 0, 20, 0, Math.PI * 2);
    ctx.arc(-22, 4, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawMountainRange(peaks, color, snowColor, snowRatio) {
  const { width, height } = gameState;

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (const p of peaks) {
    ctx.lineTo(p.x, p.y);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();

  if (!snowColor) return;

  // Snow caps along upper peaks
  ctx.fillStyle = snowColor;
  for (let i = 1; i < peaks.length - 1; i++) {
    const prev = peaks[i - 1];
    const curr = peaks[i];
    const next = peaks[i + 1];
    if (curr.y < prev.y && curr.y < next.y) {
      const leftX = curr.x - (curr.x - prev.x) * snowRatio;
      const leftY = curr.y + (prev.y - curr.y) * snowRatio;
      const rightX = curr.x + (next.x - curr.x) * snowRatio;
      const rightY = curr.y + (next.y - curr.y) * snowRatio;
      const midY = (leftY + rightY) / 2 + 10;

      ctx.beginPath();
      ctx.moveTo(curr.x, curr.y);
      ctx.lineTo(rightX, rightY);
      ctx.lineTo(curr.x + (rightX - curr.x) * 0.35, midY - 6);
      ctx.lineTo(curr.x, midY + 4);
      ctx.lineTo(curr.x - (curr.x - leftX) * 0.35, midY - 5);
      ctx.lineTo(leftX, leftY);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawDeepChasm() {
  const { width, height } = gameState;

  // Atmospheric mist in the bottom of the chasm
  const chasmGrad = ctx.createLinearGradient(0, 390, 0, height);
  chasmGrad.addColorStop(0, "rgba(186, 222, 247, 0.0)");
  chasmGrad.addColorStop(0.45, "rgba(30, 58, 95, 0.55)");
  chasmGrad.addColorStop(1, "rgba(10, 20, 36, 0.96)");
  ctx.fillStyle = chasmGrad;
  ctx.fillRect(0, 390, width, height - 390);

  // Far chasm wall silhouette
  ctx.fillStyle = "#1b2e45";
  ctx.beginPath();
  ctx.moveTo(0, 510);
  ctx.lineTo(290, 585);
  ctx.lineTo(520, 720);
  ctx.lineTo(0, 720);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(width, 430);
  ctx.lineTo(960, 535);
  ctx.lineTo(740, 720);
  ctx.lineTo(width, 720);
  ctx.closePath();
  ctx.fill();

  // Foreground rocky cliff (left)
  ctx.fillStyle = "#26323f";
  ctx.beginPath();
  ctx.moveTo(0, 455);
  ctx.lineTo(205, 455);
  ctx.lineTo(245, 510);
  ctx.lineTo(220, 595);
  ctx.lineTo(265, 720);
  ctx.lineTo(0, 720);
  ctx.closePath();
  ctx.fill();

  // Highlight facet on left cliff
  ctx.fillStyle = "#344456";
  ctx.beginPath();
  ctx.moveTo(0, 455);
  ctx.lineTo(155, 455);
  ctx.lineTo(195, 540);
  ctx.lineTo(140, 720);
  ctx.lineTo(0, 720);
  ctx.closePath();
  ctx.fill();

  // Foreground rocky cliff (right)
  ctx.fillStyle = "#222e3a";
  ctx.beginPath();
  ctx.moveTo(width, 295);
  ctx.lineTo(1060, 295);
  ctx.lineTo(1015, 360);
  ctx.lineTo(1045, 470);
  ctx.lineTo(985, 590);
  ctx.lineTo(955, 720);
  ctx.lineTo(width, 720);
  ctx.closePath();
  ctx.fill();

  // Highlight facet on right cliff
  ctx.fillStyle = "#334354";
  ctx.beginPath();
  ctx.moveTo(width, 295);
  ctx.lineTo(1110, 295);
  ctx.lineTo(1070, 390);
  ctx.lineTo(1125, 540);
  ctx.lineTo(1065, 720);
  ctx.lineTo(width, 720);
  ctx.closePath();
  ctx.fill();

  // Snow ledges on top of both cliffs
  ctx.fillStyle = "#eef6fc";
  ctx.fillRect(0, 452, 206, 8);
  ctx.fillRect(1059, 292, 221, 8);
}

function drawPineTree(x, y, height) {
  ctx.fillStyle = "#163029";
  ctx.beginPath();
  ctx.moveTo(x, y - height);
  ctx.lineTo(x + height * 0.32, y);
  ctx.lineTo(x - height * 0.32, y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#1f473a";
  ctx.beginPath();
  ctx.moveTo(x, y - height * 0.72);
  ctx.lineTo(x + height * 0.4, y - height * 0.08);
  ctx.lineTo(x - height * 0.4, y - height * 0.08);
  ctx.closePath();
  ctx.fill();
}

function drawCliffTrees() {
  // Left cliff pines
  drawPineTree(35, 453, 42);
  drawPineTree(62, 453, 30);
  drawPineTree(115, 453, 36);

  // Right cliff pines
  drawPineTree(1225, 293, 46);
  drawPineTree(1192, 293, 32);
  drawPineTree(1148, 293, 38);
}

function drawSteelTower(x, topY, baseY, topWidth, baseWidth) {
  ctx.save();
  ctx.strokeStyle = "#334155";
  ctx.lineCap = "round";

  const leftTop = x - topWidth / 2;
  const rightTop = x + topWidth / 2;
  const leftBase = x - baseWidth / 2;
  const rightBase = x + baseWidth / 2;

  // Main angled legs
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(leftTop, topY);
  ctx.lineTo(leftBase, baseY);
  ctx.moveTo(rightTop, topY);
  ctx.lineTo(rightBase, baseY);
  ctx.stroke();

  // Horizontal & diagonal lattice cross-bracing
  const segments = Math.max(4, Math.floor((baseY - topY) / 48));
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#475569";
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const y0 = topY + (baseY - topY) * t0;
    const y1 = topY + (baseY - topY) * t1;
    const lx0 = leftTop + (leftBase - leftTop) * t0;
    const rx0 = rightTop + (rightBase - rightTop) * t0;
    const lx1 = leftTop + (leftBase - leftTop) * t1;
    const rx1 = rightTop + (rightBase - rightTop) * t1;

    ctx.beginPath();
    ctx.moveTo(lx0, y0);
    ctx.lineTo(rx0, y0);
    ctx.moveTo(lx0, y0);
    ctx.lineTo(rx1, y1);
    ctx.moveTo(rx0, y0);
    ctx.lineTo(lx1, y1);
    ctx.stroke();
  }

  // Cross-arm & rotating cable-sheave pulleys
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(x - 36, topY - 10, 72, 12);

  for (const offset of [-26, 26]) {
    const px = x + offset;
    const py = topY - 4;
    const radius = 9;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(gameState.sheaveAngle);

    // Outer wheel rim
    ctx.fillStyle = "#cbd5e1";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rotating spokes
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * -radius, Math.sin(a) * -radius);
      ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
      ctx.stroke();
    }

    // Center hub
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  ctx.restore();
}

function drawStationPlatform(station, label, isRight) {
  const { x, y, width, height } = station;

  // Concrete deck
  ctx.fillStyle = "#475569";
  ctx.fillRect(x, y - 6, width, height);

  // Caution stripe edge
  ctx.fillStyle = "#f59e0b";
  const edgeX = isRight ? x : x + width - 10;
  ctx.fillRect(edgeX, y - 6, 10, 6);

  // Station shelter
  const shelterW = 92;
  const shelterH = 58;
  const shelterX = isRight ? x + width - shelterW - 18 : x + 18;
  const shelterY = y - 6 - shelterH;

  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(shelterX, shelterY, shelterW, shelterH);

  // Roof
  ctx.fillStyle = "#b91c1c";
  ctx.beginPath();
  ctx.moveTo(shelterX - 10, shelterY + 4);
  ctx.lineTo(shelterX + shelterW / 2, shelterY - 18);
  ctx.lineTo(shelterX + shelterW + 10, shelterY + 4);
  ctx.closePath();
  ctx.fill();

  // Window
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(shelterX + 14, shelterY + 14, shelterW - 28, 20);

  // Guardrail
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - 24);
  ctx.lineTo(x + width, y - 24);
  for (let px = x + 12; px < x + width; px += 28) {
    ctx.moveTo(px, y - 24);
    ctx.lineTo(px, y - 6);
  }
  ctx.stroke();

  // Subtle station label
  ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
  ctx.font = "600 11px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, shelterX + shelterW / 2, shelterY + 48);
}

function getCableAnchors() {
  const { leftTower, midTower, rightTower } = TRAMWAY;
  return [
    { x: leftTower.x, y: leftTower.topY - 8 },
    { x: midTower.x, y: midTower.topY - 8 },
    { x: rightTower.x, y: rightTower.topY - 8 },
  ];
}

function getQuadraticPoint(p0, p1, p2, t) {
  const inv = 1 - t;
  return {
    x: inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x,
    y: inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y,
  };
}

function getTrackPoint(progress) {
  const anchors = getCableAnchors();
  const sag = 30 + WIND.cableSway;

  if (progress <= 0.5) {
    const t = progress * 2;
    const p0 = anchors[0];
    const p2 = anchors[1];
    const p1 = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 + sag };
    return getQuadraticPoint(p0, p1, p2, t);
  }

  const t = (progress - 0.5) * 2;
  const p0 = anchors[1];
  const p2 = anchors[2];
  const p1 = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 + sag };
  return getQuadraticPoint(p0, p1, p2, t);
}

function drawCatenaryCable(p1, p2, sag, color, width, dashed = false) {
  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2 + sag;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  if (dashed) {
    ctx.setLineDash([12, 16]);
    ctx.lineDashOffset = -gameState.cableOffset;
  }
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.quadraticCurveTo(midX, midY, p2.x, p2.y);
  ctx.stroke();
  ctx.restore();
}

function drawCableStructures() {
  const { leftTower, midTower, rightTower } = TRAMWAY;

  // Support pylons
  drawSteelTower(leftTower.x, leftTower.topY, leftTower.baseY, 16, 44);
  drawSteelTower(midTower.x, midTower.topY, midTower.baseY, 20, 96);
  drawSteelTower(rightTower.x, rightTower.topY, rightTower.baseY, 16, 44);

  const anchors = getCableAnchors();
  const trackSag = 30 + WIND.cableSway;
  const haulSag = 40 + WIND.cableSway * 1.15;

  // Upper track cables
  drawCatenaryCable(anchors[0], anchors[1], trackSag, "#0f172a", 3.5);
  drawCatenaryCable(anchors[1], anchors[2], trackSag, "#0f172a", 3.5);

  // Lower haul cables (animated dashed overlay shows movement)
  drawCatenaryCable(
    { x: anchors[0].x, y: anchors[0].y + 12 },
    { x: anchors[1].x, y: anchors[1].y + 12 },
    haulSag,
    "#334155",
    2.5
  );
  drawCatenaryCable(
    { x: anchors[0].x, y: anchors[0].y + 12 },
    { x: anchors[1].x, y: anchors[1].y + 12 },
    haulSag,
    "#94a3b8",
    1.5,
    true
  );

  drawCatenaryCable(
    { x: anchors[1].x, y: anchors[1].y + 12 },
    { x: anchors[2].x, y: anchors[2].y + 12 },
    haulSag,
    "#334155",
    2.5
  );
  drawCatenaryCable(
    { x: anchors[1].x, y: anchors[1].y + 12 },
    { x: anchors[2].x, y: anchors[2].y + 12 },
    haulSag,
    "#94a3b8",
    1.5,
    true
  );

  // Side anchor tie-downs into the platforms
  drawCatenaryCable({ x: 95, y: 410 }, anchors[0], 4, "#1e293b", 2.5);
  drawCatenaryCable(anchors[2], { x: 1185, y: 245 }, 4, "#1e293b", 2.5);
}

function drawCrosswind() {
  const alpha = Math.min(0.45, Math.abs(WIND.strength) * 0.45);
  if (alpha > 0.04) {
    ctx.save();
    ctx.strokeStyle = `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";
    for (const s of WIND_STREAKS) {
      const dir = WIND.strength >= 0 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + dir * s.len * (0.4 + Math.abs(WIND.strength)), s.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Subtle wind indicator badge during active play
  if (gameState.mode !== "playing") return;
  const speedKts = Math.abs(WIND.strength * 24).toFixed(0);
  const arrow = WIND.strength >= 0 ? "→" : "←";

  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(14, 78, 128, 28, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 12px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`Wind ${arrow} ${speedKts} kt`, 26, 92);
  ctx.restore();
}

function drawGondola(gondola) {
  const pos = getTrackPoint(gondola.progress);
  const sway = Math.sin(gameState.elapsedTime * 2.2 + gondola.swayPhase) * 0.055;

  ctx.save();
  ctx.translate(pos.x, pos.y);

  // Pulley carriage & grip clamped to the track cable
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(-16, -6, 32, 9);
  ctx.fillStyle = "#cbd5e1";
  for (const wx of [-9, 9]) {
    ctx.beginPath();
    ctx.arc(wx, -1, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Swing hanger & cabin from carriage pivot
  ctx.rotate(sway);

  // Hanger arm
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(0, 32);
  ctx.stroke();

  // Cabin body
  const w = 52;
  const h = 38;
  const top = 32;

  ctx.fillStyle = gondola.color;
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-w / 2, top, w, h, 8);
  ctx.fill();
  ctx.stroke();

  // Cabin trim stripe
  ctx.fillStyle = gondola.accent;
  ctx.fillRect(-w / 2 + 2, top + h - 10, w - 4, 4);

  // Windows
  ctx.fillStyle = "#bae6fd";
  ctx.fillRect(-w / 2 + 6, top + 6, 17, 15);
  ctx.fillRect(w / 2 - 23, top + 6, 17, 15);

  // Subtle glass reflection
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  ctx.fillRect(-w / 2 + 8, top + 8, 4, 11);
  ctx.fillRect(w / 2 - 21, top + 8, 4, 11);

  ctx.restore();
}

function drawGondolas() {
  for (const g of GONDOLAS) {
    drawGondola(g);
  }
}

function getActiveTargets() {
  const cfg = LEVELS[gameState.level] || LEVELS[1];
  return cfg.dualTarget ? TARGETS : [TARGETS[0]];
}

function resetTargets() {
  for (const t of TARGETS) {
    t.y = t.baseY;
    t.hold = 0;
    t.locked = false;
  }
}
function getLaserOrigin() {
  return {
    x: THEODOLITE.x + Math.cos(THEODOLITE.angle) * (THEODOLITE.barrelLength + 4),
    y: THEODOLITE.y + Math.sin(THEODOLITE.angle) * (THEODOLITE.barrelLength + 4),
  };
}

function raySegmentIntersect(ox, oy, dx, dy, x1, y1, x2, y2) {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-6) return null;

  const qpx = x1 - ox;
  const qpy = y1 - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;
  if (t > 2 && u >= 0 && u <= 1) {
    return { t, x: ox + dx * t, y: oy + dy * t };
  }
  return null;
}

function rayCircleIntersect(ox, oy, dx, dy, cx, cy, r) {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  let disc = b * b - 4 * c;
  if (disc < 0) return null;
  disc = Math.sqrt(disc);
  const t = (-b - disc) / 2;
  if (t > 2) {
    return { t, x: ox + dx * t, y: oy + dy * t };
  }
  return null;
}

function getGondolaHitbox(gondola) {
  const pos = getTrackPoint(gondola.progress);
  return {
    cx: pos.x,
    cy: pos.y + 51,
    r: 25,
  };
}

function traceLaserPath() {
  const segments = [];
  if (!LASER.active) return { segments, aligned: false, hitTargetId: null, blockedBy: null, bounces: 0 };

  let origin = getLaserOrigin();
  let dirX = Math.cos(THEODOLITE.angle);
  let dirY = Math.sin(THEODOLITE.angle);
  let aligned = false;
  let hitTargetId = null;
  let blockedBy = null;
  let lastMirrorId = null;
  const activeTargets = getActiveTargets();

  for (let bounce = 0; bounce <= LASER.maxBounces; bounce++) {
    let closest = null;

    // Check active target receiver beacons
    for (const target of activeTargets) {
      const targetHit = rayCircleIntersect(
        origin.x,
        origin.y,
        dirX,
        dirY,
        target.x,
        target.y,
        target.radius
      );
      if (targetHit && (!closest || targetHit.t < closest.t)) {
        closest = { type: "target", targetId: target.id, ...targetHit };
      }
    }

    // Check moving gondola cabin sprites (blocks invalid target connections)
    for (const g of GONDOLAS) {
      const box = getGondolaHitbox(g);
      const hit = rayCircleIntersect(origin.x, origin.y, dirX, dirY, box.cx, box.cy, box.r);
      if (hit && (!closest || hit.t < closest.t)) {
        closest = { type: "blocker", blocker: "gondola", ...hit };
      }
    }

    // Check mid-tower mast collision segment
    const mt = TRAMWAY.midTower;
    const towerHit = raySegmentIntersect(origin.x, origin.y, dirX, dirY, mt.x, mt.topY + 12, mt.x, mt.baseY);
    if (towerHit && (!closest || towerHit.t < closest.t)) {
      closest = { type: "blocker", blocker: "tower", ...towerHit };
    }

    // Check active mirror panels
    for (const m of getActiveMirrors()) {
      if (m.id === lastMirrorId) continue;
      const mx = Math.cos(m.angle) * m.halfLength;
      const my = Math.sin(m.angle) * m.halfLength;
      const hit = raySegmentIntersect(
        origin.x,
        origin.y,
        dirX,
        dirY,
        m.x - mx,
        m.y - my,
        m.x + mx,
        m.y + my
      );
      if (hit && (!closest || hit.t < closest.t)) {
        closest = { type: "mirror", mirror: m, ...hit };
      }
    }

    if (!closest) {
      const endX = origin.x + dirX * THEODOLITE.rayLength;
      const endY = origin.y + dirY * THEODOLITE.rayLength;
      segments.push({ x1: origin.x, y1: origin.y, x2: endX, y2: endY, dist: THEODOLITE.rayLength, angle: Math.atan2(dirY, dirX) });
      break;
    }

    segments.push({
      x1: origin.x,
      y1: origin.y,
      x2: closest.x,
      y2: closest.y,
      dist: closest.t,
      angle: Math.atan2(dirY, dirX),
    });

    if (closest.type === "target") {
      aligned = true;
      hitTargetId = closest.targetId;
      break;
    }

    if (closest.type === "blocker") {
      blockedBy = closest.blocker;
      break;
    }

    // Specular reflection off the mirror normal
    const m = closest.mirror;
    m.hitFlash = 1;
    let nx = -Math.sin(m.angle);
    let ny = Math.cos(m.angle);
    if (dirX * nx + dirY * ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    const dot = dirX * nx + dirY * ny;
    dirX = dirX - 2 * dot * nx;
    dirY = dirY - 2 * dot * ny;
    origin = { x: closest.x, y: closest.y };
    lastMirrorId = m.id;
  }

  return { segments, aligned, hitTargetId, blockedBy, bounces: Math.max(0, segments.length - 1) };
}

function drawMirrors() {
  for (const m of getActiveMirrors()) {
    ctx.save();
    ctx.translate(m.x, m.y);

    // Subtle switch ring
    ctx.strokeStyle = m.hitFlash > 0.1 ? "rgba(74, 222, 128, 0.7)" : "rgba(148, 163, 184, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, m.halfLength + 6, 0, Math.PI * 2);
    ctx.stroke();

    // Rotated mirror panel
    ctx.save();
    ctx.rotate(m.angle);

    // Steel backing
    ctx.fillStyle = "#1e293b";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-m.halfLength, -6, m.halfLength * 2, 12, 4);
    ctx.fill();
    ctx.stroke();

    // Reflective glass face
    ctx.fillStyle = m.hitFlash > 0.1 ? "#bbf7d0" : "#e0f2fe";
    ctx.fillRect(-m.halfLength + 4, -3, m.halfLength * 2 - 8, 6);
    ctx.restore();

    // Pivot hub
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Switch key & angle badge
    const deg = (((m.angle * 180) / Math.PI) % 360 + 360) % 360;
    ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
    ctx.beginPath();
    ctx.roundRect(-28, m.halfLength + 10, 56, 18, 5);
    ctx.fill();
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 10px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`[${m.id}] ${Math.round(deg)}°`, 0, m.halfLength + 19);

    ctx.restore();
  }
}

function drawLaserReceiver() {
  const activeTargets = getActiveTargets();
  const cfg = LEVELS[gameState.level] || LEVELS[1];

  // Draw split-lane guide pathways in dual-target mode (Level 2)
  if (cfg.dualTarget) {
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 8]);
    for (const t of activeTargets) {
      ctx.beginPath();
      ctx.moveTo(TRAMWAY.midTower.x, TRAMWAY.midTower.topY - 8);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  for (const t of activeTargets) {
    const { x, y, radius, locked, id } = t;
    const hit = locked || (gameState.mode === "playing" && LASER.active && LASER.aligned && Math.abs(LASER.target.y - y) < 200 && t.hold > 0);

    ctx.save();
    // Outer receiver halo
    const glow = ctx.createRadialGradient(x, y, 4, x, y, radius * 2.2);
    if (hit) {
      glow.addColorStop(0, "rgba(74, 222, 128, 0.9)");
      glow.addColorStop(1, "rgba(34, 197, 94, 0)");
    } else {
      glow.addColorStop(0, "rgba(56, 189, 248, 0.55)");
      glow.addColorStop(1, "rgba(56, 189, 248, 0)");
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Receiver ring
    ctx.strokeStyle = locked ? "#22c55e" : hit ? "#4ade80" : "#38bdf8";
    ctx.lineWidth = locked ? 3.5 : 2.5;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Progress arc while locking
    if (!locked && t.hold > 0) {
      const pct = t.hold / cfg.holdRequired;
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, radius + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
      ctx.stroke();
    }

    // Inner beacon dot
    ctx.fillStyle = hit ? "#bbf7d0" : "#e0f2fe";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();

    // Target label in dual-target mode
    if (cfg.dualTarget) {
      ctx.fillStyle = locked ? "#4ade80" : "#e2e8f0";
      ctx.font = "700 11px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(locked ? `${id} ✓` : id, x, y - radius - 8);
    }

    ctx.restore();
  }
}

function drawLaserBeam() {
  if (gameState.mode !== "playing" || !LASER.active) return;

  const { segments, aligned } = traceLaserPath();
  if (segments.length === 0) return;

  ctx.save();
  for (const seg of segments) {
    // Outer glow beam
    ctx.strokeStyle = aligned ? "rgba(34, 197, 94, 0.35)" : "rgba(56, 189, 248, 0.32)";
    ctx.lineWidth = aligned ? 12 : 9;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    // Bright core beam
    ctx.strokeStyle = aligned ? "#4ade80" : "#38bdf8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    // Animated directional chevrons showing laser direction along each segment
    const step = 48;
    ctx.strokeStyle = aligned ? "#dcfce7" : "#e0f2fe";
    ctx.lineWidth = 2;
    for (let d = LASER.pulseOffset % step; d < seg.dist - 16; d += step) {
      const cx = seg.x1 + Math.cos(seg.angle) * d;
      const cy = seg.y1 + Math.sin(seg.angle) * d;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(seg.angle);
      ctx.beginPath();
      ctx.moveTo(-6, -5);
      ctx.lineTo(2, 0);
      ctx.lineTo(-6, 5);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Impact flare at final endpoint
  const last = segments[segments.length - 1];
  const flare = ctx.createRadialGradient(last.x2, last.y2, 2, last.x2, last.y2, 22);
  flare.addColorStop(0, "rgba(255, 255, 255, 0.95)");
  flare.addColorStop(0.4, aligned ? "rgba(74, 222, 128, 0.75)" : "rgba(56, 189, 248, 0.75)");
  flare.addColorStop(1, "rgba(56, 189, 248, 0)");
  ctx.fillStyle = flare;
  ctx.beginPath();
  ctx.arc(last.x2, last.y2, 22, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawAlignmentFeedback() {
  if (gameState.mode !== "playing") return;

  let text = "Laser Off — Press Space to Fire";
  let bg = "rgba(15, 23, 42, 0.78)";
  let border = "rgba(148, 163, 184, 0.45)";
  let color = "#cbd5e1";

  if (LASER.active && LASER.aligned && LASER.isStraight) {
    text = "✓ Alignment Successful — Straight Path";
    bg = "rgba(20, 83, 45, 0.88)";
    border = "#4ade80";
    color = "#dcfce7";
  } else if (LASER.active && LASER.aligned) {
    text = `✓ Alignment Successful — Reflected (${LASER.bounces} bounce${LASER.bounces === 1 ? "" : "s"})`;
    bg = "rgba(20, 83, 45, 0.84)";
    border = "#86efac";
    color = "#dcfce7";
  } else if (LASER.active && LASER.blockedBy) {
    const label = LASER.blockedBy === "gondola" ? "Gondola Cabin" : "Mid-Tower";
    text = `✕ Beam Blocked by ${label} — Wait or Re-aim`;
    bg = "rgba(120, 53, 15, 0.88)";
    border = "#fbbf24";
    color = "#fef3c7";
  } else if (LASER.active) {
    text = "✕ Not Aligned — Target Missed";
    bg = "rgba(127, 29, 29, 0.82)";
    border = "#f87171";
    color = "#fee2e2";
  }

  ctx.save();
  ctx.font = "600 13px system-ui, -apple-system, sans-serif";
  const textW = ctx.measureText(text).width;
  const padX = 14;
  const boxW = textW + padX * 2;
  const boxH = 30;
  const bx = gameState.width / 2 - boxW / 2;
  const by = 78;

  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 999);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, gameState.width / 2, by + boxH / 2);
  ctx.restore();
}

function drawLevelGuide() {
  if (gameState.mode === "playing") {
    const cfg = LEVELS[gameState.level] || LEVELS[1];
    const hint = !LASER.active
      ? "Step 1: Press Space to activate the laser beam."
      : LASER.aligned
      ? `Step 2: Hold steady! Locking alignment… ${Math.round((gameState.alignHold / cfg.holdRequired) * 100)}%`
      : `Step 1: ${cfg.guideHint}`;

    ctx.save();
    ctx.font = "500 13px system-ui, -apple-system, sans-serif";
    const w = ctx.measureText(hint).width + 28;
    const x = gameState.width / 2 - w / 2;
    const y = 118;

    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, 28, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#e0f2fe";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(hint, gameState.width / 2, y + 14);
    ctx.restore();
  }
}

function drawTheodolite() {
  const { x, y, angle, barrelLength, rayLength } = THEODOLITE;
  const endX = x + Math.cos(angle) * rayLength;
  const endY = y + Math.sin(angle) * rayLength;

  // Laser receiver, rotating mirror panels, and active viaduct beam
  drawMirrors();
  drawLaserReceiver();
  drawLaserBeam();

  // Sight direction guide ray
  ctx.save();
  ctx.strokeStyle = "rgba(250, 204, 21, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(angle) * (barrelLength + 4), y + Math.sin(angle) * (barrelLength + 4));
  ctx.lineTo(endX, endY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Target crosshair along pointer when actively aiming
  if (gameState.mode === "playing") {
    const aimDist = pointer.active
      ? Math.min(Math.hypot(pointer.x - x, pointer.y - y), rayLength)
      : 340;
    const rx = x + Math.cos(angle) * aimDist;
    const ry = y + Math.sin(angle) * aimDist;

    ctx.strokeStyle = "rgba(250, 204, 21, 0.92)";
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.arc(rx, ry, 14, 0, Math.PI * 2);
    ctx.moveTo(rx - 22, ry);
    ctx.lineTo(rx - 6, ry);
    ctx.moveTo(rx + 6, ry);
    ctx.lineTo(rx + 22, ry);
    ctx.moveTo(rx, ry - 22);
    ctx.lineTo(rx, ry - 6);
    ctx.moveTo(rx, ry + 6);
    ctx.lineTo(rx, ry + 22);
    ctx.stroke();
  }
  ctx.restore();

  // Tripod legs anchored on the BASE platform deck
  const deckY = TRAMWAY.leftStation.y - 6;
  ctx.save();
  ctx.strokeStyle = "#b45309";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, y + 6);
  ctx.lineTo(x - 16, deckY);
  ctx.moveTo(x, y + 6);
  ctx.lineTo(x, deckY);
  ctx.moveTo(x, y + 6);
  ctx.lineTo(x + 16, deckY);
  ctx.stroke();

  // Leveling plate & fork mount
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(x - 12, y + 3, 24, 6);
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Pivoting transit telescope barrel
  ctx.translate(x, y);
  ctx.rotate(angle);

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(-16, -6, barrelLength + 12, 12);
  ctx.fillStyle = "#eab308";
  ctx.fillRect(4, -5, barrelLength - 18, 10);

  // Objective lens hood
  ctx.fillStyle = "#334155";
  ctx.fillRect(barrelLength - 6, -8, 10, 16);
  ctx.fillStyle = "#7dd3fc";
  ctx.fillRect(barrelLength + 2, -6, 3, 12);

  // Eyepiece
  ctx.fillStyle = "#475569";
  ctx.fillRect(-20, -4, 6, 8);
  ctx.restore();

  // Elevation angle readout badge (positive = aiming upward)
  const elevationDeg = (-angle * 180) / Math.PI;
  const label = `${elevationDeg >= 0 ? "+" : ""}${elevationDeg.toFixed(1)}°`;

  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
  ctx.beginPath();
  ctx.roundRect(x - 28, y - 40, 56, 20, 6);
  ctx.fill();
  ctx.fillStyle = "#facc15";
  ctx.font = "600 12px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y - 30);
  ctx.restore();
}

function getCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * gameState.width,
    y: ((event.clientY - rect.top) / rect.height) * gameState.height,
  };
}

function handlePointerMove(event) {
  if (gameState.mode !== "playing") return;
  const pt = getCanvasPoint(event);
  pointer.x = pt.x;
  pointer.y = pt.y;
  pointer.active = true;

  const dx = pt.x - THEODOLITE.x;
  const dy = pt.y - THEODOLITE.y;
  if (dx > 12) {
    const targetAngle = Math.atan2(dy, dx);
    THEODOLITE.angle = Math.max(THEODOLITE.minAngle, Math.min(THEODOLITE.maxAngle, targetAngle));
  }
}

function handleCanvasClick(event) {
  if (gameState.mode !== "playing") return;
  const pt = getCanvasPoint(event);

  // Clicking an active mirror panel toggles its 45° switch
  for (const m of getActiveMirrors()) {
    if (Math.hypot(pt.x - m.x, pt.y - m.y) <= m.halfLength + 12) {
      rotateMirror(m);
      return;
    }
  }

  LASER.active = !LASER.active;
  playLaserToggle(LASER.active);
}

function handleKeyDown(event) {
  if (event.key === "Shift") {
    keys.fine = true;
  } else if (event.key === "ArrowUp" || event.key === "w" || event.key === "W") {
    keys.aimUp = true;
    pointer.active = false;
  } else if (event.key === "ArrowDown" || event.key === "s" || event.key === "S") {
    keys.aimDown = true;
    pointer.active = false;
  } else if (event.key === "1" && gameState.mode === "playing") {
    rotateMirror(MIRRORS[0]);
  } else if (event.key === "2" && gameState.mode === "playing") {
    rotateMirror(MIRRORS[1]);
  } else if (event.key === "3" && gameState.mode === "playing" && gameState.level >= 2) {
    rotateMirror(MIRRORS[2]);
  } else if (event.key === "4" && gameState.mode === "playing" && gameState.level >= 2) {
    rotateMirror(MIRRORS[3]);
  } else if ((event.key === "r" || event.key === "R") && gameState.mode === "playing") {
    restartGame();
  } else if (event.code === "Space" && gameState.mode === "playing") {
    event.preventDefault();
    LASER.active = !LASER.active;
    playLaserToggle(LASER.active);
  }
}

function handleKeyUp(event) {
  if (event.key === "Shift") {
    keys.fine = false;
  } else if (event.key === "ArrowUp" || event.key === "w" || event.key === "W") {
    keys.aimUp = false;
  } else if (event.key === "ArrowDown" || event.key === "s" || event.key === "S") {
    keys.aimDown = false;
  }
}

/**
 * Render the current frame onto the canvas.
 */
function render() {
  const { width, height } = gameState;

  ctx.clearRect(0, 0, width, height);

  // 1. Sky & clouds
  drawSky();
  drawClouds();

  // 2. Layered alpine mountain ranges
  drawMountainRange(
    [
      { x: 0, y: 360 },
      { x: 160, y: 220 },
      { x: 320, y: 330 },
      { x: 480, y: 185 },
      { x: 670, y: 315 },
      { x: 840, y: 170 },
      { x: 1020, y: 280 },
      { x: 1180, y: 205 },
      { x: 1280, y: 295 },
    ],
    "#5b7a99",
    "#f1f5f9",
    0.34
  );

  drawMountainRange(
    [
      { x: 0, y: 420 },
      { x: 140, y: 310 },
      { x: 310, y: 420 },
      { x: 520, y: 295 },
      { x: 740, y: 410 },
      { x: 920, y: 265 },
      { x: 1100, y: 365 },
      { x: 1280, y: 300 },
    ],
    "#3d5a73",
    "#dbeafe",
    0.26
  );

  // 3. Deep chasm & foreground cliffs
  drawDeepChasm();
  drawCliffTrees();

  // 4. Platforms, cable structures, gondola cabins, crosswind, and theodolite
  drawStationPlatform(TRAMWAY.leftStation, "BASE", false);
  drawStationPlatform(TRAMWAY.rightStation, "SUMMIT", true);
  drawCableStructures();
  drawGondolas();
  drawCrosswind();
  drawTheodolite();
  drawAlignmentFeedback();
  drawLevelGuide();
}

/**
 * Main animation loop driven by requestAnimationFrame.
 * @param {number} timestamp
 */
function gameLoop(timestamp) {
  if (!gameState.running) return;

  const dt = gameState.lastTime ? (timestamp - gameState.lastTime) / 1000 : 0;
  gameState.lastTime = timestamp;

  update(Math.min(dt, 0.05));
  render();

  requestAnimationFrame(gameLoop);
}

/**
 * Initialize canvas dimensions, state, and start the game loop.
 */
function initGame() {
  configureCanvas();
  gameState.initialized = true;
  gameState.running = true;
  gameState.lastTime = 0;

  ui.startBtn.addEventListener("click", startGame);
  ui.restartBtn.addEventListener("click", restartGame);
  ui.instructionsBtn.addEventListener("click", showInstructions);
  ui.closeInstructionsBtn.addEventListener("click", closeInstructions);
  ui.nextLevelBtn.addEventListener("click", nextLevel);
  ui.replayLevelBtn.addEventListener("click", restartGame);
  ui.soundBtn.addEventListener("click", toggleSound);

  canvas.addEventListener("mousemove", handlePointerMove);
  canvas.addEventListener("click", handleCanvasClick);
  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);

  window.addEventListener("resize", configureCanvas);
  updateHud();
  requestAnimationFrame(gameLoop);
}

initGame();
