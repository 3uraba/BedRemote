# BedRemote

Control YouTube on your Windows PC from your phone, without getting out of bed. The remote is a web page, so there is no phone app to install, and it uses the YouTube you are already signed in to.

- Search, home and history on the phone. Tap a video and it plays on the PC.
- Play, pause, seek, next, volume, captions and fullscreen. Changing video keeps fullscreen.
- A trackpad and keyboard for anything else.

## Set up

You need Windows 10 or 11, [Node.js](https://nodejs.org) 20 or newer, and Brave, Chrome or Edge. It has been tested with Brave.

1. In this folder, run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File setup.ps1
   ```

   If Windows asks about the firewall, allow **private networks**.
2. In the browser, open `brave://extensions` (or `chrome://extensions`), turn on **Developer mode**, choose **Load unpacked** and pick the `extension` folder.
3. Scan the code on the page that opened, with the phone on the same Wi-Fi. Then use the phone browser's menu to add the page to your home screen.

To see the code again, open `http://localhost:8787/pair` on the PC.

## Good to know

- The PC has to be awake.
- If the phone can't find the PC any more, the router may have given the PC a new address. Scan the code again, or reserve the address in the router.
- With [Tailscale](https://tailscale.com) running, the pairing page also shows a Tailscale code.
- `setup.ps1 -NewCode` unpairs every phone. `setup.ps1 -Remove` undoes the setup.

## Privacy and security

Anyone with the pairing code can control the PC's mouse and keyboard, which means they can do anything you could do sitting at it. Treat it like a password. It is kept in the `BEDREMOTE_TOKEN` user environment variable. The server only answers private and Tailscale addresses. The connection is plain HTTP, so someone on the same network could read what you type: only use it on a network you trust, and don't type passwords with it. Nothing is sent to any server other than YouTube's.

## How it works

The phone page talks to `server.js`, which passes commands to the browser extension. Browsers only allow fullscreen after a real key press, so `native.ps1` brings the browser to the front and presses F24, a key nothing else uses, and the extension acts on it.

## Tests

`npm test` runs the quick checks. `node test/phone.mjs` drives the phone page in a hidden browser. `node test/typing.mjs` types into a small window of its own. `node test/live.mjs` opens a throwaway Brave window and tries everything on real YouTube, with BedRemote itself stopped.
