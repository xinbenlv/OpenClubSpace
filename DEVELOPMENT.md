# Develop and test OpenClubSpace

[Project overview](README.md) · [Search and sharing](SEO.md) · [Simulation lab](lab/README.md)

## Run the site and signaling server

Run `bun server.mjs` with Bun 1.3.12. Open [the app](http://127.0.0.1:36789/), [the English project page](http://127.0.0.1:36789/project.html) or [the Chinese project page](http://127.0.0.1:36789/project-zh.html). The technical article and resources use `/how-it-works/` and `/resources/`. Prefix either path with `/zh` for Chinese.

For production, set `PORT` and run a single replica. Terminate HTTPS at the proxy and preserve the original Host, Origin and WebSocket upgrade headers. The server keeps signaling state in memory. The [Dockerfile](Dockerfile) copies [server.mjs](server.mjs), [project-pages.mjs](project-pages.mjs) and [public/](public/). Bun bundles the app entry during the build and keeps the audio worklet separate.

The project site uses `.org`, the voice app uses `.app` and `.com` redirects to `.org`. The server renders public pages at startup. The sites share [base styles](public/base.css), a [ninja logo](public/icon.svg) and a [rooftop illustration](public/lounge.webp). The [portrait sheet](public/faces.webp) has seven columns and four rows. IDs start at zero in the top left and increase across each row. The entry screen loads only the selected row from `avatars-0.webp` through `avatars-3.webp`.

## Audio and permissions

- **Device selection.** Open **Audio settings** from the connection count or the bottom audio control when visible. Each browser stores microphone and speaker preferences locally and joins muted. While muted, selecting an input or granting microphone access to list devices must never publish audio. If the browser cannot switch outputs, use the operating system's output selector.
- **Signaling and roles.** The Bun process exchanges short-lived signaling messages over WebSockets. Browsers sign invites, role changes, audio packets and receipts. Clients merge cached role changes on reconnect. Disconnected groups may disagree temporarily. Signatures cannot establish whether the event history is complete.
- **On stage.** Speakers exchange native WebRTC audio directly with local monitoring off. Taking the stage cancels queued audience audio. Stepping down skips mixed packets that include the local speaker. Headphones help prevent another microphone from picking up speaker output.
- **In the audience.** A browser mixes the stage into 16 kHz mono audio and signs a packet every 100 ms. Listeners buffer about 300 ms. The current encoding uses about 171 kbps per DataChannel stream, plus signatures and protocol overhead.
- **Relay and playback.** The mixer first sends to at most two volunteer listeners and fills gaps when forwarding or receipts fail. Receivers deduplicate by source, stream and sequence number. They acknowledge the first playable copy. Scoring limits the influence of one invitation branch. Receipts can reveal forwarding relationships to the mixer. Participants can still collude.
- **Connectivity.** Browsers use Cloudflare and Google STUN servers. The app supplies no TURN relay. Some networks prevent connections. Connection, frame and rate limits offer partial protection against abuse. The current app uses one listener relay layer. Control connections grow quadratically with room size. The simulations use different encodings and topologies. Cross-border latency and playback with the screen locked can vary.

Each device generates separate signing keys for the lounge and private rooms. The original device signs the new public keys. Peers verify the grants and signed actions against the original identity. Automatic pairing uses temporary signaling and a WebRTC data channel. Manual pairing works without signaling. Pairing copies the nickname and portrait ID once. Profiles and follows then stay local to each device. Existing followers still recognize the original identity. Refresh older clients to recognize linked-device signatures.

## Measure voice latency

Have both speakers open **Debug** on stage. Pause for a second or two, then take turns saying a short phrase. Browsers align their clocks and match speech onsets. The receiver sees a delay on the speaker's avatar. The sender sees **They hear me**. **Est. playback** includes the browser's output estimate. **In browser** reports arrival when the estimate is unavailable. Both exclude microphone capture time. Noise, echo and overlapping voices can affect the result.

**Details** shows the audio path, buffering and packet loss. Ping measures round-trip time. The path estimate adds half the round trip to the receive buffer. The avatar measurement uses the speech itself. For listeners, the panel shows time from mix packet creation to estimated playback. Peers exchange timing data over WebRTC. Guests can also select **Share latency with host** in private rooms. Closing Debug stops sharing. The site collects neither measurements nor recordings.

## Run the tests

Run the first two commands from the repository root. For browser tests, start the server in another terminal and use an empty local room. Install Playwright and Chromium or point `PLAYWRIGHT_PATH` at an existing installation. Pairing tests decode the actual QR canvas with jsQR 1.4.0. Set `JSQR_PATH` if needed. The browser loads [qr 0.6.0](public/qr.mjs) only to generate a QR code. The module includes its license and build instructions.

```sh
node --test tests/{audio,broadcast,control,delegation,diagnostics,pairing,rtc-stats,score,ticket,social}.test.mjs
bun test tests/server.test.mjs tests/seo.test.mjs
node tests/landing.cjs http://127.0.0.1:36789
node tests/lobby.cjs http://127.0.0.1:36789
node tests/identity.cjs http://127.0.0.1:36789
node tests/pair.cjs http://127.0.0.1:36789
node tests/pair-manual.cjs http://127.0.0.1:36789
node tests/social.cjs http://127.0.0.1:36789
node tests/audio-devices.cjs http://127.0.0.1:36789
node tests/playback.cjs http://127.0.0.1:36789
node tests/debug.cjs http://127.0.0.1:36789
node tests/onset.cjs http://127.0.0.1:36789
node tests/language.cjs http://127.0.0.1:36789
node tests/friends.cjs http://127.0.0.1:36789
node tests/friends.cjs http://127.0.0.1:36789 indirect
node tests/friends.cjs http://127.0.0.1:36789 full
node tests/friends.cjs http://127.0.0.1:36789 hot
```

The playback test uses synthetic microphones to detect self-audio and duplicate output. The friends test uses four browser sessions by default. The `indirect` case blocks direct negotiation between listeners and the host. The `full` case opens ten microphones, mutes nine and adds a listener. The more demanding `hot` case adds the listener while all ten remain active.

## Contribute

Write repository documentation and commit messages in English. Keep the [Chinese README](README.zh-CN.md) in sync with the main README. Preserve both languages in the app, site and sharing assets. Update a generated report and its generator together so rerunning an experiment keeps the documentation in English.
