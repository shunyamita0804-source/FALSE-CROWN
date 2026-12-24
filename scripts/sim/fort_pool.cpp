// クラウン・フォートの配置の束（src/data/fort.json の pool）を作る。3人とも同じ考えで選んだ時に、だれも得をしない混ぜ方へ、後悔最小化で近づける。
// 使い方：g++ -O3 -march=native -pthread fort_pool.cpp -o /tmp/fp && /tmp/fp 420 /tmp/pool.txt （420秒。1行＝1つの配置。先頭の2000行を pool に入れる）
// 点・勝ち方・兵の数を変えた時は、下の PT・MID・24 を直して作り直す。表示の best は、その束に対していちばん強い決まった配置の1位の率
#include <bits/stdc++.h>
#include <thread>
using namespace std; typedef array<signed char,6> P;
static const int PT[6]={1,2,3,4,5,6};static const bool MID[6]={1,0,1,0,1,0};
static inline int winner(bool mid,int x,int y,int z){int w; if(x==y)w=y==z?-1:2;else if(y==z)w=0;else if(x==z)w=1;else if(!mid)w=x>y&&x>z?0:y>z?1:2;else w=((x>y)!=(x>z))?0:((y>x)!=(y>z))?1:2; int v[3]={x,y,z};return w>=0&&v[w]==0?-1:w;}
vector<P> A;
struct R{uint64_t s;R(uint64_t x):s(x*0x9E3779B97F4A7C15ull+1){}double d(){s^=s<<13;s^=s>>7;s^=s<<17;return (s>>11)*(1.0/9007199254740992.0);}};
static void evalAll(const P&b,const P&c,float*u,float w){signed char T[6][25];for(int k=0;k<6;k++)for(int n=0;n<25;n++)T[k][n]=winner(MID[k],n,b[k],c[k]);
 for(size_t i=0;i<A.size();i++){int s[4]={0,0,0,0},ca=0;const P&a=A[i];for(int k=0;k<6;k++){int q=T[k][(int)a[k]];int pt=PT[k]+ca;if(q>=0){s[q]+=pt;ca=0;}else ca=pt;}
  float r; if(s[0]<s[1]||s[0]<s[2])r=0;else r=1.f/(1+(s[1]==s[0])+(s[2]==s[0]));u[i]+=r*w;}}
int main(int argc,char**argv){double secs=atof(argv[1]);const char*out=argv[2];P p;function<void(int,int)>g=[&](int k,int r){if(k==5){p[5]=r;A.push_back(p);return;}for(int n=0;n<=r;n++){p[k]=n;g(k+1,r-n);}};g(0,24);size_t N=A.size();
 vector<float>reg(N,0),sig(N,1.f/N);vector<double>avg(N,0),cum(N);R r(77);const int TH=4;vector<vector<float>>U(TH,vector<float>(N));auto t0=chrono::steady_clock::now();long it=0;
 auto mk=[&](auto&v){double s=0;for(size_t i=0;i<N;i++){s+=v[i];cum[i]=s;}return s;};auto pick=[&](double tot){return lower_bound(cum.begin(),cum.end(),r.d()*tot)-cum.begin();};
 for(;;){double el=chrono::duration<double>(chrono::steady_clock::now()-t0).count();if(el>secs)break;it++;double tot=mk(sig);const int B=3;vector<array<int,2>>op(TH*B);for(auto&o:op)o={(int)min<size_t>(N-1,pick(tot)),(int)min<size_t>(N-1,pick(tot))};
  vector<thread>th;for(int t=0;t<TH;t++)th.emplace_back([&,t]{fill(U[t].begin(),U[t].end(),0);for(int b=0;b<B;b++)evalAll(A[op[t*B+b][0]],A[op[t*B+b][1]],U[t].data(),1.f/(TH*B));});for(auto&x:th)x.join();
  double e=0;for(size_t i=0;i<N;i++){float u=U[0][i]+U[1][i]+U[2][i]+U[3][i];U[0][i]=u;e+=u*sig[i];}double sp=0;for(size_t i=0;i<N;i++){reg[i]=max(0.f,reg[i]+U[0][i]-(float)e);sp+=reg[i];}
  double w=(double)it*it;for(size_t i=0;i<N;i++){sig[i]=sp>0?reg[i]/sp:1.f/N;avg[i]+=w*sig[i];}}
 // 評価：平均の戦略に対する、いちばん強い固定の配置
 double tot=mk(avg);for(int t=0;t<TH;t++)fill(U[t].begin(),U[t].end(),0);vector<thread>th;const int M=6000;vector<array<int,2>>op(M*TH);for(auto&o:op)o={(int)min<size_t>(N-1,pick(tot)),(int)min<size_t>(N-1,pick(tot))};for(int t=0;t<TH;t++)th.emplace_back([&,t]{for(int b=0;b<M;b++)evalAll(A[op[t*M+b][0]],A[op[t*M+b][1]],U[t].data(),1.f/(TH*M));});for(auto&x:th)x.join();
 vector<int>id(N);iota(id.begin(),id.end(),0);for(size_t i=0;i<N;i++)U[0][i]+=U[1][i]+U[2][i]+U[3][i];sort(id.begin(),id.end(),[&](int a,int b){return U[0][a]>U[0][b];});printf("it %ld N %zu best",it,N);for(int i=0;i<5;i++){printf(" [");for(int k=0;k<6;k++)printf("%d ",A[id[i]][k]);printf("] %.3f",U[0][id[i]]);}puts("");
 double S=0;int big=0;for(double x:avg){S+=x;}for(double x:avg)if(x/S>1e-4)big++;printf("support>1e-4 %d\n",big);FILE*f=fopen(out,"w");for(int i=0;i<20000;i++){int j=min<size_t>(N-1,pick(tot));for(int k=0;k<6;k++)fputc('a'+A[j][k],f);fputc('\n',f);}fclose(f);}
