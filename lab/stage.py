"""Deterministic, offline packet simulation for ten simultaneous WebRTC talkers.
Run python3 stage.py to rebuild stage.csv and stage.md. No sockets or codecs.
"""
import csv
import math
import random
from collections import Counter
from dataclasses import dataclass, replace
from pathlib import Path

N, FRAME, SECONDS = 10, 20, 30
SEEDS = (7, 59, 313)
TICKS = SECONDS * 1000 // FRAME
CAPTURE_ENCODE, DECODE_RENDER = FRAME + 10, 15
OUT = Path(__file__).resolve().parent

@dataclass(frozen=True)
class Case:
    name: str
    kbps: int = 32
    uplink: int = 1024
    weak: int = 0   # if positive, replaces node 0's uplink only
    overhead: int = 60
    base: int = 80
    mean_jitter: int = 26
    loss: float = .008
    playout: int = 280
    turn_tcp: bool = False
    blackout: int = 0
    queue_limit: int = 600

    @property
    def packet_bits(self):
        return self.kbps * FRAME + self.overhead * 8

    @property
    def load(self):
        return self.packet_bits * (N-1) / FRAME

cell = Case("Cellular baseline")
cases = [
    Case("Good network", uplink=3000, base=35, mean_jitter=8, loss=.001, playout=180),
    cell,
    replace(cell, name="IPv6 headers", overhead=80, uplink=512),
    replace(cell, name="TURN/TLS for all endpoints", overhead=98, base=125, mean_jitter=18,
            turn_tcp=True, loss=.003, playout=380),
    replace(cell, name="1.5 s bidirectional outage at one endpoint", blackout=1500),
    replace(cell, name="One constrained uplink", weak=384),
    *(replace(cell, name=f"All uplinks at {u} kbps", uplink=u) for u in (320,384,448,480,504,512,640)),
    replace(cell, name="384 kbps uplink with a short queue", uplink=384, queue_limit=60),
    replace(cell, name="384 kbps uplink with 20 kbps Opus", uplink=384, kbps=20),
    replace(cell, name="384 kbps uplink with 16 kbps Opus", uplink=384, kbps=16),
]
def percentile(hist):
    target = math.ceil(.95 * sum(hist.values()))
    for d,n in sorted(hist.items()):
        target -= n
        if target <= 0:
            return d

