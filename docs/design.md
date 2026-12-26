# BedRemote design (approved 2026-12-26)

**Why:** lie in bed with YouTube on the PC and do everything from the phone.

**Goals:** pick videos on the phone (search, home, history); play, pause, seek, next, volume, captions, fullscreen; trackpad and keyboard for the rest. Uses the normal Brave profile, so login and ad blocking stay.
**Not goals:** waking the PC, other sites, playing on the phone.
**Failure would be:** having to get up because it lost connection or fell out of fullscreen.

**Approaches:** phone page + extension (picked: keeps the login, no phone app); YouTube TV page with a spoofed TV browser (could break any time); generic mouse app (tiny cursor from across the room).

## How it fits together
phone page <-WebSocket-> server.js <-WebSocket-> Brave extension -> YouTube tab
                             \-> native.ps1 (mouse, window focus, F24 key)

- Fullscreen and sound need a real key press. The extension "arms" an action, native.ps1 focuses the window and presses F24, and the page runs the armed action.
- Lists come from YouTube's own pages, fetched inside the YouTube tab, so they are the user's own.
- Access: private and Tailscale addresses only. A one-time code (5 minutes, claimed by POST so link previews don't use it up) gives each phone the key `id.HMAC(BEDREMOTE_TOKEN, id)`, so devices.json needs no secrets and removing an id ends that key. `shared` in devices.json keeps the old single link alive on PCs set up before this; new installs don't have it. /pair and /admin answer this PC only, and /admin also checks Origin. The extension socket accepts only this extension's fixed ID, from this PC.

## Live screen
screen.ps1 copies the main screen with GDI and sends JPEGs to one phone. Pictures are sent only when something changed and only when the phone has asked for the next (two at a time), so a slow link gets fewer pictures instead of a growing delay. The phone draws the pointer itself from its position. When zoomed, only that part is captured, at full sharpness.
Tailscale only, checked on both ends of the connection. Not video streaming: H.264 or WebRTC would be smoother but need HTTPS and much more code.

## Look
Used in a dark room, one-handed. Reference: YouTube Music's now-playing screen and mini player (9to5google.com, 2026-04-23 and 2026-12-11), Google TV's trackpad.
- Browsing: full-width 16:9 cards. A 64 px player bar and the navigation sit at the bottom, under the thumb.
- Player: opens over everything on the plain dark background. One 80 px round play button is the first thing you see.
- Minimal (2026-12-26): icons without labels or boxes, one line under each title, no player bar on the Mouse screen, less-used keys behind the dots button, and the trackpad hint goes after 20 uses. Every icon button has a spoken name.
- Near-black background, cream controls, amber only for what is switched on. Targets 48 px or more, 8 px spacing, three text sizes (13/15/20).
- Typing: the phone's own keyboard, sent to the PC as it changes, so autocorrect and swiping work.

## Position (2026-12-26)
Rivals split in two: YouTube remotes that are stuck when YouTube's buttons aren't enough (CouchTube, YT Remote, RemoteTube), and mouse apps that know nothing about YouTube (Unified Remote, Remote Mouse). BedRemote does both, from a web page, with no server in between: **you never have to get up.** New work is judged by that line.
- The mouse and keyboard work in every app, not just the browser. The owner uses them from a phone to run other desktop apps, so this is half the pitch, not a fallback.
- Closed: sleep timer, Up next, speed, double-click setup, a message when the cookie notice blocks playback.
- Still behind: one-click install (CouchTube is in the Chrome Web Store), queue and lock-screen controls (YT Remote), Skip ad, Mac and Linux.
- The sleep timer runs in server.js, so a locked phone doesn't matter. A timer more than a minute overdue is dropped: the PC was asleep, and it must not stop the next day's video.
