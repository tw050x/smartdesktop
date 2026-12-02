// The home page's moving parts: the hero's two windows, an app's and the chat's, playing each app's
// demo in turn, and the features, whose two windows move with the scroll. Without this script
// they're stills (home.css).

// The hero's two windows: an app window, and the chat's floating over its right side. Each app with a demo (a .duo-pane: data-app, data-scene) plays a real exchange in both: its
// demo.html in the app window's pane, under the site's own tab bar (the demo's own is hidden above),
// and its demo-chat.html in its column of the chat's window (two chats side by side), attached to it so the AI's replies and the cursor go
// between the two. Below them, a pill for each such app: the one playing sits in the middle of the
// row and fills while its next set of scenes plays (data-scene: sets apart by |, each scenes in
// turn), and once it's full the next app's tab is chosen, round and round. The pills are on a ring:
// the row holds them several times over (SETS), slides the shorter way round, then (unseen) moves
// back to the middle set; it fades out towards the screen's edges. A pill clicked plays its app at
// once, from empty. The fill waits while the page is hidden or the windows are out of view; with
// reduced motion there's no fill, so nothing changes by itself.
const FILL = 8; // seconds on each app, at least
const HOLD = 1200; // ms each scene is held at its end
const SETS = 7; // copies of the pills along the row; the middle one is read out and reached with Tab
const MID = Math.floor(SETS / 2);
// Where the chat's window is, in the app window's pixels (its first column; the second 440 further
// on), for the cursor's way between them (the demos' own CHAT_PLACE is over the app's right side).
const CHAT_BESIDE = { x: 1270, y: 60, width: 440, height: 800 };
function startDuo(duo) {
  const panes = [...duo.querySelectorAll('.duo-pane')];
  const n = panes.length;
  const chatWindow = duo.querySelector('.duo-chat');
  const tabs = [...duo.querySelectorAll('.duo-tab')];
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

  const pills = Array.from({ length: SETS }, (_, set) => panes.map((pane, i) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'duo-pill';
    pill.style.setProperty('--tool', pane.dataset.colour);
    pill.style.setProperty('--fill', `${FILL}s`);
    pill.innerHTML = `<img src="icons/${pane.dataset.app}.png" alt="">`;
    // Its kind of tab, then the app it's in, quieter: "Documents in SmartDoc".
    const app = document.createElement('span');
    app.className = 'duo-pill-app';
    app.textContent = ` in ${pane.dataset.appName}`;
    pill.append(pane.dataset.name, app);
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

  // Each app's demo: its app frame in its pane, its chat frame in the chat's window, attached.
  const demos = []; // i → Promise of its demo
  const lengths = [];
  const visits = panes.map(() => 0);
  const scenesOf = (i) => {
    const sets = panes[i].dataset.scene.split('|').map((set) => set.trim().split(/\s+/));
    return sets[visits[i] % sets.length];
  };
  function setFill(i) {
    if (!lengths[i]) return;
    const total = scenesOf(i).reduce((sum, scene) => sum + (lengths[i][scene] ?? 0) + HOLD, 0);
    for (const set of pills) set[i].style.setProperty('--fill', `${Math.max(FILL * 1000, total) / 1000}s`);
  }
  const frameFor = (src, title) => {
    const frame = document.createElement('iframe');
    frame.className = 'duo-frame';
    frame.src = src;
    frame.title = title;
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    return frame;
  };
  const loaded = (frame) => new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
  function load(i) {
    if (demos[i]) return demos[i];
    if (!panes[i].dataset.scene) return (demos[i] = Promise.resolve(null)); // a still, no demo yet
    const app = panes[i].dataset.app;
    const appFrame = frameFor(`demos/${app}/demo.html`, `${app} at work`);
    const chatFrame = frameFor(`demos/${app}/demo-chat.html`, `${app}'s chat`);
    panes[i].append(appFrame);
    chatWindow.querySelector(`[data-col="${app}"]`).append(chatFrame);
    demos[i] = Promise.all([loaded(appFrame), loaded(chatFrame)]).then(async () => {
      while (!appFrame.contentWindow.demo) await new Promise((r) => setTimeout(r, 50));
      const demo = appFrame.contentWindow.demo;
      const column = [...chatWindow.querySelectorAll('.duo-col')].findIndex((col) => col.dataset.col === app);
      await demo.attachChat(chatFrame.contentWindow, { ...CHAT_BESIDE, x: CHAT_BESIDE.x + Math.max(0, column) * 440 });
      lengths[i] = demo.lengths();
      if (active === i) setFill(i);
      await demo.show(scenesOf(i)[0]);
      // Only the chat of the app playing has the focus: the other's tab loses its blue line.
      const style = chatFrame.contentDocument.createElement('style');
      style.textContent = '.duo-idle .chat-tab.focused::after { display: none; }';
      chatFrame.contentDocument.head.append(style);
      chats[i] = chatFrame;
      idle();
      appFrame.classList.add('ready');
      return demo;
    });
    return demos[i];
  }

  const chats = []; // i → its chat's frame, once loaded
  const idle = () => chats.forEach((frame, i) => frame?.contentDocument?.documentElement.classList.toggle('duo-idle', i !== active));

  let turns = 0;
  let allReady = null; // every demo loaded and its chat showing (below); nothing plays before
  async function play(i) {
    const demo = await load(i);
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
    panes.forEach((pane, i) => pane.classList.toggle('shown', i === active));
    for (const tab of tabs) tab.classList.toggle('shown', tab.dataset.tab === panes[active].dataset.app);
    for (const set of pills) for (const pill of set) pill.setAttribute('aria-pressed', 'false');
    setFill(active);
    track.getBoundingClientRect();
    for (const set of pills) set[active].setAttribute('aria-pressed', 'true');
    centre(true);
    line.textContent = panes[active].dataset.line;
    idle();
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
    at = k ?? at + offset(next, active, n) + (next === active ? n : 0);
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
  // Every app's demo at once; the chats show together once all are ready, so the chat's window
  // changes as one, not a column at a time.
  allReady = Promise.all(panes.map((_, i) => load(i))).then(() => {
    for (const frame of chats) frame?.classList.add('ready');
  });
  draw();
  addEventListener('resize', () => {
    size();
    at = MID * n + active;
    centre(false);
  });
}

// The features. Each step places the two windows (data-app, data-chat: x, y and width as fractions
// of the view) and says where its caption goes (data-caption: left, right or bottom). A window may
// run off the view's edges, to bring forward what the step is about, but never stops beside a
// caption: one on the left keeps the windows right of 46% of the width, on the right left of 54%, and
// along the bottom above 72% of the height. Between steps the windows hold still near each and move
// in the middle of the scroll between them; the captions fade in and out.
const ASPECT = 1.58;
const WIDE = matchMedia('(min-width: 900px)');

function startFeatures(section) {
  const steps = [...section.querySelectorAll('.step')].map((el) => {
    const place = (name) => {
      const [x, y, w] = el.dataset[name].split(/\s+/).map(Number);
      return { x, y, w };
    };
    return { el, caption: el.dataset.caption, shot: el.dataset.shot, app: place('app'), chat: place('chat') };
  });
  const windows = { app: section.querySelector('[data-window="app"]'), chat: section.querySelector('[data-window="chat"]') };
  const shots = [...windows.app.querySelectorAll('[data-shot]')];
  let frame = null;

  // The progress dots, as SmartDoc's site has them: a dot per step, a set on each side of the stage,
  // the one showing on the side of the step's caption (the left for one along the foot). Steps
  // passed are blue, those to come grey; the current one is a taller pill filling with blue as the
  // page scrolls through it, the next taking over half way to the next step. Shown only while the
  // stage is held in view.
  const stage = section.querySelector('.features-stage');
  const progress = ['left', 'right'].map((side) => {
    const set = document.createElement('div');
    set.className = 'progress';
    set.dataset.side = side;
    set.setAttribute('aria-hidden', 'true');
    set.append(...steps.map(() => Object.assign(document.createElement('span'), { className: 'dot' })));
    stage.append(set);
    return set;
  });
  function track(p, held) {
    const current = Math.max(0, Math.min(steps.length - 1, Math.round(p)));
    const fill = Math.max(0, Math.min(1, p - (current - 0.5)));
    const caption = steps[current].caption;
    const side = caption === 'right' ? 'right' : 'left';
    for (const set of progress) {
      set.classList.toggle('shown', held && set.dataset.side === side);
      [...set.children].forEach((dot, k) => {
        dot.classList.toggle('passed', k < current);
        dot.classList.toggle('current', k === current);
        if (k === current) dot.style.setProperty('--fill', fill.toFixed(3));
        else dot.style.removeProperty('--fill');
      });
    }
  }

  function draw() {
    frame = null;
    if (!WIDE.matches) return;
    const vw = document.documentElement.clientWidth;
    const vh = innerHeight;
    section.style.setProperty('--vh', `${vh}px`);
    const box = section.getBoundingClientRect();
    const run = box.height - vh;
    const p = run > 0 ? Math.max(0, Math.min(1, -box.top / run)) * (steps.length - 1) : 0;
    track(p, box.top <= 1 && box.bottom >= vh - 1);

    const i = Math.min(Math.floor(p), steps.length - 2);
    const t = Math.max(0, Math.min(1, (p - i - 0.25) / 0.5));
    const e = t * t * (3 - 2 * t);
    for (const name of ['app', 'chat']) {
      const a = steps[i][name];
      const b = steps[i + 1][name];
      const mix = (k) => a[k] + (b[k] - a[k]) * e;
      const w = mix('w') * vw;
      const el = windows[name];
      el.style.width = `${w}px`;
      el.style.height = `${w / ASPECT}px`;
      el.style.transform = `translate(${mix('x') * vw}px, ${mix('y') * vh}px)`;
    }
    for (const shot of shots) {
      const shown = steps.reduce((sum, s, k) => (s.shot === shot.dataset.shot ? sum + Math.max(0, 1 - Math.abs(p - k)) : sum), 0);
      shot.style.opacity = String(Math.min(1, shown));
    }
    steps.forEach((s, k) => {
      const shift = (k - p) * 40;
      const style = s.el.style;
      style.opacity = String(Math.max(0, 1 - Math.abs(p - k) * 2.2));
      if (s.caption === 'bottom') {
        style.left = `${vw * 0.06}px`;
        style.width = `${vw * 0.6}px`;
        style.top = `${vh * 0.75}px`;
        style.transform = `translateY(${shift}px)`;
      } else {
        style.left = `${s.caption === 'left' ? vw * 0.06 : vw * 0.6}px`;
        style.width = `${vw * 0.36}px`;
        style.top = '50%';
        style.transform = `translateY(calc(-50% + ${shift}px))`;
      }
    });
  }
  const later = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  // Wide, it plays; narrow, it's the list again.
  function mode() {
    section.classList.toggle('live', WIDE.matches);
    if (!WIDE.matches) {
      for (const s of steps) s.el.removeAttribute('style');
      for (const set of progress) set.classList.remove('shown');
    }
    later();
  }
  WIDE.addEventListener('change', mode);
  addEventListener('scroll', later, { passive: true });
  addEventListener('resize', later);
  mode();
}

for (const duo of document.querySelectorAll('[data-duo]')) startDuo(duo);
for (const section of document.querySelectorAll('[data-features]')) startFeatures(section);
