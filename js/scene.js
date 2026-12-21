import { SCENE_HEIGHT, seededRandom } from "./pixel.js";

export function startScene() {
  const effects = document.querySelector("#fx");
  const context = effects.getContext("2d");
  const background = document.querySelector("#forest-background");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let width = 0;
  let motes = [];
  let bursts = [];
  let resizeTimer;
  let lastFrame = 0;

  if (!reducedMotion) {
    addEventListener("pointermove", event => {
      const x = (event.clientX / innerWidth - .5) * 2;
      const y = (event.clientY / innerHeight - .5) * 2;
      background.style.setProperty("--parallax-x", `${-x * 12}px`);
      background.style.setProperty("--parallax-y", `${-y * 12}px`);
    }, { passive: true });

    addEventListener("pointerleave", () => {
      background.style.setProperty("--parallax-x", "0px");
      background.style.setProperty("--parallax-y", "0px");
    });

    addEventListener("wish:completed", event => {
      if (!width) return;
      const { x, y } = event.detail;
      const originX = Math.max(0, Math.min(width, x / 100 * width));
      const originY = Math.max(0, Math.min(SCENE_HEIGHT, y / 100 * SCENE_HEIGHT));
      for (let i = 0; i < 24; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 16 + Math.random() * 38;
        bursts.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 10,
          start: performance.now(),
          life: 600 + Math.random() * 350,
          color: Math.random() < .7 ? "#ffe58a" : "#fff8d8"
        });
      }
    });
  }

  function seedMotes() {
    const random = seededRandom(5);
    motes = Array.from({ length: Math.round(width / 4.2) }, () => ({
      x: random() * width,
      y: 20 + random() * (SCENE_HEIGHT - 30),
      phase: random() * 6.28,
      speed: .3 + random() * .5,
      gold: random() < .42
    }));
  }

  function frame(time) {
    if (!reducedMotion) requestAnimationFrame(frame);
    if (!width || (time - lastFrame < 70 && lastFrame)) return;
    lastFrame = time;
    context.clearRect(0, 0, width, SCENE_HEIGHT);
    for (const mote of motes) {
      const sparkle = (Math.sin(time / 700 * mote.speed + mote.phase) + 1) / 2;
      const x = Math.round(mote.x + Math.sin(time / 2300 * mote.speed + mote.phase) * 6);
      const y = Math.round(mote.y - ((time / 1000 * mote.speed * 3) % 20) + Math.cos(time / 1900 * mote.speed + mote.phase) * 3);
      if (mote.gold && sparkle > .72) {
        context.globalAlpha = (sparkle - .72) * .85;
        context.fillStyle = "#fff0b5";
        context.fillRect(x - 2, y, 5, 1);
        context.fillRect(x, y - 2, 1, 5);
      }
      context.globalAlpha = (mote.gold ? .5 : .25) + .5 * sparkle;
      context.fillStyle = mote.gold ? "#f7c95b" : "#fffbe6";
      context.fillRect(x, y, 1, 1);
    }
    const activeBursts = [];
    for (const particle of bursts) {
      const age = time - particle.start;
      if (age >= particle.life) continue;
      const seconds = age / 1000;
      const x = Math.round(particle.x + particle.vx * seconds);
      const y = Math.round(particle.y + particle.vy * seconds + 18 * seconds * seconds);
      context.globalAlpha = 1 - age / particle.life;
      context.fillStyle = particle.color;
      context.fillRect(x, y, 2, 2);
      activeBursts.push(particle);
    }
    bursts = activeBursts;
    context.globalAlpha = 1;
  }

  function resize() {
    const nextWidth = Math.max(80, Math.min(420, Math.round(SCENE_HEIGHT * innerWidth / innerHeight)));
    if (width && Math.abs(nextWidth - width) <= 3) return;
    width = nextWidth;
    effects.width = width;
    effects.height = SCENE_HEIGHT;
    seedMotes();
    if (reducedMotion) frame(0);
  }

  resize();
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 150);
  });
  requestAnimationFrame(frame);
}
