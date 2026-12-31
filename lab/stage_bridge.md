# Can one browser relay audio for two pairs of speakers?

The [results by scenario](stage_bridge.csv) come from an offline simulation. Run `python3 stage_bridge.py` to regenerate this page and the results. Each scenario runs three times for 30 seconds per run. The model assumes that all links are already established and that no endpoint uses TURN. It measures capacity and timing only. It does not estimate the probability of establishing connections.

## Uplink budget per endpoint

All ten speakers have open microphones. Each 20 ms frame carries Opus audio at 32 kbps. Adding 60 bytes of overhead per packet brings the rate to 56 kbps in each direction. Each pair sends audio in both directions. A relay forwards the original audio packet by packet without re-encoding it.

| Node role | Each source (kbps) | Node's own voice (kbps) | Forwarding (kbps) | Node total (kbps) | Total with nine extra copies of the mix (kbps) |
|---|---:|---:|---:|---:|---:|
| Speaker with all direct links | 504 | 504 | 0 | 504 | 864 |
| Speaker relaying for one pair | 448 | 504 | 112 | 616 | 976 |
| Speaker relaying for two pairs | 448 | 504 | 224 | 728 | 1,088 |
| Dedicated listener relaying for one pair | 504 | 0 | 112 | 112 | 472 |
| Dedicated listener relaying for two pairs | 504 | 0 | 224 | 224 | 584 |

A source is either speaker in a pair that needs to exchange audio. Two pairs involve four distinct speakers. A speaker acting as a relay already receives audio from the other nine speakers. Each source can therefore drop its failed direct link and send only eight copies. A dedicated listener needs a separate upstream feed to replace that direct link, so each source still sends nine copies.

The last column assumes that a mix is already available and adds nine streams at 40 kbps each, including overhead. This is a bandwidth estimate only. The timing simulation excludes these extra streams. A listener who receives individual audio feeds from only some speakers still needs a separate feed of the full mix.

## Timing with the same synthetic cellular conditions on each hop

Each hop independently adds 80 ms of fixed delay, exponentially distributed jitter with a mean of 26 ms and 0.8% packet loss. Capture and encoding take 30 ms. Decoding and output at the destination take 15 ms. For each frame, the source randomly chooses the position of the target copy in the outgoing batch. Each source can transmit all its original copies within 20 ms.

The relay spends 3 ms processing each incoming packet. Forwarded packets share a first-in, first-out queue with the nine copies of the relay's own voice when the relay is a speaker. The queue drops new packets if they would exceed the 600 ms limit.

| Uplink capacity (kbps) | Node role | Pairs | Node load (kbps) | Ready P95 (ms) | By 400 ms (%) | By 2 s (%) | Node's own voice by 400 ms (%) |
|---:|---|---:|---:|---:|---:|---:|---:|
| 512 | Direct baseline | 2 | 504 | 214 | 99.28 | 99.29 | 99.16 |
| 512 | Speaker relay | 1 | 616 | 930 | 1.84 | 91.76 | 4.32 |
| 512 | Speaker relay | 2 | 728 | 933 | 0.94 | 89.31 | 2.26 |
| 512 | Listener relay | 1 | 112 | 344 | 97.66 | 98.43 | — |
| 512 | Listener relay | 2 | 224 | 344 | 97.71 | 98.45 | — |
| 768 | Direct baseline | 2 | 504 | 210 | 99.29 | 99.29 | 99.16 |
| 768 | Speaker relay | 1 | 616 | 344 | 97.58 | 98.43 | 99.16 |
| 768 | Speaker relay | 2 | 728 | 346 | 97.66 | 98.45 | 99.16 |
| 768 | Listener relay | 1 | 112 | 339 | 97.67 | 98.43 | — |
| 768 | Listener relay | 2 | 224 | 339 | 97.79 | 98.45 | — |
| 1024 | Direct baseline | 2 | 504 | 208 | 99.29 | 99.29 | 99.16 |
| 1024 | Speaker relay | 1 | 616 | 339 | 97.66 | 98.43 | 99.16 |
| 1024 | Speaker relay | 2 | 728 | 340 | 97.83 | 98.45 | 99.16 |
| 1024 | Listener relay | 1 | 112 | 337 | 97.71 | 98.43 | — |
| 1024 | Listener relay | 2 | 224 | 337 | 97.86 | 98.45 | — |

The timing results cover the two or four speakers in the pairs under study. The direct baseline uses the same four speakers. Ready P95 is the 95th percentile of the earliest possible playout time for received frames. Both deadline percentages include lost packets in the denominator. With fixed playout, early frames wait for their scheduled time. The last column covers only the nine copies of the node's own voice. The direct baseline uses another speaker with ordinary direct links for that comparison.

The model assumes sufficient downlink capacity. It omits browser codec performance, flow control, reconnection after relay handoff, mobile background suspension, correlations between links, authentication and key distribution. Forwarding audio without decoding it requires a protocol that lets a relay pass on audio frames unchanged. Two available direct links can form a two-hop path, but an arbitrary pair of speakers may have no relay in common.
