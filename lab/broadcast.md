# Can participants deliver audio to 10,000 listeners within ten seconds?

The [joint simulation](joined.csv) measures whether listeners can join and receive audio on time. The [fixed-layer simulation](broadcast.csv) starts with a connected network and isolates the effects of redundant paths and repair requests. Both models assume that one speaker on stage already produces a mix. Only participants carry the audio.

## The joint simulation counts listeners who cannot join

The [Python driver](joined.py) builds a directed acyclic graph one listener at a time. It passes the resulting parent-child links to a [discrete-event simulation](joined.cpp). Each configuration runs three times with seeds 71–73. Each run lasts 45 seconds and has 10,000 prospective listeners. Each listener should receive 180 blocks.

The model finishes setting up connections before playback starts. A listener who cannot join counts as missing all 180 blocks. The delivery clock starts at the beginning of each audio block and excludes the time to join and negotiate connections.

### How listeners find upstream peers

- Under the [referral rules](overlay.md), each newcomer contacts up to 4 or 12 existing members. Each contact can introduce up to 8 more candidates. Listeners can select only earlier arrivals as upstream peers. Paths have at most 12 hops. The model assumes that members can exchange contact details. It does not test how a room starts without a server.
- Each relay chooses how much usable upload capacity to provide. The mixer reserves 1,200 kbps. A listener seeks 3 upstream peers but can use 2 or 1. The first two take turns pushing blocks. The third reserves half a stream of capacity for repairs. A sole upstream peer sends the full stream. Each node sends only to its immediate neighbors. Paths can share more distant ancestors.
- By default, all listeners prefer relays closer to the mixer. With `prefer_relays=1`, volunteers take shallower positions first and listeners who do not forward audio prefer deeper positions. At equal depth, the candidate with the largest fraction of spare capacity wins. Each participant makes this choice using only local candidate information.

### How network conditions and failures affect delivery

The `open` profile lets any two participants connect. The `mixed` and `restricted` profiles apply the [connectivity rules](connectivity.md) and allow only direct UDP connections between participants. Each user keeps the same address families and network restrictions throughout a run. The `mixed+udp` and `restricted+udp` controls enable UDP for everyone and keep the other distributions unchanged. The model assumes a reachable dual-stack mixer. It uses no TURN, ICE-TCP, media origin, external repair service or automatic replacement of participants.

- Each hop independently drops 1% of requests and 1% of data transfers. One-way delay follows a uniform distribution from 60 to 110 ms per hop. Each loss affects a whole audio block or request. The model does not simulate individual IP packets.
- At 15 seconds, each node except the mixer independently has a 0% or 10% chance of suspending forwarding for 15 seconds. Affected participants can still listen. A [separate topology experiment](overlay.md) removes 10% of relays entirely.
- If an initial push fails, the listener requests the missing block from its upstream peers in turn. A request fails if the peer has yet to receive the block. Retransmissions and original pushes share the same upload budget.

### How to read the joint results

| Field in `joined.csv` | What the model counts |
|---|---|
| `requested` | All requests to join the room |
| `linked` | Listeners with a path to the mixer |
| `three` | Listeners with three immediate upstream peers |
| `in5`, `in10` | Blocks ready for playback within 5 or 10 seconds, respectively |
| `flawless` | Listeners who received all 180 blocks by their respective 10-second deadlines |
| `gap1s` | Connected listeners who missed at least 4 consecutive blocks, a gap of at least 1 second |
| `worst_ms` | Longest continuous gap among connected listeners, in milliseconds |
| `sent`, `overflow` | Block transmissions and attempts that exceeded the upload queue limit, respectively |
| `pct10_all` | Percentage of expected blocks ready within 10 seconds across everyone who tried to join |
| `pct10_linked` | The same percentage for listeners with a path to the mixer |

Compare the last two percentages to distinguish admission failures from delivery failures after admission.

## The fixed-layer simulation isolates failures and capacity limits

The [layered model](broadcast.cpp) places the mixer at layer 0. The first layer connects directly to the mixer. Each subsequent listener starts with connections to 1–3 distinct participants in the preceding layer.

| Listeners | Listeners per layer, starting at layer 1 |
|---:|---|
| 100 | 6 / 24 / 70 |
| 1,000 | 12 / 48 / 192 / 748 |
| 10,000 | 9 / 30 / 120 / 480 / 1,920 / 7,441 |

The model divides each layer into three failure groups by participant ID. By default the three upstream peers belong to different groups. The `shared` scenario places all three in one group. Each combination of room size and parameters runs for 45 seconds with each of three seeds, 7, 59 and 313. In the CSV, `seed=0` aggregates those runs.

### Timing and capacity assumptions

Both models generate one 10,000-bit block every 250 ms. That corresponds to 32 kbps of audio and 8 kbps of overhead. Audio takes 250 ms to reach the mix. Forming a block takes another 250 ms. The receiving device reserves 80 ms for playback. Relays forward blocks immediately on receipt, so playback buffers do not accumulate at each layer.

Each node limits its upload queue to 300 ms and rejects new blocks that would exceed the limit. The model rounds transmission time up to whole milliseconds. Neither model accounts for request bandwidth, competing downloads or browser resource costs.

After mixing and block formation, the first repair timer allows 300 ms per layer, another 400 ms of margin and a random offset of 0–99 ms. Subsequent requests follow at intervals of 720–819 ms. In the fixed-layer model, an upstream peer can hold a request until it receives the block. The listener plays only the earliest copy. The model evaluates the 3-, 5- and 10-second deadlines on the same trace. Blocks expire after 10 seconds. The P95 and P99 calculations include only blocks that meet that deadline.

By default, each relay provides 512 kbps and the mixer reserves an additional 1,250 kbps for distribution. The following profiles describe synthetic stress conditions.

| Profile | One-way delay | Loss rate |
|---|---:|---:|
| Default | 60–110 ms | 1% |
| `rough` | 160–360 ms | 5% |
| `intercontinental` | 250–610 ms | 8% |

### Failure and recovery scenarios

- `seed` stops one first-layer node from forwarding for 15 seconds. `churn` pauses a random set of about 10% of relays for the same duration. `domain` pauses one failure group, roughly one third of the relays.
- `access4` and `access12` disconnect about 10% of final-layer listeners completely for 4 and 12 seconds, respectively.
- In `source-link`, the mixer stops transmitting for 12 seconds but retains the audio. The `handoff` fault in `handoff_heal` assumes that another speaker has cached the same timeline and takes over after 1.5 seconds. The model does not test synchronization, mixing or handoff between real devices.
- In scenarios with `heal` in the name, a listener with *k* upstream peers can try other peers in the same upstream layer starting with repair request *k*. Each extra candidate incurs a 750 ms setup delay. The model optimistically assumes that the listener can discover and connect to these candidates. Failures and queue limits still apply. The `domain_heal` scenario uses the same group failure as `shared`.
- `capacity` varies usable upload capacity at the relays. `slow_source` varies it at the mixer.

## What the simulations leave open

Three seeds cannot establish long-term failure rates. A result of 100% means only that the finite sample had no missing blocks. Multiplying percentages from separate scenarios cannot establish a real service level. The scripts do not test audio quality, forward error correction, mobile background operation, actual SCTP flow control, encryption, signaling capacity, abuse prevention or international routing.

For reproduction, use Python 3 and a local C++17 compiler. The [lab README](README.md) lists the commands.
