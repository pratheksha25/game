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
}

/**
 * Render the current frame onto the canvas.
 */
function render() {
  const { width, height } = gameState;

  // Clear canvas
  ctx.clearRect(0, 0, width, height);

  // Placeholder alpine sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#1d4e89");
  sky.addColorStop(0.55, "#6fb3e0");
  sky.addColorStop(1, "#dceefb");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Initialization confirmation label
  ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
  ctx.font = "600 28px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Mountain Aerial Tramway", width / 2, height / 2 - 12);

  ctx.fillStyle = "rgba(15, 23, 42, 0.58)";
  ctx.font = "400 16px system-ui, -apple-system, sans-serif";
  ctx.fillText("Phase 1 Complete — Canvas Initialized (1280 × 720)", width / 2, height / 2 + 20);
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
