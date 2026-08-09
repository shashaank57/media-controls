// Content Script for Global Browser Media Controller (Universal MediaSession + HTML5 Hook Architecture)
(function () {
  let audioCtxMap = new WeakMap();
  let cachedMetadata = { title: '', artist: '', artwork: '' };

  // Inject Main-World Page Hooks into (document.head || document.documentElement)
  function injectMainWorldHooks() {
    try {
      const script = document.createElement('script');
      script.src = chrome.runtime.getURL('injected-hooks.js');
      script.async = false;
      (document.head || document.documentElement).appendChild(script);
      script.onload = () => script.remove();
    } catch (e) {
      // Fallback
    }
  }
  injectMainWorldHooks();

  let interceptedMeta = { title: '', artist: '', artwork: '' };
  window.addEventListener('gmc-metadata-update', (e) => {
    if (e.detail) {
      if (e.detail.title) interceptedMeta.title = e.detail.title;
      if (e.detail.artist) interceptedMeta.artist = e.detail.artist;
      if (e.detail.artwork) interceptedMeta.artwork = e.detail.artwork;
    }
  });

  let interceptedPosition = { duration: 0, position: 0, playbackRate: 1 };
  window.addEventListener('gmc-position-update', (e) => {
    if (e.detail) {
      interceptedPosition = {
        duration: e.detail.duration || 0,
        position: e.detail.position || 0,
        playbackRate: e.detail.playbackRate || 1
      };
    }
  });

  function parseTimeStr(str) {
    if (!str) return 0;
    const match = str.match(/(\d+:)?\d+:\d+/);
    if (!match) return 0;
    const parts = match[0].split(':').map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) return parts[0] * 60 + parts[1];
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  function getSitePlaybackTime() {
    let curTime = 0;
    let dur = 0;

    if (interceptedPosition.duration > 0) {
      dur = interceptedPosition.duration;
      curTime = interceptedPosition.position || 0;
    }

    if (dur === 0) {
      // 1. SoundCloud progressbar aria attribute extraction
      const scProgress = document.querySelector('.playbackTimeline__progressWrapper[role="progressbar"]');
      if (scProgress) {
        const valNow = parseFloat(scProgress.getAttribute('aria-valuenow'));
        const valMax = parseFloat(scProgress.getAttribute('aria-valuemax'));
        if (Number.isFinite(valMax) && valMax > 0) dur = valMax;
        if (Number.isFinite(valNow) && valNow >= 0) curTime = valNow;
      }

      // 2. DOM text fallbacks with time pattern regex
      if (dur === 0) {
        const posEl = document.querySelector('[data-testid="playback-position"], .playbackTimeline__timePassed span[aria-hidden="true"], .playbackTimeline__timePassed');
        const durEl = document.querySelector('[data-testid="playback-duration"], .playbackTimeline__duration span[aria-hidden="true"], .playbackTimeline__duration');
        if (posEl && posEl.textContent) curTime = parseTimeStr(posEl.textContent);
        if (durEl && durEl.textContent) dur = parseTimeStr(durEl.textContent);
      }
    }

    return { currentTime: curTime, duration: dur };
  }

  function triggerPageMediaAction(action, details = {}) {
    window.dispatchEvent(new CustomEvent('gmc-execute-action', { detail: { action, details } }));
  }

  // Listen to native DOM play/pause media events for 0ms ground truth
  let lastNativeMediaPauseMs = 0;
  let lastNativeMediaPlayMs = 0;

  document.addEventListener('pause', (e) => {
    if (e.target && (e.target.tagName === 'AUDIO' || e.target.tagName === 'VIDEO')) {
      lastNativeMediaPauseMs = Date.now();
    }
  }, true);

  document.addEventListener('play', (e) => {
    if (e.target && (e.target.tagName === 'AUDIO' || e.target.tagName === 'VIDEO')) {
      lastNativeMediaPlayMs = Date.now();
    }
  }, true);

  // Helper to identify and ignore Captchas, tracking pixels, hover preview clips, voice search, muted background loops & UI sound effects
  function isCaptchaOrTrackingMedia(el) {
    if (!el) return true;

    const src = (el.currentSrc || el.src || '').toLowerCase();
    const className = (el.className || '').toString().toLowerCase();
    const id = (el.id || '').toLowerCase();
    const hasMediaSession = !!(interceptedMeta.title || (navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title));

    // 1. Check URL patterns (reCAPTCHA, hCaptcha, Google Captcha, analytics, doubleclick, voice/tts clips)
    if (src.includes('recaptcha') || src.includes('hcaptcha') || src.includes('captcha') || src.includes('doubleclick') || src.includes('analytics') || src.includes('google.com/speech') || src.includes('tts')) {
      return true;
    }

    // 2. Check DOM Class & ID patterns
    if (className.includes('recaptcha') || className.includes('captcha') || className.includes('rc-audio') || id.includes('recaptcha') || id.includes('captcha') || className.includes('ad-slot') || className.includes('banner-ad') || id.includes('voice') || className.includes('voice-search')) {
      return true;
    }

    // 3. Ignore YouTube / Reddit / Twitter / eBay inline thumbnail hover preview clips
    if (className.includes('inline-preview') || className.includes('inline-player') || className.includes('preview-video') || id.includes('inline-preview')) {
      return true;
    }

    // 4. Check ancestor elements for captcha, voice search, or hover preview containers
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
      if (pClass.includes('searchbyvoice') || pId.includes('spch') || pClass.includes('spch')) {
        return true;
      }
      parent = parent.parentElement;
      depth++;
    }

    // 5. Ignore short audio clips & UI sound effects (<= 5.0 seconds duration without MediaSession metadata)
    if (el.tagName.toLowerCase() === 'audio' && el.duration > 0 && el.duration <= 5.0 && !hasMediaSession) {
      return true;
    }

    // 6. Ignore muted looping background videos (cover images, hero video loops, ambient design backgrounds)
    const isMutedLoop = el.muted && (el.loop || el.getAttribute('loop') !== null) && !el.controls;
    const isCoverBgClass = className.includes('cover') || className.includes('bg-video') || className.includes('hero-video') || className.includes('background') || className.includes('ambient');
    if ((isMutedLoop || (el.muted && isCoverBgClass && !el.controls)) && !hasMediaSession) {
      return true;
    }

    // 7. Ignore Spotify Canvas background video previews (video-fa.scdn.co, video-ak.scdn.co, .canvas-video)
    const host = window.location.hostname;
    if (host.includes('spotify.com') && el.tagName.toLowerCase() === 'video') {
      return true;
    }

    return false;
  }

  // Extract real-time track metadata (Universal W3C MediaSession API + Document Title Fallback)
  function getTrackMetadata() {
    let title = '';
    let artist = '';
    let artwork = '';

    // Priority 1: Main-World Intercepted MediaSession metadata
    if (interceptedMeta.title) {
      title = interceptedMeta.title;
      artist = interceptedMeta.artist || '';
      artwork = interceptedMeta.artwork || '';
    }

    // Priority 2: Standard navigator.mediaSession
    if (!title && typeof navigator !== 'undefined' && navigator.mediaSession && navigator.mediaSession.metadata) {
      const meta = navigator.mediaSession.metadata;
      if (meta.title) title = meta.title;
      if (meta.artist) artist = meta.artist;
      if (meta.artwork && Array.isArray(meta.artwork) && meta.artwork.length > 0) {
        artwork = meta.artwork[meta.artwork.length - 1].src;
      }
    }

    // Priority 3: SoundCloud DOM player badge
    if (!title && window.location.hostname.includes('soundcloud.com')) {
      const scTitle = document.querySelector('.playbackSoundBadge__titleLink')?.getAttribute('title') || document.querySelector('.playbackSoundBadge__titleLink span[aria-hidden="true"]')?.textContent;
      const scArtist = document.querySelector('.playbackSoundBadge__lightLink')?.textContent;
      const scArtEl = document.querySelector('.playbackSoundBadge__avatar span');
      let scArt = '';
      if (scArtEl && scArtEl.style.backgroundImage) {
        const bgMatch = scArtEl.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/);
        if (bgMatch) scArt = bgMatch[1];
      }
      if (scTitle) {
        title = scTitle;
        artist = scArtist || '';
        artwork = scArt || '';
      }
    }

    function isInvalidTitle(t) {
      if (!t || typeof t !== 'string') return true;
      const lower = t.toLowerCase().trim();
      if (!lower) return true;
      if (lower.includes('recaptcha') || lower.includes('hcaptcha') || lower.includes('captcha') || lower.includes('doubleclick') || lower.includes('analytics')) return true;
      if (['youtube', 'spotify', 'youtube music', 'soundcloud', 'web player', 'unknown media', 'audio', 'video'].includes(lower)) return true;
      return false;
    }

    // Clean up title (strip generic site suffixes)
    if (title) {
      title = title.replace(/\s*-\s*YouTube Music$/i, '').replace(/\s*-\s*YouTube$/i, '').replace(/\s*-\s*Spotify$/i, '').replace(/^Stream\s+/i, '').trim();
    }

    if (!isInvalidTitle(title)) {
      cachedMetadata.title = title;
      if (artist) cachedMetadata.artist = artist;
      if (artwork) cachedMetadata.artwork = artwork;
    }

    const docTitleClean = (document.title || '').replace(/\s*-\s*YouTube Music$/i, '').replace(/\s*-\s*YouTube$/i, '').replace(/\s*-\s*Spotify$/i, '').replace(/^Stream\s+/i, '').trim();

    const finalTitle = cachedMetadata.title || (!isInvalidTitle(title) ? title : '') || (!isInvalidTitle(docTitleClean) ? docTitleClean : 'Playing Media');
    const finalArtist = cachedMetadata.artist || artist || '';
    const finalArtwork = cachedMetadata.artwork || artwork || '';

    return {
      title: finalTitle,
      artist: finalArtist,
      artwork: finalArtwork
    };
  }

  // Find all real video and audio elements natively across document & shadow DOM
  function getMediaElements() {
    const mediaNodes = Array.from(document.querySelectorAll('video, audio'));
    
    document.querySelectorAll('*').forEach((el) => {
      if (el.shadowRoot) {
        mediaNodes.push(...Array.from(el.shadowRoot.querySelectorAll('video, audio')));
      }
    });

    return mediaNodes.filter((m) => {
      if (isCaptchaOrTrackingMedia(m)) return false;
      return true;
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

  // Handle incoming command execution
  function executeCommand(command, value, targetIndex = 0) {
    const elements = getMediaElements();
    const media = elements[targetIndex] || elements[0];
    const host = window.location.hostname;

    switch (command) {
      case 'togglePlay':
        if (host.includes('spotify.com')) {
          const spPlayBtn = document.querySelector('button[data-testid="control-button-playpause"]');
          if (spPlayBtn) {
            spPlayBtn.click();
            return { success: true };
          }
        }
        if (host.includes('soundcloud.com')) {
          const scPlayBtn = document.querySelector('.playControls button.playControls__play, .playControls .playControl');
          if (scPlayBtn) {
            scPlayBtn.click();
            return { success: true };
          }
        }

        const isCurrentlyPlaying = media ? (!media.paused && !media.ended) : (typeof navigator !== 'undefined' && navigator.mediaSession && navigator.mediaSession.playbackState === 'playing');
        
        if (isCurrentlyPlaying) {
          triggerPageMediaAction('pause');
          if (media) media.pause();
        } else {
          triggerPageMediaAction('play');
          if (media) media.play().catch(() => {});
        }
        break;

      case 'nextTrack':
        if (host.includes('spotify.com')) {
          const spNextBtn = document.querySelector('button[data-testid="control-button-skip-forward"]');
          if (spNextBtn) {
            spNextBtn.click();
            return { success: true };
          }
        }
        triggerPageMediaAction('nexttrack');
        if (media && Number.isFinite(media.duration) && media.duration > 0) {
          media.currentTime = Math.min(media.duration, media.currentTime + 10);
        }
        break;

      case 'prevTrack':
        if (host.includes('spotify.com')) {
          const spPrevBtn = document.querySelector('button[data-testid="control-button-skip-back"]');
          if (spPrevBtn) {
            spPrevBtn.click();
            return { success: true };
          }
        }
        triggerPageMediaAction('previoustrack');
        if (media) {
          media.currentTime = Math.max(0, media.currentTime - 10);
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
        const targetTime = parseFloat(value);
        if (Number.isFinite(targetTime)) {
          triggerPageMediaAction('seekto', { seekTime: targetTime });
          if (media) {
            media.currentTime = targetTime;
          }
        }
        break;
    }

    return { success: true };
  }

  // Respond to background messages
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'getMediaInfo') {
      const elements = getMediaElements();
      const trackMeta = getTrackMetadata();
      const siteTime = getSitePlaybackTime();

      const isSoundCloudPlayerPresent = window.location.hostname.includes('soundcloud.com') && !!document.querySelector('.playControls');
      const isMediaSessionActive = !!(trackMeta.title || interceptedMeta.title || (typeof navigator !== 'undefined' && navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title));
      const hasMedia = elements.length > 0 || isMediaSessionActive || isSoundCloudPlayerPresent;

      let mediaList = elements.map((m, index) => {
        const boostObj = audioCtxMap.get(m);
        const dur = (Number.isFinite(m.duration) && m.duration > 0) ? m.duration : siteTime.duration;
        const curTime = (m.currentTime && m.currentTime > 0) ? m.currentTime : siteTime.currentTime;
        const playingState = !m.paused && !m.ended;

        return {
          index,
          type: m.tagName.toLowerCase(),
          src: m.currentSrc || m.src || '',
          isPlaying: playingState,
          currentTime: curTime,
          duration: dur,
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

      // Synthetic MediaSession fallback if DOM audio/video element hasn't instantiated yet
      if (mediaList.length === 0 && isMediaSessionActive) {
        let isSessionPlaying = true;
        if (typeof navigator !== 'undefined' && navigator.mediaSession && navigator.mediaSession.playbackState) {
          isSessionPlaying = navigator.mediaSession.playbackState === 'playing';
        }
        mediaList = [{
          index: 0,
          type: 'audio',
          src: '',
          isPlaying: isSessionPlaying,
          currentTime: siteTime.currentTime,
          duration: siteTime.duration,
          volume: 1.0,
          muted: false,
          playbackRate: 1.0,
          boostLevel: 1.0,
          isPiP: false,
          trackTitle: trackMeta.title,
          trackArtist: trackMeta.artist,
          trackArtwork: trackMeta.artwork
        }];
      }

      sendResponse({ hasMedia, trackMeta, mediaList });
      return true;
    }

    if (msg.action === 'executeMediaCommand') {
      const result = executeCommand(msg.command, msg.value, msg.targetIndex || 0);
      sendResponse(result);
      return true;
    }

    if (msg.action === 'scrollToMedia') {
      const success = scrollToMedia(msg.targetIndex || 0);
      sendResponse({ success });
      return true;
    }
  });

  // Smoothly scroll the page to the targeted video/audio element and trigger a visual highlight glow
  function scrollToMedia(targetIndex = 0) {
    const elements = getMediaElements();
    let media = elements[targetIndex] || elements[0];
    if (media) {
      media.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      media.classList.add('gmc-media-highlight');
      setTimeout(() => {
        media.classList.remove('gmc-media-highlight');
      }, 2000);
      return true;
    }
    return false;
  }
})();
