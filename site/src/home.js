// The home page's moving parts: the hero's two windows, an app's and the chat's, playing each app's
// demo in turn, and how it works, an app window in a space the view moves across as the page
// scrolls. Without this script they're stills and a list (home.css).

// The hero's two windows: the site's window component (window.html: SmartDesktop's window, the
// family's own top bar with a tab for each app) and its chat window (chat.html: two chats side by
// side), the chat floating just over the window's right edge. Each app with a demo (a slide with
// data-scene) plays a real exchange in both: its demo in its tab of the window, its demo chat in its
// column of the chat's, attached so the AI's replies and the cursor go between the two. Below them,
// a pill for each app: the one playing sits in the middle of the row and fills while its next set
// of scenes plays (data-scene: sets apart by |, each scenes in turn), and once it's full the next
// app's tab is chosen, round and round. The pills are on a ring: the row holds them several times
// over (SETS), slides the shorter way round, then (unseen) moves back to the middle set; it fades
// out towards the screen's edges. A pill clicked plays its app at once, from empty. The fill waits
// while the page is hidden or the windows are out of view; with reduced motion there's no fill, so
// nothing changes by itself.
const FILL = 8; // seconds on each app, at least
const HOLD = 1200; // ms each scene is held at its end
const SETS = 7; // copies of the pills along the row; the middle one is read out and reached with Tab
const MID = Math.floor(SETS / 2);
// Where the chat's window is, in the app window's pixels (its first column; the second 440 further
// on, below its top bar), for the cursor's way between them.
const CHAT_BESIDE = { x: 1270, y: 96, width: 440, height: 764 };

// A component's page (window.html, chat.html) in a frame, once it's started: its siteWindow or
// siteChat.
function component(frame, name) {
  return new Promise((resolve) => {
    const check = () => {
      const found = frame.contentWindow?.[name];
      if (found) resolve(found);
      else setTimeout(check, 30);
    };
    check();
  });
}

