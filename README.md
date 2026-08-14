# Media Controls 🎵📺

[![Support Repository](https://img.shields.io/badge/GitHub-Support%20Repository-blue?logo=github)](https://github.com/shashaank57/media-controls)
[![Buy Me a Coffee](https://img.shields.io/badge/Ko--fi-Buy%20Me%20a%20Coffee-ff5e5b?logo=ko-fi)](https://ko-fi.com/shashaanksrivastava)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A centralized, cross-browser extension to control audio and video playback, speed, volume, and track navigation across all open tabs from a single unified interface.

---

## ✨ Features

- **Centralized Playback Hub**: Play, pause, skip, seek, mute, and adjust volume for media playing in any tab without switching contexts.
- **Playback Speed Control**: Fine-tune playback speed from 0.25x up to 4.0x with smooth dropdown controls.
- **Smart App Grouping**: Automatically categorizes active tabs by platform (YouTube, Spotify, Soundcloud, Netflix, Twitch, etc.).
- **Jump & Scroll**: Click any track thumbnail or title to immediately switch to that tab and scroll directly to the playing media.
- **Keyboard Shortcuts**: Global browser shortcuts to quickly toggle playback and adjust playback speed.
- **Dark Theme UI**: Production-ready, sleek dark-mode user interface designed with fluid micro-animations.

---

## ⌨️ Global Keyboard Shortcuts

| Command | Default Shortcut (Windows/Linux) | Mac Shortcut |
| :--- | :--- | :--- |
| **Toggle Play / Pause** | `Alt + Shift + P` | `Alt + Shift + P` |
| **Increase Speed (+0.25x)** | `Alt + Shift + Right` | `Alt + Shift + Right` |
| **Decrease Speed (-0.25x)** | `Alt + Shift + Left` | `Alt + Shift + Left` |

---

## 🛠️ Development & Building

### Prerequisites
- Node.js (v16+)

### Run Unit Tests
```bash
npm test
```

### Build Extension Bundles
Build production zip packages for Chrome (`Manifest V3`) and Firefox (`Gecko`):
```bash
npm run build
```
The output zip archives will be placed in the `dist/` directory:
- `dist/browser-media-controller-v1.0.2-chrome.zip`
- `dist/browser-media-controller-v1.0.2-firefox.zip`

---

## ☕ Support & Community

If you find **Media Controls** helpful and want to support its ongoing development:

- **Support & Issues Repository:** [https://github.com/shashaank57/media-controls](https://github.com/shashaank57/media-controls)
- **Support me on Ko-fi:** [https://ko-fi.com/shashaanksrivastava](https://ko-fi.com/shashaanksrivastava)

---

## 📄 License

Distributed under the [MIT License](LICENSE). Created with ❤️ by [Shashaank Srivastava](https://github.com/shashaank57).
