const canvas = document.querySelector(".wave");
const context = canvas.getContext("2d");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const percentage = document.getElementById("title");
const page = document.querySelector("main");
const hero = document.querySelector(".hero");
const portfolioLabel = document.querySelector(".portfolio-label");
const intro = document.querySelector(".intro");
const portfolioCopy = document.querySelector(".portfolio-copy");
const completionTitle = "You found Juan in a Million.";
const colors = [
  [163, 116, 255],
  [86, 162, 255],
  [69, 222, 203],
  [119, 231, 139],
  [255, 213, 91],
  [255, 145, 79],
  [255, 79, 112],
];
let width = 0;
let height = 0;
let pixelRatio = 1;
let frame = 0;
let animationFrame = 0;
let cursorWave = null;
let hasCompleted = false;
let completionTitleReady = false;
let isCanvasVisible = true;
const BUILD_DURATION = 2000;
const MOVE_DECAY_DURATION = 900;
const IDLE_DELAY = 100;
const BUILD_SPEED_THRESHOLD = 120;
const MOVE_SPEED_THRESHOLD = 180;
const RELEASE_DURATION = 1200;
const COMPLETION_MOVE_DURATION = 1200;

function spectrumColor(position) {
  const scaled = position * (colors.length - 1);
  const index = Math.min(Math.floor(scaled), colors.length - 2);
  const blend = scaled - index;
  const color = colors[index].map((channel, i) =>
    Math.round(channel + (colors[index + 1][i] - channel) * blend),
  );
  return `rgb(${color[0]} ${color[1]} ${color[2]})`;
}