def simulate(c, seeds):
    # One independent FIFO per sender, shared by all nine outgoing copies.
    hist, routes, late_routes = Counter(), Counter(), Counter()
    dropped = offline = lost = maxgap = 0
    for seed in seeds:
        for s in range(N):
            order = random.Random(seed*1000+s)
            net = random.Random(seed*1000+s+100)
            capacity = c.weak if s == 0 and c.weak else c.uplink
            # Exact integer bit-times avoid drift at critical utilization.
            end, previous, gap = 0, [0]*N, [0]*N
            for frame in range(TICKS):
                t = frame*FRAME
                now = (t+CAPTURE_ENCODE)*capacity
                first = order.randrange(N-1)
                for k in range(N-1):
                    r = (s + 1 + (first+k) % (N-1)) % N
                    dt = net.expovariate(1/c.mean_jitter) if c.mean_jitter else 0
                    erased = net.random() < c.loss
                    stall = c.turn_tcp and net.random() < .0025
                    finish = max(now,end) + c.packet_bits
                    works = False
                    if finish-now > c.queue_limit*capacity:
                        dropped += 1
                    else:
                        end = finish
                        arrival = end/capacity + c.base + dt
                        if c.turn_tcp:
                            arrival = previous[r] = max(previous[r],arrival + 160*stall)
                        if c.blackout and (s == 0 or r == 0) and 12000 <= t < 12000 + c.blackout:
                            offline += 1
                        elif erased:
                            lost += 1
                        else:
                            ready = math.ceil(arrival + DECODE_RENDER - t)
                            hist[ready] += 1
                            if ready <= 2000:
                                late_routes[s,r] += 1
                            if ready <= 400:
                                routes[s,r] += 1
                                works = True
                    gap[r] = 0 if works else gap[r]+FRAME
                    maxgap = max(maxgap, gap[r])
    expected = len(seeds)*TICKS*N*(N-1)
    received = sum(hist.values())
    assert received + dropped + offline + lost == expected
    def within(limit):
        return sum(n for delay,n in hist.items() if delay <= limit)
    assert sum(routes.values()) == within(400) <= within(2000) <= received
    assert sum(late_routes.values()) == within(2000)
    def worst_of(counts):
        return min((counts[i,j],i,j) for i in range(N) for j in range(N) if i!=j)
    worst,s,r = worst_of(routes)
    worst2,s2,r2 = worst_of(late_routes)
    def pct(n,den=expected):
        return round(n*100/den,4)
    return dict(scenario=c.name, seed='aggregate' if len(seeds)>1 else seeds[0],
                opus_kbps=c.kbps, overhead_bytes=c.overhead, offered_kbps=c.load,
                uplink_kbps=c.uplink, node0_kbps=c.weak or c.uplink, queue_limit_ms=c.queue_limit,
                propagation_ms=c.base, exp_mean_ms=c.mean_jitter, loss_rate=c.loss, frames=expected,
                fifo_drops=dropped, blackout_loss=offline, network_loss=lost, received=received,
                ready_p95_ms=percentile(hist), fixed_playout_ms=c.playout,
                play_pct=pct(within(c.playout)), within400_pct=pct(within(400)),
                within2000_pct=pct(within(2000)), worst_path=f'{s}→{r}',
                worst400_pct=pct(worst,len(seeds)*TICKS), longest_gap400_ms=maxgap,
                worst2000_path=f'{s2}→{r2}', worst2000_pct=pct(worst2,len(seeds)*TICKS))

def check():
    perfect = replace(cell,mean_jitter=0,base=0,loss=0,uplink=504)
    a = simulate(perfect,(7,))
    assert perfect.load == 504 and a['within400_pct']==100 and a['ready_p95_ms']==65
    b = simulate(replace(perfect,blackout=1500),(7,))
    assert b['blackout_loss']==18*75 and b['within400_pct']==99 and b['longest_gap400_ms']==1500
    c = simulate(replace(perfect,uplink=384),(7,))
    assert c['fifo_drops']>0 and c['within400_pct'] < c['within2000_pct'] < 100