function startDuo(duo) {
  const slides = [...duo.querySelectorAll('.duo-slides li')];
  const n = slides.length;
  const [windowFrame, chatFrame] = [duo.querySelector('.duo-app .duo-frame'), duo.querySelector('.duo-chat .duo-frame')];
  const line = duo.querySelector('[data-duo-line]');
  const track = duo.querySelector('[data-duo-pills]');

  // Sizes: the app's 1280×800 at --s, the two side by side with room, or one above the other.
  function size() {
    const vw = document.documentElement.clientWidth;
    // Wide: the two together (2151 wide, the chat just over the app's right edge) across 94% of the view,
    // at most 0.62; narrow, one above the other, the app's the view's width.
    const scale = WIDE.matches ? Math.min(0.62, (vw * 0.94) / 2151) : (vw - 32) / 1280;
    document.documentElement.style.setProperty('--duo-s', String(scale)); // as index.html sets it at first
  }

  const pills = Array.from({ length: SETS }, (_, set) => slides.map((slide, i) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'duo-pill';
    pill.style.setProperty('--tool', slide.dataset.colour);
    pill.style.setProperty('--fill', `${FILL}s`);
    pill.innerHTML = `<img src="icons/${slide.dataset.app}.png" alt="">`;
    // Its kind of tab, then the app it's in, quieter: "Documents in SmartDoc".
    const app = document.createElement('span');
    app.className = 'duo-pill-app';
    app.textContent = ` in ${slide.dataset.appName}`;
    pill.append(slide.dataset.name, app);
    if (set !== MID) {
      pill.tabIndex = -1;
      pill.setAttribute('aria-hidden', 'true');
    }
    pill.addEventListener('click', () => go(i, set * n + i));
    track.append(pill);
    return pill;
  }));
  const pillAt = (k) => pills[Math.floor(k / n)][k % n];
  let at = MID * n;
  let active = 0;

  // Each app's demo, from the window component, attached to its chat in the chat component.
  const lengths = [];
  const visits = slides.map(() => 0);
  const scenesOf = (i) => {
    const sets = slides[i].dataset.scene.split('|').map((set) => set.trim().split(/\s+/));
    return sets[visits[i] % sets.length];
  };
  function setFill(i) {
    if (!lengths[i]) return;
    const total = scenesOf(i).reduce((sum, scene) => sum + (lengths[i][scene] ?? 0) + HOLD, 0);
    for (const set of pills) set[i].style.setProperty('--fill', `${Math.max(FILL * 1000, total) / 1000}s`);
  }
  const components = Promise.all([component(windowFrame, 'siteWindow'), component(chatFrame, 'siteChat')]);
  const demos = slides.map(async (slide, i) => {
    if (!slide.dataset.scene) return null; // a still, no demo yet
    const [siteWindow, siteChat] = await components;
    const app = slide.dataset.app;
    const { demo } = await siteWindow.ready(app);
    await siteChat.loaded;
    const column = Math.max(0, siteChat.apps.indexOf(app));
    await demo.attachChat(siteChat.frame(app).contentWindow, { ...CHAT_BESIDE, x: CHAT_BESIDE.x + column * 440 });
    lengths[i] = demo.lengths();
    if (active === i) setFill(i);
    await demo.show(scenesOf(i)[0]);
    siteWindow.reveal(app);
    return demo;
  });
  // Every demo ready: the two windows shown, as one (their stills under them are their first frames).
  const allReady = Promise.all(demos).then(async () => {
    const [, siteChat] = await components;
    siteChat.reveal();
    windowFrame.classList.add('ready');
    chatFrame.classList.add('ready');
  });

  let turns = 0;
  async function play(i) {
    const demo = await demos[i];
    await allReady;
    if (!demo) return;
    const turn = ++turns;
    for (const scene of scenesOf(i)) {
      if (active !== i || turn !== turns) return;
      await demo.show(scene);
      if (active !== i || turn !== turns) return;
      await demo.start();
      await new Promise((resolve) => setTimeout(resolve, HOLD));
    }
  }

  const offset = (k, of, size) => {
    const d = (((k - of) % size) + size) % size;
    return d > size / 2 ? d - size : d === size / 2 ? -d : d;
  };
  function draw() {
    const app = slides[active].dataset.app;
    components.then(([siteWindow, siteChat]) => {
      siteWindow.show(app);
      siteChat.show(app);
    });
    for (const set of pills) for (const pill of set) pill.setAttribute('aria-pressed', 'false');
    setFill(active);
    track.getBoundingClientRect();
    for (const set of pills) set[active].setAttribute('aria-pressed', 'true');
    centre(true);
    line.textContent = slides[active].dataset.line;
    play(active);
  }
  function centre(glide) {
    const pill = pillAt(at);
    for (const set of pills) for (const one of set) one.classList.toggle('centred', one === pill);
    const middle = track.parentElement.clientWidth / 2;
    track.style.transition = glide ? '' : 'none';
    track.style.transform = `translateX(${middle - (pill.offsetLeft + pill.offsetWidth / 2)}px)`;
    if (!glide) {
      track.getBoundingClientRect();
      track.style.transition = '';
    }
  }
  track.addEventListener('transitionend', (event) => {
    if (event.target !== track || (at >= MID * n && at < (MID + 1) * n)) return;
    at = MID * n + active;
    centre(false);
  });
  function go(i, k) {
    const next = ((i % n) + n) % n;
    visits[active]++;
    at = k ?? at + offset(next, active, n);
    active = next;
    draw();
  }
  track.addEventListener('animationend', (event) => {
    if (event.animationName === 'duo-fill' && event.target === pills[MID][active]) go(active + 1);
  });
  let inView = true;
  const pause = () => duo.classList.toggle('paused', document.hidden || !inView);
  document.addEventListener('visibilitychange', pause);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    pause();
  }).observe(duo);
  size();
  duo.classList.add('live');
  draw();
  addEventListener('resize', () => {
    size();
    at = MID * n + active;
    centre(false);
  });
}

const WIDE = matchMedia('(min-width: 900px)');

