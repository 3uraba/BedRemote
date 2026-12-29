<img src="public/icon.svg" width="96" alt="BedRemote logo: a play button lying in a bed">

# BedRemote

**Run your PC from bed: a proper YouTube remote, plus a real mouse and keyboard for every other app.**

<!-- Add the recordings to docs/media, then delete this line and the closing one.
![BedRemote controlling YouTube on a PC from a phone](docs/media/demo.gif)

<img src="docs/media/search.png" width="240" alt="Searching YouTube on the phone"> <img src="docs/media/player.png" width="240" alt="The player on the phone"> <img src="docs/media/mouse.png" width="240" alt="The trackpad and keyboard on the phone">
-->

Pick a video on your phone and it plays on your Windows PC, in the browser you're already signed in to. For anything else, switch to the Mouse tab: click away a pop-up, open another app, or type a message to an AI assistant. You don't have to get up.

- **No phone app and no account.** The remote is a web page, for iPhone or Android.
- **No server in the middle.** Your phone talks straight to your PC over your own Wi-Fi, or over Tailscale.
- **Your YouTube.** Search, home, Up next and watch history, all on the phone.
- **Everything in the player.** Play, seek, volume, speed, captions, and fullscreen that stays on when you change video.
- **Sleep timer.** 15 to 90 minutes, or the end of this video. The sound fades out over the last minute, then the video pauses. It can also turn the screen off or put the PC to sleep. The PC runs the timer, so your phone can lock.
- **The rest of the PC too.** The trackpad moves the PC's own mouse and the keyboard types into whatever app is in front, not just the browser. Hold the trackpad, then slide, to select text or drag things. Hold backspace or an arrow to repeat it. Copy, paste, undo and right-click have their own buttons.
- **See the PC's screen.** With Tailscale, the Mouse screen can show a live picture. Slide the bar under it down for a taller picture above the keys and trackpad, tap it to fill the phone, pinch to zoom. It's for reading and clicking, not for watching video: about 10 pictures a second and no sound.

## How it compares

Checked on 27 December 2026 from each project's own page, and from the source code of CouchTube and YT Remote. "Not listed" means the page doesn't say. † means I couldn't confirm it in those words.

| | BedRemote | [CouchTube](https://github.com/moumbou/couchtube) | [YT Remote](https://github.com/YelloMush/yt-remote) | [Unified Remote](https://www.unifiedremote.com/features) |
|---|---|---|---|---|
| Works without a phone app | Yes | Yes | Yes, with fewer features | No |
| Browse YouTube on the phone | Yes | Yes | Yes | Not listed |
| Watch history | Yes | No | No | Not listed |
| Real mouse and keyboard, in any app | Yes | No | No, its touchpad is for YouTube gestures | Yes |
| Sleep timer | Pause, screen off or PC sleep | Pause | Pause, screen off or PC sleep | Not listed |
| Phone to PC | Direct | Through its relay, or run your own | Direct | Direct† |
| Install | Script and unpacked extension | One click | Script and unpacked extension | Installer and app |

**Pick something else if** you want a one-click install, a Mac or Linux PC, or a Skip ad button (CouchTube), or a video queue, and lock-screen controls on Android (YT Remote).

## Set up

You need Windows 10 or 11, [Node.js](https://nodejs.org) 20 or newer, and Brave, Chrome or Edge. It has been tested with Brave. Setup needs the internet once, to fetch two small packages.

1. Install Node.js, if you don't have it.
2. Download the zip from the [latest release](https://github.com/3uraba/BedRemote/releases/latest). Right-click it, choose **Extract All**, and pick a folder you'll keep: BedRemote runs from there.
3. Double-click **`setup.cmd`** in the `BedRemote` folder. If Windows warns that the file came from the internet, choose to run it (**More info**, then **Run anyway**). If it asks about the firewall, allow **private networks**.
4. In the browser, open `brave://extensions`, `chrome://extensions` or `edge://extensions`. Turn on **Developer mode**, choose **Load unpacked** and pick the `extension` folder inside the `BedRemote` folder.
5. Scan the code on the pairing page that setup opened, with the phone on the same Wi-Fi. Then add the page to your home screen: **Share**, then **Add to Home Screen** on an iPhone, or the browser's menu on Android.

To see the code again, open `http://localhost:8787/pair` on the PC.

**If the phone can't open the page:** check it is on the same Wi-Fi, not a guest network. In Windows settings, the PC's network should be set to **Private**, and the firewall should allow Node.js on private networks.

## Good to know

- The PC has to be awake, and the remote can't wake it. If you choose "PC sleeps", you'll have to get up to start it again. "Screen off" comes back when you move the mouse from the phone.
- Windows doesn't let BedRemote control apps running as administrator, permission prompts or the lock screen.
- **Updating:** extract the new zip over the old folder, so your paired phones are kept. Run `setup.cmd` again and press the reload arrow on BedRemote on the browser's extensions page.
- If the phone can't find the PC any more, the router may have given the PC a new address. Scan the code again, or reserve the address in the router.
- **Away from home:** install [Tailscale](https://tailscale.com) on the PC and the phone, sign in to the same account on both, then scan the Tailscale code on the pairing page. That link is encrypted and works from any network.
- **Live screen:** tap the screen icon on the Mouse screen, on a phone paired with the Tailscale code. It shows the main screen only, and goes blank for the lock screen and permission prompts.
- To run the next two, open the `BedRemote` folder, type `cmd` in the address bar and press Enter. `setup.cmd -NewCode` unpairs every phone. `setup.cmd -Remove` undoes the setup; then remove the extension in the browser and delete the folder.
- Found a security problem? See [SECURITY.md](SECURITY.md).

## Privacy and security

A paired phone can do anything you could do sitting at the PC, so BedRemote is careful about who gets in:

- **Every phone has its own key.** A pairing code works once, for 5 minutes, and only shows on the PC. See and remove phones at `http://localhost:8787/pair`. A phone unused for 90 days has to pair again.
- **The PC tells you.** A note appears when a phone is paired, and stays on screen while one is viewing it. Its Stop button turns viewing off until you allow it again on that page.
- **The live screen is Tailscale only.** It is captured only while a phone is showing it, is never saved, and stops after 30 minutes without a touch.
- **Only nearby or your own devices.** The server answers private and Tailscale addresses, and nothing is sent to any server other than YouTube's.
- **Tailscale only, if you want it.** Plain Wi-Fi isn't encrypted: someone on the same network could read what you type, or copy the phone's key. The phone says so in the typing box. Use the Tailscale code, and turn on "Only accept Tailscale" to refuse everything else.

What it can't protect against: someone holding your unlocked phone, or harmful software already on the PC. If a phone is lost, press Remove on that page, or run `setup.cmd -NewCode` to unpair everything. The main key is kept in the `BEDREMOTE_TOKEN` user environment variable, and `devices.json` holds only names and dates.

## How it works

The phone page talks to `server.js`, which passes commands to the browser extension. Browsers only allow fullscreen after a real key press, so `native.ps1` brings the browser to the front and presses F24, a key nothing else uses, and the extension acts on it.

## Tests

`npm test` runs the quick checks. `node test/phone.mjs` drives the phone page in a hidden browser. `node test/typing.mjs` types and clicks in a small window of its own, and `node test/screen.mjs` captures one. `node test/pair.mjs` pairs a pretend phone, and `node test/notice.mjs` shows the PC's note. `node test/live.mjs` opens a throwaway Brave window and tries everything on real YouTube. It leaves your own browser and a running BedRemote alone.

## Licence

[MIT](LICENSE)
