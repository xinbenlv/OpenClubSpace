# Full-mesh voice simulation with ten speakers

The simulation uses synthetic parameters. It collects no data from devices, network operators or browsers. Run `python3 stage.py` to regenerate this page and the [results by scenario and seed](stage.csv). The script uses only the Python standard library.

## How to read the results

Each scenario runs three times for 30 seconds using seeds 7, 59 and 313. All ten speakers transmit continuously. The 45 pairs have 90 directed paths. Across the three runs, each scenario covers 405,000 attempts to deliver one frame in one direction. Reusing the same seeds across scenarios allows paired comparisons.

- **Ready P95** is the 95th percentile of the time until a received frame is ready to play. It includes capture, encoding, queuing, propagation, decoding and device overhead. Lost frames do not enter this percentile, so always check the delivery rates as well.
- **Fixed playout** gives the target end-to-end delay in milliseconds, including the jitter buffer, and the percentage of frames that play on time. Early frames wait for the scheduled playout time. The receiver discards late frames.
- **400 ms and 2 s** show the percentage of frames that would meet each alternative deadline under ideal scheduling. Both denominators include all lost frames, including those lost during outages. The 2 s result cannot recover audio that already missed its fixed playout time.
- **Worst path** gives the lowest delivery rate across the 90 directed paths for each deadline. **Longest gap** is the longest stretch of consecutive misses at the 400 ms deadline on any one path in any run. The model does not simulate the audible effects of packet loss concealment.

| Scenario | Offered load (kbps) | Ready P95 (ms) | Fixed playout (ms / %) | By 400 ms (%) | By 2 s (%) | Worst path at 400 ms (%) | Worst path at 2 s (%) | Longest gap (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Good network | 504 | 106 | 180 / 99.90 | 99.90 | 99.90 | 99.80 | 99.80 | 20 |
| Cellular baseline | 504 | 209 | 280 / 98.89 | 99.21 | 99.22 | 98.78 | 98.80 | 40 |
| IPv6 headers | 576 | 791 | 280 / 3.12 | 6.30 | 89.89 | 6.13 | 88.76 | 28100 |
| TURN/TLS for all endpoints | 640.8 | 245 | 380 / 99.65 | 99.68 | 99.69 | 99.29 | 99.40 | 80 |
| 1.5 s bidirectional outage at one endpoint | 504 | 209 | 280 / 97.91 | 98.22 | 98.23 | 93.82 | 93.84 | 1520 |
| One constrained uplink | 504 | 726 | 280 / 89.12 | 89.54 | 97.00 | 2.42 | 76.82 | 29240 |
| All uplinks at 320 kbps | 504 | 793 | 280 / 0.68 | 1.36 | 64.22 | 1.24 | 62.56 | 29620 |
| All uplinks at 384 kbps | 504 | 792 | 280 / 1.25 | 2.51 | 77.05 | 2.36 | 75.60 | 29260 |
| All uplinks at 448 kbps | 504 | 791 | 280 / 3.12 | 6.30 | 89.89 | 6.13 | 88.76 | 28100 |
| All uplinks at 480 kbps | 504 | 782 | 280 / 7.81 | 15.75 | 96.31 | 15.40 | 95.58 | 25080 |
| All uplinks at 504 kbps | 504 | 215 | 280 / 98.81 | 99.21 | 99.22 | 98.78 | 98.80 | 40 |
| All uplinks at 512 kbps | 504 | 215 | 280 / 98.82 | 99.21 | 99.22 | 98.78 | 98.80 | 40 |
| All uplinks at 640 kbps | 504 | 213 | 280 / 98.85 | 99.21 | 99.22 | 98.78 | 98.80 | 40 |
| 384 kbps uplink with a short queue | 504 | 254 | 280 / 74.32 | 75.68 | 75.70 | 74.29 | 74.29 | 220 |
| 384 kbps uplink with 20 kbps Opus | 396 | 771 | 280 / 12.49 | 25.19 | 98.07 | 24.73 | 97.62 | 21880 |
| 384 kbps uplink with 16 kbps Opus | 360 | 214 | 280 / 98.83 | 99.21 | 99.22 | 98.78 | 98.80 | 40 |

## Model and limitations

Every 20 ms, each sender creates nine copies of one frame and randomly selects the first recipient in cyclic order. All nine copies share one first-in, first-out (FIFO) uplink queue. The queue drops a new packet if its projected time in the queue, including transmission, exceeds the limit. The default limit is 600 ms. A separate scenario tests 60 ms. The model assumes sufficient downlink capacity.

- **Packet size.** At a constant Opus rate of 32 kbps, each frame contains 80 bytes of audio. The model adds 20 bytes for IPv4, 8 for UDP, 12 for RTP, 10 for extensions and 10 for authentication. Each endpoint needs 9 × 50 × 140 × 8 = 504,000 bit/s of uplink capacity. IPv6 adds 20 bytes per packet. TURN/TLS uses one record per frame with 98 bytes of overhead. That includes 20 bytes for IPv4, 20 for TCP, 22 for TLS, 4 for TURN, 12 for RTP, 10 for extensions and 10 for authentication. The model excludes link-layer overhead and control packets.
- **Timing.** Capture and encoding take 30 ms. Decoding and output take 15 ms. Each one-way network delay combines a fixed delay with an independent sample of exponentially distributed jitter. The good network scenario uses a 3,000 kbps uplink, 35 ms of fixed delay, 8 ms of mean jitter and 0.1% random packet loss. The cellular baseline uses a 1,024 kbps uplink, 80 ms of fixed delay, 26 ms of mean jitter and 0.8% random packet loss.
- **TURN/TLS for all endpoints.** Each endpoint has a 1,024 kbps uplink. The path adds 125 ms of fixed delay, 18 ms of mean jitter and 0.3% residual loss downstream. Each packet also has a 0.25% chance of stalling for 160 ms. Subsequent packets in the same direction must wait for the preceding packet to arrive. This only approximates head-of-line blocking. The baseline and TURN scenarios assume different loss rates, so the results cannot establish which path is more reliable.
- **Other scenarios.** These use the cellular baseline unless specified otherwise. The IPv6 scenario uses 512 kbps uplinks. In the single constrained uplink scenario, endpoint 0 has 384 kbps of uplink capacity. During the outage, the model drops all packets to or from endpoint 0 generated from 12 s up to 13.5 s. Connectivity then resumes immediately. The CSV lists the uplink rates for every scenario.
- **Scope.** This stress test examines queuing under a fixed load. The 504 kbps threshold applies only to this ideal constant load. A shorter queue reduces the backlog but cannot compensate for a persistent bandwidth shortfall. The lower bitrate scenarios compare traffic loads without measuring audio quality. The model omits WebRTC adaptation, retransmissions, silence suppression, forward error correction, device power use, reconnection during wireless handoffs, ICE failures and downlink contention. Verifying that all ten endpoints can meet the targets requires tests on real devices.
