const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const micButton = document.getElementById("micButton");
const restartButton = document.getElementById("restartButton");
const messageEl = document.getElementById("message");
const scoreValue = document.getElementById("scoreValue");
const bestValue = document.getElementById("bestValue");
const modeValue = document.getElementById("modeValue");
const speechStatus = document.getElementById("speechStatus");
const volumeFill = document.getElementById("volumeFill");
const volumeLabel = document.getElementById("volumeLabel");
const gateFill = document.getElementById("gateFill");
const gateLabel = document.getElementById("gateLabel");

const WORLD_WIDTH = canvas.width;
const WORLD_HEIGHT = canvas.height;
const FLOOR_Y = WORLD_HEIGHT - 70;
const HERO_X = 180;
const HERO_RADIUS = 24;
const GRAVITY = 1580;
const SCROLL_SPEED = 230;
const PILLAR_WIDTH = 94;
const GAP_HEIGHT = 190;
const OBSTACLE_SPACING = 350;
const FLAP_COOLDOWN_MS = 165;
const MIN_VOICE_VOLUME = 0.06;
const VOICE_RESET_VOLUME = 0.03;
const MIN_FLAP_IMPULSE = 390;
const MAX_FLAP_IMPULSE = 560;
const TAP_FLAP_IMPULSE = 465;

const bestScoreKey = "faah-runner-best-score";
const urlParams = new URLSearchParams(window.location.search);
const voiceTestMode = urlParams.has("voiceTest");

const state = {
  phase: "idle",
  score: 0,
  best: Number.parseInt(localStorage.getItem(bestScoreKey) || "0", 10),
  elapsed: 0,
  volume: 0,
  flapCooldown: 0,
  voiceArmed: true,
  micReady: false,
  stream: null,
  audioContext: null,
  analyser: null,
  dataArray: null,
  voiceTestPulse: 0,
  voiceTestQuiet: 0,
  hero: {
    y: FLOOR_Y - 130,
    velocityY: 0,
    bob: 0,
  },
  obstacles: [],
};

function setMessage(text) {
  messageEl.textContent = text;
}

function setSpeechStatus(text) {
  speechStatus.textContent = text;
}

function setPhase(phase) {
  state.phase = phase;
  updateHud();
}

function resetRun(startWaiting = true) {
  state.score = 0;
  state.elapsed = 0;
  state.volume = 0;
  state.flapCooldown = 0;
  state.voiceArmed = true;
  state.hero.y = FLOOR_Y - 130;
  state.hero.velocityY = 0;
  state.obstacles = [];

  spawnObstacle(WORLD_WIDTH + 180);
  spawnObstacle(WORLD_WIDTH + 180 + OBSTACLE_SPACING);
  spawnObstacle(WORLD_WIDTH + 180 + OBSTACLE_SPACING * 2);

  setPhase(startWaiting ? "ready" : "playing");
  setMessage(
    state.micReady
      ? "Mic live. Say FAAH in short bursts, or tap/press Space to flap."
      : "Tap or press Space to play. Enable the mic when you want voice flaps."
  );
}

function spawnObstacle(xPos) {
  const topMargin = 74;
  const bottomMargin = 86;
  const minGapY = topMargin + GAP_HEIGHT / 2;
  const maxGapY = FLOOR_Y - bottomMargin - GAP_HEIGHT / 2;
  const gapCenter =
    minGapY + Math.random() * Math.max(1, maxGapY - minGapY);

  state.obstacles.push({
    x: xPos,
    gapTop: gapCenter - GAP_HEIGHT / 2,
    gapBottom: gapCenter + GAP_HEIGHT / 2,
    passed: false,
  });
}

function updateHud() {
  const nextObstacle = getNextObstacle();
  document.body.dataset.phase = state.phase;
  document.body.dataset.score = String(state.score);
  document.body.dataset.heroY = Math.round(state.hero.y).toString();
  document.body.dataset.heroVelocity = Math.round(state.hero.velocityY).toString();
  document.body.dataset.volume = state.volume.toFixed(2);
  if (nextObstacle) {
    document.body.dataset.nextX = Math.round(nextObstacle.x).toString();
    document.body.dataset.nextGapTop = Math.round(nextObstacle.gapTop).toString();
    document.body.dataset.nextGapBottom = Math.round(nextObstacle.gapBottom).toString();
  }
  scoreValue.textContent = String(state.score);
  bestValue.textContent = String(state.best);
  modeValue.textContent = "Tap / Space";

  const volumePercent = Math.round(state.volume * 100);
  volumeFill.style.width = `${volumePercent}%`;
  volumeLabel.textContent = `${volumePercent}%`;

  const cooldownPercent =
    100 - Math.min(100, (state.flapCooldown / FLAP_COOLDOWN_MS) * 100);
  gateFill.style.width = `${cooldownPercent}%`;
  gateLabel.textContent =
    state.phase === "gameOver"
      ? "Run over"
      : state.flapCooldown > 0
        ? "Recovering"
        : "Ready";

}

