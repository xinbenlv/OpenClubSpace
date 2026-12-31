"""Two-hop, no-TURN overlay experiment. Regenerates stage_bridge.csv and stage_bridge.md."""
import csv
import math
import random
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent
BITS, FRAME, CLOCKS = 1120, 20, range(0,30000,20)
SEEDS = (7,59,313)
PER_STREAM = BITS / FRAME

def hop(rng):
    return 80 + rng.expovariate(1/26), rng.random() < 0.008

def experiment(capacity,role,pairs):
    # Each disjoint pair has two directed streams. The other 8 (or 7)
    # copies share the source uplink, but do not contend at the relay.
    source_copies = 8 if role=='speaker' else 9
    own_copies = 0 if role=='listener' else 9
    extra = 0 if role=='direct' else 2*pairs
    assert source_copies*PER_STREAM <= capacity
    times, own = Counter(), Counter()
    early_loss = late_loss = own_loss = qdrop = qown = 0
    for seed in SEEDS:
        events = []
        for d in range(2*pairs):
            order = random.Random(seed*100+d)
            net = random.Random(seed*100+d+10)
            for t in CLOCKS:
                pos = 1+int(order.random()*source_copies)
                dt,lost = hop(net)
                # Nine copies always fit in one 20 ms period at the swept capacities.
                arrival = t+30+pos*BITS/capacity+dt
                if lost:
                    early_loss += 1
                elif role=='direct':
                    times[math.ceil(arrival+15-t)] += 1
                else:
                    events.append((arrival+3,t,False))
        events.extend((t+30,t,True) for t in CLOCKS for _ in range(own_copies))
        listeners = random.Random(seed*100+30)
        local = random.Random(seed*100+40)
        end = 0
        for when,t,is_own in sorted(events):
            dt,lost = hop(local if is_own else listeners)
            finish = max(end,when*capacity)+BITS
            if finish-when*capacity > 600*capacity:
                qown += is_own
                qdrop += not is_own
                continue
            end = finish
            if lost:
                own_loss += is_own
                late_loss += not is_own
            else:
                histogram = own if is_own else times
                histogram[math.ceil(end/capacity+dt+15-t)] += 1
    count = len(CLOCKS)*len(SEEDS)
    n = 2*pairs*count
    nown = own_copies*count
    assert sum(times.values()) + early_loss+late_loss+qdrop == n
    assert sum(own.values()) + own_loss+qown == nown
    def rate(hist,total,limit):
        if not total:
            return None
        return round(100*sum(v for k,v in hist.items() if k<=limit)/total,4)
    threshold = math.ceil(.95*sum(times.values()))
    for p95,num in sorted(times.items()):
        threshold -= num
        if threshold<=0:
            break
    return dict(role=role, pairs=pairs, uplink_kbps=capacity,
                origin_kbps=source_copies*PER_STREAM, forward_kbps=extra*PER_STREAM,
                node_kbps=(extra+own_copies)*PER_STREAM, frames=n, first_lost=early_loss,
                queue_lost=qdrop, second_lost=late_loss, delivered=sum(times.values()),
                ready_p95_ms=p95, within400_pct=rate(times,n,400), within2000_pct=rate(times,n,2000),
                own_frames=nown, own_queue_lost=qown, own400_pct=rate(own,nown,400),
                own2000_pct=rate(own,nown,2000))

if __name__=='__main__':
    rows = [experiment(k,r,p) for k in (512,768,1024)
            for r,p in [('direct',2),('speaker',1),('speaker',2),('listener',1),('listener',2)]]
    assert rows[2]['node_kbps']==728 and rows[4]['node_kbps']==224
    assert rows[2]['queue_lost']>0 and rows[7]['queue_lost']==0
    assert all(x['within400_pct']<=x['within2000_pct'] for x in rows)
    with (OUT/'stage_bridge.csv').open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    doc="""# Can one browser relay audio for two pairs of speakers?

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
"""
    labels={'direct':'Direct baseline','speaker':'Speaker relay','listener':'Listener relay'}
    for x in rows:
        own='—' if x['own400_pct'] is None else f"{x['own400_pct']:.2f}"
        doc+=f"| {x['uplink_kbps']} | {labels[x['role']]} | {x['pairs']} | {x['node_kbps']:g} | {x['ready_p95_ms']} | {x['within400_pct']:.2f} | {x['within2000_pct']:.2f} | {own} |\n"
    doc+="""
The timing results cover the two or four speakers in the pairs under study. The direct baseline uses the same four speakers. Ready P95 is the 95th percentile of the earliest possible playout time for received frames. Both deadline percentages include lost packets in the denominator. With fixed playout, early frames wait for their scheduled time. The last column covers only the nine copies of the node's own voice. The direct baseline uses another speaker with ordinary direct links for that comparison.

The model assumes sufficient downlink capacity. It omits browser codec performance, flow control, reconnection after relay handoff, mobile background suspension, correlations between links, authentication and key distribution. Forwarding audio without decoding it requires a protocol that lets a relay pass on audio frames unchanged. Two available direct links can form a two-hop path, but an arbitrary pair of speakers may have no relay in common.
"""
    (OUT/'stage_bridge.md').write_text(doc,encoding='utf-8')
    print(doc[doc.index('## Timing'):], end='')
