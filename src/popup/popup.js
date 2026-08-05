document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('media-tabs-list');
  const emptyState = document.getElementById('empty-state');
  const activeCountBadge = document.getElementById('active-media-count');

  function formatTime(seconds) {
    if (!seconds || isNaN(seconds) || seconds === Infinity) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function loadMediaTabs() {
    chrome.runtime.sendMessage({ action: 'getAllMediaTabs' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        renderEmptyState();
        return;
      }

      const mediaTabs = response.mediaTabs || [];
      if (mediaTabs.length === 0) {
        renderEmptyState();
      } else {
        renderMediaTabs(mediaTabs);
      }
    });
  }

  function renderEmptyState() {
    container.innerHTML = '';
    emptyState.classList.remove('hidden');
    activeCountBadge.textContent = '0 Active';
  }

  function renderMediaTabs(mediaTabs) {
    emptyState.classList.add('hidden');
    container.innerHTML = '';

    let totalPlaying = 0;

    mediaTabs.forEach((tabObj) => {
      const { tabId, tabTitle, tabFavIconUrl, media } = tabObj;
      const primaryMedia = media[0] || {};
      if (primaryMedia.isPlaying) totalPlaying++;

      const card = document.createElement('div');
      card.className = 'tab-card';

      // 1. Header (Favicon, Title, Jump to Tab)
      const header = document.createElement('div');
      header.className = 'tab-header';

      const info = document.createElement('div');
      info.className = 'tab-info';

      const icon = document.createElement('img');
      icon.className = 'tab-favicon';
      icon.src = tabFavIconUrl || '../icons/icon16.png';
      icon.alt = 'Tab Icon';

      const title = document.createElement('span');
      title.className = 'tab-title';
      title.textContent = tabTitle || 'Untitled Media Tab';

      info.appendChild(icon);
      info.appendChild(title);

      const focusBtn = document.createElement('button');
      focusBtn.className = 'focus-btn';
      focusBtn.textContent = 'Jump ↗';
      focusBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: 'focusTab', targetTabId: tabId });
      });

      header.appendChild(info);
      header.appendChild(focusBtn);
      card.appendChild(header);

      // 2. Main Playback Controls (Prev, Play/Pause, Next, Time Seek Bar)
      const mainRow = document.createElement('div');
      mainRow.className = 'controls-main';

      const prevBtn = document.createElement('button');
      prevBtn.className = 'btn-secondary';
      prevBtn.textContent = '⏮';
      prevBtn.title = 'Previous Track';
      prevBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({
          action: 'controlMedia',
          targetTabId: tabId,
          command: 'prevTrack'
        }, () => loadMediaTabs());
      });

      const playBtn = document.createElement('button');
      playBtn.className = 'btn-icon';
      playBtn.textContent = primaryMedia.isPlaying ? '⏸' : '▶';
      playBtn.title = primaryMedia.isPlaying ? 'Pause' : 'Play';
      playBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({
          action: 'controlMedia',
          targetTabId: tabId,
          command: 'togglePlay'
        }, () => loadMediaTabs());
      });

      const nextBtn = document.createElement('button');
      nextBtn.className = 'btn-secondary';
      nextBtn.textContent = '⏭';
      nextBtn.title = 'Next Track';
      nextBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({
          action: 'controlMedia',
          targetTabId: tabId,
          command: 'nextTrack'
        }, () => loadMediaTabs());
      });

      const seekContainer = document.createElement('div');
      seekContainer.className = 'seek-container';

      const timeText = document.createElement('span');
      timeText.className = 'time-text';
      timeText.textContent = `${formatTime(primaryMedia.currentTime)} / ${formatTime(primaryMedia.duration)}`;

      const seekRange = document.createElement('input');
      seekRange.type = 'range';
      seekRange.min = '0';
      seekRange.max = primaryMedia.duration || '100';
      seekRange.value = primaryMedia.currentTime || '0';
      seekRange.addEventListener('change', (e) => {
        chrome.runtime.sendMessage({
          action: 'controlMedia',
          targetTabId: tabId,
          command: 'seek',
          value: e.target.value
        });
      });

      seekContainer.appendChild(seekRange);
      seekContainer.appendChild(timeText);

      mainRow.appendChild(prevBtn);
      mainRow.appendChild(playBtn);
      mainRow.appendChild(nextBtn);
      mainRow.appendChild(seekContainer);
      card.appendChild(mainRow);

      // 3. Secondary Controls (Mute, Volume Range, Boost, Speed Pills, PiP)
      const secRow = document.createElement('div');
      secRow.className = 'controls-main';
      secRow.style.marginTop = '4px';

      const muteBtn = document.createElement('button');
      muteBtn.className = 'btn-secondary';
      muteBtn.textContent = primaryMedia.muted ? '🔇' : '🔊';
      muteBtn.title = primaryMedia.muted ? 'Unmute' : 'Mute';
      muteBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({
          action: 'controlMedia',
          targetTabId: tabId,
          command: 'toggleMute'
        }, () => loadMediaTabs());
      });

      const volRange = document.createElement('input');
      volRange.type = 'range';
      volRange.min = '0';
      volRange.max = '1';
      volRange.step = '0.05';
      volRange.value = primaryMedia.muted ? '0' : (primaryMedia.volume !== undefined ? primaryMedia.volume : '1');
      volRange.style.width = '70px';
      volRange.addEventListener('change', (e) => {
        chrome.runtime.sendMessage({
          action: 'controlMedia',
          targetTabId: tabId,
          command: 'setVolume',
          value: e.target.value
        });
      });

      const boostBtn = document.createElement('button');
      boostBtn.className = `btn-secondary ${primaryMedia.boostLevel > 1 ? 'active' : ''}`;
      boostBtn.textContent = '🚀';
      boostBtn.title = 'Volume Boost (200%)';
      boostBtn.addEventListener('click', () => {
        const nextBoost = primaryMedia.boostLevel > 1.5 ? 1.0 : 2.0;
        chrome.runtime.sendMessage({
          action: 'controlMedia',
          targetTabId: tabId,
          command: 'setAudioBoost',
          value: nextBoost
        }, () => loadMediaTabs());
      });

      const pipBtn = document.createElement('button');
      pipBtn.className = `btn-secondary ${primaryMedia.isPiP ? 'active' : ''}`;
      pipBtn.textContent = '🖼️';
      pipBtn.title = 'Picture-in-Picture';
      pipBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({
          action: 'controlMedia',
          targetTabId: tabId,
          command: 'togglePiP'
        }, () => loadMediaTabs());
      });

      // Speed pills
      const speedContainer = document.createElement('div');
      speedContainer.className = 'speed-pills';
      const speeds = [0.5, 1.0, 1.25, 1.5, 2.0];
      speeds.forEach((spd) => {
        const pill = document.createElement('button');
        pill.className = `pill ${Math.abs(primaryMedia.playbackRate - spd) < 0.05 ? 'active' : ''}`;
        pill.textContent = `${spd}x`;
        pill.addEventListener('click', () => {
          chrome.runtime.sendMessage({
            action: 'controlMedia',
            targetTabId: tabId,
            command: 'setSpeed',
            value: spd
          }, () => loadMediaTabs());
        });
        speedContainer.appendChild(pill);
      });

      secRow.appendChild(muteBtn);
      secRow.appendChild(volRange);
      secRow.appendChild(boostBtn);
      secRow.appendChild(pipBtn);
      secRow.appendChild(speedContainer);
      card.appendChild(secRow);

      container.appendChild(card);
    });

    activeCountBadge.textContent = `${mediaTabs.length} Active (${totalPlaying} Playing)`;
  }

  // Initial load & poll every 1.5s for live progress updates
  loadMediaTabs();
  setInterval(loadMediaTabs, 1500);
});