// How it works: SmartDesktop's app window and its chat's window in a space larger than the view.
// The app window is at 0, 0 in the space (1280 × 800: the site's window component, as in the hero);
// the chat's beside it (CHAT_AT: the chat component, one column). Each step looks at a part of the space (data-focus,
// FOCUS below), fitted to the room its caption leaves; each window is in its place when the step's
// about it (data-window, data-chat) and just out of view when not (the app window off to the left,
// the chat's to the right), so they slide in and out as the view moves. Between steps the view
// moves across the space and in or out, holding still near each. The window's tab is the step's app
// (data-app), whose demo plays the step's scene (data-scene) as the page scrolls through it, the
// next taking over half way between, as SmartDoc's site did. Progress dots on the caption's side.
const CHAT_AT = { x: 1340, y: 0 };
const FOCUS = {
  chat: { x: 1300, y: -20, w: 520, h: 836 }, // the chat's window alone
  whole: { x: 0, y: 0, w: 1780, h: 796 }, // the app window and the chat's
  tabs: { x: 0, y: 0, w: 820, h: 420 }, // the window's tabs and the top of what the tab shows
  decide: { x: 560, y: 560, w: 720, h: 236 }, // the foot of the window: what's to decide, and Accept
};
function startWorld(section) {
  const view = section.querySelector('.world-view');
  const plane = section.querySelector('.world-plane');
  const appBox = section.querySelector('.world-app');
  const chatBox = section.querySelector('.world-chat');
  const windowFrame = appBox.querySelector('iframe');
  const chatFrame = chatBox.querySelector('iframe');
  const components = Promise.all([component(windowFrame, 'siteWindow'), component(chatFrame, 'siteChat')]);
  const steps = [...section.querySelectorAll('.world-steps li')].map((el) => ({
    el,
    app: el.dataset.app,
    scene: el.dataset.scene,
    focus: FOCUS[el.dataset.focus] ?? FOCUS.whole,
    caption: el.dataset.caption,
    window: el.dataset.window !== 'hidden',
    chat: el.dataset.chat === 'shown',
  }));
  const last = steps.length - 1;

  // The camera for a step: the zoom and where the space's origin lands in the view, and where each
  // window is in the space. The focus is fitted to the room its caption leaves and centred in it;
  // then, as SmartDoc's site had it, no window may stop beside the caption (cut off in the middle of
  // the view): one that would is moved out to the caption's edge, running off the view's other
  // edges. The caption goes on the first side (data-caption first) where the focus is still all in
  // view.
  const SIDES = ['left', 'right', 'bottom'];
  function cameraOn(step, side, W, H) {
    const room = side === 'left' ? { x: W * 0.44, y: 32, w: W * 0.56 - 48, h: H - 64 }
      : side === 'right' ? { x: 48, y: 32, w: W * 0.56 - 48, h: H - 64 }
      : { x: 48, y: 24, w: W - 96, h: H * 0.7 - 24 };
    const f = step.focus;
    const zoom = Math.min(room.w / f.w, room.h / f.h);
    let tx = room.x + room.w / 2 - (f.x + f.w / 2) * zoom;
    let ty = room.y + room.h / 2 - (f.y + f.h / 2) * zoom;
    const boxes = [];
    if (step.window) boxes.push({ x: 0, y: 0, w: 1280, h: 800 });
    if (step.chat) boxes.push({ ...CHAT_AT, w: 440, h: 800 });
    if (boxes.length) {
      const minX = Math.min(...boxes.map((b) => b.x));
      const maxX = Math.max(...boxes.map((b) => b.x + b.w));
      const maxY = Math.max(...boxes.map((b) => b.y + b.h));
      if (side === 'left') tx = Math.max(tx, room.x - minX * zoom);
      if (side === 'right') tx = Math.min(tx, room.x + room.w - maxX * zoom);
      if (side === 'bottom') ty = Math.min(ty, room.y + room.h - maxY * zoom);
    }
    const inView = f.x * zoom + tx >= 0 && (f.x + f.w) * zoom + tx <= W && f.y * zoom + ty >= -24 && (f.y + f.h) * zoom + ty <= H + 24;
    // A window out of view: the app's just past the view's left edge, the chat's past its right.
    const app = step.window ? { x: 0, y: 0 } : { x: (-80 - tx) / zoom - 1280, y: 0 };
    const chat = step.chat ? CHAT_AT : { x: (W + 80 - tx) / zoom, y: CHAT_AT.y };
    return { zoom, tx, ty, ax: app.x, ay: app.y, cx: chat.x, cy: chat.y, side, inView };
  }
  function camera(step, W, H) {
    const order = [step.caption, ...SIDES.filter((side) => side !== step.caption)];
    const tries = order.map((side) => cameraOn(step, side, W, H));
    return tries.find((t) => t.inView) ?? tries[0];
  }

  // Each app's demo, from the window component, attached to its chat in the chat component (one
  // column drawn at a time, as wide as the chat's window); the components shown once all are ready.
  const demos = {}; // app → { demo, shown, building }, once ready
  function load() {
    components.then(async ([siteWindow, siteChat]) => {
      await siteChat.loaded;
      const apps = [...new Set(steps.map((step) => step.app))];
      await Promise.all(apps.map(async (app) => {
        const { demo } = await siteWindow.ready(app);
        await demo.attachChat(siteChat.frame(app).contentWindow, { ...CHAT_AT, y: CHAT_AT.y + 36, width: 440, height: 764 });
        const first = steps.find((step) => step.app === app);
        await demo.show(first.scene);
        demo.seek(0);
        siteWindow.reveal(app);
        demos[app] = { demo, shown: first.scene, building: null };
      }));
      siteChat.reveal();
      windowFrame.classList.add('ready');
      chatFrame.classList.add('ready');
      later();
    });
  }
  // The step's scene, built when the page reaches it, then put at the point the scroll's at.
  function play(app, scene, q) {
    const entry = demos[app];
    if (!entry) return;
    if (scene !== entry.shown) {
      if (entry.building === scene) return;
      entry.building = scene;
      entry.demo.show(scene).then(() => {
        if (entry.building !== scene) return;
        entry.shown = scene;
        entry.building = null;
        later();
      });
      return;
    }
    entry.demo.seek(q);
  }

  // The progress dots, as SmartDoc's site had them: a dot per step on the caption's side (the left
  // for one along the foot), those passed blue, the current one a taller pill filling as the page
  // scrolls through it. Shown only while the view is held.
  const progress = ['left', 'right'].map((side) => {
    const set = document.createElement('div');
    set.className = 'progress';
    set.dataset.side = side;
    set.setAttribute('aria-hidden', 'true');
    set.append(...steps.map(() => Object.assign(document.createElement('span'), { className: 'dot' })));
    view.append(set);
    return set;
  });
  function track(current, fill, held, side) {
    for (const set of progress) {
      set.classList.toggle('shown', held && set.dataset.side === (side === 'right' ? 'right' : 'left'));
      [...set.children].forEach((dot, k) => {
        dot.classList.toggle('passed', k < current);
        dot.classList.toggle('current', k === current);
        if (k === current) dot.style.setProperty('--fill', fill.toFixed(3));
        else dot.style.removeProperty('--fill');
      });
    }
  }

  let frame = null;
  let showing = null; // the app the window's tab shows
  function draw() {
    frame = null;
    if (!WIDE.matches) return;
    const vh = innerHeight;
    section.style.setProperty('--vh', `${vh}px`);
    section.style.height = `${(steps.length + 1) * vh}px`;
    const W = view.clientWidth;
    const H = view.clientHeight;
    const box = section.getBoundingClientRect();
    const run = box.height - vh;
    // From just before the first step to just after the last, so each is played from its start.
    const p = -0.45 + Math.max(0, Math.min(1, run > 0 ? -box.top / run : 0)) * (last + 0.9);
    const i = Math.max(0, Math.min(Math.floor(p), last - 1));
    const t = Math.max(0, Math.min(1, (p - i - 0.25) / 0.5));
    const e = t * t * (3 - 2 * t);
    const a = camera(steps[i], W, H);
    const b = camera(steps[i + 1], W, H);
    const mix = (k) => a[k] + (b[k] - a[k]) * e;
    // The zoom eased in proportion (as a camera's would), the rest straight.
    const zoom = a.zoom * (b.zoom / a.zoom) ** e;
    plane.style.transform = `translate(${mix('tx')}px, ${mix('ty')}px) scale(${zoom})`;
    appBox.style.transform = `translate(${mix('ax')}px, ${mix('ay')}px)`;
    chatBox.style.transform = `translate(${mix('cx')}px, ${mix('cy')}px)`;

    // The step showing: its app's tab chosen, its pane and its chat shown, its demo at the point
    // the scroll's at.
    const current = Math.max(0, Math.min(last, Math.round(p)));
    const step = steps[current];
    if (step.app !== showing) {
      showing = step.app;
      components.then(([siteWindow, siteChat]) => {
        siteWindow.show(step.app);
        siteChat.show(step.app);
      });
    }
    const q = Math.max(0, Math.min(1, p - current + 0.5));
    play(step.app, step.scene, q);
    track(current, q, box.top <= 61 && box.bottom >= vh - 1, camera(step, W, H).side);

    steps.forEach((s, k) => {
      const style = s.el.style;
      const shift = (k - p) * 40;
      const side = camera(s, W, H).side;
      style.opacity = String(Math.max(0, 1 - Math.abs(p - k) * 2.2));
      if (side === 'bottom') {
        style.left = `${W * 0.06}px`;
        style.width = `${W * 0.6}px`;
        style.top = `${H * 0.74}px`;
        style.transform = `translateY(${shift}px)`;
      } else {
        style.left = `${side === 'left' ? W * 0.06 : W * 0.6}px`;
        style.width = `${W * 0.34}px`;
        style.top = '50%';
        style.transform = `translateY(calc(-50% + ${shift}px))`;
      }
    });
  }
  const later = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  function mode() {
    section.classList.toggle('live', WIDE.matches);
    if (!WIDE.matches) {
      section.style.height = '';
      for (const s of steps) s.el.removeAttribute('style');
      for (const set of progress) set.classList.remove('shown');
    }
    later();
  }
  WIDE.addEventListener('change', mode);
  addEventListener('scroll', later, { passive: true });
  addEventListener('resize', later);
  mode();
  const settle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 800));
  settle(() => {
    if (WIDE.matches) load();
  });
}

for (const duo of document.querySelectorAll('[data-duo]')) startDuo(duo);
for (const section of document.querySelectorAll('[data-world]')) startWorld(section);