if __name__ == '__main__':
    check()
    rows = []
    for c in cases:
        agg = simulate(c,SEEDS)
        rows.append(agg)
        trials = [simulate(c,(s,)) for s in SEEDS]
        assert agg['received'] == sum(t['received'] for t in trials)
        rows.extend(trials)
        print(c.name, *(agg[k] for k in ['offered_kbps','ready_p95_ms','play_pct','within400_pct','within2000_pct','worst400_pct','longest_gap400_ms']),flush=True)
    with (OUT/'stage.csv').open('w',newline='',encoding='utf-8') as handle:
        w=csv.DictWriter(handle,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    intro = """# Full-mesh voice simulation with ten speakers

The simulation uses synthetic parameters. It collects no data from devices, network operators or browsers. Run `python3 stage.py` to regenerate this page and the [results by scenario and seed](stage.csv). The script uses only the Python standard library.

## How to read the results

Each scenario runs three times for 30 seconds using seeds 7, 59 and 313. All ten speakers transmit continuously. The 45 pairs have 90 directed paths. Across the three runs, each scenario covers 405,000 attempts to deliver one frame in one direction. Reusing the same seeds across scenarios allows paired comparisons.

- **Ready P95** is the 95th percentile of the time until a received frame is ready to play. It includes capture, encoding, queuing, propagation, decoding and device overhead. Lost frames do not enter this percentile, so always check the delivery rates as well.
- **Fixed playout** gives the target end-to-end delay in milliseconds, including the jitter buffer, and the percentage of frames that play on time. Early frames wait for the scheduled playout time. The receiver discards late frames.
- **400 ms and 2 s** show the percentage of frames that would meet each alternative deadline under ideal scheduling. Both denominators include all lost frames, including those lost during outages. The 2 s result cannot recover audio that already missed its fixed playout time.
- **Worst path** gives the lowest delivery rate across the 90 directed paths for each deadline. **Longest gap** is the longest stretch of consecutive misses at the 400 ms deadline on any one path in any run. The model does not simulate the audible effects of packet loss concealment.

| Scenario | Offered load (kbps) | Ready P95 (ms) | Fixed playout (ms / %) | By 400 ms (%) | By 2 s (%) | Worst path at 400 ms (%) | Worst path at 2 s (%) | Longest gap (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
"""
    table = [
        f"| {r['scenario']} | {r['offered_kbps']:g} | {r['ready_p95_ms']} | "
        f"{r['fixed_playout_ms']} / {r['play_pct']:.2f} | {r['within400_pct']:.2f} | "
        f"{r['within2000_pct']:.2f} | {r['worst400_pct']:.2f} | {r['worst2000_pct']:.2f} | "
        f"{r['longest_gap400_ms']} |"
        for r in rows if r['seed']=='aggregate'
    ]
    notes = """

## Model and limitations

Every 20 ms, each sender creates nine copies of one frame and randomly selects the first recipient in cyclic order. All nine copies share one first-in, first-out (FIFO) uplink queue. The queue drops a new packet if its projected time in the queue, including transmission, exceeds the limit. The default limit is 600 ms. A separate scenario tests 60 ms. The model assumes sufficient downlink capacity.

- **Packet size.** At a constant Opus rate of 32 kbps, each frame contains 80 bytes of audio. The model adds 20 bytes for IPv4, 8 for UDP, 12 for RTP, 10 for extensions and 10 for authentication. Each endpoint needs 9 × 50 × 140 × 8 = 504,000 bit/s of uplink capacity. IPv6 adds 20 bytes per packet. TURN/TLS uses one record per frame with 98 bytes of overhead. That includes 20 bytes for IPv4, 20 for TCP, 22 for TLS, 4 for TURN, 12 for RTP, 10 for extensions and 10 for authentication. The model excludes link-layer overhead and control packets.
- **Timing.** Capture and encoding take 30 ms. Decoding and output take 15 ms. Each one-way network delay combines a fixed delay with an independent sample of exponentially distributed jitter. The good network scenario uses a 3,000 kbps uplink, 35 ms of fixed delay, 8 ms of mean jitter and 0.1% random packet loss. The cellular baseline uses a 1,024 kbps uplink, 80 ms of fixed delay, 26 ms of mean jitter and 0.8% random packet loss.
- **TURN/TLS for all endpoints.** Each endpoint has a 1,024 kbps uplink. The path adds 125 ms of fixed delay, 18 ms of mean jitter and 0.3% residual loss downstream. Each packet also has a 0.25% chance of stalling for 160 ms. Subsequent packets in the same direction must wait for the preceding packet to arrive. This only approximates head-of-line blocking. The baseline and TURN scenarios assume different loss rates, so the results cannot establish which path is more reliable.
- **Other scenarios.** These use the cellular baseline unless specified otherwise. The IPv6 scenario uses 512 kbps uplinks. In the single constrained uplink scenario, endpoint 0 has 384 kbps of uplink capacity. During the outage, the model drops all packets to or from endpoint 0 generated from 12 s up to 13.5 s. Connectivity then resumes immediately. The CSV lists the uplink rates for every scenario.
- **Scope.** This stress test examines queuing under a fixed load. The 504 kbps threshold applies only to this ideal constant load. A shorter queue reduces the backlog but cannot compensate for a persistent bandwidth shortfall. The lower bitrate scenarios compare traffic loads without measuring audio quality. The model omits WebRTC adaptation, retransmissions, silence suppression, forward error correction, device power use, reconnection during wireless handoffs, ICE failures and downlink contention. Verifying that all ten endpoints can meet the targets requires tests on real devices.
"""
    (OUT/'stage.md').write_text(intro+'\n'.join(table)+notes,encoding='utf-8')
