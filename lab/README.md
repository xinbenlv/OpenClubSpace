# OpenClubSpace needs reliable connections and redundant audio paths

**Offline simulations only. No trials with real users yet.** The target is for 10 speakers to hear one another within 2 seconds and for 10,000 listeners to receive audio within 10 seconds.

Only participants carry audio in the main experiments. All network distributions are synthetic stress conditions. They do not represent any country or carrier. The models assume participants can exchange candidate lists. Starting a room without any services remains untested.

## Can all 10 speakers connect and hold a conversation?

- **[Stage timing](stage.md).** All 10 microphones are open. With a simulated cellular uplink of 1,024 kbps per speaker, 95% of delivered frames are ready for playout within 209 ms (P95). Of all frames, 99.21% meet a 400 ms deadline and 99.22% meet a 2-second deadline. At 384 kbps per speaker, changing only the audio rate from 32 to 16 kbps raises 2-second delivery from 77.05% to 99.22%. The model does not measure audio quality.
- **[Participant relays](participant_mesh.md).** Each network profile covers 50,000 rooms. The mixed profile combines IPv4, IPv6 and restricted address mappings, with UDP blocked at 5% of endpoints. In 2.87% of rooms, all 45 pairs connect directly. When each speaker and each of 12 volunteer listeners can relay two pairs, 57.18% of rooms connect all pairs. Among rooms where all 10 speakers can use UDP, the rate reaches 95.48%. The experiment uses only UDP and leaves ICE-TCP, NAT64 and distributed matching untested. See the [external TURN comparison](connectivity.md).
- **[Two-hop relays](stage_bridge.md).** With a 768 kbps uplink, a dedicated listener relaying two pairs achieves 339 ms P95 readiness for delivered frames. Speakers also send their own audio. When capacity runs short, give stage audio priority.

## How much audio reaches everyone who tries to join?

The [joint simulation](broadcast.md) runs each condition 3 times with 10,000 listeners for 45 seconds per run. Each newcomer starts with 12 existing contacts, each of whom can refer up to 8 candidates. Volunteers make up 60% of listeners and reserve 320 kbps each. At the 15-second mark, each node except the source has a 10% chance of suspending forwarding for 15 seconds.

| Synthetic network | Mean listeners with a path | Blocks within 10 s, connected listeners | Blocks within 10 s, all requests |
|---|---:|---:|---:|
| Mixed, UDP available to all | 10,000 | 99.99% | 99.99% |
| Mixed, UDP blocked for 5% | 9,483 | 99.99% | 94.82% |
| Highly restricted, UDP blocked for 20% | 7,971 | 99.96% | 79.67% |

Across 30,000 attempts in the 3 mixed-network runs with 5% UDP blocking, 28,448 found a path and 28,408 received every block on time. Among connected listeners, 15 experienced at least 1 second of continuous silence. The longest gap was 8.5 seconds. A high block delivery rate can still leave some listeners with gaps.

**Relay placement matters.** With 25% volunteers and 480 kbps per volunteer, placing relays closer to the source raised overall 10-second delivery from 79.67% to 94.81% on the mixed network. On an open network at 320 kbps, the same policy admitted between 4,259 and 10,000 listeners across 3 runs. The order of early arrivals had a large effect.

The [fixed-layer experiment](broadcast.csv) isolates the benefit of multiple upstreams. In a connected room of 10,000 listeners, roughly 10% of relays paused at random. With 1, 2 and 3 upstreams, 10-second delivery reached 89.81%, 99.79% and 99.98%, respectively. The [topology experiment](overlay.md) removes relays and tests replacement selection. It excludes reconnection time.

## What should the next field trials measure?

Start with participants carrying all audio. Optional servers may help exchange connection information and discover addresses. Measure time from invitation to first audio, the share of fully connected rooms, P95/P99 mouth-to-ear latency, the longest audio gap and net upload per participant.

Test mixer failure, first-hop relay departures and mobile network changes separately. Count participants who depend on external media services. Before adding such services, repeat the tests across carriers in China and India, on IPv6-only and restricted IPv4 networks, and with UDP blocked.

[Evidence and standards](evidence.md) · [Broadcast model](broadcast.md) · [Joint results](joined.csv)

## Reproduce the results offline

Run these commands from this directory with Python 3.10+ and a C++17 compiler. The scripts overwrite existing results. CSV files retain individual runs. The rows marked `seed=0` in `broadcast.csv` and `aggregate` in `stage.csv` summarize runs.

```sh
python3 -B stage.py
python3 -B stage_bridge.py
python3 -B connectivity.py
python3 -B participant_mesh.py
python3 -B overlay.py
python3 -B joined.py
c++ -std=c++17 -O3 broadcast.cpp -o /tmp/earshot-run
/tmp/earshot-run > broadcast.csv
```

## How do receipts, collusion and refusal to relay affect 10,000 listeners?

The [paired trials](incentives/README.md) compare individual latency and 10-second coverage for the same participants under equal and relay-priority policies. Separate experiments model [recipients colluding or withholding receipts](receipt_audit.md) and [control traffic overload](control.md). These simulations do not measure the deployed app. Its invitation rooms have a 16-person limit and use a different audio codec and relay topology.
