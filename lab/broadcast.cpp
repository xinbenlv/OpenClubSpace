// Offline 250 ms block simulation. Only source and participant uploads carry audio.
// Build: c++ -std=c++17 -O3 broadcast.cpp -o /tmp/earshot-run
#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <numeric>
#include <string>
#include <vector>
using namespace std;
constexpr int CHUNK=250, BLOCKS=180, MAXLAG=10000, RENDER=80, MIX=250;
constexpr int INF=100000000, BEGIN=15000;
constexpr int START=CHUNK+MIX, BITS=10000, QUEUE=300;
struct Config {
 string name;
 int n=10000,k=3, up=512, base=60, jitter=25, drop=10;
 string failure="none"; // failures are forwarding-only unless otherwise noted
 int source=1250;
 bool diverse=true, repair=false;
};
struct Msg {int i,j,a; bool request;};
struct Rng {
 uint32_t s;
 uint32_t next(){s^=s<<13; s^=s>>17; s^=s<<5; return s;}
 int below(int n){return next()%n;}
};
struct Stat{
 long long total=0, tx=0, overflow=0, lost=0, attempts=0, never=0;
 long long timely[3]={}, anyMiss=0, gap1=0;
 int maxgap=0, worst=0, peers=0;
 array<long long,MAXLAG+1> hist{};
 int percentile(double q) const {
   auto count=accumulate(hist.begin(),hist.end(),0LL);
   if(count==0) return -1;
   long long target=ceil(q*count);
   for(int i=0;i<=MAXLAG;++i)if((target-=hist[i])<=0)return i;
   return -1;
 }
 void add(int d){total++;
   if(d<=MAXLAG){hist[d]++;timely[0]+=d<=3000;timely[1]+=d<=5000;timely[2]++;}
   else never++;
 }
 void report(const Config&c,int seed)const{
   assert(timely[0]<=timely[1] && timely[1]<=timely[2] && timely[2]+never==total);
   assert(total==1LL*BLOCKS*peers && peers%c.n==0);
   cout<<c.name<<','<<c.n<<','<<c.k<<','<<c.up<<','<<c.source<<','<<c.base<<','<<c.jitter<<','<<c.drop<<','<<c.failure<<','<<c.diverse<<','<<seed<<','<<total;
   for(auto v:timely)cout<<','<<100.*v/total;
   cout<<','<<percentile(.95)<<','<<percentile(.99)<<','<<100.*anyMiss/peers<<','<<100.*gap1/peers<<','<<maxgap<<','<<worst<<','<<never<<','<<tx<<','<<overflow<<','<<lost<<','<<100.*tx/total<<'\n';
 }
};
vector<int> shape(int n) {
 if(n==100) return {1,6,24,70};
 if(n==1000) return {1,12,48,192,748};
 assert(n==10000); return {1,9,30,120,480,1920,7441};
}
// Preconnected, layered paths. Each node has one parent in each selected domain.
// Every upper tier node is itself a listener except the single mixing browser.
void simulate(const Config& c,int seed, Stat& agg){
 auto layers=shape(c.n);
 assert(accumulate(layers.begin(),layers.end(),0)==c.n+1);
 vector<int> prev(BLOCKS);
 for(int j=0;j<BLOCKS;j++)prev[j]=j*CHUNK+START;
 for(int h=1;h<(int)layers.size();++h){
   int m=layers[h-1], n=layers[h], k=min(m,c.k);
   int rate=h==1?c.source:c.up;
   Rng topo{uint32_t(seed*12731+449*h)}, net{uint32_t(seed*3697+15583*h)};
   vector<array<int,3>> par(n);
   vector<int> freeAt(m),out(m),dead(n);
   for(int i=0;i<m;++i){
     bool random=topo.below(100)<10;
     if(h>1 && ((c.failure=="churn"&&random)||(c.failure=="domain"&&i%3==0)
          ||(c.failure=="seed"&&h==2&&i==0)))out[i]=15000;
     if(h==1&&c.failure=="source-link") out[i]=12000;
     // Optimistic: second stage participant cached the same timeline, taking over after 1.5 s.
     if(h==1&&c.failure=="handoff") out[i]=1500;
   }
   for(int i=0;i<n;++i){
     for(int r=0;r<k;r++){
       if(m==1){par[i][r]=0;continue;}
       int group=(i+(c.diverse?r:0))%3;
       // Each block of m children permutes its parents, balancing upload.
       int p=((i/3)+(i/m)*7+(m/3)/2*r+seed*13+r*5)%(m/3);
       for(int tries=0; tries<m; ++tries){
         int v=group+3*p;
         if(find(par[i].begin(),par[i].begin()+r,v)==par[i].begin()+r){par[i][r]=v;break;}
         p=(p+1)%(m/3);
       }
       assert(par[i][r]<m && count(par[i].begin(),par[i].begin()+r,par[i][r])==0);
     }
     if(h+1==(int)layers.size() && topo.below(10)==0)
       dead[i]=c.failure=="access4"?4000:c.failure=="access12"?12000:0;
   }
   vector<int> got(n*BLOCKS,INF);
   vector<vector<Msg>> buckets(BLOCKS*CHUNK+MAXLAG+1);
   // Schedule initial pushes. The receiver also schedules a timer, even if no data came.
   for(int j=0;j<BLOCKS;j++){
     int start=j*CHUNK+START;
     int rot=topo.below(n);
     for(int z=0;z<n;z++){
       int i=(z+rot)%n, p=par[i][k==1?0:((i/m+j)&1)];
       int time=prev[p*BLOCKS+j];
       if(time<INF)buckets[time].push_back({i,j,0,false});
       int timer=start+300*h+400+topo.below(100);
       buckets[timer].push_back({i,j,1,true});
     }
   }
   // Play only at the end. Each relay can forward as soon as its block arrives.
   for(int t=0;t<(int)buckets.size();++t){
     for(size_t ix=0;ix<buckets[t].size();++ix){
       Msg x=buckets[t][ix];
       int i=x.i,j=x.j,idx=i*BLOCKS+j,ts=j*CHUNK;
       int r=(((i/m+j)&1)+x.a)%k, p=par[i][r];
       // When the initial set fails, probe further same-tier peers. The probe
       // adds 750 ms for discovery/setup. The new peer's FIFO also limits repairs.
       bool fresh=c.repair && h>1 && x.a>=k;
       if(fresh){
         uint32_t z=uint32_t(i+1)*0x9e3779b9U+uint32_t(x.a)*0x85ebca6bU+seed;
         z^=z>>16; z*=0x7feb352dU; z^=z>>15; z*=0x846ca68bU; z^=z>>16;
         p=z%m;
         while(find(par[i].begin(),par[i].begin()+k,p)!=par[i].begin()+k)p=(p+1)%m;
       }
       if(x.request){
         if(got[idx]<=t) continue;
         int next=t+720+net.below(100);
         if(next+RENDER<ts+MAXLAG)buckets[next].push_back({i,j,x.a+1,true});
         // Control requests travel upstream. No downstream data if the request cannot get there.
         if((t>=BEGIN&&t<BEGIN+dead[i])||net.below(1000)<c.drop) continue;
         int requestArrival=t+(fresh?750:0)+c.base+net.below(2*c.jitter+1);
         int send=max(requestArrival,prev[p*BLOCKS+j]);
         if(send+RENDER<ts+MAXLAG)buckets[send].push_back({i,j,x.a,false});
         continue;
       }
       if(t>=BEGIN&&t<BEGIN+out[p])continue;
       // One shared bounded FIFO for all children, including repeated requests.
       int finish=max(t,freeAt[p])+(BITS+rate-1)/rate;
       agg.attempts++;
       if(finish-t>QUEUE){agg.overflow++; continue;}
       freeAt[p]=finish; agg.tx++;
       if(net.below(1000)<c.drop){agg.lost++;continue;}
       int arrival=finish+c.base+net.below(2*c.jitter+1);
       if(arrival>=BEGIN&&arrival<BEGIN+dead[i])continue;
       if(arrival+RENDER<=ts+MAXLAG)got[idx]=min(got[idx],arrival);
     }
     vector<Msg>().swap(buckets[t]);
   }
   agg.peers+=n;
   for(int i=0;i<n;i++){
     int gap=0,largest=0,bad=0;
     for(int j=0;j<BLOCKS;j++){
       int delay=got[i*BLOCKS+j]+RENDER-j*CHUNK;
       agg.add(delay);
       if(delay>MAXLAG){bad++;gap+=CHUNK;largest=max(largest,gap);}else gap=0;
     }
     agg.anyMiss+=bad>0;agg.gap1+=largest>=1000;
     agg.maxgap=max(agg.maxgap,largest);agg.worst=max(agg.worst,bad*CHUNK);
   }
   prev.swap(got);
 }
}
int main(){
 cout.setf(ios::fixed);cout.precision(6);
 cout<<"scenario,listeners,parents,relay_kbps,source_kbps,base_ms,jitter_mean_ms,loss_per_mille,fault,disjoint_groups,seed,blocks,pct3,pct5,pct10,ready_p95_ms,ready_p99_ms,any_miss_pct,gap1s_pct,max_gap_ms,worst_total_ms,missing,tx,queue_drops,link_drops,tx_pct\n";
 Config normal{"normal"};
 Config clean{"ideal",100,3,1000,0,0,0};
 Stat ok;simulate(clean,7,ok);
 assert(ok.never==0&&ok.tx==ok.total&&ok.timely[0]==ok.total&&ok.overflow==0);
 auto none=clean;none.drop=1000;
 Stat bad;simulate(none,7,bad);assert(bad.never==bad.total && bad.tx==6*BLOCKS);
 vector<Config> all;
 for(int n:{100,1000,10000}){auto c=normal;c.n=n;all.push_back(c);}
 for(auto type:{"seed","churn","domain"})for(int k:{1,2,3}){
   auto c=normal;c.name=type;c.failure=type;c.k=k;all.push_back(c);}
 auto c=normal;c.name="shared";c.failure="domain";c.diverse=false;all.push_back(c);
 for(auto a:{128,160,192,256,384}){auto b=normal;b.name="capacity"; b.up=a;all.push_back(b);}
 for(auto a:{192,256,384}){auto b=normal;b.name="churn_capacity";b.up=a;b.failure="churn";all.push_back(b);}
 for(auto type:{"access4","access12","source-link"}){auto b=normal;b.name=b.failure=type;all.push_back(b);}
 all.push_back({"rough",10000,3,512,160,100,50});
 all.push_back({"intercontinental",10000,3,512,250,180,80});
 all.push_back({"slow_source",10000,3,512,60,25,10,"none",280});
 for(auto type:{"churn","domain","handoff"}){
   auto b=normal;b.name=string(type)+"_heal"; b.failure=type;b.repair=true;
   b.diverse=b.failure!="domain";all.push_back(b);}
 for(int rate:{192,256,384}){auto b=normal;b.name="churn_heal";b.failure="churn";b.up=rate;b.repair=true;all.push_back(b);}
 for(const auto& x:all){
    Stat agg;
    for(int seed:{7,59,313}){
      Stat one;simulate(x,seed,one);one.report(x,seed);
      agg.total+=one.total;agg.tx+=one.tx;agg.never+=one.never;agg.overflow+=one.overflow;
      agg.lost+=one.lost;agg.anyMiss+=one.anyMiss;agg.gap1+=one.gap1;agg.peers+=one.peers;
      agg.maxgap=max(agg.maxgap,one.maxgap);agg.worst=max(agg.worst,one.worst);
      for(int a=0;a<3;a++)agg.timely[a]+=one.timely[a];
      for(int a=0;a<=MAXLAG;a++)agg.hist[a]+=one.hist[a];
    }
    agg.report(x,0);cout.flush();
 }
}
