// Content Script for Global Browser Media Controller (Universal MediaSession + HTML5 Hook Architecture)
(function () {
  if (window.__GMC_CONTENT_INITIALIZED__) return;
  window.__GMC_CONTENT_INITIALIZED__ = true;

  let audioCtxMap = new WeakMap();
  let cachedMetadata = { title: '', artist: '', artwork: '' };
  let lastUrl = window.location.href;

  // Shared dedicated media hostname list (must stay aligned with background.js)
  const DEDICATED_MEDIA_HOSTS = [
    'youtube.com',
    'youtu.be',
    'spotify.com',
    'soundcloud.com',
    'twitch.tv',
    'vimeo.com',
    'netflix.com',
    'hulu.com',
    'disneyplus.com',
    'music.apple.com',
    'tv.apple.com',
    'deezer.com',
    'pandora.com',
    'bandcamp.com',
    'audible.com',
    'tidal.com',
    'kick.com',
    'dailymotion.com',
    'mixcloud.com'
  ];

  function isDedicatedMediaHost(hostname) {
    if (!hostname) return false;
    const host = hostname.toLowerCase();
    return DEDICATED_MEDIA_HOSTS.some((d) => host === d || host.endsWith('.' + d));
  }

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
  let interceptedPlaybackState = '';
  let lastMetaUpdateTime = 0;

  // Listen to W3C postMessage updates from injected-hooks.js (Firefox Xray safe)
  window.addEventListener('message', (e) => {
    try {
      if (e.source !== window || !e.data || e.data.source !== 'GMC_MAIN_WORLD') return;

      if (e.data.type === 'GMC_METADATA_UPDATE' && e.data.payload) {
        const meta = e.data.payload;
        if (meta.hasRealMediaSession) {
          interceptedMeta = {
            title: meta.title || '',
            artist: meta.artist || '',
            artwork: meta.artwork || '',
            hasRealMediaSession: true
          };
          lastMetaUpdateTime = Date.now();
          notifyBackgroundOfMediaChange('metadataUpdate');
        } else if (lastMetaUpdateTime > 0 && !meta.title) {
          interceptedMeta = { title: '', artist: '', artwork: '', hasRealMediaSession: false };
          notifyBackgroundOfMediaChange('metadataCleared');
        }
      }

      if (e.data.type === 'GMC_POSITION_UPDATE' && e.data.payload) {
        interceptedPosition = e.data.payload;
      }

      if (e.data.type === 'GMC_PLAYBACK_STATE_UPDATE' && e.data.payload) {
        interceptedPlaybackState = e.data.payload.playbackState || '';
        notifyBackgroundOfMediaChange('playbackState');
      }
    } catch (err) {}
  });

  // Debounced proactive notify to background script so background tabs register quickly
  let bgNotifyTimer = null;
  function notifyBackgroundOfMediaChange(reason = 'play') {
    if (bgNotifyTimer) clearTimeout(bgNotifyTimer);
    bgNotifyTimer = setTimeout(() => {
      try {
        if (chrome && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({ action: 'mediaStatusChanged', reason }).catch(() => {});
        }
      } catch (e) {}
    }, 150);
  }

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
          // SoundCloud sometimes reports ms
          if (valMax > 86400) {
            dur = valMax / 1000;
            curTime = (valNow || 0) / 1000;
          } else {
            dur = valMax;
            curTime = valNow || 0;
          }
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

  // Single-channel action dispatch to main world (prevents double-firing handlers)
  function triggerPageMediaAction(action, details = {}) {
    if (typeof window.postMessage === 'function') {
      try {
        window.postMessage({ source: 'GMC_CONTENT_SCRIPT', type: 'GMC_EXECUTE_ACTION', action, details }, '*');
        return;
      } catch (e) {}
    }
    try {
      window.dispatchEvent(new CustomEvent('gmc-execute-action', { detail: { action, details } }));
    } catch (e) {}
  }

  // Listen to native DOM play/pause/ended/loadedmetadata events for instant state updates
  document.addEventListener('pause', (e) => {
    if (e.target && (e.target.tagName === 'AUDIO' || e.target.tagName === 'VIDEO')) {
      notifyBackgroundOfMediaChange('pause');
    }
  }, true);

  document.addEventListener('play', (e) => {
    if (e.target && (e.target.tagName === 'AUDIO' || e.target.tagName === 'VIDEO')) {
      notifyBackgroundOfMediaChange('play');
    }
  }, true);

  document.addEventListener('ended', (e) => {
    if (e.target && (e.target.tagName === 'AUDIO' || e.target.tagName === 'VIDEO')) {
      notifyBackgroundOfMediaChange('ended');
    }
  }, true);

  // Reset cached metadata on SPA navigation
  function checkUrlChange() {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      cachedMetadata = { title: '', artist: '', artwork: '' };
      interceptedPosition = { duration: 0, position: 0, playbackRate: 1 };
    }
  }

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
    if (el.tagName && el.tagName.toLowerCase() === 'audio' && el.duration > 0 && el.duration <= 5.0 && !hasMediaSession) {
      return true;
    }

    // 6. Ignore muted looping ambient background video clips (only if explicitly marked with ambient background classes)
    const isCoverBgClass = className.includes('cover') || className.includes('bg-video') || className.includes('hero-video') || className.includes('background') || className.includes('ambient');
    if (el.muted && (el.loop || (typeof el.getAttribute === 'function' && el.getAttribute('loop') !== null)) && isCoverBgClass && !hasMediaSession) {
      return true;
    }

    // 7. Ignore Spotify Canvas background video previews
    const host = window.location.hostname || '';
    if (host.includes('spotify.com') && el.tagName && el.tagName.toLowerCase() === 'video') {
      return true;
    }

    return false;
  }

  // Extract real-time track metadata (Universal W3C MediaSession API + Site DOM + Document Title Fallback)
  function getTrackMetadata() {
    checkUrlChange();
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

    const host = window.location.hostname || '';
    let domTitle = '';
    let domArtist = '';
    let domArtwork = '';

    if (host.includes('spotify.com')) {
      const spTitleEl = document.querySelector('[data-testid="context-item-info-title"], [data-testid="now-playing-widget"] [data-testid="context-item-link"], .now-playing [data-testid="context-item-link"]');
      const spArtistEl = document.querySelector('[data-testid="context-item-info-subtitles"] [data-testid="context-item-info-artist"], [data-testid="now-playing-widget"] [data-testid="context-item-info-artist"]');
      const spArtEl = document.querySelector('[data-testid="cover-art-image"], [data-testid="now-playing-widget"] img');

      if (spTitleEl && spTitleEl.textContent) domTitle = spTitleEl.textContent.trim();
      if (spArtistEl && spArtistEl.textContent) domArtist = spArtistEl.textContent.trim();
      if (spArtEl && spArtEl.src) domArtwork = spArtEl.src;
    } else if (host.includes('soundcloud.com')) {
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
    } else if (host.includes('youtube.com')) {
      if (host.includes('music.youtube.com')) {
        const ytmTitleEl = document.querySelector('.ytmusic-player-bar .title, ytmusic-player-bar .title');
        const ytmBylineEl = document.querySelector('.ytmusic-player-bar .byline a, ytmusic-player-bar .byline a') || document.querySelector('.ytmusic-player-bar .byline, ytmusic-player-bar .byline');
        const ytmArtEl = document.querySelector('.ytmusic-player-bar img.image, ytmusic-player-bar img');
        if (ytmTitleEl && ytmTitleEl.textContent) domTitle = ytmTitleEl.textContent.trim();
        if (ytmBylineEl && ytmBylineEl.textContent) domArtist = ytmBylineEl.textContent.trim();
        if (ytmArtEl && ytmArtEl.src) domArtwork = ytmArtEl.src;
      } else {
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

    let currentFreshArtwork = normalizeArtworkUrl(artwork) || normalizeArtworkUrl(interceptedMeta.artwork) || '';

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
      if (host.includes('spotify.com')) finalTitle = cachedMetadata.title || 'Spotify';
      else if (host.includes('youtube.com')) finalTitle = cachedMetadata.title || 'YouTube';
      else if (host.includes('soundcloud.com')) finalTitle = cachedMetadata.title || 'SoundCloud';
      else finalTitle = cachedMetadata.title || 'Media Player';
    }

    const finalArtist = cachedMetadata.artist || artist || '';
    let finalArtwork = currentFreshArtwork || cachedMetadata.artwork || '';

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

  // Find all real video and audio elements natively across document & open shadow DOM
  function getMediaElements() {
    const mediaNodes = Array.from(document.querySelectorAll('video, audio'));

    const allElements = document.querySelectorAll('*');
    for (let i = 0; i < allElements.length; i++) {
      const el = allElements[i];
      if (el.shadowRoot) {
        mediaNodes.push(...Array.from(el.shadowRoot.querySelectorAll('video, audio')));
      }
    }

    return mediaNodes.filter((m) => !isCaptchaOrTrackingMedia(m));
  }

  // Score media elements so we pick the real active player instead of an empty/ad/preview tag
  function scoreMediaElement(m) {
    let score = 0;
    const isPlaying = !m.paused && !m.ended;
    const hasSrc = !!(m.currentSrc || m.src);
    const hasDuration = Number.isFinite(m.duration) && m.duration > 0;
    const hasProgress = m.currentTime > 0;
    const rect = typeof m.getBoundingClientRect === 'function' ? m.getBoundingClientRect() : { width: 0, height: 0 };

    if (isPlaying) score += 1000;
    if (isPlaying && !m.muted && m.volume > 0) score += 500;
    if (hasDuration && m.duration > 10) score += 120;
    else if (hasDuration) score += 40;
    if (hasProgress) score += 80;
    if (hasSrc) score += 60;
    if (m.readyState >= 2) score += 30;
    if (rect.width >= 150 && rect.height >= 100) score += 50;
    if (m.tagName && m.tagName.toLowerCase() === 'video' && rect.width > 0 && rect.height > 0) score += 20;

    return score;
  }

  function getPrimaryMediaElement(elements) {
    if (!elements || elements.length === 0) return null;
    if (elements.length === 1) return elements[0];
    let best = elements[0];
    let bestScore = scoreMediaElement(best);
    for (let i = 1; i < elements.length; i++) {
      const s = scoreMediaElement(elements[i]);
      if (s > bestScore) {
        best = elements[i];
        bestScore = s;
      }
    }
    return best;
  }

  // Check if site has an active player UI bar with an actual track loaded (not just an empty shell)
  function hasSitePlayerBar() {
    const host = window.location.hostname || '';
    if (host.includes('spotify.com')) {
      const btn = document.querySelector('button[data-testid="control-button-playpause"]');
      const titleEl = document.querySelector('[data-testid="context-item-info-title"], [data-testid="now-playing-widget"] [data-testid="context-item-link"], .now-playing [data-testid="context-item-link"]');
      return !!(btn && titleEl && titleEl.textContent && titleEl.textContent.trim().length > 0);
    }
    if (host.includes('soundcloud.com')) {
      const btn = document.querySelector('.playControls button.playControls__play, .playControls .playControl');
      const titleEl = document.querySelector('.playbackSoundBadge__titleLink');
      const titleText = titleEl ? (titleEl.getAttribute('title') || titleEl.textContent || '').trim() : '';
      return !!(btn && titleText.length > 0);
    }
    if (host.includes('music.youtube.com')) {
      const bar = document.querySelector('ytmusic-player-bar');
      if (!bar || bar.hasAttribute('hidden')) return false;
      const btn = bar.querySelector('#play-pause-button');
      const titleEl = bar.querySelector('.title');
      const titleText = titleEl && titleEl.textContent ? titleEl.textContent.trim() : '';
      return !!(btn && titleText.length > 0);
    }
    return false;
  }

  function findSitePlayButton() {
    const host = window.location.hostname || '';
    if (host.includes('spotify.com')) {
      return document.querySelector('button[data-testid="control-button-playpause"]');
    }
    if (host.includes('soundcloud.com')) {
      return document.querySelector('.playControls button.playControls__play, .playControls .playControl');
    }
    if (host.includes('music.youtube.com')) {
      return document.querySelector('ytmusic-player-bar #play-pause-button, .ytmusic-player-bar #play-pause-button');
    }
    if (host.includes('youtube.com')) {
      return document.querySelector('#movie_player .ytp-play-button, .html5-video-player .ytp-play-button');
    }
    return null;
  }

  function detectSiteButtonPlayingState(btn) {
    if (!btn) return null;
    const host = window.location.hostname || '';
    const label = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();

    if (host.includes('soundcloud.com') && btn.classList.contains('playing')) {
      return true;
    }
    if (label.includes('pause')) return true;
    if (label.includes('play')) return false;
    return null;
  }

  function isSessionCurrentlyPlaying(media) {
    if (media && !media.ended) {
      if (!media.paused) return true;
    }
    if (interceptedPlaybackState === 'playing') return true;
    if (interceptedPlaybackState === 'paused') return false;
    if (typeof navigator !== 'undefined' && navigator.mediaSession && navigator.mediaSession.playbackState) {
      if (navigator.mediaSession.playbackState === 'playing') return true;
      if (navigator.mediaSession.playbackState === 'paused') return false;
    }
    const btnState = detectSiteButtonPlayingState(findSitePlayButton());
    if (btnState !== null) return btnState;
    return false;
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

  // Check if site is currently on a media page whose player may still be hydrating in a background tab
  function isDedicatedMediaPageUrl() {
    const host = (window.location.hostname || '').toLowerCase();
    const pathname = window.location.pathname || '';
    const search = window.location.search || '';
    if (host.includes('youtube.com')) {
      return (pathname === '/watch' && search.includes('v=')) || pathname.startsWith('/shorts/') || pathname.startsWith('/live/');
    }
    if (host.includes('spotify.com')) {
      return pathname.startsWith('/track/') || pathname.startsWith('/album/') || pathname.startsWith('/playlist/') || pathname.startsWith('/episode/') || pathname.startsWith('/show/');
    }
    if (host.includes('soundcloud.com')) {
      const parts = pathname.split('/').filter(Boolean);
      return parts.length >= 2 && !['discover', 'feed', 'stream', 'you', 'search', 'charts', 'settings', 'upload'].includes(parts[0]);
    }
    return false;
  }

  // Build snapshot of this frame's media state
  function getMediaInfoSnapshot() {
    const elements = getMediaElements();
    const primaryMedia = getPrimaryMediaElement(elements);
    const trackMeta = getTrackMetadata();
    const siteTime = getSitePlaybackTime();

    const host = window.location.hostname || '';
    const isDedicated = isDedicatedMediaHost(host);
    const hasPlayerBar = hasSitePlayerBar();
    const isMediaSessionActive = !!(
      interceptedMeta.hasRealMediaSession ||
      (typeof navigator !== 'undefined' && navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title)
    );
    const hasRealMediaSession = isMediaSessionActive;
    const isAnyMediaPlaying = elements.some((m) => !m.paused && !m.ended);
    const hasLoadedMedia = elements.some((m) => (m.currentSrc || m.src) && (m.readyState >= 1 || (Number.isFinite(m.duration) && m.duration > 0)));
    const isTopFrame = window === window.top;

    // Require actual media signals (or an explicit watch/track page on a dedicated site) so empty homepages/iframes don't produce phantom cards
    const hasMedia = isAnyMediaPlaying ||
      hasRealMediaSession ||
      (isDedicated && isTopFrame && (hasLoadedMedia || hasPlayerBar || isDedicatedMediaPageUrl()));

    let mediaList = [];
    if (primaryMedia) {
      const boostObj = audioCtxMap.get(primaryMedia);
      const dur = (Number.isFinite(primaryMedia.duration) && primaryMedia.duration > 0) ? primaryMedia.duration : siteTime.duration;
      const curTime = (primaryMedia.currentTime && primaryMedia.currentTime > 0) ? primaryMedia.currentTime : siteTime.currentTime;
      const playingState = !primaryMedia.paused && !primaryMedia.ended;

      mediaList = [{
        index: elements.indexOf(primaryMedia),
        type: primaryMedia.tagName.toLowerCase(),
        src: primaryMedia.currentSrc || primaryMedia.src || '',
        isPlaying: playingState,
        currentTime: curTime,
        duration: dur,
        volume: primaryMedia.volume,
        muted: primaryMedia.muted,
        playbackRate: primaryMedia.playbackRate || 1.0,
        boostLevel: boostObj ? boostObj.boostLevel : 1.0,
        isPiP: document.pictureInPictureElement === primaryMedia,
        trackTitle: trackMeta.title,
        trackArtist: trackMeta.artist,
        trackArtwork: trackMeta.artwork
      }];
    } else if (hasMedia) {
      // Synthetic MediaSession / Player Bar fallback if DOM audio/video element is hidden or DRM/WebAudio
      const isSessionPlaying = isSessionCurrentlyPlaying(null);
      mediaList = [{
        index: 0,
        type: 'audio',
        src: '',
        isPlaying: isSessionPlaying,
        currentTime: siteTime.currentTime,
        duration: siteTime.duration,
        volume: 1.0,
        muted: false,
        playbackRate: interceptedPosition.playbackRate || 1.0,
        boostLevel: 1.0,
        isPiP: false,
        trackTitle: trackMeta.title,
        trackArtist: trackMeta.artist,
        trackArtwork: trackMeta.artwork
      }];
    }

    // Rank score for background script to pick the best frame across all iframes
    let frameScore = 0;
    if (hasMedia) frameScore += 100;
    if (isAnyMediaPlaying) frameScore += 1000;
    if (hasRealMediaSession) frameScore += 300;
    if (hasLoadedMedia) frameScore += 150;
    if (primaryMedia && Number.isFinite(primaryMedia.duration) && primaryMedia.duration > 10) frameScore += 80;
    if (hasPlayerBar) frameScore += 120;
    if (isTopFrame) frameScore += 10;

    return {
      hasMedia,
      hasRealMediaSession,
      isTopFrame,
      frameScore,
      trackMeta,
      mediaList
    };
  }

  // Handle incoming command execution
  function executeCommand(command, value, targetIndex) {
    const elements = getMediaElements();
    const media = (typeof targetIndex === 'number' && elements[targetIndex])
      ? elements[targetIndex]
      : getPrimaryMediaElement(elements);
    const host = window.location.hostname || '';

    switch (command) {
      case 'togglePlay': {
        const desiredIsPlaying = (value && typeof value.desiredIsPlaying === 'boolean')
          ? value.desiredIsPlaying
          : null;
        const currentlyPlaying = isSessionCurrentlyPlaying(media);
        const shouldPlay = (desiredIsPlaying !== null) ? desiredIsPlaying : !currentlyPlaying;

        // Avoid flipping playback the wrong way if already in desired state
        if (desiredIsPlaying !== null && currentlyPlaying === desiredIsPlaying) {
          return { success: true, isPlaying: currentlyPlaying };
        }

        const siteBtn = findSitePlayButton();
        if (siteBtn) {
          siteBtn.click();
          return { success: true, isPlaying: shouldPlay };
        }

        if (shouldPlay) {
          if (media && media.paused) {
            media.play().catch(() => {
              triggerPageMediaAction('play');
            });
          } else {
            triggerPageMediaAction('play');
          }
        } else {
          if (media && !media.paused) {
            media.pause();
          } else {
            triggerPageMediaAction('pause');
          }
        }
        return { success: true, isPlaying: shouldPlay };
      }

      case 'nextTrack': {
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
          const ytmNextBtn = document.querySelector('.ytmusic-player-bar .next-button, button.next-button, .next-button, #movie_player .ytp-next-button');
          if (ytmNextBtn) {
            ytmNextBtn.click();
            return { success: true };
          }
        }
        triggerPageMediaAction('nexttrack');
        return { success: true };
      }

      case 'prevTrack': {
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
          const ytmPrevBtn = document.querySelector('.ytmusic-player-bar .previous-button, button.previous-button, .previous-button, #movie_player .ytp-prev-button');
          if (ytmPrevBtn) {
            ytmPrevBtn.click();
            return { success: true };
          }
        }
        triggerPageMediaAction('previoustrack');
        return { success: true };
      }

      case 'setSpeed': {
        if (!media) return { success: false, error: 'No accessible media element' };
        const newSpeed = Math.max(0.1, Math.min(16.0, parseFloat(value) || 1.0));
        media.playbackRate = newSpeed;
        return { success: true, playbackRate: media.playbackRate };
      }

      case 'adjustSpeed': {
        if (!media) return { success: false, error: 'No accessible media element' };
        const currentSpeed = media.playbackRate || 1.0;
        const speedDelta = parseFloat(value) || 0.25;
        const adjustedSpeed = Math.max(0.1, Math.min(16.0, currentSpeed + speedDelta));
        media.playbackRate = adjustedSpeed;
        return { success: true, playbackRate: media.playbackRate };
      }

      case 'setVolume': {
        if (!media) return { success: false, error: 'No accessible media element' };
        const vol = Math.max(0, Math.min(1, parseFloat(value)));
        if (!Number.isFinite(vol)) return { success: false, error: 'Invalid volume' };
        media.volume = vol;
        media.muted = vol === 0;
        return { success: true, volume: media.volume, muted: media.muted };
      }

      case 'setAudioBoost': {
        if (!media) return { success: false, error: 'No accessible media element' };
        const boostVal = Math.max(1.0, Math.min(4.0, parseFloat(value) || 1.0));
        const boostObj = getOrCreateAudioBoost(media);
        if (boostObj) {
          boostObj.gainNode.gain.value = boostVal;
          boostObj.boostLevel = boostVal;
          return { success: true, boostLevel: boostVal };
        }
        return { success: false, error: 'Audio boost unavailable' };
      }

      case 'toggleMute': {
        if (!media) return { success: false, error: 'No accessible media element' };
        media.muted = !media.muted;
        return { success: true, muted: media.muted };
      }

      case 'seek': {
        const targetTime = parseFloat(value);
        if (!Number.isFinite(targetTime)) return { success: false, error: 'Invalid seek time' };
        if (media) {
          media.currentTime = targetTime;
        }
        triggerPageMediaAction('seekto', { seekTime: targetTime });
        return { success: true, currentTime: targetTime };
      }
    }

    return { success: false, error: `Unknown command: ${command}` };
  }

  // Smoothly scroll the page to the targeted video/audio element and trigger a visual highlight glow
  function scrollToMedia(targetIndex) {
    const elements = getMediaElements();
    const media = (typeof targetIndex === 'number' && elements[targetIndex])
      ? elements[targetIndex]
      : getPrimaryMediaElement(elements);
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

  // Expose API on isolated-world global so background.js can query every frame accurately via chrome.scripting.executeScript
  window.__GMC_GET_MEDIA_INFO__ = getMediaInfoSnapshot;

  // Respond to targeted background messages
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.action) return false;

    if (msg.action === 'getMediaInfo') {
      const info = getMediaInfoSnapshot();
      // If background is broadcasting without a frameId, don't let empty iframes hijack the response
      if (!info.hasMedia && !msg.allowEmpty && window !== window.top) {
        return false;
      }
      sendResponse(info);
      return false;
    }

    if (msg.action === 'executeMediaCommand') {
      const info = getMediaInfoSnapshot();
      if (!msg.targeted && !info.hasMedia && window !== window.top) {
        return false;
      }
      const result = executeCommand(msg.command, msg.value, msg.targetIndex);
      sendResponse(result);
      return false;
    }

    if (msg.action === 'scrollToMedia') {
      const success = scrollToMedia(msg.targetIndex);
      if (!success && window !== window.top) {
        return false;
      }
      sendResponse({ success });
      return false;
    }

    return false;
  });
})();
