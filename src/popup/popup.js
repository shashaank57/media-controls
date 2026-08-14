document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('media-tabs-list');
  const emptyState = document.getElementById('empty-state');
  const activeCountBadge = document.getElementById('active-media-count');

  let isUserInteracting = false;

  // Reusable SVG Icon Templates
  const SVG_ICONS = {
    PLAY: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>',
    PAUSE: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="4" height="16" rx="1"></rect><rect x="15" y="4" width="4" height="16" rx="1"></rect></svg>',
    PREV: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="19 20 9 12 19 4 19 20"></polygon><line x1="5" y1="19" x2="5" y2="5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"></line></svg>',
    NEXT: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"></line></svg>',
    MUTE: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="1" y1="1" x2="23" y2="23"></line><path d="M9 9v6a1 1 0 0 0 1 1h4l5 5V4L15 9H9z"></path></svg>',
    UNMUTE: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>'
  };

  function formatTime(seconds) {
    if (!seconds || isNaN(seconds) || seconds === Infinity) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function createSVGElement(svgString) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString.trim(), 'text/html');
    return doc.body.firstChild;
  }

  // Smooth Mute Slider Glide Micro-Animation
  function animateVolumeSlider(slider, targetVal, durationMs = 220) {
    const startVal = parseFloat(slider.value) || 0;
    const startTime = performance.now();

    function step(now) {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const ease = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
      const currentVal = startVal + (targetVal - startVal) * ease;
      slider.value = currentVal.toFixed(3);

      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        slider.value = targetVal.toString();
      }
    }
    requestAnimationFrame(step);
  }

  // Continuous Looping JS Horizontal Scroll with Initial & End Pauses
  function setupHoverScroll(wrapper) {
    if (!wrapper || wrapper.dataset.scrollBound === 'true') return;
    wrapper.dataset.scrollBound = 'true';

    let scrollInterval = null;
    let initialPauseTimeout = null;
    let endPauseTimeout = null;

    function startScrolling() {
      const maxScroll = wrapper.scrollWidth - wrapper.clientWidth;
      if (maxScroll <= 0 || !wrapper.matches(':hover')) return;

      wrapper.scrollLeft = 0;
      let currentScroll = 0;

      clearTimeout(initialPauseTimeout);
      initialPauseTimeout = setTimeout(() => {
        if (!wrapper.matches(':hover')) return;

        clearInterval(scrollInterval);
        scrollInterval = setInterval(() => {
          if (!wrapper.matches(':hover')) {
            clearInterval(scrollInterval);
            wrapper.scrollLeft = 0;
            return;
          }

          currentScroll += 1;
          wrapper.scrollLeft = currentScroll;

          if (currentScroll >= maxScroll) {
            clearInterval(scrollInterval);
            clearTimeout(endPauseTimeout);
            endPauseTimeout = setTimeout(() => {
              if (wrapper.matches(':hover')) {
                wrapper.scrollLeft = 0;
                startScrolling();
              } else {
                wrapper.scrollLeft = 0;
              }
            }, 1200);
          }
        }, 30);
      }, 1000);
    }

    wrapper.addEventListener('mouseenter', () => {
      startScrolling();
    });

    wrapper.addEventListener('mouseleave', () => {
      clearInterval(scrollInterval);
      clearTimeout(initialPauseTimeout);
      clearTimeout(endPauseTimeout);
      wrapper.scrollLeft = 0;
    });
  }

  const lastKnownStateMap = new Map();
  const userClickTimeMap = new Map();  // tabId -> timestamp
  const userClickStateMap = new Map(); // tabId -> boolean (isPlaying)

  let lastNonEmptyTimestamp = Date.now();

  function updatePopupView(response) {
    const mediaTabs = (response && response.mediaTabs) ? response.mediaTabs : [];

    if (mediaTabs.length > 0) {
      lastNonEmptyTimestamp = Date.now();
      emptyState.classList.add('hidden');
    } else {
      // Grace period: Don't wipe DOM on single 300ms poll gap
      if ((Date.now() - lastNonEmptyTimestamp) > 1200) {
        container.replaceChildren();
        emptyState.classList.remove('hidden');
        if (activeCountBadge) activeCountBadge.textContent = '0 Active';
      }
      return;
    }

    // 1. Detailed Diagnostic Scrollbar Logging with Card & Row Breakdown
    const bodyScrollHeight = document.body.scrollHeight;
    const bodyClientHeight = document.body.clientHeight;
    const timeStr = `${new Date().toLocaleTimeString()}.${String(Date.now() % 1000).padStart(3, '0')}`;
    
    if (window.__GMC_LAST_SCROLL_HEIGHT__ !== bodyScrollHeight) {
      const cardsBreakdown = Array.from(container.querySelectorAll('.app-card')).map(c => {
        const cat = c.dataset.catName;
        const rowHeights = Array.from(c.querySelectorAll('.media-item-row')).map(r => `Tab#${r.dataset.tabId}:${r.offsetHeight}px`).join(', ');
        return `[Card "${cat}" (${c.offsetHeight}px) -> ${rowHeights}]`;
      }).join(' | ');

      console.log(`[GMC-SCROLLBAR-DEBUG @ ${timeStr}] Height shift: ${window.__GMC_LAST_SCROLL_HEIGHT__ || bodyClientHeight}px ➔ ${bodyScrollHeight}px (Client: ${bodyClientHeight}px) | Cards: ${cardsBreakdown || 'None'}`);
      window.__GMC_LAST_SCROLL_HEIGHT__ = bodyScrollHeight;
    }

    // Log state changes ONLY when isPlaying actually toggles (zero 300ms poll spam!)
    mediaTabs.forEach((t) => {
      const clickTime = userClickTimeMap.get(t.tabId) || 0;
      const isLocked = (Date.now() - clickTime) < 8000;
      const effectiveIsPlaying = isLocked ? userClickStateMap.get(t.tabId) : t.isPlaying;
      const prev = lastKnownStateMap.get(t.tabId);

      if (prev !== undefined && prev !== effectiveIsPlaying) {
        console.log(`[GMC-STATE-CHANGE @ ${timeStr}] Tab #${t.tabId} ("${t.trackMeta?.title || t.tabTitle}"): ${prev ? 'PLAYING ▶' : 'PAUSED ❚❚'} ➔ ${effectiveIsPlaying ? 'PLAYING ▶' : 'PAUSED ❚❚'} | lockActive: ${isLocked}`);
      }
      lastKnownStateMap.set(t.tabId, effectiveIsPlaying);
    });
    if (activeCountBadge) {
      const playingCount = mediaTabs.filter(t => t.isPlaying).length;
      activeCountBadge.textContent = `${playingCount} Active`;
    }

    const currentTabIds = new Set(mediaTabs.map(t => t.tabId));

    // 2. Remove rows for tabs that no longer exist
    container.querySelectorAll('.media-item-row').forEach((row) => {
      const id = parseInt(row.dataset.tabId, 10);
      if (!currentTabIds.has(id)) {
        console.log(`[GMC-DOM-MUTATION @ ${timeStr}] Removed row for Tab #${id} (${row.offsetHeight}px tall)`);
        row.remove();
      }
    });

    // Remove empty app cards
    container.querySelectorAll('.app-card').forEach((card) => {
      if (!card.querySelector('.media-item-row')) {
        console.log(`[GMC-DOM-MUTATION @ ${timeStr}] Removed empty Card "${card.dataset.catName}" (${card.offsetHeight}px tall)`);
        card.remove();
      }
    });

    // 3. Add or Update rows in-place (Zero full-container re-renders!)
    const grouped = {};
    mediaTabs.forEach((t) => {
      const catKey = t.appCategory ? t.appCategory.name : 'Web Players';
      if (!grouped[catKey]) grouped[catKey] = [];
      grouped[catKey].push(t);
    });

    Object.keys(grouped).forEach((catName) => {
      let appCard = container.querySelector(`.app-card[data-cat-name="${catName}"]`);
      if (!appCard) {
        appCard = document.createElement('div');
        appCard.className = 'app-card';
        appCard.dataset.catName = catName;

        const cardHeader = document.createElement('div');
        cardHeader.className = 'app-card-header';
        
        const catIcon = document.createElement('img');
        catIcon.className = 'app-icon';
        catIcon.src = grouped[catName][0].tabFavIconUrl || '../icons/icon16.png';
        catIcon.onerror = () => { catIcon.src = '../icons/icon16.png'; };

        const titleSpan = document.createElement('span');
        titleSpan.textContent = catName;

        cardHeader.appendChild(catIcon);
        cardHeader.appendChild(titleSpan);
        appCard.appendChild(cardHeader);

        container.appendChild(appCard);
        console.log(`[GMC-DOM-MUTATION @ ${timeStr}] Created new App Card "${catName}"`);
      }

      grouped[catName].forEach((tabObj) => {
        let row = appCard.querySelector(`.media-item-row[data-tab-id="${tabObj.tabId}"]`);
        if (!row) {
          row = createMediaItemRow(tabObj);
          appCard.appendChild(row);
          const scrollWrapper = row.querySelector('.scroll-wrapper');
          if (scrollWrapper) setupHoverScroll(scrollWrapper);
          console.log(`[GMC-DOM-MUTATION @ ${timeStr}] Created new row for Tab #${tabObj.tabId} ("${tabObj.trackMeta?.title || tabObj.tabTitle}") under Card "${catName}"`);
        }
      });
    });

    // 3. Smooth in-place data updates for existing rows
    if (isUserInteracting) return;

    const now = Date.now();

    mediaTabs.forEach((tabObj) => {
      const row = container.querySelector(`.media-item-row[data-tab-id="${tabObj.tabId}"]`);
      if (!row) return;

      const primaryMedia = tabObj.media[0] || {};

      // Check play/pause optimistic click lock (within 8.0s so background poll never overrides user toggle)
      const clickTime = userClickTimeMap.get(tabObj.tabId) || 0;
      const isUserClickLockActive = (now - clickTime) < 8000;
      const effectiveIsPlaying = isUserClickLockActive ? userClickStateMap.get(tabObj.tabId) : tabObj.isPlaying;

      row.classList.toggle('is-playing', effectiveIsPlaying);

      const titleEl = row.querySelector('.track-title');
      const artistEl = row.querySelector('.track-artist');
      const artImg = row.querySelector('.track-artwork');

      const displayTitle = tabObj.trackMeta?.title || tabObj.tabTitle || 'Untitled Media';
      const displayArtist = tabObj.trackMeta?.artist || '';

      if (titleEl && displayTitle && titleEl.textContent.trim() !== displayTitle.trim()) {
        titleEl.textContent = displayTitle;
        const titleWrapper = titleEl.closest('.scroll-wrapper');
        if (titleWrapper) titleWrapper.dataset.scrollBound = 'false';
      }
      if (artistEl && displayArtist && artistEl.textContent.trim() !== displayArtist.trim()) {
        artistEl.textContent = displayArtist;
        const artistWrapper = artistEl.closest('.scroll-wrapper');
        if (artistWrapper) artistWrapper.dataset.scrollBound = 'false';
      }
      if (artImg && tabObj.trackMeta.artwork && artImg.src !== tabObj.trackMeta.artwork) {
        artImg.src = tabObj.trackMeta.artwork;
      }

      const seekRange = row.querySelector('.seek-range');
      const timeText = row.querySelector('.time-text');
      if (seekRange && !seekRange.matches(':focus')) {
        seekRange.max = primaryMedia.duration || '100';
        seekRange.value = primaryMedia.currentTime || '0';
      }
      if (timeText) {
        timeText.textContent = `${formatTime(primaryMedia.currentTime)} / ${formatTime(primaryMedia.duration)}`;
      }

      // Symmetrical Play/Pause Icons Update
      const playBtn = row.querySelector('.play-btn');
      if (playBtn) {
        const currentIconIsPause = playBtn.querySelector('rect') !== null;
        if (currentIconIsPause !== effectiveIsPlaying) {
          playBtn.title = effectiveIsPlaying ? 'Pause' : 'Play';
          playBtn.replaceChildren(createSVGElement(effectiveIsPlaying ? SVG_ICONS.PAUSE : SVG_ICONS.PLAY));
        }
      }

      // Mute Button Update
      const muteBtn = row.querySelector('.mute-btn');
      const volRange = row.querySelector('.vol-range');
      const userMuteClickTime = parseInt(row.dataset.userMuteClickTime || '0', 10);
      const isMuteClickLockActive = (now - userMuteClickTime) < 3000;

      if (muteBtn && !isMuteClickLockActive) {
        muteBtn.classList.toggle('is-muted', primaryMedia.muted);
        muteBtn.title = primaryMedia.muted ? 'Unmute' : 'Mute';
        muteBtn.replaceChildren(createSVGElement(primaryMedia.muted ? SVG_ICONS.MUTE : SVG_ICONS.UNMUTE));
      }
      if (volRange && !volRange.matches(':focus') && !isMuteClickLockActive) {
        volRange.value = primaryMedia.muted ? '0' : (primaryMedia.volume !== undefined ? primaryMedia.volume : '1');
      }

      const speedSelect = row.querySelector('.speed-select');
      if (speedSelect && !speedSelect.matches(':focus')) {
        const rate = (primaryMedia.playbackRate || 1.0).toFixed(2);
        if (speedSelect.value !== rate) {
          speedSelect.value = rate;
        }
      }
    });
  }

  function createMediaItemRow(tabObj) {
    const { tabId, tabTitle, tabFavIconUrl, isPlaying: bgIsPlaying, trackMeta, media } = tabObj;
    const primaryMedia = media[0] || {};

    const clickTime = userClickTimeMap.get(tabId) || 0;
    const isClickLockActive = (Date.now() - clickTime) < 8000;
    const isPlaying = isClickLockActive ? userClickStateMap.get(tabId) : bgIsPlaying;

    const row = document.createElement('div');
    row.className = `media-item-row ${isPlaying ? 'is-playing' : ''}`;
    row.dataset.tabId = tabId.toString();

    // 1. Top Section: Artwork on Left + (Title, Artist, Volume & Speed) Beside Artwork
    const header = document.createElement('div');
    header.className = 'tab-header';

    const artImg = document.createElement('img');
    artImg.className = 'track-artwork';
    artImg.src = trackMeta.artwork || tabFavIconUrl || '../icons/icon128.png';
    artImg.title = 'Click to jump & scroll to player ↗';
    artImg.onerror = () => {
      if (tabFavIconUrl && artImg.src !== tabFavIconUrl) {
        artImg.src = tabFavIconUrl;
      } else {
        artImg.src = '../icons/icon128.png';
      }
    };
    artImg.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'focusTab', targetTabId: tabId, targetIndex: primaryMedia.index || 0 });
    });

    const metaGroup = document.createElement('div');
    metaGroup.className = 'meta-group';

    const textBlock = document.createElement('div');
    textBlock.className = 'meta-text-block';

    const fullTitle = trackMeta.title || tabTitle || 'Untitled Media';
    const fullArtist = trackMeta.artist || '';

    const titleWrapper = document.createElement('div');
    titleWrapper.className = 'scroll-wrapper';
    titleWrapper.title = 'Click to jump & scroll to player ↗';
    titleWrapper.style.cursor = 'pointer';
    titleWrapper.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'focusTab', targetTabId: tabId, targetIndex: primaryMedia.index || 0 });
    });

    const title = document.createElement('span');
    title.className = 'track-title';
    title.textContent = fullTitle;
    titleWrapper.appendChild(title);

    const artistWrapper = document.createElement('div');
    artistWrapper.className = 'scroll-wrapper';

    const artist = document.createElement('span');
    artist.className = 'track-artist';
    artist.textContent = fullArtist;
    artistWrapper.appendChild(artist);

    textBlock.appendChild(titleWrapper);
    textBlock.appendChild(artistWrapper);

    // Volume & Speed Control Row Inline Beside Photo
    const volSpeedRow = document.createElement('div');
    volSpeedRow.className = 'volume-speed-row';

    const volGroup = document.createElement('div');
    volGroup.className = 'volume-control-group';

    const muteBtn = document.createElement('button');
    muteBtn.className = `btn-secondary mute-btn ${primaryMedia.muted ? 'is-muted' : ''}`;
    muteBtn.title = primaryMedia.muted ? 'Unmute' : 'Mute';
    muteBtn.appendChild(createSVGElement(primaryMedia.muted ? SVG_ICONS.MUTE : SVG_ICONS.UNMUTE));

    const volRange = document.createElement('input');
    volRange.type = 'range';
    volRange.className = 'vol-range';
    volRange.min = '0';
    volRange.max = '1';
    volRange.step = '0.05';
    volRange.value = primaryMedia.muted ? '0' : (primaryMedia.volume !== undefined ? primaryMedia.volume : '1');
    volRange.title = 'Volume';

    // Click Mute with Remembered Previous Volume & Smooth Gliding Micro-Animation
    muteBtn.addEventListener('click', () => {
      row.dataset.userMuteClickTime = Date.now().toString();

      const nextMutedState = !muteBtn.classList.contains('is-muted');
      muteBtn.classList.toggle('is-muted', nextMutedState);

      let targetVolume = 0;
      if (nextMutedState) {
        const curVal = parseFloat(volRange.value);
        if (curVal > 0) row.dataset.preMuteVolume = curVal.toString();
        targetVolume = 0;
      } else {
        targetVolume = parseFloat(row.dataset.preMuteVolume || '1');
        if (targetVolume <= 0) targetVolume = 1;
      }

      animateVolumeSlider(volRange, targetVolume, 220);

      muteBtn.replaceChildren(createSVGElement(nextMutedState ? SVG_ICONS.MUTE : SVG_ICONS.UNMUTE));

      if (nextMutedState) {
        chrome.runtime.sendMessage({ action: 'controlMedia', targetTabId: tabId, command: 'toggleMute' });
      } else {
        chrome.runtime.sendMessage({ action: 'controlMedia', targetTabId: tabId, command: 'setVolume', value: targetVolume });
      }
    });

    volRange.addEventListener('change', (e) => {
      row.dataset.userMuteClickTime = Date.now().toString();
      const newVol = parseFloat(e.target.value);
      muteBtn.classList.toggle('is-muted', newVol === 0);
      if (newVol > 0) row.dataset.preMuteVolume = newVol.toString();

      chrome.runtime.sendMessage({
        action: 'controlMedia',
        targetTabId: tabId,
        command: 'setVolume',
        value: e.target.value
      });
    });

    volGroup.appendChild(muteBtn);
    volGroup.appendChild(volRange);

    const speedSelect = document.createElement('select');
    speedSelect.className = 'speed-select';
    speedSelect.title = 'Playback Speed';
    const speedOptions = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 3.0, 4.0];
    const currentRate = parseFloat((primaryMedia.playbackRate || 1.0).toFixed(2));

    speedOptions.forEach((spd) => {
      const opt = document.createElement('option');
      opt.value = spd.toFixed(2);
      opt.textContent = `${spd}x`;
      if (Math.abs(currentRate - spd) < 0.05) {
        opt.selected = true;
      }
      speedSelect.appendChild(opt);
    });

    speedSelect.addEventListener('change', (e) => {
      chrome.runtime.sendMessage({
        action: 'controlMedia',
        targetTabId: tabId,
        command: 'setSpeed',
        value: e.target.value
      });
    });

    volSpeedRow.appendChild(volGroup);
    volSpeedRow.appendChild(speedSelect);

    metaGroup.appendChild(textBlock);
    metaGroup.appendChild(volSpeedRow);

    header.appendChild(artImg);
    header.appendChild(metaGroup);

    row.appendChild(header);

    // 2. Bottom Row: Playback Controls (Prev, Play, Next) + Duration Seek Bar
    const bottomRow = document.createElement('div');
    bottomRow.className = 'controls-bottom-inline';

    const playbackInline = document.createElement('div');
    playbackInline.className = 'playback-buttons-inline';

    const prevBtn = document.createElement('button');
    prevBtn.className = 'btn-secondary';
    prevBtn.title = 'Previous Track';
    prevBtn.appendChild(createSVGElement(SVG_ICONS.PREV));
    prevBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({
        action: 'controlMedia',
        targetTabId: tabId,
        command: 'prevTrack'
      });
    });

    const playBtn = document.createElement('button');
    playBtn.className = 'btn-icon play-btn';
    playBtn.title = isPlaying ? 'Pause' : 'Play';
    playBtn.appendChild(createSVGElement(isPlaying ? SVG_ICONS.PAUSE : SVG_ICONS.PLAY));

    // Lock optimistic play state to prevent background polling bounce with 300ms click throttling
    playBtn.addEventListener('click', () => {
      const now = Date.now();
      const lastClick = userClickTimeMap.get(tabId) || 0;
      if (now - lastClick < 300) return; // Prevent rapid sub-300ms click desync

      const nextPlayingState = !row.classList.contains('is-playing');

      userClickTimeMap.set(tabId, now);
      userClickStateMap.set(tabId, nextPlayingState);

      const timeStr = `${new Date().toLocaleTimeString()}.${String(now % 1000).padStart(3, '0')}`;
      console.log(`[GMC-USER-CLICK @ ${timeStr}] Tab #${tabId} Play/Pause clicked ➔ Optimistic state set to: ${nextPlayingState ? 'PLAYING ▶' : 'PAUSED ❚❚'} | Lock: +8000ms`);

      row.classList.toggle('is-playing', nextPlayingState);
      playBtn.replaceChildren(createSVGElement(nextPlayingState ? SVG_ICONS.PAUSE : SVG_ICONS.PLAY));

      chrome.runtime.sendMessage({
        action: 'controlMedia',
        targetTabId: tabId,
        command: 'togglePlay',
        desiredIsPlaying: nextPlayingState
      });
    });

    const nextBtn = document.createElement('button');
    nextBtn.className = 'btn-secondary';
    nextBtn.title = 'Next Track';
    nextBtn.appendChild(createSVGElement(SVG_ICONS.NEXT));
    nextBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({
        action: 'controlMedia',
        targetTabId: tabId,
        command: 'nextTrack'
      });
    });

    playbackInline.appendChild(prevBtn);
    playbackInline.appendChild(playBtn);
    playbackInline.appendChild(nextBtn);

    const seekContainer = document.createElement('div');
    seekContainer.className = 'seek-container';

    const seekRange = document.createElement('input');
    seekRange.type = 'range';
    seekRange.className = 'seek-range';
    seekRange.title = 'Seek Position';
    seekRange.min = '0';
    seekRange.max = primaryMedia.duration || '100';
    seekRange.value = primaryMedia.currentTime || '0';
    seekRange.addEventListener('mousedown', () => { isUserInteracting = true; });
    seekRange.addEventListener('mouseup', () => { isUserInteracting = false; });
    seekRange.addEventListener('change', (e) => {
      chrome.runtime.sendMessage({
        action: 'controlMedia',
        targetTabId: tabId,
        command: 'seek',
        value: e.target.value
      });
    });

    const timeText = document.createElement('span');
    timeText.className = 'time-text';
    timeText.textContent = `${formatTime(primaryMedia.currentTime)} / ${formatTime(primaryMedia.duration)}`;

    seekContainer.appendChild(seekRange);
    seekContainer.appendChild(timeText);

    bottomRow.appendChild(playbackInline);
    bottomRow.appendChild(seekContainer);

    row.appendChild(bottomRow);

    // Close / Remove Tab Button (Top-Right X)
    const closeBtn = document.createElement('button');
    closeBtn.className = 'btn-close';
    closeBtn.title = 'Close Tab';
    closeBtn.appendChild(createSVGElement('<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>'));
    
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      console.log(`[GMC-USER-CLICK] Close tab clicked for Tab #${tabId}`);
      row.style.opacity = '0';
      row.style.transform = 'scale(0.95)';
      row.style.transition = 'all 0.18s ease';
      setTimeout(() => {
        const appCard = row.closest('.app-card');
        row.remove();
        if (appCard && !appCard.querySelector('.media-item-row')) {
          appCard.remove();
        }
      }, 180);
      chrome.runtime.sendMessage({ action: 'closeTab', targetTabId: tabId });
    });

    row.appendChild(closeBtn);

    return row;
  }

  // Request live media status from background script (Background responds in 0ms via in-memory cache)
  function refreshMediaList() {
    chrome.runtime.sendMessage({ action: 'getAllMedia' }, (response) => {
      if (chrome.runtime.lastError) return;
      updatePopupView(response);
    });
  }

  // Handle external link clicks (Support & Ko-fi) reliably in browser extension context
  document.querySelectorAll('a.ext-link').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const href = link.getAttribute('href');
      if (href) {
        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
          chrome.tabs.create({ url: href });
        } else {
          window.open(href, '_blank');
        }
      }
    });
  });

  refreshMediaList();
  const pollInterval = setInterval(refreshMediaList, 300);

  window.addEventListener('unload', () => {
    clearInterval(pollInterval);
  });
});

