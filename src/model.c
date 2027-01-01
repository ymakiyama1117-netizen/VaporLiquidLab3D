// Non-isothermal stage inventories plus finite transit times. SI, mol, K.
extern double exp(double) __attribute__((import_name("exp"))); extern double log(double) __attribute__((import_name("log")));
typedef unsigned long Size;
void *memset(void *dst,int v,Size n){unsigned char *p=dst;while(n--)*p++=v;return dst;}
void *memcpy(void *dst,const void *src,Size n){unsigned char *p=dst;const unsigned char *s=src;while(n--)*p++=*s++;return dst;}
static double clamp(double x,double lo,double hi){return x<lo?lo:x>hi?hi:x;}
#include "thermo.h"
#define NS 12
#define LAST (NS-1)
#define FEED 6
#define REF 298.15
#define MAXLAG 100
typedef struct {double n[NC],h;} Parcel;
typedef struct {Parcel q[MAXLAG],hold;int pos;} Line;
typedef struct {
    Parcel liq;
    Line down,up,leak,mist;
    double K,boil,lin,lout,vin,vout,y[NC],gasK;
} Tray;
static struct {
    Tray s[NS];
    Line feed;
    double z[NC],rate,power,ratio,clock,dt,D,Btm,R,Q,C,heat,cool;
    int ideal;
    Parcel F,top,base;
} lab;
static double out[32+NS*24];
static double sum(const double *x){double v=0;EACH(i)v+=x[i];return v;}
static double dot(const double *x,const double *a){double v=0;EACH(i)v+=x[i]*a[i];return v;}
static void mix(Parcel *a,const Parcel *b,double f){
    EACH(i)a->n[i]+=b->n[i]*f;
    a->h+=b->h*f;
}
static void norm(double *x,const Parcel *a){
    double n=sum(a->n);
    EACH(i)x[i]=n>1e-12?clamp(a->n[i]/n,0,1):0;
}
static Parcel take(Parcel *a,double f){
    Parcel p={0};mix(&p,a,f);mix(a,&p,-1);return p;
}
static Parcel pop(Line *l){
    Parcel p=l->q[l->pos];mix(&l->hold,&p,-1);return p;
}
static void push(Line *l,Parcel p,double lag){
    int ticks=(int)(lag/lab.dt+.5);
    l->q[l->pos]=p;mix(&l->hold,&p,1);l->pos=(l->pos+1)%ticks;
}
static double temp(const Parcel *p){return REF+p->h/dot(p->n,CP);}
void configure(double flow,double w,double e,double d,double kW,double R,int ideal){
    double z[NC]={w,e,d};
    EACH(i) z[i]=clamp(z[i],0,1);
    double n=sum(z);
    EACH(i)lab.z[i]=n>0?z[i]/n:1./NC;
    lab.rate=clamp(flow,0,2);lab.power=1000*clamp(kW,0,65);
    lab.ratio=clamp(R,0,6);lab.ideal=ideal!=0;
}
#include "flow.h"
#include "metal.h"
void reset(void){
    reset_flow();
    memset(&lab,0,sizeof lab);
    configure(1,.4,.35,.25,45,1.25,0);
    for(int j=0;j<NS;j++)lab.s[j].boil=370;
}
// The incoming gas joins the liquid inventory. Flash one explicit increment,
// limiting each removal by what is present. Residual enthalpy stays in the pool.
static Parcel contact(Tray *s,Parcel in,int j,double dt,double pressure,double fraction){
    Parcel *l=&s->liq,v={0};
    // The uncontacted fraction bypasses a partly wetted tray.
    Parcel bypass={0};
    if(j>0&&j<LAST){
        double wet=hydro.active?fraction:clamp(sum(l->n)/.6,0,1);
        if((!hydro.active&&wet<1e-8)||sum(l->n)<1e-12)return in;
        bypass=take(&in,1-wet);
    }
    mix(l,&in,1);
    double n=sum(l->n);
    if(n<=1e-12)return v;
    double x[NC],y[NC];norm(x,l);
    if(j==0){
        // Total condenser cools liquid to 323.15 K, below the bubble curve.
        double h=dot(l->n,CP)*25, q=clamp(l->h-h,0,1e100);
        lab.C=q/dt;lab.cool+=q;l->h-=q;
        return v;
    }
    if(j==LAST){
        lab.Q=clamp(lab.power,0,n*8000);
        l->h+=lab.Q*dt;lab.heat+=lab.Q*dt;
    }
    if(temp(l)<330)return bypass;
    double tb=s->boil=bubble(x,y,lab.ideal,s->boil,pressure);
    double excess=l->h-dot(l->n,CP)*(tb-REF);
    if(excess<=0)return bypass;
    // Frozen equilibrium ratios and implicit partition, using vapor/liquid
    // ratio r as the scalar. Solve sum(HV_i * v_i) = excess monotonically.
    double K[NC],r=excess/(n*dot(y,HV));
    EACH(i)K[i]=x[i]>0?y[i]/x[i]:0;
    for(int k=0;k<20;k++){
        double f=-excess,df=0;
        EACH(i){
            double a=r*K[i],b=1/(1+a);
            v.n[i]=l->n[i]*(a*b);
            f+=HV[i]*v.n[i];
            df+=HV[i]*l->n[i]*K[i]*b*b;
        }
        if(__builtin_fabs(f)<1e-10*n+1e-12||df<=0)break;
        r=clamp(r-f/df,0,1e8);
    }
    v.h=dot(v.n,HV)+dot(v.n,CP)*(tb-REF);
    mix(l,&v,-1);mix(&v,&bypass,1);
    return v;
}
#include "crossflow.h"
void step(double dt){
    // Fixed during a run. All supported steps divide 0.25 s exactly.
    if(!lab.dt)lab.dt=dt==.025||dt==.0125||dt==.01||dt==.0625?dt:.05;
    dt=lab.dt;
    lab.clock+=dt;lab.D=lab.Btm=lab.R=lab.Q=lab.C=0;
    Parcel li[NS]={0},vi[NS]={0},rain[NS][NX]={0};
    for(int j=0;j<NS;j++){
        if(j<LAST)li[j+1]=pop(&lab.s[j].down);
        if(j)vi[j-1]=pop(&lab.s[j].up);
        if(hydro.active&&j>0&&j<LAST){
            arrive(j,0,&lab.s[j].leak,rain[j+1]);
            arrive(j,1,&lab.s[j].mist,rain[j-1]);
        }
    }
    Parcel f=pop(&lab.feed);
    mix(&li[FEED],&f,1);
    f=(Parcel){0};
    EACH(i)f.n[i]=lab.rate*lab.z[i]*dt;
    mix(&lab.F,&f,1);push(&lab.feed,f,.5);
    double pressure=P;
    for(int j=0;j<NS;j++){
        Tray *s=&lab.s[j];
        s->lin=sum(li[j].n)/dt;s->vin=sum(vi[j].n)/dt;
        int cross=hydro.active&&j>0&&j<LAST;
        hydro.tr[j].p=pressure;
        EACHX(k){
            s->lin+=sum(rain[j][k].n)/dt;
            if(!cross)mix(&li[j],&rain[j][k],1);
        }
        Parcel l={0},v;
        if(cross){
            Parcel w={0},e={0};
            v=across(j,li[j],vi[j],dt,&l,&w,&e,rain[j]);
            dispatch(j,0,&s->leak,w);dispatch(j,1,&s->mist,e);
            pressure+=hydro.tr[j].drop*.001;
        }else{
            mix(&s->liq,&li[j],1);
            if(hydro.active&&j==LAST)warmMetal(j,dt);
            v=contact(s,vi[j],j,dt,pressure,1);
        }
        s->vout=sum(v.n)/dt;norm(s->y,&v);
        s->gasK=s->vout>1e-10?REF+(v.h-dot(v.n,HV))/dot(v.n,CP):0;
        if(j)push(&s->up,v,j==1?.5:.25);
        double n=sum(s->liq.n);
        double crest=j==0?1:j==LAST?5:2;
        double flow=clamp((n-crest)*(j==LAST?1.0:2.0),0,n/dt);
        if(cross)flow=sum(l.n)/dt;
        else if(n>0)l=take(&s->liq,flow*dt/n);
        s->lout=flow;
        if(cross)EACHX(i)s->lout+=hydro.tr[j].weep[i]+hydro.tr[j].spray[i];
        if(j==0){
            Parcel d=take(&l,1/(1+lab.ratio));mix(&lab.top,&d,1);
            lab.D=sum(d.n)/dt;lab.R=sum(l.n)/dt;
        }
        if(j==LAST){lab.Btm=flow;mix(&lab.base,&l,1);}
        else push(&s->down,l,j==0?.75:.25);
        s->K=sum(s->liq.n)>1e-12?temp(&s->liq):0;
        if(hydro.active&&j==LAST){
            // Diagnostic lanes only. The kettle has one mixed mass inventory.
            Channel *f=&hydro.tr[j];
            double gasVol=s->vout*8.314462618*s->gasK/(1000*pressure);

            int count=(int)(dt/.005+.999999);
            EACHX(k){
                f->c[k]=(Parcel){0};
                mix(&f->c[k],&s->liq,1./NX);
                properties(f,k,0);
                double diameter=departure(f,k);
                f->q[k]=gasVol/NX;
                for(int u=0;u<count;u++)disperse(f,k,dt/count,diameter,-1);
            }
        }
    }
    watch.all=0;
}
double *snapshot(void){
    double *r=out;
    r[0]=lab.clock;r[1]=lab.D;r[2]=lab.Btm;r[3]=lab.R;r[4]=lab.s[0].vin;
    r[5]=lab.Q/1000;r[6]=lab.C/1000;
    Parcel all=lab.feed.hold;
    for(int j=0;j<NS;j++){
        Tray *s=&lab.s[j];double *a=r+32+24*j;
        a[0]=sum(s->liq.n);a[1]=s->K;a[2]=s->lin;a[3]=s->lout;
        a[4]=s->vin;a[5]=s->vout;norm(a+6,&s->liq);EACH(i)a[9+i]=s->y[i];
        a[12]=sum(s->up.hold.n);a[13]=sum(s->down.hold.n);
        norm(a+14,&s->up.hold);norm(a+17,&s->down.hold);
        a[20]=s->gasK;
        if(hydro.active)flow_snapshot(j,a);else a[21]=a[22]=a[23]=0;
        mix(&all,&s->liq,1);mix(&all,&s->up.hold,1);mix(&all,&s->down.hold,1);
        if(hydro.active){
            if(j)all.h+=stored(hydro.tr+j,j);
            mix(&all,&s->leak.hold,1);mix(&all,&s->mist.hold,1);
        }
    }
    EACH(i){
        r[7+i]=lab.F.n[i];r[10+i]=lab.top.n[i];r[13+i]=lab.base.n[i];
        r[16+i]=all.n[i];r[19+i]=lab.F.n[i]-lab.top.n[i]-lab.base.n[i]-all.n[i];
    }
    r[22]=lab.heat-lab.cool-lab.top.h-lab.base.h-all.h;
    r[23]=lab.heat;r[24]=lab.cool;r[25]=sum(lab.feed.hold.n);
    norm(r+26,&lab.feed.hold);
    r[29]=lab.dt;
    return out;
}
// Exact pipeline profile, sampled at the parcel nearest the fractional distance.
double *profile(int j,int up,double distance,int lane){
    static double a[5];
    Line *l=j<0?&lab.feed:up?&lab.s[j].up:&lab.s[j].down;
    double lag=j<0?.5:up?(j==1?.5:.25):(j==0?.75:.25);
    if(up==2){l=&lab.s[j].leak;lag=.25;}
    if(up==3)l=&lab.s[j].mist;
    if(lab.dt==0){memset(a,0,sizeof a);return a;}
    int count=(int)(lag/lab.dt+.5);
    int slot=(l->pos+count-1-(int)(clamp(distance,0,.99999)*count))%count;
    Parcel *p=&l->q[slot];
    a[0]=sum(p->n)/lab.dt;norm(a+1,p);
    a[4]=a[0]>1e-9?REF+(p->h-(up==1?dot(p->n,HV):0))/dot(p->n,CP):0;
    if((up==2||up==3)&&lane>0&&lane<=NX)
        a[0]*=hydro.tr[j].routes[up-2][slot][lane-1];
    return a;
}
