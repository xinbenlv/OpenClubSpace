# OpenClubSpace

[Open the app](https://openclubspace.app/) · [Project site](https://openclubspace.org/) · [Chinese README](README.zh-CN.md) · [WebRTC deep dive](https://openclubspace.org/how-it-works/) · [Resources](https://openclubspace.org/resources/)

OpenClubSpace is an open-source alternative to Clubhouse and X Spaces. Share a link and talk in your browser without an account or download. Browsers send and mix audio over WebRTC. A small Bun server hosts the site and exchanges connection details. You can customize the interface and invite flow without running a central audio server.

## Run locally

Use Bun 1.3.12 from the repository root. The server needs no additional runtime packages.

```sh
bun server.mjs
```

Open [localhost](http://127.0.0.1:36789) in Safari, Chrome or Firefox. See the [development guide](DEVELOPMENT.md) for hosting, browser tests and audio diagnostics.

## Join a conversation

| Room | How to join | Capacity |
| --- | --- | --- |
| [Open lounge](https://openclubspace.app/#lobby) | Select **Join open lounge**. A nickname is optional. Anyone can join. | 10 seats, no host |
| [Private room](https://openclubspace.app/) | Enter a nickname and topic, then select **Create room** and **Share room**. Send the link privately. | 16 people, including up to 10 on stage |

Everyone starts muted. Listeners can raise a hand. Hosts and co-hosts can invite speakers from **Requests** or a profile. Accepting an invitation leaves the microphone off until the speaker enables it. For a first call, try three to five devices with headphones. Keep the page in the foreground on mobile.

Save the invitation to rejoin from the same browser. A host can appoint co-hosts. If the host disconnects, an online co-host takes over without gaining ownership. If all hosts go offline, speakers can keep talking and mixing audio. New stage invitations pause.

Use the top bar to switch languages or themes during a call. Select your avatar to rename yourself or choose from 28 built-in portraits. Use the smile button to react, or select a speaker to send them an emoji. A ninja marks each active speaker, even when several people talk at once. Reduced motion keeps the indicators still.

## Choose a microphone and speaker

In a room, open **Audio settings** from the connection count or the audio control in the bottom bar when visible. Choose input and output separately. For example, use your built-in microphone and listen through Bluetooth headphones. If your browser cannot switch outputs, choose the playback device in your system settings. Listeners can also resume playback or volunteer to relay audio.

Your browser saves device preferences locally. You still join muted. While muted, you can select a microphone or grant microphone access to list devices without sending audio to the room.

If the selected microphone disconnects, turn it on again after reconnecting. If the selected speaker disappears, playback can move to the system default until the speaker returns.

## Identity and privacy

The browser looks for an identity in IndexedDB before generating non-exportable ECDSA P-256 keys with Web Crypto. The lounge and private rooms use separate keys. Private keys stay on the device. A profile shows a short fingerprint. Follows use the full public key, so a name change preserves them. A fingerprint cannot verify a person's real name.

- Select a profile to mute someone locally or follow them. Lounge follows stay on your device. In private rooms, speakers share follows of current participants to sort people within a role. Following grants no permissions.
- Anyone with an invite can forward it. Participants may see one another's IP addresses or record audio. The server keeps no recordings or persistent room database.
- Clearing site data or closing a private browsing session can erase an identity and its host privileges. The app warns when it can only keep a temporary identity.

## Use the same identity on another device

**Only approve a device you control.** Approval grants lasting access to both identities, including host privileges. The app currently has no revocation or recovery process.

1. On the new device, select **Link device**. Scan the QR code with the original device and open it in the browser that holds the identity. The code expires in five minutes. You can also transfer the link directly.
2. Compare the six digits on both devices. If they match, authorize the new device on the original one. Verify the private-room fingerprint on the new device and confirm.
3. If automatic pairing fails, copy the approval from the original device and paste it into the manual pairing field on the new one. The pairing page requests no camera or microphone access.

Both devices can now join independently. Joining the same room again replaces the earlier connection and starts muted. Select **Linked** to switch back to the local identity. Both identities remain available. Each browser holds one linked identity. Only the original device can authorize another.

## Explore the project

[Architecture and testing](DEVELOPMENT.md) · [Offline simulations](lab/README.md) · [Search and sharing](SEO.md) · [Share images](https://openclubspace.org/resources/#open-graph) · [Original Earshot design](Earshot.html) · [Chinese site](https://openclubspace.org/zh/)

The 10,000-listener experiments use simulated networks. The live app has the room limits listed above.

## License

Choose the [MIT License](LICENSE-MIT) or the [Apache License, Version 2.0](LICENSE-APACHE). The [license notice](LICENSE) uses `MIT OR Apache-2.0`.

The [Clubhouse waving hand](https://static-assets.clubhouseapi.com/static/img/img_hand_wave.3454a59f2b06.svg) identifies Clubhouse in the comparison. The project licenses exclude that third-party mark.