function normalizeVolume(rms) {
  return Math.min(1, Math.max(0, (rms - 0.006) * 22));
}

function getNextObstacle() {
  return state.obstacles.find(
    (obstacle) => obstacle.x + PILLAR_WIDTH >= HERO_X - HERO_RADIUS
  );
}

function updateVoiceTestVolume(dt) {
  state.voiceTestPulse = Math.max(0, state.voiceTestPulse - dt * 1000);
  state.voiceTestQuiet = Math.max(0, state.voiceTestQuiet - dt * 1000);

  if (state.phase === "idle") {
    state.voiceTestPulse = 180;
    state.voiceTestQuiet = 260;
  }

  if (
    state.phase === "playing" &&
    state.voiceTestPulse <= 0 &&
    state.voiceTestQuiet <= 0
  ) {
    const nextObstacle = getNextObstacle();
    const targetY = nextObstacle
      ? (nextObstacle.gapTop + nextObstacle.gapBottom) / 2 + 28
      : FLOOR_Y - 185;
    const shouldFlap =
      state.hero.y > targetY ||
      (state.hero.velocityY > 360 && state.hero.y > targetY - 24);

    if (shouldFlap) {
      state.voiceTestPulse = 185;
      state.voiceTestQuiet = 230;
    }
  }

  state.volume =
    state.voiceTestPulse > 0
      ? 0.18
      : Math.max(0, state.volume - dt * 5.2);
}

function sampleVolume(dt) {
  if (voiceTestMode) {
    updateVoiceTestVolume(dt);
    return;
  }

  if (!state.analyser || !state.dataArray) {
    state.volume = 0;
    return;
  }

  state.analyser.getByteTimeDomainData(state.dataArray);

  let sumSquares = 0;
  for (let i = 0; i < state.dataArray.length; i += 1) {
    const normalized = (state.dataArray[i] - 128) / 128;
    sumSquares += normalized * normalized;
  }

  const rms = Math.sqrt(sumSquares / state.dataArray.length);
  const boosted = normalizeVolume(rms);
  state.volume = state.volume * 0.64 + boosted * 0.36;
}

function flap(strength = TAP_FLAP_IMPULSE, source = "tap") {
  if (state.phase === "idle" || state.phase === "gameOver") {
    resetRun(false);
  } else if (state.phase === "ready") {
    setPhase("playing");
  }

  if (state.flapCooldown > 0) {
    return;
  }

  state.hero.velocityY = -strength;
  state.flapCooldown = FLAP_COOLDOWN_MS;

  if (source === "voice") {
    setMessage(`Voice flap: ${Math.round(state.volume * 100)}% volume.`);
  } else {
    setMessage("Flap. Time the next one through the gap.");
  }
}

function maybeVoiceFlap() {
  if (!state.micReady || state.phase === "gameOver") {
    return;
  }

  if (state.volume <= VOICE_RESET_VOLUME) {
    state.voiceArmed = true;
  }

  if (
    state.flapCooldown <= 0 &&
    state.voiceArmed &&
    state.volume >= MIN_VOICE_VOLUME
  ) {
    const normalized = Math.min(
      1,
      (state.volume - MIN_VOICE_VOLUME) / (1 - MIN_VOICE_VOLUME)
    );
    const strength =
      MIN_FLAP_IMPULSE + normalized * (MAX_FLAP_IMPULSE - MIN_FLAP_IMPULSE);
    state.voiceArmed = false;
    flap(strength, "voice");
  }
}

async function enableMic() {
  if (state.phase === "idle" || state.phase === "gameOver") {
    resetRun(true);
  }

  if (state.micReady) {
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    const audioContext = new AudioContext();
    if (audioContext.state === "suspended") {
      await audioContext.resume();
    }

    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.35;
    source.connect(analyser);

    state.stream = stream;
    state.audioContext = audioContext;
    state.analyser = analyser;
    state.dataArray = new Uint8Array(analyser.fftSize);
    state.micReady = true;

    micButton.textContent = "Microphone Enabled";
    setSpeechStatus("Mic: listening");

    setMessage("Microphone connected. Short FAAH bursts now flap the character.");
    updateHud();
  } catch (error) {
    setMessage("Mic access is unavailable here. Tap or press Space to play.");
    setSpeechStatus("Mic: unavailable");
    updateHud();
  }
}

