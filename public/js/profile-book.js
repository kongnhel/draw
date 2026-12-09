(() => {
  'use strict';

  const previous = window.__artspaceProfileBook;
  if (previous && typeof previous.destroy === 'function') previous.destroy();

  const collection = document.querySelector('[data-portfolio]');
  const gallery = collection?.querySelector('[data-portfolio-gallery]');
  const viewGroup = collection?.querySelector('[data-collection-view]');
  const bookPanel = collection?.querySelector('[data-collection-book]');
  const bookStage = collection?.querySelector('[data-collection-book-stage]');
  if (!collection || !gallery || !viewGroup || !bookPanel || !bookStage) return;

  const toggleButtons = Array.from(viewGroup.querySelectorAll('[data-collection-view-toggle]'));
  const prevButton = bookPanel.querySelector('[data-collection-book-prev]');
  const nextButton = bookPanel.querySelector('[data-collection-book-next]');
  const counter = bookPanel.querySelector('[data-collection-book-counter]');
  const progressBar = bookPanel.querySelector('[data-collection-book-progress]');
  if (!toggleButtons.length) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const viewKey = `artspace-profile-view:${viewGroup.dataset.profileUsername || 'profile'}:${viewGroup.dataset.profileTab || 'artworks'}`;
  const showArtist = bookPanel.dataset.bookShowArtist === 'true';
  const ownerName = bookPanel.dataset.bookOwner || 'Artist';

  let activeView = 'list';
  let pageFlip = null;
  let libraryPromise = null;
  let rebuildTimer = 0;
  let chromeFrame = 0;
  let observer = null;
  let building = false;
  let dirty = false;
  let destroyed = false;

  const pad = (value) => String(value).padStart(2, '0');
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));

  const store = {
    get() {
      try { return localStorage.getItem(viewKey); } catch (error) { return null; }
    },
    set(value) {
      try { localStorage.setItem(viewKey, value); } catch (error) {}
    }
  };

  const loadPageFlip = () => {
    if (window.St?.PageFlip) return Promise.resolve(window.St.PageFlip);
    if (libraryPromise) return libraryPromise;

    libraryPromise = new Promise((resolve) => {
      const resolveLibrary = () => resolve(window.St?.PageFlip || null);
      const existing = document.querySelector('script[data-asb-pageflip-loader], script[data-pfb-pageflip-loader]');

      if (existing) {
        existing.addEventListener('load', resolveLibrary, { once: true });
        existing.addEventListener('error', () => resolve(null), { once: true });
        return;
      }

      const script = document.createElement('script');
      script.src = '/vendor/page-flip.browser.js';
      script.async = true;
      script.dataset.pfbPageflipLoader = 'true';
      script.addEventListener('load', resolveLibrary, { once: true });
      script.addEventListener('error', () => resolve(null), { once: true });
      document.head.appendChild(script);
    });

    return libraryPromise;
  };

  const pickBestSource = (image) => {
    if (!image) return '';
    const srcset = image.getAttribute('srcset');
    if (srcset) {
      let best = null;
      srcset.split(',').forEach((candidate) => {
        const [url, width] = candidate.trim().split(/\s+/);
        const value = width ? parseInt(width, 10) : 0;
        if (!best || value > best.value) best = { url, value };
      });
      if (best?.url) return best.url;
    }
    return image.currentSrc || image.getAttribute('src') || '';
  };

  const readCard = (card, index) => {
    const image = card.querySelector('.pf-art-image img');
    const link = card.querySelector('a[href^="/art/"]');
    const time = card.querySelector('time');
    return {
      title: card.dataset.title || 'Untitled page',
      artist: card.dataset.artist || ownerName,
      medium: card.dataset.category || 'Artwork',
      year: time?.textContent?.trim() || '',
      likes: Number(card.dataset.likes || 0),
      src: pickBestSource(image),
      href: link?.getAttribute('href') || '#',
      folio: index + 1
    };
  };

  const makeSheet = (className) => {
    const sheet = document.createElement('div');
    sheet.className = `asb-sheet asb-paper ${className}`.trim();
    sheet.dataset.density = 'soft';
    return sheet;
  };

  const coverSheet = (count) => {
    const sheet = makeSheet('asb-sheet--cover');
    sheet.innerHTML = `
      <div class="asb-content asb-content--cover">
        <div class="asb-cover-head">
          <span>ArtSpace / The sketchbook</span>
          <span class="pfb-head-mark" aria-hidden="true">✦</span>
        </div>
        <div class="asb-cover-identity">
          <span class="asb-cover-eyebrow">The collection of</span>
          <h2 data-i18n-skip>${escapeHTML(ownerName)}</h2>
          <span class="asb-cover-rule" aria-hidden="true"></span>
          <p>${count} ${count === 1 ? 'drawing' : 'drawings'} on the shelf</p>
        </div>
        <div class="asb-cover-foot">
          <span class="asb-cover-mark" aria-hidden="true">A/S</span>
          <span>The drawings are inside</span>
        </div>
      </div>`;
    return sheet;
  };

  const pageSheet = (item) => {
    const sheet = makeSheet('');
    const byline = showArtist
      ? `<p>by ${escapeHTML(item.artist)}</p>`
      : `<p>♡ ${item.likes} ${item.likes === 1 ? 'like' : 'likes'}</p>`;
    sheet.innerHTML = `
      <div class="asb-content">
        <div class="asb-head">
          <span>ArtSpace / Plate ${pad(item.folio)}</span>
          <span class="pfb-head-mark" aria-hidden="true">✦</span>
        </div>
        <div class="asb-art-frame">
          <img src="${escapeHTML(item.src)}" alt="${escapeHTML(item.title)}" loading="eager" decoding="async" />
        </div>
        <div class="asb-caption">
          <span class="asb-meta">${escapeHTML(item.medium)}${item.year ? ` · ${escapeHTML(item.year)}` : ''}</span>
          <h2 data-i18n-skip>${escapeHTML(item.title)}</h2>
          ${byline}
        </div>
        <span class="asb-folio">${item.folio}</span>
      </div>`;
    return sheet;
  };

  const collectSheets = () => {
    const items = Array.from(gallery.querySelectorAll('[data-portfolio-card]'))
      .filter((card) => !card.hidden)
      .map(readCard)
      .filter((item) => item.src);
    if (!items.length) return [];

    const sheets = [coverSheet(items.length)];
    items.forEach((item) => sheets.push(pageSheet(item)));
    if (sheets.length % 2 === 1) {
      const blank = makeSheet('');
      blank.setAttribute('aria-hidden', 'true');
      sheets.push(blank);
    }
    return sheets;
  };

  const scheduleChrome = () => {
    if (chromeFrame) return;
    chromeFrame = window.requestAnimationFrame(() => {
      chromeFrame = 0;
      updateChrome();
    });
  };

  const updateChrome = () => {
    if (!pageFlip) return;
    const pageCollection = pageFlip.getPageCollection();
    if (!pageCollection) return;

    const portrait = pageFlip.getOrientation() === 'portrait';
    bookStage.dataset.asbOrientation = portrait ? 'portrait' : 'landscape';

    const spreads = pageCollection.getSpread() || [];
    const total = portrait ? pageCollection.getPageCount() : spreads.length;
    const position = portrait ? pageFlip.getCurrentPageIndex() : pageCollection.getCurrentSpreadIndex();
    const current = Math.min(total, Math.max(1, Number(position) + 1));

    if (counter) counter.textContent = `${pad(current)} / ${pad(total)}`;

    const busy = pageFlip.getState() !== 'read';
    if (prevButton) prevButton.disabled = busy || position <= 0;
    if (nextButton) nextButton.disabled = busy || position >= total - 1;
    if (progressBar) progressBar.style.width = `${total <= 1 ? 100 : (position / (total - 1)) * 100}%`;
  };

  const clearStage = () => {
    Array.from(bookStage.childNodes).forEach((node) => {
      if (node.nodeType === 1 && node.classList.contains('asb-spine')) return;
      node.remove();
    });
  };

  const showEmptyBook = () => {
    clearStage();
    const empty = document.createElement('div');
    empty.className = 'pfb-empty';
    empty.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.3C10.5 4.9 8.3 4.4 5 4.5v13.4c3.3-.1 5.5.4 7 1.8 1.5-1.4 3.7-1.9 7-1.8V4.5c-3.3-.1-5.5.4-7 1.8Z" /><path d="M12 6.3v13.4" /></svg>
      <h3>Nothing to bind.</h3>
      <p>No artwork matches the current filters. Clear them or switch back to the list view.</p>`;
    bookStage.append(empty);
    bookPanel.classList.add('is-empty');
    if (counter) counter.textContent = '00 / 00';
    if (prevButton) prevButton.disabled = true;
    if (nextButton) nextButton.disabled = true;
    if (progressBar) progressBar.style.width = '0%';
  };

  const destroyFlip = () => {
    if (chromeFrame) {
      window.cancelAnimationFrame(chromeFrame);
      chromeFrame = 0;
    }
    if (pageFlip) {
      try { pageFlip.destroy(); } catch (error) {}
      pageFlip = null;
    }
  };

  const finishBuild = () => {
    building = false;
    if (dirty) {
      dirty = false;
      buildBook();
    }
  };

  const buildBook = () => {
    if (destroyed) return;
    if (building) {
      dirty = true;
      return;
    }
    building = true;

    destroyFlip();
    clearStage();
    bookPanel.classList.remove('is-empty');

    const sheets = collectSheets();
    if (!sheets.length) {
      showEmptyBook();
      finishBuild();
      return;
    }

    const flipBlock = document.createElement('div');
    flipBlock.className = 'pfb-flip';
    bookStage.append(flipBlock);

    const preview = document.createElement('div');
    preview.className = 'asb-preview';
    preview.setAttribute('aria-hidden', 'true');
    sheets.slice(0, 2).forEach((sheet) => preview.append(sheet));
    flipBlock.append(preview);

    loadPageFlip()
      .then((PageFlip) => {
        if (destroyed || activeView !== 'book' || !flipBlock.isConnected) {
          finishBuild();
          return;
        }
        if (!PageFlip) {
          flipBlock.remove();
          showEmptyBook();
          finishBuild();
          return;
        }

        try {
          pageFlip = new PageFlip(flipBlock, {
            width: 600,
            height: 800,
            size: 'stretch',
            minWidth: 240,
            maxWidth: 560,
            minHeight: 300,
            maxHeight: 900,
            drawShadow: true,
            flippingTime: reduceMotion.matches ? 1 : 920,
            usePortrait: true,
            autoSize: true,
            maxShadowOpacity: 0.34,
            showCover: false,
            mobileScrollSupport: true,
            swipeDistance: 26,
            clickEventForward: true,
            useMouseEvents: true,
            showPageCorners: true,
            disableFlipByClick: false
          });

          pageFlip.on('flip', scheduleChrome);
          pageFlip.on('init', scheduleChrome);
          pageFlip.on('changeOrientation', scheduleChrome);
          pageFlip.on('changeState', scheduleChrome);

          pageFlip.loadFromHTML(sheets);
          preview.remove();
          scheduleChrome();
          window.setTimeout(() => {
            if (!destroyed && pageFlip) scheduleChrome();
          }, 80);
        } catch (error) {
          pageFlip = null;
          flipBlock.remove();
          showEmptyBook();
        }

        finishBuild();
      })
      .catch(() => {
        flipBlock.remove();
        showEmptyBook();
        finishBuild();
      });
  };

  const scheduleRebuild = () => {
    if (activeView !== 'book') return;
    window.clearTimeout(rebuildTimer);
    rebuildTimer = window.setTimeout(() => {
      if (destroyed || activeView !== 'book') return;
      if (!gallery.isConnected || !bookStage.isConnected) return;
      buildBook();
    }, 180);
  };

  const setView = (view, { focusBook = false } = {}) => {
    if (view !== 'list' && view !== 'book') view = 'list';
    if (view === activeView) return;

    activeView = view;
    store.set(view);
    collection.classList.toggle('is-book-mode', view === 'book');

    toggleButtons.forEach((button) => {
      const isActive = button.dataset.collectionViewToggle === view;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-pressed', String(isActive));
    });

    if (view === 'book') {
      bookPanel.hidden = false;
      buildBook();
      if (focusBook) bookStage.focus({ preventScroll: true });
    } else {
      bookPanel.hidden = true;
      destroyFlip();
      clearStage();
      bookPanel.classList.remove('is-empty');
    }
  };

  toggleButtons.forEach((button) => {
    button.addEventListener('click', () => {
      setView(button.dataset.collectionViewToggle === 'book' ? 'book' : 'list');
    });
  });

  bookStage.addEventListener('keydown', (event) => {
    if (!pageFlip || pageFlip.getState() !== 'read') return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      pageFlip.flipPrev();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      pageFlip.flipNext();
    }
  });

  prevButton?.addEventListener('click', () => pageFlip?.flipPrev());
  nextButton?.addEventListener('click', () => pageFlip?.flipNext());

  observer = new MutationObserver(scheduleRebuild);
  observer.observe(gallery, { childList: true, attributes: true, attributeFilter: ['hidden'], subtree: true });

  const destroy = () => {
    destroyed = true;
    window.clearTimeout(rebuildTimer);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    destroyFlip();
    if (window.__artspaceProfileBook === instance) window.__artspaceProfileBook = null;
  };

  const instance = { destroy };
  window.__artspaceProfileBook = instance;

  if (store.get() === 'book') setView('book');
})();
