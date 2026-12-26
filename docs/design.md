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
- Access: private and Tailscale addresses only, plus a secret in the phone's link. The secret lives in the BEDREMOTE_TOKEN user environment variable. /pair (the QR code) opens on this PC only. The extension socket accepts only this extension's fixed ID, from this PC.

## Look
Used in a dark room, one-handed. Reference: YouTube Music's now-playing screen and mini player (9to5google.com, 2026-04-23 and 2026-12-11), Google TV's trackpad.
- Browsing: full-width 16:9 cards. A 64 px player bar and the navigation sit at the bottom, under the thumb.
- Player: opens over everything, tinted by the video's blurred picture. One 80 px round play button is the first thing you see.
- Near-black background, cream controls, amber only for what is switched on. Targets 48 px or more, 8 px spacing, three text sizes (13/15/20).
- Typing: the phone's own keyboard, sent to the PC as it changes, so autocorrect and swiping work.