function updateGame(dt) {
  state.elapsed += dt;
  state.hero.bob += dt;
  state.flapCooldown = Math.max(0, state.flapCooldown - dt * 1000);

  sampleVolume(dt);
  maybeVoiceFlap();

  if (state.phase === "idle") {
    scrollAttractMode(dt);
    state.hero.y = FLOOR_Y - 130 + Math.sin(state.elapsed * 2.8) * 10;
    updateHud();
    return;
  }

  if (state.phase === "ready") {
    state.hero.y = FLOOR_Y - 130 + Math.sin(state.elapsed * 4) * 8;
    state.hero.velocityY = 0;
    updateHud();
    return;
  }

  if (state.phase === "gameOver") {
    updateHud();
    return;
  }

  state.hero.velocityY += GRAVITY * dt;
  state.hero.velocityY = Math.min(state.hero.velocityY, 920);
  state.hero.y += state.hero.velocityY * dt;

  if (state.hero.y - HERO_RADIUS <= 12) {
    state.hero.y = 12 + HERO_RADIUS;
    state.hero.velocityY = Math.max(120, state.hero.velocityY);
  }

  moveObstacles(dt, SCROLL_SPEED + Math.min(90, state.score * 3));
  checkCollisions();
  updateHud();
}

function scrollAttractMode(dt) {
  moveObstacles(dt, SCROLL_SPEED * 0.35, false);
}

function moveObstacles(dt, speed, scoreEnabled = true) {
  for (const obstacle of state.obstacles) {
    obstacle.x -= speed * dt;

    if (
      scoreEnabled &&
      !obstacle.passed &&
      obstacle.x + PILLAR_WIDTH < HERO_X - HERO_RADIUS
    ) {
      obstacle.passed = true;
      state.score += 1;
      if (state.score > state.best) {
        state.best = state.score;
        localStorage.setItem(bestScoreKey, String(state.best));
      }
    }
  }

  state.obstacles = state.obstacles.filter(
    (obstacle) => obstacle.x + PILLAR_WIDTH > -30
  );

  while (state.obstacles.length < 3) {
    const lastX = state.obstacles[state.obstacles.length - 1]?.x ?? WORLD_WIDTH;
    spawnObstacle(lastX + OBSTACLE_SPACING);
  }
}

function checkCollisions() {
  if (state.hero.y + HERO_RADIUS >= FLOOR_Y) {
    state.hero.y = FLOOR_Y - HERO_RADIUS;
    triggerGameOver("You hit the ground.");
    return;
  }

  for (const obstacle of state.obstacles) {
    const overlapsX =
      HERO_X + HERO_RADIUS > obstacle.x &&
      HERO_X - HERO_RADIUS < obstacle.x + PILLAR_WIDTH;
    const hitsUpper = state.hero.y - HERO_RADIUS < obstacle.gapTop;
    const hitsLower = state.hero.y + HERO_RADIUS > obstacle.gapBottom;

    if (overlapsX && (hitsUpper || hitsLower)) {
      triggerGameOver("You clipped a pillar.");
      return;
    }
  }
}

function triggerGameOver(message) {
  if (state.phase === "gameOver") {
    return;
  }

  setPhase("gameOver");
  setMessage(`${message} Press Restart Run, tap, or press Space to go again.`);
}

function roundedRect(x, y, width, height, radius, fillStyle) {
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
  ctx.fill();
}

