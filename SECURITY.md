# Security

A paired phone can control the whole PC, so security problems matter here.

Please don't open a public issue for one. Report it privately: on this project's GitHub page, open the **Security** tab and choose **Report a vulnerability**. Say what you did, what happened, and which version you used. Leave out your own pairing codes and remote page address.

## Known limits

- **Other Windows accounts.** Anyone signed in to the same PC can open the pairing page and pair a phone, and so control your desktop. A note appears on your screen when that happens. Don't run BedRemote on a PC you share with people you don't trust.
- **The remote page's address is its key.** Don't share it or screenshot it. A phone browser that syncs history or open tabs will sync it too. Over plain Wi-Fi it can also be copied; use Tailscale to prevent that.
- **Don't expose port 8787.** No port forwarding, tunnel or reverse proxy. One that makes visitors look local would give them the pairing page. To use it away from home, use Tailscale.

Only the latest release gets fixes. What BedRemote does and doesn't protect against is in the [README](README.md#privacy-and-security).
