document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('media-tabs-list');
  const emptyState = document.getElementById('empty-state');
  const activeCountBadge = document.getElementById('active-media-count');
  const ratingBar = document.getElementById('rating-bar');
  const rateUpBtn = document.getElementById('rate-up-btn');
  const rateDownBtn = document.getElementById('rate-down-btn');
  const rateDismissBtn = document.getElementById('rate-dismiss-btn');

  const RATING_THRESHOLD = 5;
  const REVIEW_URL = 'https://github.com/shashaank57/media-controls';
  const FEEDBACK_FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSeQpn2m7idaVyN6zwD3ANgK2fTpbS7obovtxKGI2tjmnZg9TQ/viewform?usp=dialog';

  let controlActionCount = 0;
  let ratingDismissed = false;

  function updateRatingBar() {
    if (!ratingBar) return;
    const shouldShow = controlActionCount >= RATING_THRESHOLD && !ratingDismissed;
    ratingBar.classList.toggle('hidden', !shouldShow);
  }

  function dismissRatingBar() {
    ratingDismissed = true;
    updateRatingBar();
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ ratingDismissed: true });
    }
  }

  function recordControlAction() {
    if (ratingDismissed) return;
    controlActionCount += 1;
    updateRatingBar();
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ controlActionCount });
    }
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['controlActionCount', 'ratingDismissed'], (data) => {
      controlActionCount = Number(data?.controlActionCount) || 0;
      ratingDismissed = Boolean(data?.ratingDismissed);
      updateRatingBar();
    });
  }

  let isUserInteracting = false;
  window.addEventListener('pointerup', () => { isUserInteracting = false; });
  window.addEventListener('mouseup', () => { isUserInteracting = false; });
  window.addEventListener('blur', () => { isUserInteracting = false; });

  const SVG_ICONS = {
    PLAY: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>',
    PAUSE: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="4" height="16" rx="1"></rect><rect x="15" y="4" width="4" height="16" rx="1"></rect></svg>',
    PREV: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="19 20 9 12 19 4 19 20"></polygon><line x1="5" y1="19" x2="5" y2="5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"></line></svg>',
    NEXT: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"></line></svg>',
    MUTE: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="1" y1="1" x2="23" y2="23"></line><path d="M9 9v6a1 1 0 0 0 1 1h4l5 5V4L15 9H9z"></path></svg>',
    UNMUTE: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>'
  };

  const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 3.0, 4.0];
  const OPTIMISTIC_LOCK_MS = 1200;

  function formatTime(seconds) {
    if (!seconds || isNaN(seconds) || seconds === Infinity) return '0:00';
    const total = Math.max(0, Math.floor(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function createSVGElement(svgString) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString.trim(), 'text/html');
    return doc.body.firstChild;
  }

  function findAppCardByName(catName) {
    const cards = container.querySelectorAll('.app-card');
    for (let i = 0; i < cards.length; i++) {
      if (cards[i].dataset.catName === catName) return cards[i];
    }
    return null;
  }

  function setSpeedSelectValue(speedSelect, rawRate) {
    const rate = parseFloat(rawRate);
    if (!Number.isFinite(rate) || rate <= 0) return;
    const formatted = rate.toFixed(2);

    // Match existing option within tiny tolerance
    let matchedValue = null;
    for (let i = 0; i < speedSelect.options.length; i++) {
      const optVal = parseFloat(speedSelect.options[i].value);
      if (Math.abs(optVal - rate) < 0.01) {
        matchedValue = speedSelect.options[i].value;
        break;
      }
    }

    if (matchedValue !== null) {
      if (speedSelect.value !== matchedValue) speedSelect.value = matchedValue;
      return;
    }

    // Add a custom option for non-standard speeds so the select is never blank
    let customOpt = speedSelect.querySelector('option[data-custom="true"]');
    if (!customOpt) {
      customOpt = document.createElement('option');
      customOpt.dataset.custom = 'true';
      speedSelect.appendChild(customOpt);
    }
    customOpt.value = formatted;
    customOpt.textContent = `${Number(formatted)}x`;
    speedSelect.value = formatted;
  }

  // Smooth Mute Slider Glide Micro-Animation
  function animateVolumeSlider(slider, targetVal, durationMs = 200) {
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

    wrapper.addEventListener('mouseenter', startScrolling);
    wrapper.addEventListener('mouseleave', () => {
      clearInterval(scrollInterval);
      clearTimeout(initialPauseTimeout);
      clearTimeout(endPauseTimeout);
      wrapper.scrollLeft = 0;
    });
  }

  const userClickTimeMap = new Map();  // tabId -> timestamp
  const userClickStateMap = new Map(); // tabId -> boolean (isPlaying)
  const tabMetaMap = new Map();        // tabId -> latest { frameId, targetIndex }

  let lastNonEmptyTimestamp = Date.now();

  function getEffectivePlayingState(tabId, bgIsPlaying, now) {
    const clickTime = userClickTimeMap.get(tabId) || 0;
    if (clickTime && (now - clickTime) < OPTIMISTIC_LOCK_MS) {
      const desired = userClickStateMap.get(tabId);
      if (bgIsPlaying === desired) {
        userClickTimeMap.delete(tabId);
        userClickStateMap.delete(tabId);
        return bgIsPlaying;
      }
      return desired;
    }
    return bgIsPlaying;
  }

  function sendControlCommand(tabId, command, extra = {}, onDone) {
    if (command !== 'setVolume' && command !== 'seek') {
      recordControlAction();
    }
    const meta = tabMetaMap.get(tabId) || {};
    chrome.runtime.sendMessage(
      {
        action: 'controlMedia',
        targetTabId: tabId,
        frameId: meta.frameId,
        targetIndex: meta.targetIndex || 0,
        command,
        ...extra
      },
      (res) => {
        if (chrome.runtime.lastError) {
          if (onDone) onDone(null);
          return;
        }
        if (onDone) onDone(res);
      }
    );
  }

  function updatePopupView(response) {
    const mediaTabs = (response && Array.isArray(response.mediaTabs)) ? response.mediaTabs : [];
    const now = Date.now();

    if (mediaTabs.length > 0) {
      lastNonEmptyTimestamp = now;
      emptyState.classList.add('hidden');
    } else {
      if ((now - lastNonEmptyTimestamp) > 1200) {
        container.replaceChildren();
        emptyState.classList.remove('hidden');
        if (activeCountBadge) activeCountBadge.textContent = '0 Active';
      }
      return;
    }

    if (activeCountBadge) {
      const playingCount = mediaTabs.filter((t) => getEffectivePlayingState(t.tabId, t.isPlaying, now)).length;
      activeCountBadge.textContent = `${playingCount} Active`;
    }

    const currentTabIds = new Set(mediaTabs.map((t) => t.tabId));

    // Remove rows for tabs that no longer exist
    container.querySelectorAll('.media-item-row').forEach((row) => {
      const id = parseInt(row.dataset.tabId, 10);
      if (!currentTabIds.has(id)) {
        row.remove();
        tabMetaMap.delete(id);
        userClickTimeMap.delete(id);
        userClickStateMap.delete(id);
      }
    });

    // Remove empty app cards
    container.querySelectorAll('.app-card').forEach((card) => {
      if (!card.querySelector('.media-item-row')) {
        card.remove();
      }
    });

    // Group by platform/category
    const grouped = {};
    mediaTabs.forEach((t) => {
      const primaryMedia = (t.media && t.media[0]) || {};
      tabMetaMap.set(t.tabId, {
        frameId: typeof t.frameId === 'number' ? t.frameId : undefined,
        targetIndex: typeof primaryMedia.index === 'number' ? primaryMedia.index : 0
      });

      const catKey = t.appCategory ? t.appCategory.name : 'Web Players';
      if (!grouped[catKey]) grouped[catKey] = [];
      grouped[catKey].push(t);
    });

    Object.keys(grouped).forEach((catName) => {
      let appCard = findAppCardByName(catName);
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
      }

      grouped[catName].forEach((tabObj) => {
        let row = appCard.querySelector(`.media-item-row[data-tab-id="${tabObj.tabId}"]`);
        if (!row) {
          row = createMediaItemRow(tabObj);
          appCard.appendChild(row);
          row.querySelectorAll('.scroll-wrapper').forEach((w) => setupHoverScroll(w));
        }
      });
    });

    if (isUserInteracting) return;

    mediaTabs.forEach((tabObj) => {
      const row = container.querySelector(`.media-item-row[data-tab-id="${tabObj.tabId}"]`);
      if (!row) return;

      const primaryMedia = (tabObj.media && tabObj.media[0]) || {};
      const effectiveIsPlaying = getEffectivePlayingState(tabObj.tabId, tabObj.isPlaying, now);

      row.classList.toggle('is-playing', effectiveIsPlaying);

      const titleEl = row.querySelector('.track-title');
      const artistEl = row.querySelector('.track-artist');
      const artImg = row.querySelector('.track-artwork');

      const displayTitle = tabObj.trackMeta?.title || tabObj.tabTitle || 'Untitled Media';
      const displayArtist = tabObj.trackMeta?.artist || '';

      if (titleEl && displayTitle && titleEl.textContent.trim() !== displayTitle.trim()) {
        titleEl.textContent = displayTitle;
        const titleWrapper = titleEl.closest('.scroll-wrapper');
        if (titleWrapper) {
          titleWrapper.dataset.scrollBound = 'false';
          setupHoverScroll(titleWrapper);
        }
      }
      if (artistEl && artistEl.textContent.trim() !== displayArtist.trim()) {
        artistEl.textContent = displayArtist;
        const artistWrapper = artistEl.closest('.scroll-wrapper');
        if (artistWrapper) {
          artistWrapper.dataset.scrollBound = 'false';
          setupHoverScroll(artistWrapper);
        }
      }
      if (artImg && tabObj.trackMeta?.artwork && artImg.src !== tabObj.trackMeta.artwork) {
        artImg.src = tabObj.trackMeta.artwork;
      }

      const seekRange = row.querySelector('.seek-range');
      const timeText = row.querySelector('.time-text');
      const duration = Number.isFinite(primaryMedia.duration) && primaryMedia.duration > 0 ? primaryMedia.duration : 0;
      const currentTime = Number.isFinite(primaryMedia.currentTime) && primaryMedia.currentTime >= 0 ? primaryMedia.currentTime : 0;

      if (seekRange && !seekRange.matches(':active') && !seekRange.matches(':focus')) {
        seekRange.max = duration > 0 ? duration : 100;
        seekRange.value = Math.min(currentTime, parseFloat(seekRange.max));
        seekRange.disabled = duration <= 0;
      }
      if (timeText && (!seekRange || !seekRange.matches(':active'))) {
        timeText.textContent = `${formatTime(currentTime)} / ${formatTime(duration)}`;
      }

      const playBtn = row.querySelector('.play-btn');
      if (playBtn) {
        const currentIconIsPause = playBtn.querySelector('rect') !== null;
        if (currentIconIsPause !== effectiveIsPlaying) {
          playBtn.title = effectiveIsPlaying ? 'Pause' : 'Play';
          playBtn.replaceChildren(createSVGElement(effectiveIsPlaying ? SVG_ICONS.PAUSE : SVG_ICONS.PLAY));
        }
      }

      const muteBtn = row.querySelector('.mute-btn');
      const volRange = row.querySelector('.vol-range');
      const userMuteClickTime = parseInt(row.dataset.userMuteClickTime || '0', 10);
      const isMuteClickLockActive = (now - userMuteClickTime) < 1200;

      if (muteBtn && !isMuteClickLockActive) {
        const isMuted = !!primaryMedia.muted;
        const currentIconIsMute = muteBtn.classList.contains('is-muted');
        if (currentIconIsMute !== isMuted) {
          muteBtn.classList.toggle('is-muted', isMuted);
          muteBtn.title = isMuted ? 'Unmute' : 'Mute';
          muteBtn.replaceChildren(createSVGElement(isMuted ? SVG_ICONS.MUTE : SVG_ICONS.UNMUTE));
        }
      }
      if (volRange && !volRange.matches(':active') && !volRange.matches(':focus') && !isMuteClickLockActive) {
        volRange.value = primaryMedia.muted ? '0' : (primaryMedia.volume !== undefined ? primaryMedia.volume : '1');
      }

      const speedSelect = row.querySelector('.speed-select');
      if (speedSelect && !speedSelect.matches(':focus')) {
        setSpeedSelectValue(speedSelect, primaryMedia.playbackRate || 1.0);
      }
    });
  }

  function createMediaItemRow(tabObj) {
    const { tabId, tabTitle, tabFavIconUrl, isPlaying: bgIsPlaying, trackMeta, media } = tabObj;
    const primaryMedia = (media && media[0]) || {};
    const isPlaying = getEffectivePlayingState(tabId, bgIsPlaying, Date.now());

    const row = document.createElement('div');
    row.className = `media-item-row ${isPlaying ? 'is-playing' : ''}`;
    row.dataset.tabId = tabId.toString();

    const header = document.createElement('div');
    header.className = 'tab-header';

    const artImg = document.createElement('img');
    artImg.className = 'track-artwork';
    artImg.src = trackMeta?.artwork || tabFavIconUrl || '../icons/icon128.png';
    artImg.title = 'Click to jump & scroll to player ↗';
    artImg.onerror = () => {
      if (tabFavIconUrl && artImg.src !== tabFavIconUrl) {
        artImg.src = tabFavIconUrl;
      } else {
        artImg.src = '../icons/icon128.png';
      }
    };
    artImg.addEventListener('click', () => {
      const meta = tabMetaMap.get(tabId) || {};
      chrome.runtime.sendMessage({ action: 'focusTab', targetTabId: tabId, targetIndex: meta.targetIndex || 0 });
    });

    const metaGroup = document.createElement('div');
    metaGroup.className = 'meta-group';

    const textBlock = document.createElement('div');
    textBlock.className = 'meta-text-block';

    const fullTitle = trackMeta?.title || tabTitle || 'Untitled Media';
    const fullArtist = trackMeta?.artist || '';

    const titleWrapper = document.createElement('div');
    titleWrapper.className = 'scroll-wrapper';
    titleWrapper.title = 'Click to jump & scroll to player ↗';
    titleWrapper.style.cursor = 'pointer';
    titleWrapper.addEventListener('click', () => {
      const meta = tabMetaMap.get(tabId) || {};
      chrome.runtime.sendMessage({ action: 'focusTab', targetTabId: tabId, targetIndex: meta.targetIndex || 0 });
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

    // Volume & Speed Control Row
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

    muteBtn.addEventListener('click', () => {
      row.dataset.userMuteClickTime = Date.now().toString();
      const nextMutedState = !muteBtn.classList.contains('is-muted');
      muteBtn.classList.toggle('is-muted', nextMutedState);
      muteBtn.title = nextMutedState ? 'Unmute' : 'Mute';

      let targetVolume = 0;
      if (nextMutedState) {
        const curVal = parseFloat(volRange.value);
        if (curVal > 0) row.dataset.preMuteVolume = curVal.toString();
      } else {
        targetVolume = parseFloat(row.dataset.preMuteVolume || '1');
        if (targetVolume <= 0) targetVolume = 1;
      }

      animateVolumeSlider(volRange, targetVolume, 200);
      muteBtn.replaceChildren(createSVGElement(nextMutedState ? SVG_ICONS.MUTE : SVG_ICONS.UNMUTE));

      if (nextMutedState) {
        sendControlCommand(tabId, 'toggleMute');
      } else {
        sendControlCommand(tabId, 'setVolume', { value: targetVolume });
      }
    });

    volRange.addEventListener('pointerdown', () => { isUserInteracting = true; });
    volRange.addEventListener('input', (e) => {
      row.dataset.userMuteClickTime = Date.now().toString();
      const newVol = parseFloat(e.target.value);
      const isMuted = newVol === 0;
      muteBtn.classList.toggle('is-muted', isMuted);
      muteBtn.title = isMuted ? 'Unmute' : 'Mute';
      muteBtn.replaceChildren(createSVGElement(isMuted ? SVG_ICONS.MUTE : SVG_ICONS.UNMUTE));
      if (newVol > 0) row.dataset.preMuteVolume = newVol.toString();
      sendControlCommand(tabId, 'setVolume', { value: newVol });
    });
    volRange.addEventListener('change', (e) => {
      isUserInteracting = false;
      sendControlCommand(tabId, 'setVolume', { value: parseFloat(e.target.value) });
    });

    volGroup.appendChild(muteBtn);
    volGroup.appendChild(volRange);

    const speedSelect = document.createElement('select');
    speedSelect.className = 'speed-select';
    speedSelect.title = 'Playback Speed';
    SPEED_OPTIONS.forEach((spd) => {
      const opt = document.createElement('option');
      opt.value = spd.toFixed(2);
      opt.textContent = `${spd}x`;
      speedSelect.appendChild(opt);
    });
    setSpeedSelectValue(speedSelect, primaryMedia.playbackRate || 1.0);

    speedSelect.addEventListener('change', (e) => {
      sendControlCommand(tabId, 'setSpeed', { value: e.target.value });
    });

    volSpeedRow.appendChild(volGroup);
    volSpeedRow.appendChild(speedSelect);

    metaGroup.appendChild(textBlock);
    metaGroup.appendChild(volSpeedRow);

    header.appendChild(artImg);
    header.appendChild(metaGroup);
    row.appendChild(header);

    // Bottom Row: Playback Controls + Seek Bar
    const bottomRow = document.createElement('div');
    bottomRow.className = 'controls-bottom-inline';

    const playbackInline = document.createElement('div');
    playbackInline.className = 'playback-buttons-inline';

    const prevBtn = document.createElement('button');
    prevBtn.className = 'btn-secondary';
    prevBtn.title = 'Previous Track';
    prevBtn.appendChild(createSVGElement(SVG_ICONS.PREV));
    prevBtn.addEventListener('click', () => {
      sendControlCommand(tabId, 'prevTrack', {}, () => {
        setTimeout(refreshMediaList, 250);
      });
    });

    const playBtn = document.createElement('button');
    playBtn.className = 'btn-icon play-btn';
    playBtn.title = isPlaying ? 'Pause' : 'Play';
    playBtn.appendChild(createSVGElement(isPlaying ? SVG_ICONS.PAUSE : SVG_ICONS.PLAY));

    playBtn.addEventListener('click', () => {
      const now = Date.now();
      const lastClick = userClickTimeMap.get(tabId) || 0;
      if (now - lastClick < 200) return;

      const prevPlayingState = row.classList.contains('is-playing');
      const nextPlayingState = !prevPlayingState;

      userClickTimeMap.set(tabId, now);
      userClickStateMap.set(tabId, nextPlayingState);

      row.classList.toggle('is-playing', nextPlayingState);
      playBtn.title = nextPlayingState ? 'Pause' : 'Play';
      playBtn.replaceChildren(createSVGElement(nextPlayingState ? SVG_ICONS.PAUSE : SVG_ICONS.PLAY));

      sendControlCommand(tabId, 'togglePlay', { desiredIsPlaying: nextPlayingState }, (res) => {
        if (res && res.success === false) {
          // Revert immediately if command failed
          userClickTimeMap.delete(tabId);
          userClickStateMap.delete(tabId);
          row.classList.toggle('is-playing', prevPlayingState);
          playBtn.title = prevPlayingState ? 'Pause' : 'Play';
          playBtn.replaceChildren(createSVGElement(prevPlayingState ? SVG_ICONS.PAUSE : SVG_ICONS.PLAY));
        }
        setTimeout(refreshMediaList, 200);
      });
    });

    const nextBtn = document.createElement('button');
    nextBtn.className = 'btn-secondary';
    nextBtn.title = 'Next Track';
    nextBtn.appendChild(createSVGElement(SVG_ICONS.NEXT));
    nextBtn.addEventListener('click', () => {
      sendControlCommand(tabId, 'nextTrack', {}, () => {
        setTimeout(refreshMediaList, 250);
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
    const initialDuration = Number.isFinite(primaryMedia.duration) && primaryMedia.duration > 0 ? primaryMedia.duration : 0;
    seekRange.max = initialDuration > 0 ? initialDuration : 100;
    seekRange.value = primaryMedia.currentTime || 0;
    seekRange.disabled = initialDuration <= 0;

    const timeText = document.createElement('span');
    timeText.className = 'time-text';
    timeText.textContent = `${formatTime(primaryMedia.currentTime)} / ${formatTime(initialDuration)}`;

    seekRange.addEventListener('pointerdown', () => { isUserInteracting = true; });
    seekRange.addEventListener('input', (e) => {
      const targetVal = parseFloat(e.target.value) || 0;
      const maxVal = parseFloat(seekRange.max) || 0;
      timeText.textContent = `${formatTime(targetVal)} / ${formatTime(maxVal)}`;
    });
    seekRange.addEventListener('change', (e) => {
      isUserInteracting = false;
      sendControlCommand(tabId, 'seek', { value: parseFloat(e.target.value) });
    });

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

  function refreshMediaList() {
    chrome.runtime.sendMessage({ action: 'getAllMedia' }, (response) => {
      if (chrome.runtime.lastError) return;
      updatePopupView(response);
    });
  }

  if (rateUpBtn) {
    rateUpBtn.addEventListener('click', () => {
      dismissRatingBar();
      chrome.tabs.create({ url: REVIEW_URL });
    });
  }
  if (rateDownBtn) {
    rateDownBtn.addEventListener('click', () => {
      dismissRatingBar();
      chrome.tabs.create({ url: FEEDBACK_FORM_URL });
    });
  }
  if (rateDismissBtn) {
    rateDismissBtn.addEventListener('click', dismissRatingBar);
  }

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
  const pollInterval = setInterval(refreshMediaList, 750);

  window.addEventListener('unload', () => {
    clearInterval(pollInterval);
  });
});