function drawBackground() {
  const time = state.elapsed;
  ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  const skyGradient = ctx.createLinearGradient(0, 0, 0, FLOOR_Y);
  skyGradient.addColorStop(0, "#ffe58d");
  skyGradient.addColorStop(0.58, "#ffbf6f");
  skyGradient.addColorStop(1, "#ff8b68");
  ctx.fillStyle = skyGradient;
  ctx.fillRect(0, 0, WORLD_WIDTH, FLOOR_Y);

  ctx.fillStyle = "rgba(255,255,255,0.45)";
  for (let i = 0; i < 4; i += 1) {
    const cloudX =
      WORLD_WIDTH + 90 - ((time * 28 + i * 240) % (WORLD_WIDTH + 220));
    const cloudY = 88 + i * 42;
    ctx.beginPath();
    ctx.arc(cloudX, cloudY, 30, 0, Math.PI * 2);
    ctx.arc(cloudX + 28, cloudY - 8, 26, 0, Math.PI * 2);
    ctx.arc(cloudX + 58, cloudY, 22, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#d8662f";
  for (let i = 0; i < 7; i += 1) {
    const hillX =
      WORLD_WIDTH + 120 - ((time * 60 + i * 180) % (WORLD_WIDTH + 360));
    ctx.beginPath();
    ctx.arc(hillX, FLOOR_Y + 30, 90, Math.PI, 0);
    ctx.fill();
  }

  ctx.fillStyle = "#3ea264";
  ctx.fillRect(0, FLOOR_Y, WORLD_WIDTH, WORLD_HEIGHT - FLOOR_Y);
  ctx.fillStyle = "#2a6e45";
  ctx.fillRect(0, FLOOR_Y, WORLD_WIDTH, 14);
}

function drawObstacles() {
  for (const obstacle of state.obstacles) {
    roundedRect(obstacle.x, 0, PILLAR_WIDTH, obstacle.gapTop, 20, "#8c4d29");
    roundedRect(
      obstacle.x,
      obstacle.gapBottom,
      PILLAR_WIDTH,
      FLOOR_Y - obstacle.gapBottom,
      20,
      "#8c4d29"
    );

    roundedRect(obstacle.x - 8, obstacle.gapTop - 18, PILLAR_WIDTH + 16, 26, 10, "#6f3618");
    roundedRect(obstacle.x - 8, obstacle.gapBottom - 8, PILLAR_WIDTH + 16, 26, 10, "#6f3618");
  }
}

function drawHero() {
  const bob = Math.sin(state.hero.bob * 10) * 1.5;
  const x = HERO_X;
  const y = state.hero.y + bob;
  const tilt = Math.max(-0.45, Math.min(0.7, state.hero.velocityY / 900));

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);

  ctx.fillStyle = "rgba(41, 17, 6, 0.15)";
  ctx.beginPath();
  ctx.ellipse(0, 34, 30, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#214eaa";
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f2be84";
  ctx.beginPath();
  ctx.arc(2, -2, 19, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1d120d";
  ctx.fillRect(-11, -19, 26, 8);
  ctx.fillRect(-6, 7, 18, 4);

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(-4, -5, 4, 0, Math.PI * 2);
  ctx.arc(8, -5, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#181512";
  ctx.beginPath();
  ctx.arc(-3, -5, 2, 0, Math.PI * 2);
  ctx.arc(8, -5, 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#d74d16";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(22, -1);
  ctx.lineTo(38 + state.volume * 10, -4);
  ctx.stroke();

  ctx.restore();
}

function drawOverlay() {
  ctx.fillStyle = "rgba(44, 15, 4, 0.12)";
  ctx.font = '700 20px "DM Sans", sans-serif';
  ctx.fillText("Say FAAH, tap, or press Space", 26, 36);

  if (state.phase === "idle" || state.phase === "ready") {
    ctx.fillStyle = "rgba(52, 21, 7, 0.55)";
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.fillStyle = "#fff7e9";
    ctx.textAlign = "center";
    ctx.font = '700 34px "Bungee", cursive';
    ctx.fillText("FAAH Runner", WORLD_WIDTH / 2, WORLD_HEIGHT / 2 - 18);
    ctx.font = '700 20px "DM Sans", sans-serif';
    ctx.fillText("First flap starts the run", WORLD_WIDTH / 2, WORLD_HEIGHT / 2 + 26);
    ctx.fillText("Voice volume controls flap strength", WORLD_WIDTH / 2, WORLD_HEIGHT / 2 + 58);
    ctx.textAlign = "left";
  }

  if (state.phase === "gameOver") {
    ctx.fillStyle = "rgba(52, 21, 7, 0.24)";
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.fillStyle = "#fff7e9";
    ctx.textAlign = "center";
    ctx.font = '700 26px "Bungee", cursive';
    ctx.fillText("Run Over", WORLD_WIDTH / 2, 88);
    ctx.font = '700 18px "DM Sans", sans-serif';
    ctx.fillText("Restart and tune the flap timing", WORLD_WIDTH / 2, 122);
    ctx.textAlign = "left";
  }
}

function drawGame() {
  drawBackground();
  drawObstacles();
  drawHero();
  drawOverlay();
}

function handleManualFlap() {
  flap(TAP_FLAP_IMPULSE, "tap");
}

let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;
  updateGame(dt);
  drawGame();
  requestAnimationFrame(frame);
}

micButton.addEventListener("click", enableMic);

restartButton.addEventListener("click", () => {
  resetRun(true);
});

canvas.addEventListener("pointerdown", () => {
  handleManualFlap();
});

canvas.addEventListener("click", () => {
  handleManualFlap();
});

window.addEventListener("keydown", (event) => {
  if (event.code === "Space" || event.code === "ArrowUp") {
    event.preventDefault();
    handleManualFlap();
  }
});

resetRun(true);
setPhase("idle");
if (voiceTestMode) {
  state.micReady = true;
  micButton.textContent = "Simulated Voice Enabled";
  setSpeechStatus("Mic: simulated");
  setMessage("Voice test mode is running synthetic FAAH volume bursts.");
} else {
  setSpeechStatus("Mic: not enabled");
}
updateHud();
requestAnimationFrame(frame);
