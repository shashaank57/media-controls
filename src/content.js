// Content Script for Global Browser Media Controller
(function () {
  let audioCtxMap = new WeakMap();
  let cachedMetadata = { title: '', artist: '', artwork: '' };
  
  let lastSCTimeValue = -1;
  let lastSCTimeCheckMs = 0;
  let scTimelineAdvancing = false;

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
    const hasMediaSession = !!(navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title);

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

    return false;
  }

  // Extract real-time track metadata (MediaSession API + DOM selectors)
  function getTrackMetadata() {
    let title = document.title || '';
    let artist = '';
    let artwork = '';

    // Check MediaSession API metadata first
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
    // SoundCloud (EXCLUSIVELY from Sticky Bottom Player Bar .playControls)
    else if (host.includes('soundcloud.com')) {
      const scBar = document.querySelector('.playControls');
      if (scBar) {
        const titleEl = scBar.querySelector('.playbackSoundBadge__titleLink');
        const artistEl = scBar.querySelector('.playbackSoundBadge__lightLink');
        const artEl = scBar.querySelector('.playbackSoundBadge__avatar span.sc-artwork, .playbackSoundBadge__avatar img');

        if (titleEl) {
          const t = titleEl.getAttribute('title') || (titleEl.querySelector('span[aria-hidden="true"]')?.textContent) || titleEl.textContent;
          if (t) title = t.trim();
        }
        if (artistEl) {
          const a = artistEl.getAttribute('title') || artistEl.textContent;
          if (a) artist = a.trim();
        }
        if (artEl) {
          let rawArt = artEl.src || '';
          if (!rawArt) {
            const bgStyle = artEl.style.backgroundImage || window.getComputedStyle(artEl).backgroundImage;
            const match = bgStyle ? bgStyle.match(/url\(['"]?(.*?)['"]?\)/) : null;
            if (match && match[1]) rawArt = match[1];
          }
          if (rawArt) {
            artwork = rawArt.replace(/-t\d+x\d+\./, '-t500x500.');
          }
        }
      }
    }

    // Clean up title (strip site suffixes)
    title = title.replace(/\s*-\s*YouTube Music$/i, '').replace(/\s*-\s*YouTube$/i, '').replace(/\s*-\s*Spotify$/i, '').replace(/^Stream\s+/i, '');

    // Reset artwork and metadata cache when track title changes
    if (title && title !== cachedMetadata.title && title !== 'YouTube' && title !== 'Spotify' && title !== 'YouTube Music' && title !== 'SoundCloud') {
      cachedMetadata.title = title;
      cachedMetadata.artist = artist || '';
      cachedMetadata.artwork = artwork || '';
    } else {
      if (artist) cachedMetadata.artist = artist;
      if (artwork) cachedMetadata.artwork = artwork;
    }

    return {
      title: title || cachedMetadata.title || document.title,
      artist: artist || cachedMetadata.artist || '',
      artwork: artwork || cachedMetadata.artwork || ''
    };
  }

  // Find all real video and audio elements
  function getMediaElements() {
    const mediaNodes = Array.from(document.querySelectorAll('video, audio'));
    
    // Also scan shadow DOM if present
    document.querySelectorAll('*').forEach((el) => {
      if (el.shadowRoot) {
        mediaNodes.push(...Array.from(el.shadowRoot.querySelectorAll('video, audio')));
      }
    });

    const host = window.location.hostname;
    const isDedicated = /youtube|spotify|soundcloud|twitch|vimeo|netflix|hulu|disney|apple|deezer|pandora|bandcamp|audible/i.test(host);
    const hasSCPlayerBar = host.includes('soundcloud.com') && !!document.querySelector('.playControls, .playbackSoundBadge');

    return mediaNodes.filter((m) => {
      if (isCaptchaOrTrackingMedia(m)) return false;

      const isPlaying = !m.paused && !m.ended;
      const isMediaSessionActive = !!(navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title);

      if (isDedicated || hasSCPlayerBar) {
        return !!(m.src || m.currentSrc || m.duration > 0 || isPlaying || isMediaSessionActive);
      }

      return isPlaying || isMediaSessionActive;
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

    // SoundCloud Track Skip Controls (STRICTLY scoped to .playControls)
    if (host.includes('soundcloud.com')) {
      const selector = direction === 'next'
        ? '.playControls button.playControls__next, .playControls .skipControl__next'
        : '.playControls button.playControls__prev, .playControls .skipControl__previous';
      const btn = document.querySelector(selector);
      if (btn) { btn.click(); return true; }
    }

    return false;
  }

  // Handle incoming command execution
  function executeCommand(command, value, targetIndex = 0) {
    const elements = getMediaElements();
    const media = elements[targetIndex] || elements[0];
    const host = window.location.hostname;

    switch (command) {
      case 'nextTrack':
        if (!triggerSiteTrackSkip('next')) {
          if (media && Number.isFinite(media.duration) && media.duration > 0) {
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
        if (host.includes('soundcloud.com')) {
          const scPlayBtn = document.querySelector('.playControls button.playControls__play, .playControls .playControl');
          if (scPlayBtn) {
            scPlayBtn.click();
            return { success: true }; // CRITICAL: Stop execution so duplicate media.play()/pause() fallback never conflicts!
          }
        }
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
        if (media) {
          const targetTime = parseFloat(value);
          if (Number.isFinite(targetTime)) {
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

      // Check SoundCloud DOM progressbar & play button state (STRICTLY scoped inside .playControls)
      const isSoundCloud = window.location.hostname.includes('soundcloud.com');
      const hasSCPlayerBar = isSoundCloud && !!document.querySelector('.playControls');
      let scMax = 0, scNow = 0, scPlaying = false;

      if (isSoundCloud) {
        const scProgress = document.querySelector('.playControls .playbackTimeline__progressWrapper, .playControls [role="progressbar"]');
        if (scProgress) {
          scMax = parseFloat(scProgress.getAttribute('aria-valuemax')) || 0;
          scNow = parseFloat(scProgress.getAttribute('aria-valuenow')) || 0;
        }

        // Track timeline progress to detect real audio playback vs frozen pause
        const nowMs = Date.now();
        if (lastSCTimeValue >= 0 && scNow > lastSCTimeValue) {
          scTimelineAdvancing = true;
        } else if (scNow === lastSCTimeValue && (nowMs - lastSCTimeCheckMs) > 800) {
          scTimelineAdvancing = false;
        }
        lastSCTimeValue = scNow;
        lastSCTimeCheckMs = nowMs;

        // Check MediaSession API ground truth first
        if (navigator.mediaSession && navigator.mediaSession.playbackState) {
          scPlaying = navigator.mediaSession.playbackState === 'playing';
        } else {
          // Fallback to timeline advancement
          scPlaying = scTimelineAdvancing;
        }

        // Check recent native media pause event (within last 3s)
        if (lastNativeMediaPauseMs > lastNativeMediaPlayMs && (nowMs - lastNativeMediaPauseMs) < 3000) {
          scPlaying = false;
        }
      }

      const hasMedia = elements.length > 0 || hasSCPlayerBar;

      let mediaList = elements.map((m, index) => {
        const boostObj = audioCtxMap.get(m);
        const dur = (Number.isFinite(m.duration) && m.duration > 0) ? m.duration : scMax;
        const curTime = (m.currentTime && m.currentTime > 0) ? m.currentTime : scNow;

        // Ground truth: If native audio element m is present, use m.paused; else scPlaying
        let playingState = false;
        if (m && typeof m.paused === 'boolean') {
          playingState = !m.paused && !m.ended && m.currentTime > 0;
        } else {
          playingState = scPlaying;
        }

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

      // Synthetic SoundCloud Player fallback if DOM audio element hasn't instantiated yet
      if (mediaList.length === 0 && hasSCPlayerBar) {
        mediaList = [{
          index: 0,
          type: 'audio',
          src: '',
          isPlaying: scPlaying,
          currentTime: scNow,
          duration: scMax,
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
    const host = window.location.hostname;

    let scrollTarget = media;

    if (host.includes('youtube.com')) {
      const ytPlayer = document.querySelector('#movie_player, ytd-player, #player');
      if (ytPlayer) scrollTarget = ytPlayer;
    } else if (host.includes('soundcloud.com')) {
      const scBar = document.querySelector('.playControls, .playbackSoundBadge');
      if (scBar) scrollTarget = scBar;
    } else if (host.includes('spotify.com')) {
      const spBar = document.querySelector('[data-testid="now-playing-bar"], .now-playing-bar');
      if (spBar) scrollTarget = spBar;
    }

    if (scrollTarget) {
      scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

      // Add visual pulse glow animation
      scrollTarget.classList.add('gmc-media-highlight');
      setTimeout(() => {
        scrollTarget.classList.remove('gmc-media-highlight');
      }, 2000);
      return true;
    }
    return false;
  }
})();
