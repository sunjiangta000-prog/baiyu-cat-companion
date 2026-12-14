/* Baiyu Curated DOM adapter. Run before the shared companion controller. */
(() => {
  'use strict';
  const main = document.querySelector('#by-main');
  if (!main || document.getElementById('pet-layer') || document.getElementById('pet-home')) return;
  const ownScript = document.currentScript;
  const assetBase = new URL('.', ownScript?.src || location.href);
  // The normal bundle uses relative WebP files. A deployed install can point
  // these four atlases at its own Media Library without adding a remote host.
  const atlases = [
    { property: '--byp-atlas-base', override: ownScript?.dataset.atlasBase, name: 'kitten-sprites-v1' },
    { property: '--byp-atlas-walk', override: ownScript?.dataset.atlasWalk, name: 'kitten-walk-v1' },
    { property: '--byp-atlas-actions', override: ownScript?.dataset.atlasActions, name: 'kitten-actions-v2' },
    { property: '--byp-atlas-life', override: ownScript?.dataset.atlasLife, name: 'kitten-life-v1' },
  ];
  function atlasURL(atlas) {
    const bundled = new URL(atlas.name + '.webp', assetBase).href;
    if (!atlas.override) return bundled;
    try {
      const override = new URL(atlas.override, assetBase);
      return /^https?:$/.test(override.protocol) && override.origin === location.origin ? override.href : bundled;
    } catch (_) { return bundled; }
  }

  const hero = main.querySelector('.by-hero');
  const heroContent = hero?.querySelector('.by-hero-content');
  const articleHero = main.querySelector('.by-article-hero');
  const archiveHead = main.querySelector('.by-archive-head');
  const breadcrumb = main.querySelector('.by-breadcrumb');
  const insertAfter = hero || archiveHead || articleHero || breadcrumb;
  const slot = document.createElement('div');
  slot.className = 'byp-site-slot' + (hero ? ' byp-site-slot-home' : '');
  slot.setAttribute('data-byp-owned', '');
  if (insertAfter) insertAfter.insertAdjacentElement('afterend', slot);
  else main.prepend(slot);

  const dock = document.createElement('aside');
  dock.id = 'pet-dock';
  dock.className = 'byp-site-dock';
  dock.setAttribute('aria-label', '白屿陪伴');
  dock.setAttribute('data-no-pet', '');
  dock.setAttribute('data-byp-owned', '');
  dock.innerHTML = '<div class="byp-site-intro" data-pet-obstacle>'
    + '<span class="byp-site-kicker">白屿陪伴</span><strong>今天，小猫陪你逛</strong>'
    + '<div class="byp-site-loading" role="status"><span>主要内容优先加载，小猫随后就来…</span><button class="byp-site-retry" type="button" hidden>重试</button></div></div>'
    + '<div class="byp-site-platform" data-perch aria-hidden="true"></div>'
    + '<button id="pet-home" type="button" data-no-pet aria-label="让小猫回窝休息" title="点击休息，再点一下唤醒">'
    + '<svg class="byp-site-cushion" data-pet-rest-surface viewBox="0 0 80 44" aria-hidden="true" focusable="false">'
    + '<ellipse cx="40" cy="32" rx="33" ry="9" fill="#080f0d" opacity=".28"/>'
    + '<path d="M7 22c0-10 66-10 66 0v5c0 7-14.8 12-33 12S7 34 7 27Z" fill="#263d31" stroke="#b7a075" stroke-width="1.15"/>'
    + '<ellipse cx="40" cy="22" rx="33" ry="12" fill="#d4c199" stroke="#e1cfa8" stroke-width="1.1"/>'
    + '<ellipse cx="40" cy="22" rx="25" ry="7.5" fill="#b6a47f" stroke="#e6d8b7" stroke-opacity=".55" stroke-width=".7"/>'
    + '<path d="M16 28c13 8 35 8 48 0" fill="none" stroke="#f0deb6" stroke-opacity=".5" stroke-width=".9" stroke-linecap="round"/></svg>'
    + '<span>小猫的小窝</span></button>'
    + '<div class="byp-site-controls">'
    + '<button class="byp-site-actions" type="button" data-action="menu" aria-label="打开伙伴互动菜单" aria-haspopup="menu" title="摸摸头、洗脸、伸懒腰">'
    + '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><ellipse cx="7" cy="7" rx="2.4" ry="3" transform="rotate(-20 7 7)"/><ellipse cx="15" cy="5.5" rx="2.4" ry="3" transform="rotate(12 15 5.5)"/><ellipse cx="20" cy="10" rx="2.2" ry="2.7" transform="rotate(28 20 10)"/><ellipse cx="3.8" cy="12.5" rx="2.2" ry="2.7" transform="rotate(-30 3.8 12.5)"/><path d="M7 15c2-5 6-5 9-1 1.5 2 3 3 2 5-1 3-4 1-6 1s-5 2-6-1c-.5-1.5 0-2.8 1-4Z"/></svg>'
    + '<span>互动</span></button></div>'
    + '<span id="pet-status" class="byp-site-sr-only" role="status" aria-live="polite"></span>';
  slot.appendChild(dock);

  const layer = document.createElement('div');
  layer.id = 'pet-layer';
  layer.dataset.assets = 'loading';
  layer.dataset.activeKind = 'cat';
  layer.setAttribute('data-byp-owned', '');
  document.body.appendChild(layer);
  document.documentElement.classList.add('byp-companion-ready');

  const loading = dock.querySelector('.byp-site-loading');
  const loadingText = loading.querySelector('span');
  const retry = loading.querySelector('button');
  retry.hidden = true;
  let atlasGeneration = 0, atlasImages = [];
  function decodeAtlas(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.fetchPriority = 'low';
      let finished = false;
      const timeout = setTimeout(() => done(new Error('image timeout')), 25000);
      function done(error) {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        image.onload = image.onerror = null;
        if (error) reject(error); else resolve({ image, url });
      }
      image.onerror = () => done(new Error('image unavailable'));
      image.src = url;
      if (typeof image.decode === 'function') image.decode().then(() => done(), done);
      else { image.onload = () => done(); if (image.complete && image.naturalWidth) done(); }
    });
  }
  function loadAtlases() {
    const generation = ++atlasGeneration;
    layer.dataset.assets = 'loading';
    loading.hidden = false;
    loadingText.textContent = '小猫素材载入中…';
    retry.hidden = true;
    Promise.all(atlases.map(atlas => decodeAtlas(atlasURL(atlas))
      .catch(() => decodeAtlas(new URL(atlas.name + '.png', assetBase).href))))
      .then(decoded => {
        if (generation !== atlasGeneration) return;
        // Paint only after every action sheet has decoded. CSS starts at none,
        // so it cannot download the large PNG fallbacks ahead of this decision.
        decoded.forEach(({ url }, index) => layer.style.setProperty(atlases[index].property, 'url(' + JSON.stringify(url) + ')'));
        atlasImages = decoded.map(({ image }) => image); // Keep decoded atlases warm for subsequent actions.
        layer.dataset.assets = 'ready';
        loading.hidden = true;
        document.dispatchEvent(new Event('demo-layout-change'));
      }).catch(() => {
        if (generation !== atlasGeneration) return;
        layer.dataset.assets = 'error';
        loadingText.textContent = '小猫暂未载入';
        retry.hidden = false;
      });
  }
  retry.addEventListener('click', loadAtlases);

  // Keep the four large action sheets off the primary page's loading path.
  // A stalled external resource must not leave the pet waiting forever; the
  // eight-second ceiling applies to visible pages, never background tabs.
  let initialAtlasStarted = false, contentLoaded = document.readyState === 'complete';
  let startupDeadlinePassed = false, startupDeadline = 0, startupIdle = 0, startupUsesIdle = false;
  function cancelStartupIdle() {
    if (!startupIdle) return;
    if (startupUsesIdle) window.cancelIdleCallback?.(startupIdle);
    else clearTimeout(startupIdle);
    startupIdle = 0;
  }
  function beginInitialAtlases() {
    if (initialAtlasStarted || document.hidden) return;
    initialAtlasStarted = true;
    clearTimeout(startupDeadline);
    startupDeadline = 0;
    cancelStartupIdle();
    window.removeEventListener('load', primaryContentLoaded);
    document.removeEventListener('visibilitychange', atlasStartupVisibility);
    loadAtlases();
  }
  function queueInitialAtlases() {
    if (initialAtlasStarted || document.hidden) return;
    if (startupDeadlinePassed) { beginInitialAtlases(); return; }
    if (!contentLoaded || startupIdle) return;
    startupUsesIdle = typeof window.requestIdleCallback === 'function';
    const start = () => { startupIdle = 0; beginInitialAtlases(); };
    startupIdle = startupUsesIdle
      ? window.requestIdleCallback(start, { timeout: 1500 })
      : setTimeout(start, 180);
  }
  function primaryContentLoaded() {
    contentLoaded = true;
    queueInitialAtlases();
  }
  function atlasStartupVisibility() {
    if (document.hidden) cancelStartupIdle();
    else queueInitialAtlases();
  }
  function scheduleInitialAtlases() {
    startupDeadline = setTimeout(() => {
      startupDeadline = 0;
      startupDeadlinePassed = true;
      queueInitialAtlases();
    }, 8000);
    if (!contentLoaded) window.addEventListener('load', primaryContentLoaded, { once: true });
    document.addEventListener('visibilitychange', atlasStartupVisibility);
    queueInitialAtlases();
  }
  const PERCHES = '.by-hero,.by-archive-head,.by-article-hero,.by-section-tiles>.by-section-tile,.by-card,.by-curated-tile,.by-footer';
  // Containers include empty space between their controls. Blocking a complete
  // toolbar erased every first-row landing; blocking the full card body also
  // erased the next row's top edge. Protect the actual text and controls while
  // retaining the real card edges as intermediate footholds. Interactive
  // elements are still checked individually by the companion controller.
  const OBSTACLES = '.by-card-title,.by-card-meta,.by-card-excerpt,.by-curated-title,.by-curated-badge,.by-section-tiles .by-tile-icon,.by-section-tiles .by-tile-arrow,.by-section-tiles .by-tile-copy strong,.by-section-tiles .by-tile-count,.by-article-intro,.by-article-body,.by-download-panel,.by-breadcrumb,.by-kicker,.by-hero-content>h1,.by-hero-content>p,.by-hero-content>form,.by-footer-inner>div,.by-footer-inner>p,.by-disclaimer';
  function markNodes() {
    for (const node of document.querySelectorAll(PERCHES)) node.setAttribute('data-perch', '');
    for (const node of document.querySelectorAll('.by-card-cover,.by-curated-thumb')) {
      node.setAttribute('data-pet-art-surface', '');
      node.setAttribute('data-pet-cover', '');
    }
    // Compact cards use one whole-card link. Its picture remains a legal
    // foothold, but the controller retains the full link for click-through.
    // Only individual tile edges are surfaces, never the gaps of the grid.
    for (const node of document.querySelectorAll('.by-curated-tile-link')) {
      node.setAttribute('data-pet-cover', '');
    }
    // These four whole-card links are also physical surfaces. Keep their full
    // click areas in the controller's hit testing; protect their actual words
    // and icons separately so a second row can be reached through blank space.
    for (const node of document.querySelectorAll('.by-section-tiles>.by-section-tile')) {
      node.setAttribute('data-pet-cover', '');
      // The search form can occupy the headroom above the first tiles. Their
      // bottom border is a second real ledge, with text and icons protected.
      node.setAttribute('data-pet-bottom-perch', '');
    }
    for (const node of document.querySelectorAll(OBSTACLES)) node.setAttribute('data-pet-obstacle', '');
    // The archive header has the same real bottom border as the hero. Its
    // unused sections can connect the cushion and resource grid without
    // increasing jump height or placing invisible platforms in empty space.
    for (const node of [hero, archiveHead]) if (node) node.setAttribute('data-pet-bottom-perch', '');
  }

  let pendingLayout = 0;
  function occupiedBounds(node) {
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height) return box;
    if (node.matches('p,h1,h2,h3') && !node.querySelector('button,input,select,textarea,img,svg,video,canvas')) {
      try {
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        // A short paragraph can have a full-width block box. Only its rendered
        // text occupies the hero; forms and other controls retain their boxes.
        if (text.width && text.height) return text;
      } catch (_) { /* Fall back to the conservative element box. */ }
    }
    return box;
  }

  function layout(notify = true) {
    pendingLayout = 0;
    markNodes();
    let floating = false;
    if (heroContent && innerWidth >= 1120) {
      const area = heroContent.getBoundingClientRect();
      const occupied = [...heroContent.children].filter(node => node !== dock)
        .map(occupiedBounds).filter(rect => rect.width && rect.height);
      const rightmost = occupied.reduce((right, rect) => Math.max(right, rect.right), area.left);
      // Only consume genuinely unused hero space. Existing text/search boxes
      // retain exactly their original width and position at every breakpoint.
      floating = area.height >= 218 && area.right - rightmost >= 244;
    }
    const target = floating ? heroContent : slot;
    if (dock.parentElement !== target) target.appendChild(dock);
    dock.dataset.layout = floating ? 'hero' : 'flow';
    slot.hidden = floating;
    if (notify) document.dispatchEvent(new Event('demo-layout-change'));
  }

  function queueLayout() {
    if (pendingLayout || document.hidden) return;
    pendingLayout = setTimeout(() => layout(), 100);
  }

  markNodes();
  layout(false);
  scheduleInitialAtlases();
  window.addEventListener('resize', queueLayout, { passive: true });
  window.addEventListener('pageshow', queueLayout);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(pendingLayout); pendingLayout = 0; }
    else queueLayout();
  });
  // Font swaps and lazy images can change safe ledges without a window resize.
  document.fonts?.ready.then(queueLayout).catch(() => {});
  main.addEventListener('load', event => { if (event.target?.tagName === 'IMG') queueLayout(); }, true);
  // Opening recommendations and changing grid/list view move the real ledges
  // without resizing the browser or inserting nodes. Re-anchor the cat after
  // those changes instead of leaving it at the old viewport coordinates.
  main.addEventListener('toggle', queueLayout, true);
  if (typeof ResizeObserver !== 'undefined') {
    const geometry = new ResizeObserver(queueLayout);
    geometry.observe(main);
    if (heroContent) geometry.observe(heroContent);
  }
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(records => {
      if (records.some(record => record.type === 'attributes'
        ? record.target.matches?.('.by-grid,.by-recommendations')
        : record.type === 'childList'
          && !record.target.closest?.('[data-byp-owned]')
          && [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 && !node.hasAttribute?.('data-byp-owned')))) queueLayout();
    }).observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'open', 'hidden'] });
  }
})();