function latticeValue(x, y) {
  let value =
    (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x, y) {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const fractionX = x - left;
  const fractionY = y - top;
  const smoothX = fractionX * fractionX * (3 - 2 * fractionX);
  const smoothY = fractionY * fractionY * (3 - 2 * fractionY);
  const topLeft = latticeValue(left, top);
  const topRight = latticeValue(left + 1, top);
  const bottomLeft = latticeValue(left, top + 1);
  const bottomRight = latticeValue(left + 1, top + 1);
  const topValue = topLeft + (topRight - topLeft) * smoothX;
  const bottomValue = bottomLeft + (bottomRight - bottomLeft) * smoothX;

  return topValue + (bottomValue - topValue) * smoothY;
}

function oceanNoise(across, depth, time) {
  let value = 0;
  let amplitude = 0.55;
  let totalAmplitude = 0;

  for (let octave = 0; octave < 4; octave += 1) {
    const frequency = 2 ** octave;
    const drift = time * 0.08 * frequency;
    value +=
      (valueNoise(
        (across + 1.4) * 3 * frequency + drift,
        (depth + 0.2) * 2.5 * frequency - drift * 0.4,
      ) *
        2 -
        1) *
      amplitude;
    totalAmplitude += amplitude;
    amplitude *= 0.5;
  }

  return value / totalAmplitude;
}

function smoothProgress(progress) {
  const value = Math.max(0, Math.min(1, progress));
  return value * value * (3 - 2 * value);
}

function buildProgressLevel(progress) {
  const value = Math.max(0, Math.min(1, progress));
  return 1 - Math.pow(1 - value, 2.5);
}

function updateBuildMode(wave, now) {
  if (
    wave.mode !== "moving" ||
    now - wave.lastMovedAt < IDLE_DELAY
  ) {
    return;
  }

  const buildStartedAt = wave.lastMovedAt + IDLE_DELAY;
  const decayProgress =
    (buildStartedAt - wave.moveStartedAt) / MOVE_DECAY_DURATION;
  wave.buildStartLevel =
    wave.moveStartLevel * (1 - smoothProgress(decayProgress));
  wave.buildStartedAt = buildStartedAt;
  wave.mode = "building";
}

function getBuildLevel(wave, now) {
  if (wave.releaseAt !== null) {
    return (
      wave.releaseBuildLevel *
      (1 - smoothProgress((now - wave.releaseAt) / RELEASE_DURATION))
    );
  }

  updateBuildMode(wave, now);
  if (wave.mode === "moving") {
    const decayProgress =
      (now - wave.moveStartedAt) / MOVE_DECAY_DURATION;
    return wave.moveStartLevel * (1 - smoothProgress(decayProgress));
  }

  const buildProgress =
    (now - wave.buildStartedAt) / BUILD_DURATION;
  return (
    wave.buildStartLevel +
    (1 - wave.buildStartLevel) * buildProgressLevel(buildProgress)
  );
}

function addMeshSegment(start, end, buckets) {
  const probability = (start.probability + end.probability) / 2;
  const opacity = (start.opacity + end.opacity) / 2;
  const colorBand = Math.round(probability * 6);
  const opacityBand = Math.min(3, Math.floor(opacity * 4));
  const bucket = buckets[colorBand][opacityBand];
  bucket.segments.push(
    start.x,
    start.y,
    end.x,
    end.y,
  );
  bucket.opacityTotal += opacity;
  bucket.segmentCount += 1;
}

function resize() {
  const bounds = canvas.getBoundingClientRect();
  pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  width = bounds.width;
  height = bounds.height;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  if (!animationFrame && isCanvasVisible) draw();
}

function draw() {
  animationFrame = 0;
  context.clearRect(0, 0, width, height);
  const now = performance.now();
  if (
    hasCompleted &&
    cursorWave?.completionMoveStartedAt !== undefined
  ) {
    const moveProgress = smoothProgress(
      (now - cursorWave.completionMoveStartedAt) /
        COMPLETION_MOVE_DURATION,
    );
    cursorWave.x =
      cursorWave.completionStartX +
      (width * 0.78 - cursorWave.completionStartX) * moveProgress;
    cursorWave.y =
      cursorWave.completionStartY +
      (height * 0.76 - cursorWave.completionStartY) * moveProgress;
  }
  const time = frame * 0.012;
  const spacing = 15;
  const columns = Math.ceil(width / spacing);
  const rows = Math.ceil(height * 0.065);
  const horizon = height * (2 / 3);
  const seaHeight = height - horizon;
  let interactionStrength = 0;
  let buildLevel = 0;
  if (cursorWave) {
    if (cursorWave.releaseAt === null) {
      interactionStrength = 1;
      buildLevel = getBuildLevel(cursorWave, now);
    } else {
      const releaseProgress =
        (now - cursorWave.releaseAt) / RELEASE_DURATION;
      interactionStrength = 1 - smoothProgress(releaseProgress);
      buildLevel = getBuildLevel(cursorWave, now);
      if (releaseProgress >= 1) {
        cursorWave = null;
        interactionStrength = 0;
        buildLevel = 0;
      }
    }
  }
  if (!hasCompleted && buildLevel >= 1) {
    hasCompleted = true;
    if (cursorWave) {
      cursorWave.completionMoveStartedAt = now;
      cursorWave.completionStartX = cursorWave.x;
      cursorWave.completionStartY = cursorWave.y;
    }
    page.classList.add("is-complete");
    hero.classList.add("is-complete");
    percentage.classList.add("is-transitioning");
    window.setTimeout(() => {
      completionTitleReady = true;
      percentage.textContent = completionTitle;
      percentage.classList.remove("is-transitioning");
      percentage.classList.add("is-complete");
      portfolioLabel.classList.add("is-visible");
      window.setTimeout(
        () => {
          intro.classList.add("is-visible");
          portfolioCopy.classList.add("is-visible");
          window.setTimeout(
            () => document.body.classList.add("portfolio-ready"),
            reducedMotion.matches ? 0 : 1000,
          );
        },
        reducedMotion.matches ? 0 : 1000,
      );
    }, reducedMotion.matches ? 0 : 720);
  }
  if (hasCompleted) {
    interactionStrength = 1;
    buildLevel = 1;
  }
  const globalFlatten = buildLevel * 0.98;
  const displayPercentage = completionTitleReady
    ? completionTitle
    : `${buildLevel >= 1 ? 100 : Math.floor(buildLevel * 100)}%`;
  if (percentage.textContent !== displayPercentage) {
    percentage.textContent = displayPercentage;
  }
  const influenceRadius = Math.min(width, height) * 0.26;
  const spikeRadius = Math.min(width, height) * 0.045;
  const ringRadiusX = influenceRadius * (0.7 + buildLevel * 0.08);
  const ringRadiusY = ringRadiusX * 0.42;
  let previousRow = null;

  for (let row = 0; row <= rows; row += 1) {
    const depth = (row / rows) * 1.18;
    const baseY = horizon + Math.pow(depth, 2) * seaHeight;
    const perspective = 0.8 + Math.min(depth, 1) * 0.2;
    const fadeAmount = Math.min(1, (baseY - horizon) / (height * 0.12));
    const horizonFade =
      fadeAmount * fadeAmount * (3 - 2 * fadeAmount);
    const currentRow = [];
    const meshBuckets = Array.from({ length: 7 }, () =>
      Array.from({ length: 4 }, () => ({
        segments: [],
        opacityTotal: 0,
        segmentCount: 0,
      })),
    );

    for (let column = 0; column <= columns; column += 1) {
      const across = ((column / columns) * 2 - 1) * 1.16;
      const swell = oceanNoise(across, depth, time);
      const crossSwell = oceanNoise(across + 5.7, depth + 2.4, time);
      const x =
        width / 2 +
        across * (width * perspective) / 2 +
        crossSwell * width * 0.03 * depth;
      const distanceX = x - (cursorWave?.x ?? 0);
      const distanceY = baseY - (cursorWave?.y ?? 0);
      const distanceSquared = distanceX * distanceX + distanceY * distanceY;
      const ringDistance = Math.sqrt(
        (distanceX / ringRadiusX) ** 2 +
          (distanceY / ringRadiusY) ** 2,
      );
      const ringProfile =
        Math.exp(-Math.pow((ringDistance - 1) / 0.13, 2)) *
        buildLevel *
        interactionStrength;
      const troughProfile =
        Math.exp(-Math.pow((ringDistance - 0.56) / 0.14, 2)) *
        buildLevel *
        interactionStrength;
      const rippleDistance = Math.max(0, ringDistance - 1);
      const outwardRipple =
        Math.sin(rippleDistance * 8) *
        Math.exp(-rippleDistance * 1.35) *
        buildLevel *
        interactionStrength;
      const localFlatten = cursorWave
        ? Math.exp(
            -distanceSquared / (2 * influenceRadius * influenceRadius),
          ) *
            (0.52 + buildLevel * 0.38) *
          interactionStrength
        : 0;
      const spike = cursorWave && interactionStrength > 0
        ? Math.exp(
            -distanceSquared / (2 * spikeRadius * spikeRadius),
          ) *
          (1 - smoothProgress((ringDistance - 0.3) / 0.25))
        : 0;
      const spikeStrength =
        (0.12 + buildLevel * 0.78) * interactionStrength;
      const waveDisplacement =
        swell *
        seaHeight *
        0.24 *
        depth *
        (1 - globalFlatten) *
        (1 - localFlatten);
      const spikeDisplacement =
        spike * seaHeight * spikeStrength * Math.min(depth, 1);
      const ringLift =
        ringProfile * seaHeight * 0.13 * Math.min(depth, 1);
      const troughDip =
        troughProfile * seaHeight * 0.15 * Math.min(depth, 1);
      const rippleDisplacement =
        outwardRipple * seaHeight * 0.08 * Math.min(depth, 1);
      const displacement =
        waveDisplacement +
        troughDip -
        spikeDisplacement -
        ringLift +
        rippleDisplacement;
      const y = baseY + displacement;
      const normalizedDisplacement = displacement / seaHeight;
      const lowlandColorShift =
        1.3 * Math.max(0, normalizedDisplacement) +
        1.2 * Math.pow(Math.max(0, normalizedDisplacement), 1.5);
      const elevatedColorShift =
        4.2 * Math.max(0, -normalizedDisplacement);
      const probability = Math.max(
        0,
        Math.min(
          1,
          0.32 + elevatedColorShift - lowlandColorShift,
        ),
      );
      const opacity = Math.min(
        1,
        (0.12 + Math.min(depth, 1) * 0.72) *
          horizonFade *
          (1 + ringProfile * 0.7 + troughProfile * 0.2),
      );
      const point = {
        x,
        y,
        probability,
        opacity,
        size:
          0.8 +
          Math.min(depth, 1) * 2 +
          spike * buildLevel * 1.8 +
          ringProfile * 0.8,
      };

      currentRow.push(point);
      if (column > 0) {
        addMeshSegment(currentRow[column - 1], point, meshBuckets);
      }
      if (previousRow) {
        addMeshSegment(previousRow[column], point, meshBuckets);
      }
    }

    context.lineWidth = 0.7 + Math.min(depth, 1) * 0.35;
    for (let colorBand = 0; colorBand < meshBuckets.length; colorBand += 1) {
      for (
        let opacityBand = 0;
        opacityBand < meshBuckets[colorBand].length;
        opacityBand += 1
      ) {
        const bucket = meshBuckets[colorBand][opacityBand];
        if (bucket.segmentCount === 0) continue;

        context.beginPath();
        for (
          let index = 0;
          index < bucket.segments.length;
          index += 4
        ) {
          context.moveTo(
            bucket.segments[index],
            bucket.segments[index + 1],
          );
          context.lineTo(
            bucket.segments[index + 2],
            bucket.segments[index + 3],
          );
        }
        context.globalAlpha =
          (bucket.opacityTotal / bucket.segmentCount) * 0.38;
        context.strokeStyle = spectrumColor(colorBand / 6);
        context.stroke();
      }
    }

    for (const point of currentRow) {
      if (point.opacity < 0.01) continue;

      context.globalAlpha = point.opacity;
      context.fillStyle = spectrumColor(point.probability);
      context.beginPath();
      context.arc(point.x, point.y, point.size, 0, Math.PI * 2);
      context.fill();
    }

    previousRow = currentRow;
  }

  context.globalAlpha = 1;
  if (!reducedMotion.matches && isCanvasVisible) {
    frame += 1;
    animationFrame = requestAnimationFrame(draw);
  }
}

function releaseCursorWave() {
  if (hasCompleted || !cursorWave || cursorWave.releaseAt !== null) return;
  if (reducedMotion.matches) {
    cursorWave = null;
    if (!animationFrame) draw();
    return;
  }

  const now = performance.now();
  cursorWave.releaseBuildLevel = getBuildLevel(cursorWave, now);
  cursorWave.releaseAt = now;
}

function followCursor(event) {
  if (hasCompleted) return;

  const now = performance.now();
  if (event.clientY < height * (2 / 3)) {
    releaseCursorWave();
    return;
  }

  if (!cursorWave) {
    cursorWave = {
      x: event.clientX,
      y: event.clientY,
      mode: "moving",
      moveStartLevel: 0,
      moveStartedAt: now,
      lastMovedAt: now,
      movementSpeed: 0,
      releaseAt: null,
      releaseBuildLevel: 0,
    };
  } else {
    if (cursorWave.releaseAt !== null) {
      const buildLevel = getBuildLevel(cursorWave, now);
      cursorWave.releaseAt = null;
      cursorWave.mode = "moving";
      cursorWave.moveStartLevel = buildLevel;
      cursorWave.moveStartedAt = now;
      cursorWave.movementSpeed = 0;
    } else {
      const distance = Math.hypot(
        event.clientX - cursorWave.x,
        event.clientY - cursorWave.y,
      );
      const elapsed = Math.max(now - cursorWave.lastMovedAt, 1);
      const measuredSpeed = (distance / elapsed) * 1000;
      cursorWave.movementSpeed =
        cursorWave.movementSpeed * 0.65 + measuredSpeed * 0.35;
      const buildLevel = getBuildLevel(cursorWave, now);
      if (
        cursorWave.mode === "moving" &&
        cursorWave.movementSpeed < BUILD_SPEED_THRESHOLD
      ) {
        cursorWave.mode = "building";
        cursorWave.buildStartLevel = buildLevel;
        cursorWave.buildStartedAt = now;
      } else if (
        cursorWave.mode === "building" &&
        cursorWave.movementSpeed > MOVE_SPEED_THRESHOLD
      ) {
        cursorWave.mode = "moving";
        cursorWave.moveStartLevel = buildLevel;
        cursorWave.moveStartedAt = now;
      }
    }

    cursorWave.x = event.clientX;
    cursorWave.y = event.clientY;
    cursorWave.lastMovedAt = now;
  }

  if (reducedMotion.matches && !animationFrame) draw();
}

function handlePointerExit(event) {
  if (event.relatedTarget === null) releaseCursorWave();
}

window.addEventListener("resize", resize);
window.addEventListener("pointermove", followCursor, { passive: true });
window.addEventListener("pointerdown", followCursor, { passive: true });
window.addEventListener("pointerout", handlePointerExit);
reducedMotion.addEventListener("change", resize);

const canvasVisibilityObserver = new IntersectionObserver(([entry]) => {
  isCanvasVisible = entry.isIntersecting;
  if (isCanvasVisible) {
    if (!animationFrame) draw();
  } else if (animationFrame) {
    cancelAnimationFrame(animationFrame);
    animationFrame = 0;
  }
});
canvasVisibilityObserver.observe(canvas);

resize();
