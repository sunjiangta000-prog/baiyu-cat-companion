/* Baiyu companion controller: local preferences, no remote writes. */
(() => {
  'use strict';

  const layer = document.getElementById('pet-layer');
  const home = document.getElementById('pet-home');
  if (!layer || !home) return;

  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const KEY = 'baiyu-kitten-local-v1';
  const MOBILE_KEY = 'baiyu-kitten-mobile-v2';
  const LEGACY_MOBILE_KEY = 'baiyu-kitten-mobile-v1';
  const mobile = matchMedia('(max-width: 760px), (hover: none) and (pointer: coarse)');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  function readPreference() {
    try {
      if (!mobile.matches) return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
      const current = localStorage.getItem(MOBILE_KEY);
      if (current !== null) return JSON.parse(current) || {};
      // Version 1 saved its automatic mobile rest as sleep, so only its explicit
      // hide choice can be carried forward. New sleep choices belong to v2.
      const legacy = JSON.parse(localStorage.getItem(LEGACY_MOBILE_KEY) || '{}') || {};
      return { ...legacy, mode: legacy.mode === 'hidden' ? 'hidden' : 'nest' };
    } catch (_) { return {}; }
  }
  function preferenceMode(preference) {
    if (mobile.matches) return ['sleep', 'hidden'].includes(preference.mode) ? preference.mode : 'nest';
    return ['sleep', 'hidden'].includes(preference.mode) ? preference.mode : 'follow';
  }
  let saved = readPreference();
  let mobileFollowEnabled = false;

  // Nest is awake and stays on the cushion. Following is a separate, explicit
  // mobile choice; reduced-motion settings always take priority.
  let mode = preferenceMode(saved);
  const size = 96;
  let motion = !reduce.matches;
  let perch = home, fraction = .5, perchEdge = 'rest';
  let x = 0, y = 0, lift = 0, facing = 1;
  let raf = 0, movement = null, requested = null, pendingPointer = null, latestPointer = null, inFrame = false;
  let homeReturn = null, homeReturnTimer = 0, homeReturnGeneration = 0;
  let lastChoice = -Infinity, stride = 0, deferredHappy = false, deferredAction = null;
  let lastScrollY = window.scrollY || 0;
  const PHYSICS = Object.freeze({ walkSpeed: 165, acceleration: 470, gravity: 1800, jumpSpeed: 470, maxSpan: 430, maxRise: 430, maxDrop: 430, deadzone: 34, choiceDelay: 140, riseMs: 220, standMs: 100, crouchMs: 170, pushMs: 130, landMs: 130, recoverMs: 180 });
  let reactionTimer = 0, bubbleTimer = 0, holdTimer = 0, toastTimer = 0;
  let lifeTimer = 0, sequenceTimer = 0, sequenceGeneration = 0, lastCurious = -Infinity;
  let lifeBag = [], lastLifeAction = '', lastPointerAt = -Infinity, lastLookTurn = -Infinity;
  let curiosityTimer = 0, resumeTimer = 0, gazeTimer = 0;
  let activeActionLayer = -1;
  let pointerStart = null, held = false, dismissed = false, interactionUntil = 0;
  let controlBounds = [], safetyRefreshTimer = 0, bubbleSize = null;

  const actor = document.createElement('div');
  actor.className = 'pet-actor';
  actor.dataset.pose = 'idle';
  actor.dataset.motion = 'idle';
  actor.dataset.step = '0';
  actor.dataset.petKind = 'cat';
  actor.innerHTML = '<button class="pet-touch" aria-label="摸摸屿仔；长按或右键打开互动菜单">'
    + '<span class="pet-art" aria-hidden="true">'
    + '<span class="pet-pose pet-pose-action pet-action-a" aria-hidden="true"></span>'
    + '<span class="pet-pose pet-pose-action pet-action-b" aria-hidden="true"></span>'
    + '<span class="pet-pose pet-pose-idle" aria-hidden="true"></span>'
    + '<span class="pet-pose pet-pose-walk" aria-hidden="true"></span>'
    + '<span class="pet-pose pet-pose-jump" aria-hidden="true"></span>'
    + '<span class="pet-pose pet-pose-sleep" aria-hidden="true"></span>'
    + '<span class="pet-pose pet-pose-happy" aria-hidden="true"></span></span></button>'
    + '<span class="pet-zzz" aria-hidden="true">z z</span><span class="pet-bubble" hidden></span>';
  const touch = actor.querySelector('button');
  const art = actor.querySelector('.pet-art');
  const bubble = actor.querySelector('.pet-bubble');
  // Decorative layers must never become an accidental click target.
  bubble.style.pointerEvents = 'none';
  const actionLayers = [actor.querySelector('.pet-action-a'), actor.querySelector('.pet-action-b')];
  const walkLayer = actor.querySelector('.pet-pose-walk');
  actor.classList.add('has-action-atlas');
  const shadow = document.createElement('div');
  shadow.className = 'pet-shadow';

  const menu = document.createElement('div');
  menu.className = 'pet-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '屿仔互动');
  menu.innerHTML = '<button role="menuitem" data-pet-choice="follow">' + (mobile.matches ? '跟随' : '恢复跟随') + '</button>'
    + '<button role="menuitem" data-pet-choice="affection">摸摸头</button>'
    + '<button role="menuitem" data-pet-choice="curious">好奇闻闻</button>'
    + '<button role="menuitem" data-pet-choice="look">望向鼠标</button>'
    + '<button role="menuitem" data-pet-choice="groom">舔爪洗脸</button>'
    + '<button role="menuitem" data-pet-choice="stretch">伸个懒腰</button>'
    + '<button role="menuitem" data-pet-choice="nest">回窝玩耍</button>'
    + '<button role="menuitem" data-pet-choice="sleep">让它睡觉</button>'
    + '<button role="menuitem" data-pet-choice="hidden">暂时隐藏</button>';
  const toast = document.createElement('div');
  toast.className = 'pet-local-toast';
  toast.hidden = true;
  toast.setAttribute('role', 'status');
  layer.append(shadow, actor, menu, toast);

  function persist() {
    // Mobile following belongs to this visit only; it must be explicitly enabled
    // again on a new page. Never overwrite the desktop's saved preference.
    const remembered = mobile.matches && mode === 'follow' ? 'nest' : mode;
    try { localStorage.setItem(mobile.matches ? MOBILE_KEY : KEY, JSON.stringify({ mode: remembered, size, motion })); } catch (_) {}
  }

  function note(message) {
    const output = $('#pet-status');
    if (output) output.textContent = message;
    const list = $('#event-list');
    if (!list) return;
    const li = document.createElement('li');
    li.textContent = message;
    list.prepend(li);
    while (list.children.length > 4) list.lastElementChild.remove();
  }

  function notify(message) {
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
  }

  function update() {
    actor.dataset.mode = mode;
    actor.hidden = shadow.hidden = mode === 'hidden';
    visual?.suspend?.(document.hidden || mode === 'hidden');
    actor.classList.toggle('pet-no-motion', !motion);
    layer.classList.toggle('pet-no-motion', !motion);
    actor.style.setProperty('--pet-size', size + 'px');
    if ($('#pet-mode')) $('#pet-mode').textContent = { follow: '陪你逛逛', nest: '窝里玩耍', sleep: '休息中', hidden: '已隐藏' }[mode];
    const companion = '小猫';
    home.setAttribute('title', mode === 'nest' ? '在窝里玩耍，点击打开互动菜单；选择「跟随」再一起逛'
      : mode === 'sleep' ? (mobile.matches ? '点击唤醒，回窝玩耍' : '点击唤醒，陪你逛逛')
      : mobile.matches ? '点击回窝玩耍' : '点击休息，再点一下唤醒');
    home.setAttribute('aria-label', mode === 'nest' ? companion + '正在窝里玩耍，打开互动菜单'
      : mode === 'sleep' ? '唤醒' + companion : mode === 'hidden' ? '让' + companion + '回来' : '让' + companion + (mobile.matches ? '回窝玩耍' : '回窝休息'));
    const homeLabel = home.querySelector('span');
    if (homeLabel) homeLabel.textContent = mode === 'nest' ? '窝里玩耍 · 互动' : mode === 'sleep' ? '点击唤醒' : mode === 'hidden' ? '叫回伙伴' : '伙伴的小窝';
    touch.setAttribute('aria-label', mode === 'sleep' ? '唤醒' + companion : '摸摸' + companion + '；长按或右键打开互动菜单');
    menu.querySelector('[data-pet-choice="follow"]').textContent = mobile.matches ? '跟随' : '恢复跟随';
    menu.querySelector('[data-pet-choice="look"]').textContent = mobile.matches ? '抬头看看' : '望向鼠标';
    menu.querySelector('[data-pet-choice="nest"]').hidden = !mobile.matches;
    menu.querySelector('[data-pet-choice="sleep"]').textContent = mobile.matches ? '让它睡觉' : '回窝休息';
    syncControlSafety();
  }

  const ACTION_FRAMES = Object.freeze({ sit: 0, blink: 1, curious: 2, affection: 3, rise: 4, stand: 5, crouch: 6, push: 7, air: 8, reach: 9, land: 10, recover: 11, stretch: 12, groom: 13, drowsy: 14, sleep: 15, 'groom-start': 16, 'groom-lick': 17, 'groom-wipe': 18, 'groom-finish': 19, 'stretch-start': 20, 'stretch-down': 21, 'stretch-long': 22, 'stretch-up': 23 });
  const visual = window.PetVisual?.create({ actor, actionLayers, walkLayer });
  const LIFE_ACTIONS = Object.freeze({
    groom: [['groom', 350, 'groom-start'], ['groom', 400, 'groom-lick'], ['groom', 500, 'groom-wipe'], ['groom', 350, 'groom-finish']],
    stretch: [['stretch', 300, 'stretch-start'], ['stretch', 450, 'stretch-down'], ['stretch', 650, 'stretch-long'], ['stretch', 400, 'stretch-up'], ['rise', 220]],
    curious: [['curious', 950]],
    look: [['curious', 1600]],
    blink: [['blink', 180]]
  });

  function isAwakeMode() {
    return mode === 'follow' || mode === 'nest';
  }

  function pose(value, action = ({ idle: 'sit', happy: 'affection', jump: 'air' })[value] || value) {
    if (actor.dataset.pose === value && actor.dataset.action === action && actor.dataset.facing === String(facing) && actor.dataset.reduced === String(!motion)) return;
    actor.dataset.pose = value;
    actor.dataset.action = action;
    actor.dataset.facing = String(facing);
    actor.dataset.reduced = String(!motion);
    actor.classList.toggle('is-sleeping', value === 'sleep');
    if (visual) { visual.set({ pose: value, frame: ACTION_FRAMES[action] ?? 0, facing, reduced: !motion }); return; }
    if (value === 'walk') {
      walkLayer.style.scale = facing + ' 1';
      actionLayers.forEach(node => node.classList.remove('is-visible'));
      return;
    }
    const next = activeActionLayer === 0 ? 1 : 0;
    actionLayers[next].dataset.actionFrame = String(ACTION_FRAMES[action] ?? 0);
    actionLayers[next].style.scale = facing + ' 1';
    actionLayers[next].classList.add('is-visible');
    if (activeActionLayer >= 0) actionLayers[activeActionLayer].classList.remove('is-visible');
    activeActionLayer = next;
  }

  function cancelLife() {
    clearTimeout(lifeTimer);
    clearTimeout(sequenceTimer);
    clearTimeout(curiosityTimer);
    curiosityTimer = 0;
    lifeTimer = sequenceTimer = 0;
    sequenceGeneration++;
    clearGaze();
  }

  function clearGaze() {
    clearTimeout(gazeTimer);
    gazeTimer = 0;
    actor.dataset.looking = 'false';
    art.style.setProperty('--pet-gaze-tilt', '0deg');
  }

  function lookAtPointer() {
    if (!latestPointer || !motion || mode !== 'follow' || movement || document.hidden) return;
    clearTimeout(gazeTimer);
    gazeTimer = 0;
    const dx = latestPointer.clientX - x;
    const dy = latestPointer.clientY - (y - size * .67);
    // Turn the complete sprite, with a centre dead zone to avoid twitching.
    // A small whole-body lean keeps the authored character intact.
    if (Math.abs(dx) > 36) {
      const nextFacing = dx > 0 ? 1 : -1;
      if (nextFacing !== facing) {
        const wait = 420 - (performance.now() - lastLookTurn);
        if (wait <= 0) { facing = nextFacing; lastLookTurn = performance.now(); }
        else gazeTimer = setTimeout(() => {
          gazeTimer = 0;
          if (actor.dataset.looking === 'true') lookAtPointer();
        }, wait + 1);
      }
    }
    const tilt = Math.max(-2.3, Math.min(2.3, dy / (Math.abs(dx) + 100) * 2)) * facing;
    actor.dataset.looking = 'true';
    art.style.setProperty('--pet-gaze-tilt', tilt.toFixed(2) + 'deg');
    pose('curious');
  }

  // Pose sequences use one-shot timers. A resting cat never needs an rAF loop.
  function sequence(steps, done, allowSleep = false) {
    cancelLife();
    const generation = sequenceGeneration;
    const next = index => {
      sequenceTimer = 0;
      if (generation !== sequenceGeneration || document.hidden || mode === 'hidden' || (!allowSleep && !isAwakeMode())) return;
      if (index >= steps.length) { if (done) done(); return; }
      const [value, duration, action] = steps[index];
      pose(value, action);
      if (!motion) { if (done) done(); return; }
      sequenceTimer = setTimeout(() => next(index + 1), duration);
    };
    next(0);
  }

  function nextLifeAction() {
    if (!lifeBag.length) {
      lifeBag = mode === 'nest' ? ['groom', 'stretch', 'curious', 'blink'] : ['groom', 'stretch', 'look', 'blink'];
      for (let i = lifeBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [lifeBag[i], lifeBag[j]] = [lifeBag[j], lifeBag[i]];
      }
      // Each small cycle includes all four actions; never repeat at its seam.
      if (lifeBag[0] === lastLifeAction) [lifeBag[0], lifeBag[1]] = [lifeBag[1], lifeBag[0]];
    }
    return (lastLifeAction = lifeBag.shift());
  }

  function ensureLife() {
    if (!lifeTimer && !sequenceTimer && !curiosityTimer) scheduleLife();
  }

  function scheduleLife(delay = 2600 + Math.random() * 1400) {
    clearTimeout(lifeTimer);
    lifeTimer = 0;
    if (!motion || !isAwakeMode() || document.hidden || movement || requested || homeReturn || !menu.hidden || sequenceTimer || curiosityTimer) return;
    lifeTimer = setTimeout(() => {
      lifeTimer = 0;
      if (!motion || !isAwakeMode() || document.hidden || movement || requested || homeReturn || !menu.hidden) return;
      if (performance.now() < interactionUntil || (mode === 'follow' && (pendingPointer || performance.now() - lastPointerAt < 750))) { scheduleLife(900); return; }
      const action = nextLifeAction(), steps = LIFE_ACTIONS[action];
      interactionUntil = performance.now() + steps.reduce((sum, step) => sum + step[1], 0);
      sequence(steps, () => finishInteraction(2800 + Math.random() * 2200));
      if (action === 'look') lookAtPointer();
    }, delay);
  }

  function restAtGoal(done, previousAction = actor.dataset.action) {
    if (mode === 'sleep' && perch === home) {
      const seated = ['sit', 'blink', 'curious', 'affection'].includes(previousAction);
      const steps = [...(seated ? [['rise', 220]] : []), ['stand', 140], ['drowsy', 550]];
      sequence(steps, () => { pose('sleep'); draw(); if (done) done(); }, true);
    } else {
      sequence([['stand', 180], ['rise', 220]], () => { pose('idle'); scheduleLife(); if (done) done(); });
    }
  }

  function anchor(el, f = .5, edge = el === home ? 'rest' : 'top') {
    return { el, f, edge };
  }

  function spot(el, f = .5, edge = el === home ? 'rest' : 'top') {
    const cushion = el === home ? home.querySelector('[data-pet-rest-surface]') : null;
    const artSurface = edge === 'art-bottom' ? el.querySelector('[data-pet-art-surface]') : null;
    const r = (cushion || artSurface || el).getBoundingClientRect();
    const half = size * .36 + 4;
    return {
      x: Math.max(half + 5, Math.min(innerWidth - half - 5, r.left + r.width * (cushion ? .5 : f))),
      // Coordinates stay attached to the real page surface, including on scroll.
      // Clamping Y to the viewport previously made the cat hover at the top edge.
      y: cushion ? r.top + r.height * .55 : edge === 'bottom' || edge === 'art-bottom' ? r.bottom - 2 : r.top - 2
    };
  }

  const CONTROL_SELECTOR = 'button,a,input,select,textarea,label,summary,[role="button"],[role="link"],[role="switch"],[role="checkbox"],[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
  const LANDING_SELECTOR = CONTROL_SELECTOR + ',h1,h2,h3,.section-subtitle,.hero-copy,.eyebrow,.hero-footnote,.card-body,.art-caption,.art-tag,.art-number,.quickbar-tips,.site-footer>span,[data-pet-obstacle]';

  function exposed(el) {
    // Closed details can retain measurable descendant boxes. Those hidden
    // resources must be neither stepping stones nor invisible obstacles.
    return !el.closest?.('[hidden],[inert],details:not([open]) > :not(summary)');
  }

  function obstacleRectangles(node) {
    const box = node.getBoundingClientRect();
    // Text blocks often span an entire layout column even when their words
    // occupy only a short line. Protect the painted text, not that empty width.
    // Controls and media retain their complete boxes, including large links.
    if (!node.matches?.('p,h1,h2,h3,strong,small') || node.matches?.(CONTROL_SELECTOR)
      || node.querySelector('button,input,select,textarea,img,svg,video,canvas')
      || typeof document.createRange !== 'function') return [box];
    try {
      const range = document.createRange();
      range.selectNodeContents(node);
      // A clamped title can still expose ranges for its hidden lines. Clip
      // every fragment to the visible block so those lines cannot block paths.
      const rectangles = [...range.getClientRects()].map(rect => {
        const left = Math.max(box.left, rect.left), right = Math.min(box.right, rect.right);
        const top = Math.max(box.top, rect.top), bottom = Math.min(box.bottom, rect.bottom);
        return { left, right, top, bottom, width: right - left, height: bottom - top };
      }).filter(rect => rect.width > 0 && rect.height > 0);
      range.detach?.();
      return rectangles;
    } catch (_) { return [box]; }
  }

  function obstacleEntries(selector) {
    return all(selector)
      // The cushion remains a legal destination through candidates(home), but
      // its button must block body space on other ledges so it stays clickable.
      .filter(node => !layer.contains(node) && exposed(node))
      // Hit testing always keeps the full interactive area. Text fragments
      // affect only landing/walking safety, never the website's click targets.
      .flatMap(node => (selector === LANDING_SELECTOR ? obstacleRectangles(node) : [node.getBoundingClientRect()])
        .map(rect => ({ node, rect })))
      .filter(({ rect }) => rect.width && rect.height);
  }

  function landingObstacles(ignoreHome = false) {
    return obstacleEntries(LANDING_SELECTOR)
      .filter(({ node }) => !node.hasAttribute('data-pet-cover') && !(ignoreHome && (node === home || home.contains(node))))
      .map(({ rect }) => rect);
  }

  function overlaps(a, b) {
    return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
  }

  function refreshControlBounds() {
    controlBounds = obstacleEntries(CONTROL_SELECTOR);
  }

  function homeObscuredAt(point) {
    const body = { left: point.x - size * .47, right: point.x + size * .47, top: point.y - size * .94, bottom: point.y + 2 };
    return body.top < 4 || body.bottom > innerHeight || controlBounds.some(({ node, rect }) =>
      !node.hasAttribute('data-pet-cover') && node !== home && !home.contains(node) && overlaps(body, rect));
  }

  function syncControlSafety() {
    const feet = y - lift;
    const body = { left: x - size * .47, right: x + size * .47, top: feet - size * .94, bottom: feet + 2 };
    const homeBounds = !movement && !requested && perch === home ? controlBounds.find(({ node }) => node === home)?.rect : null;
    const touchBottom = homeBounds ? Math.max(0, Math.min(size * .86, feet - homeBounds.top + 3)) : 0;
    touch.style.bottom = touchBottom + 'px';
    actor.style.setProperty('--pet-touch-inset', touchBottom + 'px');
    // The picture lives inside the touch button. Preserve its original box as
    // the hit target is shortened, rather than compressing the cat.
    art.style.top = (-size * .88 * .14) + 'px';
    art.style.bottom = -touchBottom + 'px';
    const hit = { left: x - size * .36, right: x + size * .36, top: feet - size * .88, bottom: feet - touchBottom };
    const overlapsControl = controlBounds.some(({ node, rect }) => !node.hasAttribute('data-pet-cover')
      && !(perch === home && !movement && (node === home || home.contains(node))) && overlaps(body, rect));
    // Keep an obscured/offscreen cushion as the logical destination without
    // clamping a resting cat onto a sticky header or another website control.
    const homeObscured = !movement && !requested && perch === home && homeObscuredAt({ x, y: feet });
    actor.dataset.homeObscured = shadow.dataset.homeObscured = String(homeObscured);
    const clickThrough = mode === 'hidden' || document.hidden || homeObscured || Boolean(movement || requested || homeReturn)
      || controlBounds.some(({ rect }) => overlaps(hit, rect));
    actor.dataset.controlsOverlap = shadow.dataset.controlsOverlap = String(overlapsControl);
    actor.dataset.clickThrough = String(clickThrough);
    // Inline hit testing is intentional: movement stays click-through even if
    // this controller is loaded with an older theme stylesheet.
    touch.style.pointerEvents = clickThrough ? 'none' : 'auto';
    touch.tabIndex = clickThrough ? -1 : 0;
    touch.disabled = clickThrough;
    if (clickThrough && pointerStart) {
      clearTimeout(holdTimer);
      pointerStart = null;
      dismissed = true;
    }
    if (!bubble.hidden && bubbleSize) {
      const bottom = feet - size * 1.05;
      const box = { left: x - bubbleSize.width / 2, right: x + bubbleSize.width / 2, top: bottom - bubbleSize.height, bottom };
      if (box.left < 8 || box.right > innerWidth - 8 || box.top < 8
        || controlBounds.some(({ rect }) => overlaps(box, rect))) bubble.hidden = true;
    }
  }

  function queueSafetyRefresh() {
    if (safetyRefreshTimer || document.hidden || mode === 'hidden') return;
    // Coalesce external DOM changes; no permanent animation or polling loop.
    safetyRefreshTimer = setTimeout(() => {
      safetyRefreshTimer = 0;
      if (document.hidden || mode === 'hidden') return;
      refreshControlBounds();
      syncControlSafety();
    }, 80);
  }

  function unobstructed(p, obstacles, allowPartial = false) {
    if (!allowPartial && (p.y < size * .88 + 4 || p.y > innerHeight - 6)) return false;
    const half = size * .34 + 4;
    const box = { left: p.x - half, right: p.x + half, top: p.y - size * .84, bottom: p.y - 3 };
    return obstacles.every(r => box.right <= r.left || box.left >= r.right || box.bottom <= r.top || box.top >= r.bottom);
  }

  function surfaces() {
    const result = [anchor(home)];
    for (const el of all('[data-perch],.site-footer')) {
      if (!visible(el)) continue;
      result.push(anchor(el));
      if (el.querySelector('[data-pet-art-surface]')) result.push(anchor(el, .5, 'art-bottom'));
      else if (el.hasAttribute('data-pet-bottom-perch')) result.push(anchor(el, .5, 'bottom'));
    }
    return result;
  }

  function candidates(pointerX = x) {
    const obstacles = landingObstacles(), homeObstacles = landingObstacles(true), result = [];
    for (const base of surfaces()) {
      const source = base.edge === 'art-bottom' ? base.el.querySelector('[data-pet-art-surface]') : base.el;
      const r = source.getBoundingClientRect();
      if (r.width < 55 || r.height <= 0) continue;
      const margin = Math.min(.45, (size * .34 + 5) / r.width);
      const preferred = Math.max(margin, Math.min(1 - margin, (pointerX - r.left) / r.width));
      const fractions = base.el === home ? [.5] : [preferred, margin, 1 - margin, .25, .5, .75];
      // Wider ledges get intermediate footholds, so a long route can be split.
      for (let pixel = r.left + 160; pixel < r.right - 50; pixel += 160) fractions.push((pixel - r.left) / r.width);
      const seen = new Set();
      for (const raw of fractions) {
        const f = Math.max(margin, Math.min(1 - margin, raw));
        const a = anchor(base.el, f, base.edge), p = spot(a.el, a.f, a.edge);
        const key = Math.round(p.x) + ':' + Math.round(p.y);
        if (!seen.has(key) && (base.el === home ? p.y >= size * .88 && p.y < innerHeight && !homeObscuredAt(p) && unobstructed(p, homeObstacles) : unobstructed(p, obstacles))) {
          result.push({ ...a, ...p });
          seen.add(key);
        }
      }
    }
    return result;
  }

  function sameSurface(a, b) {
    return a.el === b.el && a.edge === b.edge;
  }

  function bestAnchor(event, requireRoute = false) {
    const points = candidates(event.clientX);
    const paths = requireRoute ? navigationPaths(points) : null;
    let best = null, bestScore = Infinity;
    for (let index = 0; index < points.length; index++) {
      const point = points[index];
      if (paths && !Number.isFinite(paths.costs[index + 1])) continue;
      const hit = point.el === event.target || point.el.contains(event.target);
      // Score the actual collision-tested point, not the rejected preferred X.
      const score = Math.hypot(point.x - event.clientX, (point.y - event.clientY) * 1.12) - (hit ? 48 : 0);
      if (score < bestScore) { best = point; bestScore = score; }
    }
    return bestScore < 460 ? best : null;
  }

  function jumpProfile(from, to) {
    const dy = to.y - from.y, dx = to.x - from.x;
    const apex = Math.max(48, -dy + 48);
    const minimum = Math.sqrt(2 * apex / PHYSICS.gravity) + Math.sqrt(2 * (apex + dy) / PHYSICS.gravity);
    const duration = Math.max(minimum, Math.abs(dx) / PHYSICS.jumpSpeed);
    const upSpeed = .5 * PHYSICS.gravity * duration - dy / duration;
    return { duration, top: from.y - upSpeed * upSpeed / (2 * PHYSICS.gravity) };
  }

  function navigationPaths(destinations) {
    const lockedStep = movement && ['crouch', 'push', 'air', 'land', 'recover'].includes(movement.phase);
    const current = lockedStep ? { ...movement.target, ...spot(movement.target.el, movement.target.f, movement.target.edge) }
      : { el: perch, f: fraction, edge: perchEdge, x, y };
    const points = [current, ...destinations];
    const costs = points.map(() => Infinity), previous = points.map(() => -1), visited = new Set();
    const obstacles = landingObstacles();
    costs[0] = 0;
    // A small graph of visible safe ledges prevents a single jump across a page.
    for (let count = 0; count < points.length; count++) {
      let idx = -1;
      for (let i = 0; i < points.length; i++) if (!visited.has(i) && (idx < 0 || costs[i] < costs[idx])) idx = i;
      if (idx < 0 || !Number.isFinite(costs[idx])) break;
      visited.add(idx);
      for (let j = 1; j < points.length; j++) {
        if (visited.has(j) || j === idx) continue;
        const dx = points[j].x - points[idx].x, dy = points[j].y - points[idx].y;
        const distance = Math.hypot(dx, dy);
        if (distance > PHYSICS.maxSpan || dy < -PHYSICS.maxRise || dy > PHYSICS.maxDrop) continue;
        const walk = sameSurface(points[idx], points[j]) && Math.abs(dy) < 4 && Math.abs(dx) <= 185
          && clearWalk(points[idx].x, points[j].x, points[idx].y, obstacles);
        // Check the entire arc's headroom before choosing a jump. High ledges
        // remain usable by walking through nearby footholds instead of leaping
        // beyond the viewport and disappearing above the page.
        if (!walk && jumpProfile(points[idx], points[j]).top < size * .88 + 4) continue;
        const cost = costs[idx] + distance + (sameSurface(points[idx], points[j]) && Math.abs(dy) < 4 ? 10 : 45);
        if (cost < costs[j]) { costs[j] = cost; previous[j] = idx; }
      }
    }
    return { points, costs, previous };
  }

  function nextWaypoint(goal) {
    const target = { ...goal, ...spot(goal.el, goal.f, goal.edge) };
    if (!unobstructed(target, landingObstacles(goal.el === home))) return null;
    const { points, previous } = navigationPaths([target, ...candidates(target.x)]);
    if (previous[1] < 0) return null;
    let step = 1;
    while (previous[step] > 0) step = previous[step];
    return points[step];
  }

  function clearWalk(fromX, toX, planeY, obstacles = landingObstacles()) {
    const half = size * .34 + 4;
    const box = { left: Math.min(fromX, toX) - half, right: Math.max(fromX, toX) + half, top: planeY - size * .84, bottom: planeY - 3 };
    return obstacles.every(r => box.right <= r.left || box.left >= r.right || box.bottom <= r.top || box.top >= r.bottom);
  }

  function syncVisualMotion(now = performance.now()) {
    const walking = motion && !document.hidden && mode !== 'hidden'
      && actor.dataset.motion === 'walk' && movement?.phase === 'walk';
    const speed = walking ? Math.abs(movement.vx || 0) : 0;
    // Stride is accumulated real foot travel, never a timer or a reset phase.
    // A continuous rig can keep its gait in step with actual movement at any
    // frame rate; legacy sprite renderers may omit this optional interface.
    visual?.setMotion?.({ speed, stride, moving: walking && speed > .01, now });
  }

  function draw(now = performance.now()) {
    syncVisualMotion(now);
    syncControlSafety();
    actor.style.transform = 'translate3d(' + (x - size / 2) + 'px,' + (y - size - lift) + 'px,0)';
    let floor = y, height = lift, supported = true;
    if (movement?.phase === 'air') {
      const foot = y - lift, m = movement;
      const targetSurface = m.target.edge === 'art-bottom' ? m.target.el.querySelector('[data-pet-art-surface]') : m.target.el;
      const r = targetSurface.getBoundingClientRect();
      const sourceSurface = m.source.edge === 'art-bottom' ? m.source.el.querySelector('[data-pet-art-surface]') : m.source.el;
      const sr = sourceSurface.getBoundingClientRect();
      if (x >= r.left && x <= r.right && foot <= m.ty + 3) floor = m.ty;
      else if (x >= sr.left && x <= sr.right && foot <= m.sy + 3) floor = m.sy;
      else supported = false;
      height = Math.max(0, floor - foot);
    }
    shadow.style.transform = 'translate3d(' + (x - 27) + 'px,' + (floor - 3) + 'px,0) scale(' + Math.max(.45, 1 - height / 300) + ')';
    shadow.style.opacity = String(supported ? Math.max(.04, .4 - height / 600) : 0);
  }

  function bubbleText(text) {
    clearTimeout(bubbleTimer);
    bubble.textContent = text;
    bubble.hidden = false;
    const bounds = bubble.getBoundingClientRect();
    bubbleSize = { width: bounds.width, height: bounds.height };
    syncControlSafety();
    bubbleTimer = setTimeout(() => { bubble.hidden = true; }, 1400);
  }

  function requestFrame() {
    if (!raf && !inFrame && !document.hidden && mode !== 'hidden') raf = requestAnimationFrame(frame);
  }

  function cancelTravel() {
    cancelHomeReturn();
    cancelLife();
    clearTimeout(resumeTimer);
    resumeTimer = 0;
    cancelAnimationFrame(raf);
    raf = 0;
    movement = requested = pendingPointer = null;
    deferredHappy = false;
    deferredAction = null;
    actor.dataset.motion = 'idle';
    syncVisualMotion();
    syncControlSafety();
  }

  function cancelHomeReturn() {
    homeReturnGeneration++;
    clearTimeout(homeReturnTimer);
    homeReturnTimer = 0;
    homeReturn = null;
    delete actor.dataset.homeReturn;
    delete shadow.dataset.homeReturn;
  }

  function recallHome(done) {
    // beginNext calls this only while grounded. An existing physical jump
    // lands on its locked target before an unreachable home uses this fallback.
    const previousAction = actor.dataset.action;
    cancelTravel();
    clearTimeout(reactionTimer);
    actor.classList.remove('is-happy');
    bubble.hidden = true;
    const generation = ++homeReturnGeneration;
    homeReturn = { phase: 'out', done };
    actor.dataset.homeReturn = shadow.dataset.homeReturn = 'out';
    syncControlSafety();
    // Commit one whole-actor opacity transition, without changing a visible
    // sprite crop or its physical coordinates. CSS fades for 140 ms.
    void actor.offsetWidth;
    homeReturnTimer = setTimeout(() => {
      homeReturnTimer = 0;
      if (generation !== homeReturnGeneration || !homeReturn || document.hidden || mode === 'hidden') return;
      refreshControlBounds();
      settle(home, .5, 'rest', 'stand');
      homeReturn.phase = 'in';
      actor.dataset.homeReturn = shadow.dataset.homeReturn = 'in';
      syncControlSafety();
      homeReturnTimer = setTimeout(() => {
        homeReturnTimer = 0;
        if (generation !== homeReturnGeneration || !homeReturn || document.hidden || mode === 'hidden') return;
        cancelHomeReturn();
        syncControlSafety();
        restAtGoal(done, previousAction);
        note(mode === 'sleep' ? '屿仔已回到小窝休息' : '屿仔已回到小窝');
        notify(actor.dataset.homeObscured === 'true'
          ? '已回到小窝；滚动到小窝附近，就能看到它'
          : mode === 'sleep' ? '已回到小窝休息' : '已回到小窝');
      }, 180);
    }, 180);
  }

  function closeMenu(returnFocus = false) {
    const wasOpen = !menu.hidden;
    menu.hidden = true;
    if (returnFocus && wasOpen && !actor.hidden) (touch.disabled ? home : touch).focus({ preventScroll: true });
    if (wasOpen) scheduleLife();
  }

  function visible(el) {
    if (!el?.isConnected || !exposed(el)) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function settle(el, f = .5, edge = el === home ? 'rest' : 'top', restingPose) {
    cancelLife();
    perch = el;
    fraction = f;
    perchEdge = edge;
    const point = spot(el, f, edge);
    x = point.x;
    y = point.y;
    lift = 0;
    actor.dataset.motion = 'idle';
    draw();
    pose(restingPose || (mode === 'sleep' && el === home ? 'sleep' : 'idle'));
    if (!restingPose) scheduleLife();
  }

  function finishTravel() {
    const target = mode === 'sleep' || mode === 'nest' ? anchor(home) : requested || movement?.target || anchor(perch, fraction, perchEdge);
    cancelTravel();
    clearTimeout(reactionTimer);
    actor.classList.remove('is-happy');
    settle(visible(target.el) ? target.el : home, target.f, visible(target.el) ? target.edge : 'rest');
  }

  function holdPosition(duration = 380, preservePose = false) {
    pendingPointer = null;
    interactionUntil = performance.now() + duration;
    // Never freeze a cat in mid-air. Finish the fixed arc and then pause.
    if (movement?.phase === 'air' || movement?.phase === 'push' || movement?.phase === 'crouch') {
      requested = { ...movement.target };
      return;
    }
    if (movement?.phase === 'walk' || (movement?.phase === 'turn' && movement.afterTurn === 'walk')) {
      const r = perch.getBoundingClientRect();
      fraction = Math.max(0, Math.min(1, (x - r.left) / r.width));
    }
    const standing = ['walk', 'stand', 'rise', 'land', 'recover'].includes(actor.dataset.pose);
    cancelTravel();
    lift = 0;
    draw();
    if (mode !== 'sleep' && !preservePose) {
      if (standing) sequence([['stand', 120], ['rise', 200]], () => { pose('idle'); scheduleLife(); });
      else { pose('idle'); scheduleLife(); }
    }
  }

  function movementPose(phase) {
    actor.dataset.motion = phase;
    pose(phase === 'air' ? 'jump' : phase);
  }

  function beginNext(now = performance.now()) {
    if (movement || !requested) return;
    if (!visible(requested.el)) { requested = null; pose('idle'); scheduleLife(); return; }
    const target = spot(requested.el, requested.f, requested.edge);
    if (Math.hypot(target.x - x, target.y - y) < 1) {
      const done = requested.done;
      const previousAction = actor.dataset.action;
      settle(requested.el, requested.f, requested.edge, actor.dataset.pose);
      requested = null;
      restAtGoal(done, previousAction);
      syncControlSafety();
      return;
    }
    const step = nextWaypoint(requested);
    if (!step) {
      const returningHome = requested.el === home;
      const done = requested.done;
      requested = null;
      movementPose('idle');
      if (returningHome) {
        recallHome(done);
        return;
      }
      scheduleLife();
      syncControlSafety();
      return;
    }
    const dx = step.x - x, dy = step.y - y;
    const walk = sameSurface(anchor(perch, fraction, perchEdge), step) && Math.abs(dy) < 4 && Math.abs(dx) <= 185 && clearWalk(x, step.x, y);
    clearTimeout(reactionTimer);
    actor.classList.remove('is-happy');
    const standing = ['stand', 'walk', 'land', 'recover'].includes(actor.dataset.pose);
    const nextPhase = walk ? 'walk' : 'crouch';
    const turnTo = Math.abs(dx) > 8 ? (dx > 0 ? 1 : -1) : facing;
    const initialPhase = standing ? (turnTo !== facing ? 'turn' : nextPhase) : 'rise';
    movement = { phase: initialPhase, turnTo, afterTurn: nextPhase, nextPhase, source: anchor(perch, fraction, perchEdge), target: anchor(step.el, step.f, step.edge), sx: x, sy: y, tx: step.x, ty: step.y, started: now, last: now, vx: 0 };
    movementPose(movement.phase === 'turn' ? 'stand' : movement.phase);
    actor.dataset.motion = movement.phase;
    syncControlSafety();
  }

  function travel(el, f = .5, done, edge = el === home ? 'rest' : 'top') {
    if (!visible(el) || mode === 'hidden' || (mode === 'nest' && el !== home)) return;
    if (el === home) {
      // A deliberate home command replaces earlier petting/action requests,
      // while the already-airborne physical step remains locked until landing.
      deferredHappy = false;
      deferredAction = null;
      pendingPointer = null;
    }
    refreshControlBounds();
    const goal = anchor(el, f, edge), point = spot(el, f, edge);
    if (!motion || document.hidden) {
      cancelTravel();
      settle(el, f, edge);
      if (done) done();
      return;
    }
    cancelLife();
    requested = { ...goal, done };
    // Walk goals may move along the same ledge, with acceleration/deceleration.
    // Airborne goals remain fixed; the latest request runs after landing.
    if (movement?.phase === 'walk' && sameSurface(movement.target, goal) && Math.abs(point.x - x) <= 185 && clearWalk(x, point.x, y)) {
      movement.target = goal;
      movement.tx = point.x;
    }
    beginNext();
    requestFrame();
  }

  function completeStep(now) {
    const target = movement.target;
    settle(target.el, target.f, target.edge, 'stand');
    movement = null;
    if (deferredAction) { const action = deferredAction; deferredAction = null; requested = null; performAction(action); return; }
    if (deferredHappy) { deferredHappy = false; requested = null; happy(); return; }
    if (requested) beginNext(now);
    else restAtGoal();
    syncControlSafety();
  }

  function frame(now) {
    raf = 0;
    if (document.hidden || mode === 'hidden') { cancelTravel(); return; }
    inFrame = true;
    if (pendingPointer && now >= interactionUntil && now - lastChoice >= PHYSICS.choiceDelay) {
      const point = pendingPointer;
      pendingPointer = null;
      lastChoice = now;
      if (mode === 'follow' && menu.hidden && now >= interactionUntil) choose(point);
    }
    if (movement) {
      const m = movement;
      if (!visible(m.target.el)) {
        finishTravel();
      } else {
        // A busy visible page is not a request to skip the route. Discard the
        // stalled wall-clock time while keeping this step and its velocity.
        // Background-tab handling remains explicit in visibilitychange.
        if (now - m.last > 250) m.started += now - m.last - 40;
        const dt = Math.max(.001, Math.min(.04, (now - m.last) / 1000));
        m.last = now;
        if (m.phase === 'turn') {
          // Facing belongs to each sprite layer. Turn while grounded and blend
          // the old/new silhouettes instead of flattening the whole cat to zero.
          if (now - m.started >= 120 && facing !== m.turnTo) { facing = m.turnTo; pose('stand'); }
          if (now - m.started >= 270) { m.phase = m.afterTurn; m.started = now; m.vx = 0; movementPose(m.phase); }
        } else if (m.phase === 'rise' || m.phase === 'stand') {
          const duration = m.phase === 'rise' ? PHYSICS.riseMs : PHYSICS.standMs;
          if (now - m.started >= duration) {
            m.phase = m.phase === 'rise' ? 'stand' : (m.turnTo !== facing ? 'turn' : m.nextPhase);
            m.started = now;
            movementPose(m.phase === 'turn' ? 'stand' : m.phase);
            actor.dataset.motion = m.phase;
          }
        } else if (m.phase === 'walk') {
          const remaining = m.tx - x;
          const reversing = Math.abs(remaining) > 8 && Math.sign(remaining) !== facing;
          const wanted = reversing ? 0 : Math.sign(remaining) * Math.min(PHYSICS.walkSpeed, Math.sqrt(2 * PHYSICS.acceleration * Math.abs(remaining)));
          const oldX = x;
          m.vx += Math.max(-PHYSICS.acceleration * dt, Math.min(PHYSICS.acceleration * dt, wanted - m.vx));
          const delta = m.vx * dt;
          // Once this integration step reaches the foot target, consume the
          // remaining velocity too. Keeping velocity after clamping X let the
          // next zero-remaining frame overshoot and trigger a spurious U-turn.
          const arrived = Math.abs(remaining) < .8
            || (Math.sign(delta) === Math.sign(remaining) && Math.abs(delta) >= Math.abs(remaining));
          if (arrived) { x = m.tx; m.vx = 0; }
          else x += delta;
          stride += Math.abs(x - oldX);
          const surface = perchEdge === 'art-bottom' ? perch.querySelector('[data-pet-art-surface]') : perch;
          const surfaceBounds = surface.getBoundingClientRect();
          if (surfaceBounds.width) fraction = Math.max(0, Math.min(1, (x - surfaceBounds.left) / surfaceBounds.width));
          actor.dataset.step = String(Math.floor(stride / 11) % 4);
          if (arrived) completeStep(now);
          else if (reversing && Math.abs(m.vx) < 12) {
            m.phase = 'turn'; m.turnTo = Math.sign(remaining); m.afterTurn = 'walk'; m.started = now;
            m.vx = 0; movementPose('stand'); actor.dataset.motion = 'turn';
          }
        } else if (m.phase === 'crouch') {
          if (now - m.started >= PHYSICS.crouchMs) {
            m.phase = 'push';
            m.started = now;
            movementPose('push');
          }
        } else if (m.phase === 'push') {
          if (now - m.started >= PHYSICS.pushMs) {
            m.duration = jumpProfile({ x: m.sx, y: m.sy }, { x: m.tx, y: m.ty }).duration;
            m.phase = 'air';
            m.started = now;
            movementPose('air');
          }
        } else if (m.phase === 'air') {
          const t = Math.min(m.duration, (now - m.started) / 1000), u = t / m.duration;
          x = m.sx + (m.tx - m.sx) * u;
          y = m.sy + (m.ty - m.sy) * u;
          // y - lift has a constant downward acceleration of gravity.
          lift = .5 * PHYSICS.gravity * t * (m.duration - t);
          pose('jump', u > .73 ? 'reach' : 'air');
          if (u >= 1) {
            x = m.tx; y = m.ty; lift = 0;
            perch = m.target.el; fraction = m.target.f; perchEdge = m.target.edge;
            m.phase = 'land'; m.started = now;
            movementPose('land');
          }
        } else if (m.phase === 'land' && now - m.started >= PHYSICS.landMs) {
          m.phase = 'recover'; m.started = now; movementPose('recover');
        } else if (m.phase === 'recover' && now - m.started >= PHYSICS.recoverMs) completeStep(now);
        draw(now);
      }
    }
    inFrame = false;
    if (movement || (pendingPointer && now >= interactionUntil)) requestFrame();
    else if (pendingPointer) resumeFollow();
  }

  function setMode(value) {
    let next = ['nest', 'sleep', 'hidden'].includes(value) ? value : 'follow';
    if (!mobile.matches && next === 'nest') next = 'sleep';
    if (mobile.matches && next === 'follow' && !mobileFollowEnabled) next = 'nest';
    if (mobile.matches && next !== 'follow') mobileFollowEnabled = false;
    const airborne = movement?.phase === 'air' || movement?.phase === 'push' || movement?.phase === 'crouch';
    if (!airborne || next === 'hidden' || (mobile.matches && (next === 'nest' || next === 'sleep'))) cancelTravel();
    else pendingPointer = null;
    closeMenu();
    clearTimeout(reactionTimer);
    actor.classList.remove('is-happy');
    interactionUntil = 0;
    if (mode !== next) lifeBag = [];
    mode = next;
    persist();
    update();
    if (mode === 'hidden') {
      clearTimeout(safetyRefreshTimer);
      safetyRefreshTimer = 0;
      cancelLife();
      bubble.hidden = true;
      note('屿仔已隐藏，点小窝就能叫它回来');
      return;
    }
    if (mode === 'nest') {
      settle(home, .5);
      note('伙伴在窝里玩耍，选择「跟随」后再一起逛');
      return;
    }
    if (mode === 'sleep') {
      if (mobile.matches) {
        settle(home, .5, 'rest', 'sleep');
        note('伙伴在窝里睡觉，点一下唤醒后继续玩耍');
        return;
      }
      note('回窝休息，点击小窝就能唤醒');
      travel(home, .5, () => { pose('sleep'); draw(); });
      return;
    }
    if (!movement) { lift = 0; pose('idle'); draw(); scheduleLife(); }
    note('近处慢慢走，远处蓄力跳；上下移动鼠标也能跟随');
  }

  function resumeFollow() {
    clearTimeout(resumeTimer);
    resumeTimer = 0;
    if (!pendingPointer || !motion || mode !== 'follow' || homeReturn || !menu.hidden || document.hidden) return;
    const wait = interactionUntil - performance.now();
    if (wait > 0) resumeTimer = setTimeout(() => { resumeTimer = 0; resumeFollow(); }, wait);
    else requestFrame();
  }

  function finishInteraction(delay = 3200) {
    interactionUntil = 0;
    clearGaze();
    if (!isAwakeMode()) return;
    if (mode === 'nest') {
      pendingPointer = null;
      pose('idle');
      scheduleLife(delay);
      return;
    }
    // Keep new pointer intent through wake/petting. No second mouse movement is
    // required after the finite reaction finishes.
    if (pendingPointer) {
      const point = pendingPointer;
      pendingPointer = null;
      choose(point);
      if (movement || requested) return;
    }
    pose('idle');
    scheduleLife(delay);
  }

  function performAction(action) {
    if (action === 'follow') { mobileFollowEnabled = true; setMode('follow'); return; }
    if (action === 'show' || action === 'summon') { setMode(mobile.matches ? 'nest' : 'follow'); return; }
    if (action === 'nest' || action === 'sleep' || action === 'hidden') { setMode(action); return; }
    if (mobile.matches && mode !== 'follow' && (action === 'affection' || LIFE_ACTIONS[action])) {
      if (mode !== 'nest') setMode('nest');
    }
    if (action === 'affection') { closeMenu(); if (mode === 'hidden') setMode('follow'); happy(); return; }
    const steps = LIFE_ACTIONS[action];
    if (!steps) return;
    closeMenu();
    if (movement && ['air', 'push', 'crouch'].includes(movement.phase)) {
      holdPosition(0, true);
      deferredAction = action;
      return;
    }
    if (!isAwakeMode()) { mode = 'follow'; lifeBag = []; persist(); update(); }
    holdPosition(steps.reduce((sum, step) => sum + step[1], 0), true);
    note({ groom: '屿仔正在舔爪洗脸', stretch: '屿仔正在伸懒腰', curious: '屿仔凑近闻了闻', look: mobile.matches ? '屿仔正在抬头看看' : '屿仔正在好奇地看着鼠标', blink: '屿仔向你眨眨眼' }[action]);
    sequence(steps, () => finishInteraction(6500));
    if (action === 'look') lookAtPointer();
  }

  function happy() {
    if (mode === 'hidden') return;
    if (movement?.phase === 'air' || movement?.phase === 'push' || movement?.phase === 'crouch') { deferredHappy = true; holdPosition(1000); return; }
    if (mode === 'sleep') { wake(); return; }
    holdPosition(1050, true);
    clearTimeout(reactionTimer);
    actor.classList.add('is-happy');
    note('摸头成功，屿仔很开心');
    bubbleText('喜欢你来找我');
    const heart = document.createElement('span');
    heart.className = 'pet-heart';
    heart.textContent = '♥';
    heart.style.left = (x + size * .3) + 'px';
    heart.style.top = (y - size * .7) + 'px';
    layer.appendChild(heart);
    setTimeout(() => heart.remove(), 850);
    const finishHappy = () => {
      actor.classList.remove('is-happy');
      finishInteraction();
    };
    if (!motion) { pose('happy'); reactionTimer = setTimeout(finishHappy, 800); }
    else sequence([['happy', 960]], finishHappy);
  }

  function wake() {
    if (mobile.matches) { setMode('nest'); performAction('stretch'); return; }
    // Clicking the cushion again cancels the return-home intention, not the
    // physical step. A cat already in flight finishes its fixed arc first.
    if (movement && ['air', 'push', 'crouch'].includes(movement.phase)) {
      mode = 'follow';
      persist();
      update();
      closeMenu();
      clearTimeout(reactionTimer);
      actor.classList.remove('is-happy');
      requested = { ...movement.target };
      pendingPointer = null;
      deferredHappy = false;
      deferredAction = 'stretch';
      interactionUntil = 0;
      note('屿仔听见啦，先落稳再伸个懒腰');
      return;
    }
    holdPosition(0, true);
    clearTimeout(reactionTimer);
    actor.classList.remove('is-happy');
    closeMenu();
    mode = 'follow'; persist(); update();
    const inNest = perch === home;
    if (inNest) settle(home, .5, 'rest', 'drowsy');
    else { lift = 0; pose('stand'); draw(); }
    const steps = [...(inNest ? [['drowsy', 250]] : []), ...LIFE_ACTIONS.stretch];
    interactionUntil = performance.now() + steps.reduce((sum, step) => sum + step[1], 0);
    note('屿仔醒啦，先伸个懒腰');
    sequence(steps, () => finishInteraction());
  }

  function openMenu() {
    holdPosition(0);
    cancelLife();
    clearTimeout(reactionTimer);
    actor.classList.remove('is-happy');
    if (mobile.matches && mode === 'sleep') { pose('sleep'); draw(); }
    menu.hidden = false;
    let safeTop = 8;
    if (mobile.matches) {
      // The companion stays below site navigation in the stacking order. Keep
      // its menu below visible header/admin controls so taps reach its items.
      for (const node of all('.by-header,#wpadminbar')) {
        const rect = node.getBoundingClientRect();
        if (rect.width && rect.height && rect.bottom > 0 && rect.top < innerHeight) {
          safeTop = Math.max(safeTop, rect.bottom + 8);
        }
      }
    }
    menu.style.maxHeight = mobile.matches ? Math.max(40, innerHeight - safeTop - 8) + 'px' : '';
    menu.style.overflowY = mobile.matches ? 'auto' : '';
    const bounds = menu.getBoundingClientRect();
    const above = y - size - bounds.height - 8;
    let menuX = x - bounds.width / 2;
    let menuY = above;
    // A tall action menu should sit beside the cat when it cannot fit above.
    if (above < safeTop) {
      const left = x - size / 2 - bounds.width - 8;
      const right = x + size / 2 + 8;
      if (left >= 8) menuX = left;
      else if (right + bounds.width <= innerWidth - 8) menuX = right;
      menuY = y - size;
    }
    menu.style.left = Math.max(8, Math.min(innerWidth - bounds.width - 8, menuX)) + 'px';
    menu.style.top = Math.max(safeTop, Math.min(innerHeight - bounds.height - 8, menuY)) + 'px';
    menu.querySelector('button').focus({ preventScroll: true });
  }

  function choose(event) {
    if (mode !== 'follow' || homeReturn) { ensureLife(); return; }
    const target = event.target;
    if (!(target instanceof Element) || target.closest('input,select,textarea,.pet-menu,.pet-actor,[data-no-pet]')) { ensureLife(); return; }
    if ($('dialog[open]')) { ensureLife(); return; }
    const best = bestAnchor(event, true);
    if (!best) { ensureLife(); return; }
    const old = requested ? spot(requested.el, requested.f, requested.edge) : { x, y };
    if (Math.hypot(best.x - old.x, best.y - old.y) < PHYSICS.deadzone) { ensureLife(); return; }
    travel(best.el, best.f, undefined, best.edge);
  }

  function queuePointer(event) {
    if (latestPointer && latestPointer.target === event.target && Math.hypot(event.clientX - latestPointer.clientX, event.clientY - latestPointer.clientY) < 1.5) return;
    latestPointer = { target: event.target, clientX: event.clientX, clientY: event.clientY };
    lastPointerAt = performance.now();
    if (!motion || mode !== 'follow' || homeReturn || !menu.hidden || document.hidden) return;
    const distance = Math.hypot(event.clientX - x, event.clientY - (y - size * .55));
    const intentionalFar = distance >= 115 && !(event.target instanceof Element && event.target.closest('.pet-actor,.pet-menu'));
    if (actor.dataset.looking === 'true' && !intentionalFar) lookAtPointer();
    if (intentionalFar) { deferredAction = null; deferredHappy = false; }
    if (performance.now() < interactionUntil) {
      pendingPointer = latestPointer;
      // Deliberate distant movement wins over an idle performance, while an
      // airborne step still completes before the new route/action starts.
      if (intentionalFar) {
        cancelLife();
        clearTimeout(reactionTimer);
        actor.classList.remove('is-happy');
        deferredAction = null;
        interactionUntil = 0;
        if (!movement) pose('idle');
      }
      resumeFollow();
      return;
    }
    // Close attention is a pause and sniff, not another tiny route request.
    if (!movement && !requested && distance < 50) {
      pendingPointer = null;
      if (!curiosityTimer && !sequenceTimer && performance.now() - lastCurious > 4500) {
        clearTimeout(lifeTimer);
        lifeTimer = 0;
        curiosityTimer = setTimeout(() => {
          curiosityTimer = 0;
          if (!latestPointer || movement || mode !== 'follow' || !menu.hidden || document.hidden || !motion) { ensureLife(); return; }
          if (Math.hypot(latestPointer.clientX - x, latestPointer.clientY - (y - size * .55)) >= 50) { scheduleLife(); return; }
          lastCurious = performance.now();
          interactionUntil = lastCurious + 950;
          sequence(LIFE_ACTIONS.curious, () => finishInteraction());
          lookAtPointer();
        }, 450);
      }
      return;
    }
    clearTimeout(curiosityTimer);
    curiosityTimer = 0;
    ensureLife();
    pendingPointer = latestPointer;
    requestFrame();
  }

  document.addEventListener('pointermove', event => {
    if (pointerStart && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 12) {
      clearTimeout(holdTimer);
      pointerStart.moved = true;
    }
    if (event.pointerType !== 'touch') queuePointer(event);
  }, { passive: true });

  document.addEventListener('pointerup', event => {
    if (event.pointerType === 'touch' && !pointerStart?.moved) queuePointer(event);
  }, { passive: true });

  // The moving cat can cross a stationary cursor. Hover alone must not stop its
  // own route; intentional pointerdown/click still pauses it for petting.
  touch.addEventListener('click', () => {
    if (held || dismissed) { held = false; dismissed = false; return; }
    happy();
  });
  touch.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    held = false;
    dismissed = false;
    pointerStart = { x: event.clientX, y: event.clientY, moved: false };
    clearTimeout(holdTimer);
    if (mode === 'follow') holdPosition(550);
    if (event.pointerType === 'touch') holdTimer = setTimeout(() => { held = true; openMenu(); }, 480);
  });
  touch.addEventListener('pointerup', () => {
    clearTimeout(holdTimer);
    if (pointerStart?.moved) dismissed = true;
    pointerStart = null;
  });
  touch.addEventListener('pointercancel', () => {
    clearTimeout(holdTimer);
    pointerStart = null;
    held = false;
  });
  touch.addEventListener('contextmenu', event => { event.preventDefault(); clearTimeout(holdTimer); openMenu(); });
  touch.addEventListener('keydown', event => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); openMenu(); }
  });

  menu.addEventListener('click', event => {
    const button = event.target.closest('[data-pet-choice]');
    if (!button) return;
    closeMenu();
    performAction(button.dataset.petChoice);
    (actor.hidden || touch.disabled ? home : touch).focus({ preventScroll: true });
  });
  menu.addEventListener('keydown', event => {
    const buttons = [...menu.querySelectorAll('button')].filter(button => !button.hidden);
    const idx = buttons.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      buttons[(idx + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
    }
    if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); }
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.hidden && !menu.contains(event.target) && !actor.contains(event.target)) closeMenu();
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(true); });

  home.addEventListener('click', () => {
    if (mobile.matches) {
      if (mode === 'nest') openMenu();
      else if (mode === 'sleep') wake();
      else setMode('nest');
      return;
    }
    if (mode === 'nest') { openMenu(); return; }
    if (mode === 'sleep') wake();
    else if (mode === 'hidden') {
      setMode('follow');
      cancelTravel();
      settle(home, .5);
      happy();
    } else setMode('sleep');
  });
  all('#pet-dock [data-action]').forEach(button => button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'show' || action === 'summon') {
      if (mobile.matches) { setMode('nest'); return; }
      setMode('follow');
      travel(home, .5, happy);
    } else if (action === 'hide') setMode('hidden');
    else if (action === 'reset') {
      motion = !reduce.matches;
      setMode(mobile.matches ? 'nest' : 'follow');
      cancelTravel();
      settle(home, .5);
      note(mobile.matches ? '伙伴回窝玩耍，选择「跟随」后再一起逛' : '屿仔准备好了，一起逛逛吧');
    } else if (action === 'menu') openMenu();
    else performAction(action);
  }));
  window.addEventListener('pet:action', event => performAction(String(event.detail || '')));

  reduce.addEventListener('change', event => {
    motion = !event.matches;
    finishTravel();
    update();
    persist();
  });
  mobile.addEventListener('change', () => {
    mobileFollowEnabled = false;
    saved = readPreference();
    setMode(preferenceMode(saved));
    cancelTravel();
    settle(home, .5);
  });

  function reposition() {
    refreshControlBounds();
    const scrollY = window.scrollY || 0, delta = scrollY - lastScrollY;
    lastScrollY = scrollY;
    if (movement) {
      y -= delta;
      movement.sy -= delta;
      movement.ty -= delta;
      draw();
    } else {
      if (!visible(perch)) { perch = home; fraction = .5; perchEdge = 'rest'; }
      let p = spot(perch, fraction, perchEdge);
      // Do not relocate a cat merely because its head has scrolled past the
      // top edge. Wait until the entire body has left the viewport.
      const offscreen = p.y <= 0 || p.y - size >= innerHeight;
      const unsafe = perch === home
        ? homeObscuredAt(p) || !unobstructed(p, landingObstacles(true), true)
        : !unobstructed(p, landingObstacles(), true);
      if (mode === 'follow' && !homeReturn && (offscreen || unsafe)) {
        // Responsive reflow can move another row into this ledge's headroom.
        // Revalidate the cat's body, not just the element's visibility.
        const reference = offscreen ? latestPointer || { target: document.body || home, clientX: x, clientY: innerHeight * .6 }
          : { target: perch, clientX: p.x, clientY: p.y };
        const nearby = bestAnchor(reference);
        if (nearby) { perch = nearby.el; fraction = nearby.f; perchEdge = nearby.edge; p = nearby; }
        else { perch = home; fraction = .5; perchEdge = 'rest'; p = spot(home); }
      }
      x = p.x; y = p.y; lift = 0; draw();
    }
    closeMenu();
  }
  function refreshLayout() {
    refreshControlBounds();
    if (homeReturn) { reposition(); return; }
    if (movement?.phase === 'air' && visible(movement.target.el)) {
      const m = movement;
      const scrollY = window.scrollY || 0, delta = scrollY - lastScrollY;
      lastScrollY = scrollY;
      y -= delta;
      m.sy -= delta;
      m.ty -= delta;
      // Reflow may move the landing ledge. Rebase this one fixed arc so its
      // last painted position stays continuous; never settle at a later goal.
      const point = spot(m.target.el, m.target.f, m.target.edge);
      let elapsed = Math.max(0, (m.last - m.started) / 1000);
      const remaining = Math.max(.001, m.duration - elapsed);
      const needed = Math.abs(point.x - x) / PHYSICS.jumpSpeed;
      if (needed > remaining) {
        // A large responsive shift must not turn the last few milliseconds
        // into a huge horizontal leap. Extend only the remaining segment,
        // keeping its already painted height exactly continuous.
        elapsed = 2 * lift / (PHYSICS.gravity * needed);
        m.duration = elapsed + needed;
        m.started = m.last - elapsed * 1000;
      }
      const u = Math.max(0, Math.min(.999999, elapsed / m.duration));
      m.tx = point.x;
      m.ty = point.y;
      m.sx = (x - m.tx * u) / (1 - u);
      m.sy = (y - m.ty * u) / (1 - u);
      draw();
      closeMenu();
      return;
    }
    const goal = requested ? { ...requested } : movement ? { ...movement.target } : null;
    const wasMoving = Boolean(movement);
    const source = visible(perch) ? anchor(perch, fraction, perchEdge) : anchor(home);
    cancelTravel();
    clearTimeout(reactionTimer);
    actor.classList.remove('is-happy');
    settle(source.el, source.f, source.edge, wasMoving ? 'stand' : undefined);
    reposition();
    if (goal && visible(goal.el)) {
      requested = goal;
      beginNext();
      requestFrame();
    }
  }
  window.addEventListener('scroll', reposition, { passive: true });
  window.addEventListener('resize', refreshLayout, { passive: true });
  document.addEventListener('demo-layout-change', refreshLayout);
  document.addEventListener('visibilitychange', () => {
    visual?.suspend?.(document.hidden || mode === 'hidden');
    actor.classList.toggle('pet-paused', document.hidden);
    if (document.hidden) { clearTimeout(safetyRefreshTimer); safetyRefreshTimer = 0; finishTravel(); closeMenu(); clearTimeout(holdTimer); }
    else { reposition(); scheduleLife(); }
  });
  window.addEventListener('demo:notice', event => notify(String(event.detail || '已完成本地操作')));

  if (typeof MutationObserver !== 'undefined' && document.body) {
    const observer = new MutationObserver(records => {
      if (records.some(record => !layer.contains(record.target))) queueSafetyRefresh();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'open', 'disabled', 'aria-expanded'] });
  }

  refreshControlBounds();
  update();
  settle(home, .5);
  persist();
  note(mode === 'nest' ? '伙伴在窝里玩耍，选择「跟随」后再一起逛' : mode === 'sleep' ? '伙伴在休息，点击小窝唤醒'
    : mode === 'hidden' ? '已记住隐藏状态，点击小窝让它回来' : '一起逛逛吧，屿仔会跟着你');
})();
