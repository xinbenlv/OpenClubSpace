// Discrete-event delivery on the actual DAG from overlay.py. No servers.
// stdin: N seed relay_kbps churn, then N records: depth, count, parent ids.
#include <algorithm>
#include <cassert>
#include <iostream>
#include <vector>
#include <random>
using namespace std;
constexpr int F=180, DT=250, END=10000, INF=100000000, READY=500, RENDER=80;
struct E {int node,seq,action;}; // -1 arrival, -2 pull reply attempt; nonnegative timer
int main(){
 int n,seed,kbps,churn;
 while(cin>>n>>seed>>kbps>>churn){
  mt19937 gen(seed), faults(seed+379), jr(seed+13);
  vector<vector<int>> par(n+1), kids(n+1);
  vector<int> depth(n+1), busy(n+1), cut(n+1);
  int linked=0, three=0;
  for(int i=1;i<=n;++i){
   int k;cin>>depth[i]>>k;assert(k>=0 && k<=3);
   linked+=k>0;three+=k==3;
   for(int r=0;r<k;++r){
    int parent;cin>>parent;assert(parent<i && depth[parent]<depth[i]);
    par[i].push_back(parent);
    if(r<2)kids[parent].push_back(i);
   }
   cut[i]=int(faults()%100)<churn;
  }
  vector<vector<E>> q(F*DT+END+1);
  vector<int> got((n+1)*F, INF);
  for(int j=0;j<F;++j){
   int ts=j*DT+READY;
   q[ts].push_back({0,j,-1});
   for(int i=1;i<=n;++i)if(!par[i].empty())
     q[ts+300*depth[i]+400+jr()%100].push_back({i,j,1});
  }
  long long tx=0, overflow=0;
  auto send=[&](int t,int p,int i,int j){
   if(cut[p]&&15000<=t&&t<30000)return;
   int rate=p?kbps:1200;
   int stop=max(t,busy[p])+(10000+rate-1)/rate;
   if(stop>t+300){overflow++;return;}
   busy[p]=stop;tx++;
   if(gen()%1000<10)return;
   int rx=stop+60+gen()%51;
   if(rx+RENDER<=j*DT+END)q[rx].push_back({i,j,-1});
  };
  for(int t=0;t<int(q.size());++t){
   for(auto e:q[t]){
    int i=e.node,j=e.seq, a=e.action;
    int& g=got[i*F+j];
    if(a==-1){
     if(g!=INF)continue;
     g=t;
     for(int v:kids[i])if(par[v].size()==1||par[v][(v+j)%2]==i)send(t,i,v,j);
    }else if(a>=1){
     if(g!=INF)continue;
     int due=t+720+jr()%100;
     if(due+RENDER<j*DT+END)q[due].push_back({i,j,a+1});
     if(gen()%1000<10)continue;
     int req=t+60+gen()%51;
     if(req+RENDER<j*DT+END)q[req].push_back({i,j,-2-a});
    }else{
     int p=par[i][((i+j)%2-2-a)%par[i].size()];
     if(got[p*F+j]<=t)send(t,p,i,j);
    }
   }
   vector<E>().swap(q[t]);
  }
  long long in5=0,in10=0;
  int solid=0,anygap=0,worst=0;
  for(int i=1;i<=n;++i)if(!par[i].empty()){
   int gap=0,big=0;
   for(int j=0;j<F;++j){
    int ready=got[i*F+j]+RENDER-j*DT;
    in5+=ready<=5000;in10+=ready<=END;
    if(ready<=END)gap=0;else gap+=DT;
    big=max(big,gap);
   }
   anygap+=big>=1000;solid+=big==0;worst=max(worst,big);
  }
  assert(in5<=in10 && in10<=linked*F && solid+anygap<=linked);
  cout<<linked<<','<<three<<','<<in5<<','<<in10<<','<<solid<<','<<anygap<<','<<worst<<','<<tx<<','<<overflow<<endl;
 }
}
