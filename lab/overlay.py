"""Simulate how authorized listeners find relays, reserve capacity and recover.

This offline model uses only the Python 3 standard library.
"""
import csv
import random
from pathlib import Path

N, DEPTH, SEEDS = 10_000, 12, range(71, 76)
def run(seed, pct, slots, referrals, allowed=None, snapshot=None, contact_count=4, max_depth=DEPTH, prioritize=False):
    # The invitation graph is independent of capacity and connectivity.
    # Only direct invitations allow both peers to exchange contact details.
    rng = random.Random(seed)
    caps = [60] + [slots if rng.randrange(100) < pct else 0 for _ in range(N)]
    contacts = [[] for _ in caps]
    parents = [[] for _ in caps]
    depth = [0]+[DEPTH+1]*N
    occupied = [0]*len(caps)
    ids = range(1, N+1)
    gone = set()
    def choose(i, invited):
        # Each of four contacts can suggest up to eight peers.
        # Querying a peer reveals its spare slots and depth.
        pool = dict.fromkeys(parents[i] + invited)
        if referrals:
            for j in invited:
                if j not in gone:
                    pool.update(dict.fromkeys(contacts[j][-8:]))
        for j in parents[i]:
            occupied[j] -= 2 if len(parents[i])==1 else 1
        eligible = [j for j in pool if j<i and j not in gone and depth[j]<max_depth
                    and occupied[j]<caps[j] and (allowed is None or allowed(i,j))]
        if prioritize:
            # Reserve shallow slots for volunteer relays. Leaves take deeper paths.
            sign = 1 if caps[i] else -1
            eligible.sort(key=lambda j:(j not in parents[i],sign*depth[j],occupied[j]/caps[j]))
        else:
            eligible.sort(key=lambda j:(j not in parents[i],depth[j]))
        best=eligible[:3]
        if len(best)==1 and occupied[best[0]]+2>caps[best[0]]:
            best=[]
        parents[i]=best
        depth[i]=max((depth[j]+1 for j in best),default=DEPTH+1)
        for j in best:
            occupied[j]+=2 if len(best)==1 else 1

    def measure(phase):
        slots_used=[0]*len(caps)
        counts=[0]*4
        for i in ids:
            if i in gone:
                continue
            p=parents[i]
            assert len(p)==len(set(p))
            counts[len(p)]+=1
            for j in p:
                assert j<i and j not in gone and depth[j]<depth[i]<=DEPTH
                slots_used[j]+=2 if len(p)==1 else 1
        assert slots_used==occupied and all(0<=x<=c for x,c in zip(occupied,caps))
        total=sum(counts)
        return [seed,pct,slots,referrals,phase,total,len(gone),*counts,
                *[round(100*sum(counts[k:])/total,3) for k in (1,2,3)]]

    for i in ids:
        invited=rng.sample(range(i), min(i,contact_count))
        choose(i,invited)
        contacts[i].extend(invited)
        for j in invited:
            contacts[j].append(i)
    initial=measure('join')
    if snapshot is not None:
        return snapshot(parents,depth)
    relays=[i for i in ids if occupied[i]>0]
    gone=set(rng.sample(relays,round(len(relays)*0.10)))
    # Release departing listeners' reservations first. Each remaining listener
    # then releases its own slots and requests new ones. Count the original
    # slots so a half stream still counts as half if the other relay leaves.
    for i in ids:
        p=parents[i]
        if i in gone:
            for j in p:
                occupied[j]-=2 if len(p)==1 else 1
            parents[i]=[]
            depth[i]=DEPTH+1
    # Loss of the source propagates downstream one hop at a time.
    # Each remaining node makes one local repair attempt.
    for i in ids:
        if i not in gone:
            choose(i,contacts[i][:contact_count])
    return initial,measure('repair')

if __name__=='__main__':
    with Path(__file__).with_suffix('.csv').open('w',newline='') as f:
        out=csv.writer(f)
        out.writerow('seed volunteer_pct halfslots referrals phase listeners removed zero one two three ge1_pct ge2_pct ge3_pct'.split())
        for pct in (25,60):
            for slots in (8,16):
                for referrals in (0,1):
                    rows=[run(s,pct,slots,referrals) for s in SEEDS]
                    for pair in rows:
                        out.writerows(pair)
                    print(pct,slots,referrals,[[round(sum(x[phase][k] for x in rows)/len(rows),2)
                              for k in (-3,-2,-1)] for phase in (0,1)])
