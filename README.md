# Project Sidebar

English | [Tiếng Việt](README.vi.md)

A Chrome extension that adds a sidebar for managing tabs, per-project links and chat apps, inspired by the sidebar in the Cốc Cốc browser. Plain JavaScript, no build step.

The extension's interface is in Vietnamese, and it appears in Chrome as **Sidebar Dự Án** ("Project Sidebar").

![The sidebar floating over a web page](docs/sidebar.png)

## Features

- **Links by project:** each project has its own name, color and link groups. Drag tabs in to save them, open a whole project as a tab group, or import from bookmarks.
- **Vertical tabs:** view, search, reorder, pin and close tabs, and close duplicates.
- **Apps in the sidebar:** Messenger, Zalo, Telegram, Discord, Slack, ChatGPT, Gemini, YouTube and more, or any link you add.
- **Unread counts** on the Messenger, Zalo, Telegram, Discord and Slack icons.
- **Backup:** export projects and links to a file and import them again later.

## Installation

Requires Chrome 120 or later.

1. Click **Code → Download ZIP** and unzip it, or `git clone` this repo. Keep the folder in a permanent place, because Chrome runs the extension directly from it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder.
4. Click the extension icon, or press `Ctrl+S` on Mac or `Alt+S` on Windows and Linux.

To put the sidebar on the left, open Chrome settings, go to **Appearance**, and set the side panel position to **left**.

## Two display modes

Switch modes from the gear menu in the bottom corner.

| Mode | How it works |
| --- | --- |
| **Fixed** (kiểu cố định) | The sidebar takes up part of the window and stays visible. |
| **Hover** (kiểu nổi khi rê chuột) | Move the mouse to the left edge of a web page to open the sidebar. Hover over an app icon to open it in a popup. The popup's pin button moves the app into the fixed sidebar. |

Hover mode needs access to all websites, because the sidebar is inserted into the page you are viewing. Chrome asks for this when you turn it on.

## Privacy

- Projects, links and settings are stored only in Chrome on your computer. The extension has no server and collects no data.
- For chat apps, the extension takes only the unread count that the page itself exposes (through its title, favicon or the Badging API), not message content.
- Icons for the built-in apps are loaded from Google's favicon service.
- Bookmark, history and website access are optional permissions, requested only when you use a feature that needs them.

## Before you use it

- Many sites refuse to be displayed in a frame. To open them, the extension removes the `X-Frame-Options` and `Content-Security-Policy` headers, only for frames the extension opens and only for sites you have allowed. Inside those frames, the sites lose the protection these headers provide.
- Facebook rejects requests that come from a frame, so for Messenger the extension also changes the `Sec-Fetch-Dest` and `Sec-Fetch-Site` headers to look like a normal page load.
- Some sites, such as WhatsApp, Claude and Google Drive, do not work in a frame, so their icons open a tab instead.
- Sites can change at any time, which may break how they display or their unread counts.
- This is a personal project, not affiliated with Cốc Cốc, Meta, Zalo, Telegram or any other service mentioned here.

## Code structure

| File | Purpose |
| --- | --- |
| `panel.html`, `panel.js`, `panel.css` | Main interface: projects and tabs |
| `apps.js` | Icon rail, app frames, history |
| `store.js`, `ui.js` | Data storage; shared interface components |
| `background.js` | Popup, unread counts, script injection |
| `hover.js` | Hover edge on web pages |
| `unread.js`, `unread-main.js` | Get unread counts from chat pages |
| `offscreen.html`, `offscreen.js` | Keep chat apps running in the background to count messages |

## License

[MIT](LICENSE)
