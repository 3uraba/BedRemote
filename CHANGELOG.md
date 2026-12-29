# Changelog

## Unreleased

- New logo: a play button lying in a bed, on the phone's home screen, the browser tab, the extension and the README.

## 1.1.0

The first release.

- YouTube remote: search, home, Up next, watch history, the player, speed, captions and a sleep timer.
- The PC's mouse and keyboard from the phone, in any app.
- A live view of the PC's screen, over Tailscale only.
- A key for each phone, one-time pairing codes, a note on the PC when a phone pairs or views the screen, and a Tailscale-only setting.
- Setup says what is wrong when Node.js is missing or too old, the download isn't unzipped, or port 8787 is taken, and installs packages again after an update.
- `setup.cmd -NewCode` keeps your safety settings, and a malformed message from a phone no longer stops the server.

If you set BedRemote up before each phone had its own key, the old shared link still works. Remove it at `http://localhost:8787/pair`.
