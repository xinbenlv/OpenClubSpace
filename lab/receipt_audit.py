"""Offline sensitivity of delivery receipts to assignment, clustering and loss.
All identities are hypothetical local candidates. No network or cryptographic code.
"""
import csv
from collections import Counter
from itertools import combinations
from math import comb, sqrt
from pathlib import Path
from random import Random

DIR = Path(__file__).resolve().parent
BRANCHES, SIZE, K = 10, 20, 5
TOTAL = BRANCHES * SIZE
SHARES = (0, 5, 10, 20, 30, 50, 80, 100)
LOSSES = (0, 5, 15)
MINIMUM = (3, 4, 5)
TRIALS = 10000
SEED = 13371
POLICIES = {
    'choose': 'Relay chooses from the full pool',
    'choose_cross': 'Relay chooses from five other branches',
    'home': 'Random within the home branch',
    'local': 'Random across the full pool',
    'cross': 'Random across five other branches',
}

def placement(share, clustered):
    n = share * TOTAL // 100
    if clustered:
        return [max(0, min(SIZE, n - i*SIZE)) for i in range(BRANCHES)]
    assert n % BRANCHES == 0
    return [n//BRANCHES] * BRANCHES

def hypergeom(n, bad):
    return [comb(bad,j) * comb(n-bad,K-j) / comb(n,K) for j in range(K+1)]

def exact_counts(bad,policy):
    """Distribution of colluding recipients among K distinct assigned IDs."""
    if policy=='local':
        return hypergeom(TOTAL,sum(bad))
    if policy=='home':
        return hypergeom(SIZE,bad[0])
    if policy.startswith('choose'):
        n = sum(bad) if policy=='choose' else sum(x>0 for x in bad[1:])
        return [float(j==min(K,n)) for j in range(K+1)]
    dist = [0.] * (K+1)
    for selected in combinations(bad[1:],K):
        pmf = [1.]
        for b in selected:
            p = b/SIZE
            pmf = [v*(1-p)+u*p for v,u in zip(pmf+[0.],[0.]+pmf)]
        for j,value in enumerate(pmf):
            dist[j] += value/comb(BRANCHES-1,K)
    return dist

def simulate(bad,policy,rng):
    """One draw per claim. Loss variates are shared across loss conditions."""
    members = [i < b for b in bad for i in range(SIZE)]
    nonempty = sum(x>0 for x in bad[1:])
    tally = {loss:Counter() for loss in LOSSES}
    for _ in range(TRIALS):
        if policy=='cross':
            n = sum(rng.randrange(SIZE)<bad[b] for b in rng.sample(range(1,BRANCHES),K))
        elif policy in ('home','local'):
            n = sum(rng.sample(members[:SIZE] if policy=='home' else members,K))
        else:
            n = min(K,sum(bad) if policy=='choose' else nonempty)
        draws = [rng.randrange(100) for _ in range(K)]
        for loss in LOSSES:
            approvals = sum(x>=loss for x in draws[:n])
            honest = sum(x>=loss for x in draws[n:])
            tally[loss][approvals,honest] += 1
    return tally

def pass_rate(n,threshold,loss):
    p = loss/100
    return sum(comb(n,j)*(1-p)**j*p**(n-j) for j in range(threshold,n+1))

def evaluate():
    rows=[]
    for pattern in ('even','clustered'):
        for share in SHARES:
            bad = placement(share,pattern=='clustered')
            assert sum(bad)==share*TOTAL//100
            for index,policy in enumerate(POLICIES):
                seed = SEED+index+share*20+int(pattern=='clustered')*5000
                counts = exact_counts(bad,policy)
                assert abs(sum(counts)-1)<1e-12
                trials = simulate(bad,policy,Random(seed))
                for loss in LOSSES:
                    for minimum in MINIMUM:
                        tail = [pass_rate(n,minimum,loss) for n in range(K+1)]
                        false = sum(p*tail[j] for j,p in enumerate(counts))
                        honest = 1-tail[K]
                        # Honest relay gets randomly assigned recipients in this case.
                        withheld = 1-sum(p*tail[K-j] for j,p in enumerate(counts))
                        sample = trials[loss]
                        assert sum(sample.values())==TRIALS
                        empirical = (
                            sum(v for (a,b),v in sample.items() if a>=minimum)/TRIALS,
                            sum(v for (a,b),v in sample.items() if a+b<minimum)/TRIALS,
                            sum(v for (a,b),v in sample.items() if b<minimum)/TRIALS,
                        )
                        assert false <= 1-honest+1e-11 and honest <= withheld+1e-11
                        for theory,obs in zip((false,honest,withheld),empirical):
                            assert abs(theory-obs) < 7*sqrt(max(0,theory*(1-theory))/TRIALS)+.001
                        def pct(v):
                            return round(100*max(0,min(1,v)),8)
                        random_assignment = not policy.startswith('choose')
                        rows.append(dict(pattern=pattern,local_bad_pct=share,home_bad_pct=5*bad[0],
                            other_bad_pct=round(sum(bad[1:])*100/(TOTAL-SIZE),5),assignment=policy,
                            recipients=K,required=minimum,receipt_loss_pct=loss,
                            false_pass_pct=pct(false),honest_reject_pct=pct(honest),
                            reject_if_withhold_pct=pct(withheld) if random_assignment else None,
                            seed=seed,trials=TRIALS,sim_false_pass_pct=pct(empirical[0]),
                            sim_honest_reject_pct=pct(empirical[1]),
                            sim_reject_if_withhold_pct=pct(empirical[2]) if random_assignment else None))
    return rows

if __name__=='__main__':
    rows=evaluate()
    with (DIR/'receipt_audit.csv').open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    print(len(rows),'scenarios verified')
    lookup = {(r['pattern'],r['local_bad_pct'],r['assignment'],r['receipt_loss_pct'],r['required']):r for r in rows}
    assert len(lookup)==len(rows)
    assert lookup['even',0,'cross',0,3]['false_pass_pct']==0
    assert lookup['even',100,'cross',0,5]['false_pass_pct']==100
    assert lookup['clustered',20,'cross',0,3]['false_pass_pct']==0
    assert abs(lookup['even',20,'cross',5,3]['false_pass_pct']-100*pass_rate(5,3,81))<1e-7

    def fmt(v):
        return '—' if v is None else f'{v:.4f}'
    doc="""# How much can a receipt tell us about relay reliability?

[Reproduction script](receipt_audit.py) · [Theoretical and simulated probabilities for 720 scenarios](receipt_audit.csv)

A receipt can support a claim about a specific delivery. It cannot establish a relay's overall reliability. This independent offline experiment evaluates one assignment at a time. The tables show theoretical percentages under synthetic assumptions, rounded to four decimal places. The script checks each scenario against 10,000 simulated trials. The share of colluding candidates describes the list a local node sees. It cannot tell us what fraction of users across the network act maliciously.

## Recipient selection can matter more than the receipt threshold

The local candidate pool contains 200 distinct identities across 10 invitation branches of 20 each. The relay under review belongs to branch 0, its home branch, and sits outside the candidate pool. In this comparison, 20% of candidates collude with the relay. Each assignment names five distinct recipients and requires at least three receipts. Each receipt has an independent 5% chance of getting lost in transit.

- **Distribution.** In the even case, each branch contains four colluders. In the clustered case, colluders fill branches 0 and 1. Both cases have the same overall share of colluders in the local pool.
- **Relay selection.** As a conservative baseline, the relay can choose colluders first. The cross-branch rule requires a recipient from each of five distinct branches other than the home branch. With unrestricted choice in the clustered case, the relay can achieve the same result by picking all five from a single branch.
- **Random assignment.** A local node follows the rules and draws recipients once before delivery. It has no knowledge of who colludes. The relay cannot request another draw. For cross-branch assignment, the node samples five of the nine other branches without replacement, then picks one recipient at random from each.
- **False acceptance.** The relay delivers nothing. Only colluders send false confirmations, yet enough receipts arrive to meet the threshold.
- **False rejection.** The relay delivers successfully to every assigned recipient, but too few receipts arrive. The tables compare two cases. Either everyone confirms delivery truthfully, or all colluders withhold their receipts. A dash marks cases where the model specifies no selection strategy for an honest relay choosing its own recipients.

| Colluder distribution | Assignment | False acceptance (%) | False rejection without withholding (%) | False rejection with withholding (%) |
|---|---|---:|---:|---:|
"""
    def rates(r):
        return ' | '.join(fmt(r[k]) for k in ('false_pass_pct','honest_reject_pct','reject_if_withhold_pct'))
    for pattern,label in [('even','Even'),('clustered','Clustered')]:
        for policy,name in POLICIES.items():
            doc+=f"| {label} | {name} | {rates(lookup[pattern,20,policy,5,3])} |\n"
    doc+="""
In the clustered case, both cross-branch policies give a false acceptance rate of exactly zero. Only one other branch contains colluders, so the relay can collect at most one false confirmation. In the even case, random assignment across five other branches gives a slightly higher false acceptance rate than random assignment across the full pool. Different branches can share a controller. The model gives no reason to expect a zero rate on an open network.

## Higher thresholds make withholding more costly

In every row below, the local node randomly selects five distinct branches outside the home branch and one recipient from each. Every branch has the same share of colluders. A threshold of 3 of 5 requires valid receipts from at least three of the five assigned recipients.

| Local colluders (%) | Receipt loss (%) | Threshold | False acceptance (%) | False rejection without withholding (%) | False rejection with withholding (%) |
|---:|---:|---|---:|---:|---:|
"""
    for share,loss,k in [(s,5,3) for s in SHARES]+[(20,5,4),(20,5,5),(20,0,3),(20,15,3)]:
        doc+=f"| {share} | {loss} | {k} of 5 | {rates(lookup['even',share,'cross',loss,k])} |\n"
    doc+="""
## Each receipt covers one assigned recipient and one audio segment

An honest recipient can only confirm receiving the agreed content from the designated relay. The listener might also hear the same audio from a different upstream peer. The model assumes that receipts identify the assignment, relay, recipient, segment and time window. It also assumes that the system discards duplicates and that recipients genuinely need the service.

Even if all five recipients listen, their receipts cannot establish delivery to anyone else. If the relay serves only three genuine recipients and each receipt has an independent 5% chance of loss, the relay can still meet the 3-of-5 threshold with probability 0.95³ = 85.7375%. That result supports only those three deliveries.

A missing receipt can reflect network loss or deliberate withholding. Treat a single missed threshold as insufficient evidence and allow new, genuine deliveries to supply further evidence. A failed check alone cannot identify a cheater or justify a penalty. The model gives honest recipients no way to identify other participants, expose colluders or veto other receipts.

## Reproducing and checking the results

Run `python3 -B receipt_audit.py` from this directory. The script uses only the Python standard library. The first three probability columns in the CSV report theoretical percentages. The three columns with the `sim_` prefix report simulated percentages. The script reuses the same recipient samples across thresholds and loss rates, so the rows are statistically dependent. Very rare events may never occur in the sample.

Suppose *j* of the five recipients collude. Let *B(n)* be the probability that at least the required number of receipts arrive out of *n* independent attempts. Each attempt succeeds with probability one minus the receipt loss rate.

- False acceptance when the relay delivers nothing has probability *B(j)*.
- False rejection when everyone confirms delivery has probability *1 − B(5)*.
- False rejection when all colluders withhold receipts has probability *1 − B(5 − j)*.

The script averages each result over the probability distribution of *j*. Random draws from the home branch or the full pool follow a hypergeometric distribution. For random cross-branch assignment, the script enumerates every combination of five other branches and builds the distribution one branch at a time. It also uses fixed seeds to draw recipients and simulate receipt loss in each trial, then checks the deviations from the theoretical values.

The experiment does not model real accounts, candidate pool formation, network failures during content delivery, correlated loss, dishonest assignment, long-term retries, independent control of identities or real adversaries. The analysis does not multiply these probabilities by the delivery rates from the network experiments.
"""
    (DIR/'receipt_audit.md').write_text(doc,encoding='utf-8')
