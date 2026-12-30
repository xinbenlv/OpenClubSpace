// Offline only. Extension of joined.cpp: keyed trials, receipts, paired schedules and load.
// No IP traffic, cryptography, sockets, browser APIs or real user data.
#include <algorithm>
#include <array>
#include <cassert>
#include <cstdint>
#include <iostream>
#include <numeric>
#include <string>
#include <vector>
using namespace std;
constexpr int N=10000, DT=250, DEAD=10000, WARM=40, CAL=40, B=180, INF=30000;
enum Role {LEAF, HONEST, COALITION};
enum Policy {OFF, SIGNED, LOCAL};
enum Attack {FAKE, SLEEP, WITHHOLD, BRANCH};
struct Config {
 int refuse, fraud, rate=480, udpBlock=0, churn=0;
 Attack attack=FAKE;
};
using U=uint32_t;
U mix(U v){v^=v>>16;v*=0x7feb352dU;v^=v>>15;v*=0x846ca68bU;return v^(v>>16);}
U rnd(U s,U x,U y=0,U z=0,U k=0){
 return mix(s*0x9e3779b1U+x*0x85ebca77U+y*0x51ed2705U+z*0xc2b2ae3dU+k*0x6c8e9cf5U);
}
struct World{
 Config c; int seed;
 vector<Role> role=vector<Role>(N+1);
 vector<int> branch=vector<int>(N+1), family=branch, hard=branch, blocked=branch, down=branch;
 vector<vector<int>> options=vector<vector<int>>(N+1);
 World(Config cc,int sd):c(cc),seed(sd){
   assert(c.refuse+c.fraud<=100);
   vector<int> ids(N);iota(ids.begin(),ids.end(),1);
   sort(ids.begin(),ids.end(),[&](int i,int j){return rnd(seed,i,1)<rnd(seed,j,1);});
   role[0]=HONEST;family[0]=3;
   for(int idx=0;idx<N;idx++){
     int i=ids[idx];
     role[i]=idx<(100-c.refuse-c.fraud)*100?HONEST:idx<(100-c.refuse)*100?COALITION:LEAF;
     int r=rnd(seed,i,2)%100;
     family[i]=r<35?1:r<50?2:3;hard[i]=rnd(seed,i,3)%100<40;
     blocked[i]=int(rnd(seed,i,4)%100)<c.udpBlock;
     branch[i]=(role[i]==COALITION&&c.attack==BRANCH)?0:rnd(seed,i,5)%16;
     down[i]=int(rnd(seed,i,6)%100)<c.churn;
   }
   vector<vector<int>> contacts(N+1);
   vector<int> seen(N+1);
   for(int i=1;i<=N;i++){
     vector<int> pool;
     for(int a=0;int(contacts[i].size())<min(i,12);a++){
       int j=rnd(seed,i,7,a)%i;
       if(find(contacts[i].begin(),contacts[i].end(),j)!=contacts[i].end())continue;
       contacts[i].push_back(j);pool.push_back(j);
       auto& v=contacts[j];
       for(int p=int(v.size())-1;p>=0&&p>=int(v.size())-8;--p)pool.push_back(v[p]);
       v.push_back(i);
     }
     for(int p:pool){
       if(seen[p]==i||blocked[i]||blocked[p]||role[p]==LEAF)continue;
       seen[p]=i;
       int common=family[i]&family[p];
       if((common&2)||((common&1)&&!(hard[i]&&hard[p]))) options[i].push_back(p);
     }
   }
 }
};
struct Credit{
 vector<int> raw=vector<int>(N+1), local=raw, trueR=raw;
};
struct Node{
 int d=13,n=0,spare=0;
 array<int,3> p{};
 array<int,8> backup{};
 vector<int> kids;
};
using Graph=vector<Node>;
// Every node knows only earlier introduced candidates and their advertised slots.
// Credit allows a request to take the shallow slots otherwise held for peers doing useful work.
Graph build(const World&w, const Credit& cr,Policy pol){
 Graph g(N+1);g[0].d=0;
 int slots=w.c.rate/20;
 vector<int> used(N+1);
 const auto& good=pol==SIGNED?cr.raw:cr.local;
 for(int i=1;i<=N;i++){
   Node& n=g[i];vector<pair<int,int>> eligible;
   for(int p:w.options[i]){
     if(g[p].d>=12)continue;
     int cap=p?slots:60;
     if(used[p]>=cap)continue;
     int rank=g[p].d*1000+used[p]*100/cap;
     if(pol!=OFF){
       // No fixed extra wait for listeners. Half of low-hop capacity is preferential.
       // Eligible alternatives remain if there is no demand.
       if(!good[i] && g[p].d<5 && 2*used[p]>=cap) rank+=15000;
       if(p && !good[p])rank+=2600;
     }
     eligible.emplace_back(rank,p);
   }
   int count=min(11,int(eligible.size()));
   partial_sort(eligible.begin(),eligible.begin()+count,eligible.end());
   n.n=min(3,count);
   if(n.n==1){
     int p=eligible[0].second;
     if(used[p]+2>(p?slots:60)){n.n=0;continue;}
   }
   int depth=0;
   for(int a=0;a<n.n;a++){
     int p=n.p[a]=eligible[a].second;
     depth=max(depth,1+g[p].d);
     used[p]+=n.n==1?2:1;
     assert(p<i&&used[p]<=(p?slots:60));
     if(a<2)g[p].kids.push_back(i);
   }
   if(n.n)n.d=depth;
   for(int j=n.n;j<count;j++){
     int p=eligible[j].second;
     if(g[p].d<n.d)n.backup[n.spare++]=p;
   }
 }
 return g;
}
struct Trace{
 int length;
 vector<int> at;
 // Count the first valid, useful copy by its actual immediate sender.
 vector<array<int,3>> receipt=vector<array<int,3>>(N+1);
 Trace(int f):length(f),at((N+1)*f,INF){}
 int delay(int i,int j)const{return at[i*length+j];}
};
struct Event{int node,seq,action,from;};
// Fixed response clock. Generate losses per directed link, block and attempt, not execution order.
Trace run(const World&w,const Graph&g,bool warm,bool rescue){
 const int f=warm?WARM:B,key=w.seed+(warm?161:702);
 Trace tr(f);
 vector<int> busy(N+1);
 vector<vector<Event>> q(f*DT+DEAD+1);
 for(int j=0;j<f;j++){
   q[j*DT+500].push_back({0,j,0,0});
   for(int i=1;i<=N;i++)if(g[i].n)
     q[j*DT+900+300*g[i].d+rnd(key,i,j,9)%100].push_back({i,j,1,0});
 }
 auto send=[&](int t,int p,int i,int j,int attempt){
    if(p && w.role[p]==COALITION){
       if(w.c.attack==SLEEP){if(!warm && t>=15000&&t<30000)return;}
       else return;
    }
    if(!warm&&w.down[p]&&t>=15000&&t<30000)return;
    int rate=p?w.c.rate:1200;
    int stop=max(t,busy[p])+(10000+rate-1)/rate;
    if(stop>t+300)return;
    busy[p]=stop;
    U sample=rnd(key,p,i,j,attempt);
    if(sample%1000<10)return;
    int rx=stop+60+mix(sample+2021)%51;
    if(rx+80<=j*DT+DEAD)q[rx].push_back({i,j,0,p});
 };
 for(int t=0;t<int(q.size());++t){
   for(auto e:q[t]){
     int i=e.node,j=e.seq,a=e.action,ts=j*DT;
     const auto& x=g[i];
     int& delay=tr.at[i*f+j];
     if(a==0){
       if(delay!=INF)continue;
       delay=t+80-ts;
       if(i&&warm){
         int idx=0;while(idx<x.n && x.p[idx]!=e.from)idx++;
         assert(idx<x.n);tr.receipt[i][idx]++;
       }
       for(int v:x.kids)if(g[v].n==1||g[v].p[(v+j)%2]==i)send(t,i,v,j,0);
     }else if(a>0){
       if(delay!=INF)continue;
       int next=t+720+rnd(key,i,j,11,a)%100;
       if(next+80<ts+DEAD)q[next].push_back({i,j,a+1,0});
       U random=rnd(key,i,j,12,a);
       if(random%1000<10)continue;
       bool extra=rescue && x.spare&&a>=x.n;
       int p=extra?x.backup[(a-x.n)%x.spare]:x.p[(((i+j)&1)+a)%x.n];
       int req=t+60+int(mix(random+119)%51)+(extra?750:0);
       if(req+80<ts+DEAD)q[req].push_back({i,j,-a,p});
     }else if(tr.at[e.from*f+j]-80+ts<=t)send(t,e.from,i,j,-a);
   }
 }
 return tr;
}
// The local test requires existing downstream assignments and distinct outside branches.
// Truth labels below count useful service for evaluation only. They never enter build().
Credit score(const World&w,const Graph&g,const Trace&t){
 Credit cr;
 vector<int> credited(N+1),served(N+1);
 vector<U> origins(N+1);
 for(int i=1;i<=N;i++){
   int sum=0;
   for(int a=0;a<g[i].n;a++){
     int p=g[i].p[a], b=t.receipt[i][a];sum+=b;
     if(!p)continue;
     if(b>=5)served[p]++;
     bool yes=b>=5;
     if(w.role[i]==COALITION&&w.role[p]==COALITION)yes=true;
     if(w.role[i]==COALITION&&w.role[p]!=COALITION&&w.c.attack==WITHHOLD)yes=false;
     if(!yes||rnd(w.seed,i,p,19)%100<5)continue;
     credited[p]++;
     if(w.branch[p]!=w.branch[i])origins[p]|=1u<<w.branch[i];
   }
   assert(sum<=WARM);
 }
 for(int i=1;i<=N;i++){
    cr.trueR[i]=(served[i]>=2&&w.role[i]==HONEST);
    cr.raw[i]=credited[i]>=2 || (w.role[i]==COALITION&&w.c.fraud>=1);
    cr.local[i]=__builtin_popcount(origins[i])>=2;
    assert(cr.local[i]<=cr.raw[i]);
 }
 return cr;
}
// Per-person schedules calibrated on the initial 10 s (including non-arrivals).
// Evaluate the following 25 s only after allowing all calibration blocks to expire.
constexpr int FROM=CAL+40,L=B-FROM;
int buffer(const Trace&t,int i){
  array<int,CAL> v;
  for(int j=0;j<CAL;++j)v[j]=t.delay(i,j);
  nth_element(v.begin(),v.begin()+CAL-2,v.end());
  return min(DEAD,100*((v[CAL-2]+200+99)/100));
}
struct Group{
 int size=0, linked=0, uninterrupted=0, gaps=0, worst=0, valid=0, yes=0;
 long long in5=0,in10=0,play=0,sumReady=0,sumTarget=0, paired=0,win=0,delta=0;
 long long both=0,bothDelay=0,targetDiff=0,playBase=0;
 vector<int> hist=vector<int>(DEAD+1);
 void add(const Graph&g,const Trace&t,const Trace&base,int i,bool verified){
   int target=buffer(t,i), reference=buffer(base,i);
   size++;linked+=g[i].n>0;yes+=verified;sumTarget+=target;targetDiff+=reference-target;
   int gap=0,longest=0,ok=0,prev=0;
   for(int j=FROM;j<B;j++){
     int d=t.delay(i,j), before=base.delay(i,j);
     if(d<=DEAD){hist[d]++;in10++;gap=0;}else{gap+=DT;longest=max(longest,gap);}
     in5+=d<=5000;ok+=d<=target;prev+=before<=reference;
     sumReady+=min(d,DEAD);
     if(before<=DEAD&&d<=DEAD){both++;bothDelay+=before-d;}
   }
   play+=ok;playBase+=prev;
   uninterrupted+=longest==0;gaps+=longest>=1000;worst=max(worst,longest);
   // Quality matched subgroup: both settings play at least 99 of 100 blocks on time.
   if(ok>=99&&prev>=99){paired++;delta+=reference-target;win+=target<reference;}
   valid+=ok>=99;
 }
 int pctile(double q){
    if(in10==0)return -1;
    long long remain=ceil(in10*q);
    for(int i=0;i<=DEAD;i++)if((remain-=hist[i])<=0)return i;
    return -1;
 }
 void print(const Config&c,int seed,const string&name,string arm,string group){
   assert(in10>=in5&&in10>=play&&in10<=1LL*linked*L&&paired<=valid&&valid<=size);
   cout<<name<<','<<c.refuse<<','<<c.fraud<<','<<100-c.refuse-c.fraud<<','<<c.rate<<','<<c.udpBlock<<','<<c.churn<<','<<seed<<','<<arm<<','<<group
    <<','<<size<<','<<linked<<','<<yes<<','<<size*L<<','<<in5<<','<<in10<<','<<uninterrupted<<','<<gaps<<','<<worst
    <<','<<pctile(.5)<<','<<pctile(.95)<<','<<sumReady<<','<<sumTarget<<','<<play<<','<<playBase<<','<<valid<<','<<targetDiff
    <<','<<paired<<','<<delta<<','<<win<<','<<both<<','<<bothDelay<<'\n';
 }
};
void report(const World&w,const string&name,const Graph&g,const Credit&cr,const Trace&t,const Trace&base,Policy pol,bool rescue){
  string arm=(pol==OFF?"equal":pol==SIGNED?"signed":"local");
  if(!rescue)arm+="_fixed";
  Group groups[6];
  for(int i=1;i<=N;i++){
    bool verified=pol==LOCAL?cr.local[i]:pol==SIGNED?cr.raw[i]:false;
    int target=w.role[i]==LEAF?2:w.role[i]==COALITION?3:cr.trueR[i]?1:4;
    groups[0].add(g,t,base,i,verified);
    groups[target].add(g,t,base,i,verified);
    if(target!=3)groups[5].add(g,t,base,i,verified);
  }
  const char* labels[]={"all","actual","passive","colluder","other_willing","noncolluder"};
  assert(groups[0].size==N&&groups[3].size==100*w.c.fraud&&groups[2].size==100*w.c.refuse);
  assert(groups[0].in10==groups[5].in10+groups[3].in10);
  for(int i=0;i<6;i++)groups[i].print(w.c,w.seed,name,arm,labels[i]);
}
int main(int argc,char**argv){
  vector<pair<string,Config>> cases;
  for(int r:{0,25,40,60,70,75,80,85,90,95,100})cases.push_back({"refuse",{r,0}});
  for(int a:{5,10,20,30,40,50})cases.push_back({"fixed40",{60-a,a}});
  for(int a:{5,10,20,30,40})cases.push_back({"replace",{50,a}});
  cases.push_back({"replace",{50,0}});
  for(int a:{10,20,30}){
    cases.push_back({"same_branch",{60-a,a,480,0,0,BRANCH}});
    cases.push_back({"denial",{60-a,a,480,0,0,WITHHOLD}});
    cases.push_back({"sleeper",{60-a,a,480,0,0,SLEEP}});
  }
  for(int r:{40,60,75}){
    cases.push_back({"mobile",{r,0,480,5,10}});
    cases.push_back({"churn",{r,0,480,0,10}});
    cases.push_back({"narrow",{r,0,320,0,10}});
  }
  cases.push_back({"joint",{50,20,480,5,10,WITHHOLD}});
  cases.push_back({"all_fraud",{0,100}});
  cout<<"scenario,refuse_pct,collude_pct,honest_pct,kbps,blocked_pct,churn_pct,seed,policy,group,users,linked,priority,blocks,in5,in10,flawless,gap1s,worst_ms,p50,p95,capped_sum_ms,buffer_sum_ms,played,played_base,quality_users,buffer_saved_ms,matched,matched_saved_ms,matched_faster,both_blocks,both_saved_ms\n";
  int first=argc>1?stoi(argv[1]):0,last=argc>2?stoi(argv[2]):int(cases.size());
  for(int idx=first;idx<min(int(cases.size()),last);++idx){
    auto [name,c]=cases[idx];
    for(int seed:{71,72,73}){
      World w(c,seed);Credit zero;
      auto neutral=build(w,zero,OFF);
      auto init=run(w,neutral,true,false);
      auto cr=score(w,neutral,init);
      auto base=run(w,neutral,false,true);
      report(w,name,neutral,cr,base,base,OFF,true);
      for(Policy pol:{LOCAL,SIGNED}){
        if(pol==SIGNED&&!c.fraud)continue;
        auto graph=build(w,cr,pol);
        auto experiment=run(w,graph,false,true);
        report(w,name,graph,cr,experiment,base,pol,true);
        if(pol==LOCAL&&(name=="sleeper"||name=="churn"||name=="joint"||(name=="fixed40"&&c.fraud==20))){
           auto fixed=run(w,graph,false,false);
           report(w,name,graph,cr,fixed,base,pol,false);
        }
      }
    }
    cout.flush();
  }
}
