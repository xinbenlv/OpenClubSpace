"""Build the participant overlay and simulate audio delivery. Run python3 -B joined.py."""
import random, subprocess, csv, tempfile
from pathlib import Path
from connectivity import LOADS, endpoint, transport
from overlay import run, N
ROOT=Path(__file__).resolve().parent
def topo(seed,name,volunteers,slots,contacts,prefer):
    rng=random.Random(seed+720)
    allowed=None
    if name!='open':
        # Best case: mixing speaker has usable UDP on both address families.
        load=LOADS[name.split("+")[0]]
        if name.endswith("+udp"):
            load=(*load[:4],0.,0.)
        nodes=[(3,False,True,True)]+[endpoint(rng,load) for _ in range(N)]
        allowed=lambda i,j:transport(nodes[i],nodes[j])==0
    def snapshot(p,d):
        return ''.join(' '.join(map(str,[d[i],len(p[i]),*p[i]]))+'\n' for i in range(1,N+1))
    return run(seed,volunteers,slots,1,allowed,snapshot,contacts,prioritize=prefer)
def main():
    with tempfile.TemporaryDirectory() as tmp:
        exe=Path(tmp)/'joined'
        subprocess.run(['c++','-O3','-std=c++17',str(ROOT/'joined.cpp'),'-o',str(exe)],check=True)
        rows=[]
        baseline=[('open',60,16,4),('mixed',60,16,4),('mixed',60,16,12),('restricted',60,16,12),('open',25,16,4),('open',25,16,12),('open',25,24,12),('mixed',25,24,12)]
        experiments=[(*case,0) for case in baseline]
        experiments += [('open',25,16,12,1),('open',25,24,12,1),('mixed',25,24,12,1),
                        ('mixed+udp',25,24,12,1),('mixed+udp',60,16,12,0),('restricted+udp',60,16,12,0)]
        for name,vol,slots,contacts,prefer in experiments:
            for seed in (71,72,73):
                graph=topo(seed,name,vol,slots,contacts,prefer)
                for outage in (0,10):
                    msg=f'{N} {seed} {slots*20} {outage}\n'+graph
                    values=list(map(int,subprocess.check_output([exe],input=msg,text=True).strip().split(',')))
                    count,three,b5,b10,solid,gaps=values[:6]
                    assert 0<=solid<=count<=N and three<=count and 0<=b5<=b10<=180*count
                    rows.append([name,vol,slots*20,contacts,seed,outage,N,*values,round(100*b10/(180*N),5),round(100*b10/max(1,count*180),5),prefer])
            for o in (0,10):
                batch=[r for r in rows[-6:] if r[5]==o]
                print(name,vol,slots*20,contacts,o,'linked,three,flawless,gap1s,pct10_all,pct10_linked',*[round(sum(r[i] for r in batch)/3,4) for i in (7,8,11,12,16,17)],flush=True)
        with (ROOT/'joined.csv').open('w',newline='') as f:
            w=csv.writer(f)
            w.writerow('network volunteer_pct relay_kbps initial_contacts seed outage_pct requested linked three in5 in10 flawless gap1s worst_ms sent overflow pct10_all pct10_linked prefer_relays'.split())
            w.writerows(rows)
if __name__=='__main__':
    main()
