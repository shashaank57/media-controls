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
      script.onerror = () => script.remove();
      (document.head || document.documentElement).appendChild(script);
      script.onload = () => script.remove();
    } catch (e) {}
  }
  injectMainWorldHooks();

  let interceptedMeta = { title: '', artist: '', artwork: '', hasRealMediaSession: false };
  let interceptedPosition = { duration: 0, position: 0, playbackRate: 1 };

  // Listen to W3C postMessage updates from injected-hooks.js (Firefox Xray safe)
  window.addEventListener('message', (e) => {
    try {
      if (e.data && e.data.source === 'GMC_MAIN_WORLD') {
        if (e.data.type === 'GMC_METADATA_UPDATE' && e.data.payload) {
          const meta = e.data.payload;
          if (meta.title) interceptedMeta.title = meta.title;
          if (meta.artist) interceptedMeta.artist = meta.artist;
          if (meta.artwork) interceptedMeta.artwork = meta.artwork;
          if (meta.hasRealMediaSession !== undefined) interceptedMeta.hasRealMediaSession = meta.hasRealMediaSession;
        }
        if (e.data.type === 'GMC_POSITION_UPDATE' && e.data.payload) {
          interceptedPosition = e.data.payload;
        }
      }
    } catch (err) {}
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
        if (valMax > 0) {
          dur = valMax;
          curTime = valNow || 0;
        }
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
    try {
      window.postMessage({ source: 'GMC_CONTENT_SCRIPT', type: 'GMC_EXECUTE_ACTION', action, details }, '*');
    } catch (e) {}
    try {
      window.dispatchEvent(new CustomEvent('gmc-execute-action', { detail: { action, details } }));
    } catch (e) {}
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

    // 6. Ignore muted looping ambient background video clips (only if explicitly marked with ambient background classes)
    const isCoverBgClass = className.includes('cover') || className.includes('bg-video') || className.includes('hero-video') || className.includes('background') || className.includes('ambient');
    if (el.muted && (el.loop || el.getAttribute('loop') !== null) && isCoverBgClass && !hasMediaSession) {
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

    function isInvalidTitle(t) {
      if (!t || typeof t !== 'string') return true;
      const lower = t.toLowerCase().trim();
      if (!lower) return true;
      if (lower.includes('recaptcha') || lower.includes('hcaptcha') || lower.includes('captcha') || lower.includes('doubleclick') || lower.includes('analytics')) return true;
      if (lower.includes('music for everyone') || lower.includes('free listening on soundcloud') || lower.includes('listen to songs') || lower.includes('web player')) return true;
      if (['youtube', 'spotify', 'youtube music', 'soundcloud', 'web player', 'unknown media', 'audio', 'video', 'media player'].includes(lower)) return true;
      return false;
    }

    // Platform-specific DOM player bar extraction fallback
    let domTitle = '';
    let domArtist = '';
    let domArtwork = '';

    if (window.location.hostname.includes('spotify.com')) {
      const spTitleEl = document.querySelector('[data-testid="context-item-info-title"], [data-testid="now-playing-widget"] [data-testid="context-item-link"], .now-playing [data-testid="context-item-link"]');
      const spArtistEl = document.querySelector('[data-testid="context-item-info-subtitles"] [data-testid="context-item-info-artist"], [data-testid="now-playing-widget"] [data-testid="context-item-info-artist"]');
      const spArtEl = document.querySelector('[data-testid="cover-art-image"], [data-testid="now-playing-widget"] img');

      if (spTitleEl && spTitleEl.textContent) domTitle = spTitleEl.textContent.trim();
      if (spArtistEl && spArtistEl.textContent) domArtist = spArtistEl.textContent.trim();
      if (spArtEl && spArtEl.src) domArtwork = spArtEl.src;
    } else if (window.location.hostname.includes('soundcloud.com')) {
      const scTitle = document.querySelector('.playbackSoundBadge__titleLink')?.getAttribute('title') || document.querySelector('.playbackSoundBadge__titleLink span[aria-hidden="true"]')?.textContent;
      const scArtist = document.querySelector('.playbackSoundBadge__lightLink')?.getAttribute('title') || document.querySelector('.playbackSoundBadge__lightLink')?.textContent || document.querySelector('.playbackSoundBadge__titleContextContainer a')?.textContent;
      const scArtEl = document.querySelector('.playbackSoundBadge__avatar span, .playbackSoundBadge__avatar img');
      let scArt = '';
      if (scArtEl) {
        if (scArtEl.src) scArt = scArtEl.src;
        else if (scArtEl.style?.backgroundImage) {
          const bgMatch = scArtEl.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/);
          if (bgMatch) scArt = bgMatch[1];
        }
      }
      if (scTitle) domTitle = scTitle.trim();
      if (scArtist) domArtist = scArtist.trim();
      if (scArt) domArtwork = scArt;
    } else if (window.location.hostname.includes('youtube.com')) {
      if (window.location.hostname.includes('music.youtube.com')) {
        const ytmTitleEl = document.querySelector('.ytmusic-player-bar .title, ytmusic-player-bar .title');
        const ytmBylineEl = document.querySelector('.ytmusic-player-bar .byline a, ytmusic-player-bar .byline a') || document.querySelector('.ytmusic-player-bar .byline, ytmusic-player-bar .byline');
        const ytmArtEl = document.querySelector('.ytmusic-player-bar img.image, ytmusic-player-bar img');
        if (ytmTitleEl && ytmTitleEl.textContent) domTitle = ytmTitleEl.textContent.trim();
        if (ytmBylineEl && ytmBylineEl.textContent) domArtist = ytmBylineEl.textContent.trim();
        if (ytmArtEl && ytmArtEl.src) domArtwork = ytmArtEl.src;
      } else {
        // Main YouTube Video Page (youtube.com/watch?v=...)
        const ytTitleEl = document.querySelector('#title h1.ytd-watch-metadata, h1.ytd-video-primary-info-renderer, ytd-watch-metadata #title, #container h1.title');
        const ytChannelEl = document.querySelector('#owner #channel-name a, #upload-info #channel-name a, #owner-name a, ytd-channel-name a');
        
        if (ytTitleEl && ytTitleEl.textContent) {
          domTitle = ytTitleEl.textContent.trim();
        } else if (document.title) {
          domTitle = document.title.replace(/\s*-\s*YouTube$/i, '').trim();
        }

        if (ytChannelEl && ytChannelEl.textContent) {
          domArtist = ytChannelEl.textContent.trim();
        }

        try {
          const urlParams = new URLSearchParams(window.location.search);
          const vParam = urlParams.get('v');
          if (vParam) {
            domArtwork = `https://i.ytimg.com/vi/${vParam}/hqdefault.jpg`;
          } else {
            const videoEl = document.querySelector('video');
            if (videoEl && videoEl.poster) domArtwork = videoEl.poster;
          }
        } catch (e) {}
      }
    }

    let metaTitle = interceptedMeta.title || (typeof navigator !== 'undefined' && navigator.mediaSession?.metadata?.title) || '';
    let metaArtist = interceptedMeta.artist || (typeof navigator !== 'undefined' && navigator.mediaSession?.metadata?.artist) || '';
    let metaArtwork = interceptedMeta.artwork || '';

    title = !isInvalidTitle(metaTitle) ? metaTitle : (domTitle || '');
    artist = metaArtist || domArtist || '';
    artwork = metaArtwork || domArtwork || '';

    // Clean up title (strip generic site suffixes)
    if (title) {
      title = title.replace(/\s*-\s*YouTube Music$/i, '').replace(/\s*-\s*YouTube$/i, '').replace(/\s*-\s*Spotify$/i, '').replace(/^Stream\s+/i, '').trim();
    }

    function normalizeArtworkUrl(url) {
      if (!url || typeof url !== 'string') return '';
      url = url.trim();
      if (url.startsWith('//')) return 'https:' + url;
      if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:') || url.startsWith('blob:')) return url;
      try {
        return new URL(url, window.location.href).href;
      } catch (e) {
        return url;
      }
    }

    // Fresh artwork from current DOM or MediaSession
    let currentFreshArtwork = normalizeArtworkUrl(artwork) || normalizeArtworkUrl(interceptedMeta.artwork) || '';

    // If track title changed, wipe stale cached artwork from previous song!
    if (title && !isInvalidTitle(title)) {
      if (title !== cachedMetadata.title) {
        cachedMetadata.title = title;
        cachedMetadata.artist = artist;
        cachedMetadata.artwork = currentFreshArtwork;
      } else {
        if (artist) cachedMetadata.artist = artist;
        if (currentFreshArtwork) cachedMetadata.artwork = currentFreshArtwork;
      }
    }

    const docTitleClean = (document.title || '').replace(/\s*-\s*YouTube Music$/i, '').replace(/\s*-\s*YouTube$/i, '').replace(/\s*-\s*Spotify$/i, '').replace(/^Stream\s+/i, '').trim();

    let finalTitle = cachedMetadata.title || (!isInvalidTitle(title) ? title : '') || (!isInvalidTitle(docTitleClean) ? docTitleClean : '');
    if (isInvalidTitle(finalTitle)) {
      const host = window.location.hostname;
      if (host.includes('spotify.com')) finalTitle = cachedMetadata.title || 'Spotify';
      else if (host.includes('youtube.com')) finalTitle = cachedMetadata.title || 'YouTube';
      else if (host.includes('soundcloud.com')) finalTitle = cachedMetadata.title || 'SoundCloud';
      else finalTitle = cachedMetadata.title || 'Media Player';
    }

    const finalArtist = cachedMetadata.artist || artist || '';
    let finalArtwork = currentFreshArtwork || cachedMetadata.artwork || '';

    // Generic Artwork Fallback Cascade for any web page
    if (!finalArtwork) {
      const ogImg = document.querySelector('meta[property="og:image"], meta[name="twitter:image"], link[rel="image_src"]');
      if (ogImg) {
        const srcVal = ogImg.getAttribute('content') || ogImg.getAttribute('href');
        if (srcVal) finalArtwork = normalizeArtworkUrl(srcVal);
      }
      if (!finalArtwork) {
        const vid = document.querySelector('video[poster]');
        if (vid && vid.poster) finalArtwork = normalizeArtworkUrl(vid.poster);
      }
      if (!finalArtwork) {
        const playerImg = document.querySelector('.ytmusic-player-bar img, .now-playing img, [data-testid="cover-art-image"], img[src*="ytimg"], img[src*="scdn"], img[src*="sndcdn"]');
        if (playerImg && playerImg.src && !playerImg.src.includes('data:image/svg')) {
          finalArtwork = normalizeArtworkUrl(playerImg.src);
        }
      }
    }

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
        const targetIsPlaying = (value && typeof value.desiredIsPlaying === 'boolean')
          ? value.desiredIsPlaying
          : null;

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
        if (host.includes('youtube.com')) {
          const ytmPlayBtn = document.querySelector('#play-pause-button, .ytmusic-player-bar #play-pause-button, .ytp-play-button');
          if (ytmPlayBtn) {
            ytmPlayBtn.click();
            return { success: true };
          }
        }

        const isCurrentlyPlaying = media ? (!media.paused && !media.ended) : (typeof navigator !== 'undefined' && navigator.mediaSession && navigator.mediaSession.playbackState === 'playing');
        const shouldPlay = (targetIsPlaying !== null) ? targetIsPlaying : !isCurrentlyPlaying;

        if (shouldPlay) {
          triggerPageMediaAction('play');
          if (media && media.paused) media.play().catch(() => {});
        } else {
          triggerPageMediaAction('pause');
          if (media && !media.paused) media.pause();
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
        if (host.includes('soundcloud.com')) {
          const scNextBtn = document.querySelector('.playControls button.skipControl__next, .playControls .skipControl__next');
          if (scNextBtn) {
            scNextBtn.click();
            return { success: true };
          }
        }
        if (host.includes('youtube.com')) {
          const ytmNextBtn = document.querySelector('.ytmusic-player-bar .next-button, button.next-button, .next-button, .ytp-next-button');
          if (ytmNextBtn) {
            ytmNextBtn.click();
            return { success: true };
          }
        }
        triggerPageMediaAction('nexttrack');
        break;

      case 'prevTrack':
        if (host.includes('spotify.com')) {
          const spPrevBtn = document.querySelector('button[data-testid="control-button-skip-back"]');
          if (spPrevBtn) {
            spPrevBtn.click();
            return { success: true };
          }
        }
        if (host.includes('soundcloud.com')) {
          const scPrevBtn = document.querySelector('.playControls button.skipControl__previous, .playControls .skipControl__previous');
          if (scPrevBtn) {
            scPrevBtn.click();
            return { success: true };
          }
        }
        if (host.includes('youtube.com')) {
          const ytmPrevBtn = document.querySelector('.ytmusic-player-bar .previous-button, button.previous-button, .previous-button, .ytp-prev-button');
          if (ytmPrevBtn) {
            ytmPrevBtn.click();
            return { success: true };
          }
        }
        triggerPageMediaAction('previoustrack');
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

      const host = window.location.hostname;
      const isDedicated = host.includes('spotify.com') || host.includes('soundcloud.com') || host.includes('youtube.com');
      const isSoundCloudPlayerPresent = host.includes('soundcloud.com') && !!document.querySelector('.playControls');
      const isMediaSessionActive = !!(interceptedMeta.hasRealMediaSession || (typeof navigator !== 'undefined' && navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title));
      const hasRealMediaSession = isMediaSessionActive;
      const isAnyMediaPlaying = elements.some((m) => !m.paused && !m.ended);

      // Dedicated media platforms (Spotify, YouTube, SoundCloud): ALWAYS active
      // General web pages (reddit.com, hellointerview.com, etc.): ONLY active if playing OR real MediaSession active!
      const hasMedia = isDedicated ? true : (isAnyMediaPlaying || hasRealMediaSession);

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

      // Synthetic MediaSession fallback if DOM audio/video element hasn't instantiated yet (e.g. Spotify Web Audio API)
      if (mediaList.length === 0 && (isMediaSessionActive || isDedicated)) {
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

      // Cap mediaList to 1 primary media item per tab to guarantee 100% fixed card height (0% height jumps!)
      if (mediaList.length > 1) {
        const playingItem = mediaList.find((m) => m.isPlaying);
        mediaList = [playingItem || mediaList[0]];
      }

      sendResponse({ hasMedia, hasRealMediaSession, trackMeta, mediaList });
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
