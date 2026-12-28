// Logical canvas resolution (16:9)
const CANVAS_WIDTH = 1280;
const CANVAS_HEIGHT = 720;

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

// Core game state
const gameState = {
  width: CANVAS_WIDTH,
  height: CANVAS_HEIGHT,
  initialized: false,
  running: false,
  lastTime: 0,
  elapsedTime: 0,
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

  for (const cloud of CLOUDS) {
    cloud.x += cloud.speed * dt;
    if (cloud.x > gameState.width + 120) {
      cloud.x = -120;
    }
  }
}

function drawSky() {
  const { width, height } = gameState;

  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#102a43");
  sky.addColorStop(0.32, "#2b6cb0");
  sky.addColorStop(0.62, "#7cc4fa");
  sky.addColorStop(1, "#e6f4ff");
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

  // Cross-arm & pulley wheels
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(x - 36, topY - 10, 72, 12);

  ctx.fillStyle = "#cbd5e1";
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  for (const offset of [-26, 26]) {
    ctx.beginPath();
    ctx.arc(x + offset, topY - 4, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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

function drawCatenaryCable(p1, p2, sag, color, width) {
  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2 + sag;

  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.quadraticCurveTo(midX, midY, p2.x, p2.y);
  ctx.stroke();
}

function drawCableStructures() {
  const { leftTower, midTower, rightTower } = TRAMWAY;

  // Support pylons
  drawSteelTower(leftTower.x, leftTower.topY, leftTower.baseY, 16, 44);
  drawSteelTower(midTower.x, midTower.topY, midTower.baseY, 20, 96);
  drawSteelTower(rightTower.x, rightTower.topY, rightTower.baseY, 16, 44);

  // Anchor stations into tower tops (upper track cable + lower haul cable)
  const anchors = [
    { x: leftTower.x, y: leftTower.topY - 8 },
    { x: midTower.x, y: midTower.topY - 8 },
    { x: rightTower.x, y: rightTower.topY - 8 },
  ];

  // Upper track cables
  drawCatenaryCable(anchors[0], anchors[1], 30, "#0f172a", 3.5);
  drawCatenaryCable(anchors[1], anchors[2], 30, "#0f172a", 3.5);

  // Lower haul cables
  drawCatenaryCable(
    { x: anchors[0].x, y: anchors[0].y + 12 },
    { x: anchors[1].x, y: anchors[1].y + 12 },
    40,
    "#334155",
    2
  );
  drawCatenaryCable(
    { x: anchors[1].x, y: anchors[1].y + 12 },
    { x: anchors[2].x, y: anchors[2].y + 12 },
    40,
    "#334155",
    2
  );

  // Side anchor tie-downs into the platforms
  drawCatenaryCable({ x: 95, y: 410 }, anchors[0], 4, "#1e293b", 2.5);
  drawCatenaryCable(anchors[2], { x: 1185, y: 245 }, 4, "#1e293b", 2.5);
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

  // 4. Platforms & cable structures
  drawStationPlatform(TRAMWAY.leftStation, "BASE", false);
  drawStationPlatform(TRAMWAY.rightStation, "SUMMIT", true);
  drawCableStructures();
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

  window.addEventListener("resize", configureCanvas);
  requestAnimationFrame(gameLoop);
}

initGame();
