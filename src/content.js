// Content Script for Global Browser Media Controller
(function () {
  let audioCtxMap = new WeakMap();
  let cachedMetadata = { title: '', artist: '', artwork: '' };

  // Helper to identify and ignore Captchas, tracking pixels, hover preview clips, and non-user audio clips
  function isCaptchaOrTrackingMedia(el) {
    if (!el) return true;

    const src = (el.currentSrc || el.src || '').toLowerCase();
    const className = (el.className || '').toString().toLowerCase();
    const id = (el.id || '').toLowerCase();

    // 1. Check URL patterns (reCAPTCHA, hCaptcha, Google Captcha, analytics)
    if (src.includes('recaptcha') || src.includes('hcaptcha') || src.includes('captcha') || src.includes('doubleclick') || src.includes('analytics')) {
      return true;
    }

    // 2. Check DOM Class & ID patterns
    if (className.includes('recaptcha') || className.includes('captcha') || className.includes('rc-audio') || id.includes('recaptcha') || id.includes('captcha')) {
      return true;
    }

    // 3. Ignore YouTube / Reddit / Twitter inline thumbnail hover preview clips
    if (className.includes('inline-preview') || className.includes('inline-player') || className.includes('preview-video') || id.includes('inline-preview')) {
      return true;
    }

    // 4. Check ancestor elements for captcha or hover preview containers
    let parent = el.parentElement;
    let depth = 0;
    while (parent && depth < 6) {
      const pClass = (parent.className || '').toString().toLowerCase();
      const pId = (parent.id || '').toLowerCase();
      const pTag = (parent.tagName || '').toLowerCase();

      if (pClass.includes('recaptcha') || pClass.includes('g-recaptcha') || pClass.includes('captcha') || pId.includes('recaptcha') || pId.includes('captcha')) {
        return true;
      }
      if (pClass.includes('inline-preview') || pClass.includes('inline-unreelt') || pTag.includes('ytd-inline-preview-renderer') || pId.includes('inline-preview-player')) {
        return true;
      }
      parent = parent.parentElement;
      depth++;
    }

    // 5. Ignore tiny UI sound effects (< 3.5 seconds duration without visible controls)
    if (el.tagName.toLowerCase() === 'audio' && el.duration > 0 && el.duration < 3.5 && !el.controls) {
      return true;
    }

    return false;
  }

  // Extract real-time track metadata (MediaSession API + DOM selectors)
  function getTrackMetadata() {
    let title = document.title || '';
    let artist = '';
    let artwork = '';

    // Check MediaSession API metadata
    if (navigator.mediaSession && navigator.mediaSession.metadata) {
      const meta = navigator.mediaSession.metadata;
      if (meta.title) title = meta.title;
      if (meta.artist) artist = meta.artist;
      if (meta.artwork && meta.artwork.length > 0) {
        artwork = meta.artwork[meta.artwork.length - 1].src;
      }
    }

    const host = window.location.hostname;

    // Spotify Web Player
    if (host.includes('spotify.com')) {
      const titleEl = document.querySelector('[data-testid="context-item-link"], [data-testid="now-playing-widget"] a');
      const artistEl = document.querySelector('[data-testid="context-item-info-artist"], [data-testid="now-playing-widget"] span');
      const artEl = document.querySelector('[data-testid="cover-art-image"]');
      if (titleEl && titleEl.textContent) title = titleEl.textContent.trim();
      if (artistEl && artistEl.textContent) artist = artistEl.textContent.trim();
      if (artEl && artEl.src) artwork = artEl.src;
    } 
    // YouTube Music
    else if (host.includes('music.youtube.com')) {
      const titleEl = document.querySelector('ytmusic-player-bar .title, .ytmusic-player-bar.title');
      const artistEl = document.querySelector('ytmusic-player-bar .byline, .ytmusic-player-bar.byline');
      const artEl = document.querySelector('ytmusic-player-bar .image, img.ytmusic-player-bar');
      if (titleEl && titleEl.textContent) title = titleEl.textContent.trim();
      if (artistEl && artistEl.textContent) artist = artistEl.textContent.trim();
      if (artEl && artEl.src) artwork = artEl.src;
    }
    // YouTube
    else if (host.includes('youtube.com')) {
      const titleEl = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.title');
      if (titleEl && titleEl.textContent) title = titleEl.textContent.trim();
    }
    // SoundCloud
    else if (host.includes('soundcloud.com')) {
      const titleEl = document.querySelector('.playbackSoundBadge__titleLink span:not(.visuallyhidden)');
      const artistEl = document.querySelector('.playbackSoundBadge__lightLink');
      if (titleEl && titleEl.textContent) title = titleEl.textContent.trim();
      if (artistEl && artistEl.textContent) artist = artistEl.textContent.trim();
    }

    // Clean up title (strip site suffixes)
    title = title.replace(/\s*-\s*YouTube Music$/i, '').replace(/\s*-\s*YouTube$/i, '').replace(/\s*-\s*Spotify$/i, '');

    // Cache valid metadata so track info is retained even when music pauses/stops
    if (title && title !== 'YouTube' && title !== 'Spotify' && title !== 'YouTube Music') {
      cachedMetadata.title = title;
    }
    if (artist) cachedMetadata.artist = artist;
    if (artwork) cachedMetadata.artwork = artwork;

    return {
      title: cachedMetadata.title || document.title,
      artist: cachedMetadata.artist || '',
      artwork: cachedMetadata.artwork || ''
    };
  }

  // Find all real video and audio elements on page (filtering out captchas & hover preview clips)
  function getMediaElements() {
    const mediaNodes = Array.from(document.querySelectorAll('video, audio'));
    
    // Also scan shadow DOM if present
    document.querySelectorAll('*').forEach((el) => {
      if (el.shadowRoot) {
        mediaNodes.push(...Array.from(el.shadowRoot.querySelectorAll('video, audio')));
      }
    });

    return mediaNodes.filter((m) => {
      if (isCaptchaOrTrackingMedia(m)) return false;
      return m.readyState >= 1 || m.src || m.currentSrc || m.duration > 0 || !m.paused;
    });
  }

  // Setup Web Audio API Gain Node for Volume Boosting
  function getOrCreateAudioBoost(media) {
    if (audioCtxMap.has(media)) {
      return audioCtxMap.get(media);
    }

    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;

      const ctx = new AudioContext();
      const source = ctx.createMediaElementSource(media);
      const gainNode = ctx.createGain();

      source.connect(gainNode);
      gainNode.connect(ctx.destination);

      const boostObj = { ctx, source, gainNode, boostLevel: 1.0 };
      audioCtxMap.set(media, boostObj);
      return boostObj;
    } catch (e) {
      return null;
    }
  }

  // Site-specific track skipper for Spotify, YouTube Music, SoundCloud, YouTube
  function triggerSiteTrackSkip(direction) {
    const host = window.location.hostname;

    if (host.includes('spotify.com')) {
      const selector = direction === 'next'
        ? 'button[data-testid="control-button-skip-forward"]'
        : 'button[data-testid="control-button-skip-back"]';
      const btn = document.querySelector(selector);
      if (btn) { btn.click(); return true; }
    }

    if (host.includes('music.youtube.com')) {
      const selector = direction === 'next'
        ? '.next-button, button.next-button, ytd-player-bar .next-button'
        : '.previous-button, button.previous-button, ytd-player-bar .previous-button';
      const btn = document.querySelector(selector);
      if (btn) { btn.click(); return true; }
    }

    if (host.includes('youtube.com')) {
      const btn = document.querySelector(direction === 'next' ? '.ytp-next-button' : '.ytp-prev-button');
      if (btn) { btn.click(); return true; }
    }

    if (host.includes('soundcloud.com')) {
      const btn = document.querySelector(direction === 'next' ? '.skipControl__next' : '.skipControl__previous');
      if (btn) { btn.click(); return true; }
    }

    return false;
  }

  // Handle incoming command execution
  function executeCommand(command, value, targetIndex = 0) {
    const elements = getMediaElements();
    const media = elements[targetIndex] || elements[0];

    switch (command) {
      case 'nextTrack':
        if (!triggerSiteTrackSkip('next')) {
          if (media && media.duration) {
            media.currentTime = Math.min(media.duration, media.currentTime + 10);
          }
        }
        break;

      case 'prevTrack':
        if (!triggerSiteTrackSkip('prev')) {
          if (media) {
            media.currentTime = Math.max(0, media.currentTime - 10);
          }
        }
        break;

      case 'togglePlay':
        if (media) {
          if (media.paused) {
            media.play();
          } else {
            media.pause();
          }
        }
        break;

      case 'setSpeed':
        if (media) {
          const newSpeed = Math.max(0.1, Math.min(16.0, parseFloat(value) || 1.0));
          media.playbackRate = newSpeed;
        }
        break;

      case 'adjustSpeed':
        if (media) {
          const currentSpeed = media.playbackRate || 1.0;
          const speedDelta = parseFloat(value) || 0.25;
          const adjustedSpeed = Math.max(0.1, Math.min(16.0, currentSpeed + speedDelta));
          media.playbackRate = adjustedSpeed;
        }
        break;

      case 'setVolume':
        if (media) {
          const vol = Math.max(0, Math.min(1, parseFloat(value)));
          media.volume = vol;
          media.muted = vol === 0;
        }
        break;

      case 'setAudioBoost':
        if (media) {
          const boostVal = Math.max(1.0, Math.min(4.0, parseFloat(value) || 1.0));
          const boostObj = getOrCreateAudioBoost(media);
          if (boostObj) {
            boostObj.gainNode.gain.value = boostVal;
            boostObj.boostLevel = boostVal;
          }
        }
        break;

      case 'toggleMute':
        if (media) {
          media.muted = !media.muted;
        }
        break;

      case 'seek':
        if (media && media.duration) {
          media.currentTime = Math.max(0, Math.min(media.duration, parseFloat(value)));
        }
        break;
    }

    return { success: true };
  }

  // Respond to background messages
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'getMediaInfo') {
      const elements = getMediaElements();
      const hasMedia = elements.length > 0;
      const trackMeta = getTrackMetadata();

      const mediaList = elements.map((m, index) => {
        const boostObj = audioCtxMap.get(m);
        return {
          index,
          type: m.tagName.toLowerCase(),
          src: m.currentSrc || m.src || '',
          isPlaying: !m.paused && !m.ended && m.readyState > 2,
          currentTime: m.currentTime || 0,
          duration: m.duration || 0,
          volume: m.volume,
          muted: m.muted,
          playbackRate: m.playbackRate || 1.0,
          boostLevel: boostObj ? boostObj.boostLevel : 1.0,
          isPiP: document.pictureInPictureElement === m,
          trackTitle: trackMeta.title,
          trackArtist: trackMeta.artist,
          trackArtwork: trackMeta.artwork
        };
      });

      sendResponse({ hasMedia, trackMeta, mediaList });
      return true;
    }

    if (msg.action === 'executeMediaCommand') {
      const result = executeCommand(msg.command, msg.value, msg.targetIndex || 0);
      sendResponse(result);
      return true;
    }
  });
})();
