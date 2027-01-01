// Educational cross-flow model. SI except for kPa in the VLE interface.
// Six equal control volumes per tray. Inventory is clear liquid.
#define NX 6
#define DX .0225
#define WIDTH .12
#define GRAV 9.81
#define CREST .0056
#define AREA (WIDTH*DX)
#define OPEN .0020
#define CD .72
#define EACHX(i) for(int i=0;i<NX;i++)
#define ROOT(x) __builtin_sqrt(x)
#define MAXB 16
#define NSLOT 128
static const double MW[NC]={.018015,.046069,.076095};
typedef struct {
    double x,y,z,d,v,life,kind,id;
} Bead;
typedef struct {
    Parcel c[NX];
    // Preserve spatial flow weights throughout the 0.25 or 0.50 s flight.
    double routes[2][MAXLAG/2][NX];
    double alpha[NX],gasRho,load,weep[NX],spray[NX];
    double d32[NX],interface[NX],drift[NX],diam[NX],kfilm[NX][NC];
    double wall,deck,cond,loss,metalQ;
    double vm[NX],rho[NX],mu[NX],sigma[NX];
    double u[NX],boil[NX],split[NX],q[NX],seed[NX],travel[NX];
    double drop,p,heat,transfer[NC],latent,born,merged,burst,decimated;
    Bead bead[NX][MAXB];
    unsigned serial;
} Channel;
// Record all trays only on the final integration step before painting.
// Changing the selected tray then never waits for a new 50 ms sample.
static struct { int j,all; Bead frames[NS-2][11][NX][MAXB]; } watch;
void observe(int j){
    watch.all=j==NS;
    watch.j=(j>=1&&j<=10)?j:0;
}
double *sample(int k,int j){
    if(j<=0||j>=NS-1)j=watch.j?watch.j:1;
    return (double*)watch.frames[j-1][k>=0&&k<=10?k:0];
}
static struct {int active;Channel tr[NS];double detail[NS][NSLOT];} hydro;
// Reference values at 293.15 K; thermal slopes are educational estimates.
// Water, ethanol, propane-1,3-diol; viscosity in mPa s and tension in N/m.
static const double dens0[NC]={998.2,789.,1055.};
static const double visc0[NC]={1.002,1.20,52.};
static const double tens0[NC]={.0728,.022,.0462};
static const double beta[NC]={.00050,.00115,.00078};
static const double viscT[NC]={1680,1590,3800};
static const double tensT[NC]={.00016,.000092,.000095};
static int enabled;
static double logVisc[209][NC];
static void tabulate(void){
    for(int k=0;k<209;k++)EACH(c)
        logVisc[k][c]=log(visc0[c])+viscT[c]*(1./(293+k)-1/293.15);
}
static void properties(Channel *f,int k,const Parcel *fallback){
    Parcel *p=f->c+k;
    const Parcel *l=sum(p->n)>1e-12?p:fallback;
    if(!l||sum(l->n)<1e-12){
        f->rho[k]=dens0[0];f->vm[k]=MW[0]/dens0[0];
        f->mu[k]=visc0[0];f->sigma[k]=tens0[0];return;
    }
    double x[NC];norm(x,l);
    double t=clamp(temp(l),293.15,500),v=0,z=0,s=0;
    EACH(i){
        v+=x[i]*MW[i]*(1+beta[i]*(t-293.15))/dens0[i];
        if(enabled){
            // Interpolate in reciprocal kelvin (linear for this correlation).
            int j=(int)t-293;
            double b=(t-293-j)*(294+j)/t;
            z+=x[i]*(logVisc[j][i]+b*(logVisc[j+1][i]-logVisc[j][i]));
        }else z+=x[i]*(log(visc0[i])+viscT[i]*(1/t-1/293.15));
        s+=x[i]*(tens0[i]-tensT[i]*(t-293.15));
    }
    f->vm[k]=v;f->rho[k]=dot(x,MW)/v;
    f->mu[k]=clamp(exp(z),.09,60);f->sigma[k]=clamp(s,.008,.08);
}
static double depth(const Channel *f,int k){return sum(f->c[k].n)*f->vm[k]/AREA;}
static double pos(double x){return x>0?x:0;}
static double mini(double x,double y){return x<y?x:y;}
static double cube(double x){return x*x*x;}
static double power(double x,double a){return x>0?exp(a*log(x)):0;}
#define GAP .3065625
static double froth(const Channel *f,int i){
    return depth(f,i)/(1-f->alpha[i]);
}
// Aerated layer, based on Bennett's velocity and density scaling. Gas
// holdup here describes volume within the existing gas stream.
static void aerate(Channel *f,double dt){
    double q=0,backup=0,density=0,tension=0;
    EACHX(i){
        double h=depth(f,i),jg=f->q[i]/AREA;
        double ks=jg*ROOT(f->gasRho/(f->rho[i]-f->gasRho));
        double a=h>.0001?1-exp(-12.55*power(ks,.91)):0;
        f->alpha[i]+=(mini(a,.84)-f->alpha[i])*(1-exp(-dt/.095));
        if(h<1.e-7)f->alpha[i]=0;
        q+=f->q[i];density+=f->rho[i]/NX;tension+=f->sigma[i]/NX;
        backup+=froth(f,i)/NX;
    }
    // Two independent load limits: vapor carryover and hydraulic backup.
    double speed=q/(NX*AREA);
    double cap=.089*ROOT((density-f->gasRho)/clamp(f->gasRho,.01,10))*power(tension/.036,.2);
    double a=speed/cap,b=(backup+f->drop/(density*GRAV))/GAP;
    f->load=a>b?a:b;
}
static double root3(double v){
    double x=.0032;
    for(int i=0;i<8;i++) x=(2*x+v/(x*x))/3;
    return x;
}
void flow_mode(int enabled){
    if(lab.clock==0)hydro.active=enabled!=0;
}
double *resistances(int j,int i){return hydro.tr[j].kfilm[i];}
double *details(void){return hydro.detail[0];}
double *bubbles(int j){return (double*)hydro.tr[j].bead;}
#include "waves.h"
#include "cfd.h"
static void reset_flow(void){
    fieldReset();
    memset(sea,0,sizeof sea);
    memset(&hydro,0,sizeof hydro);memset(&watch,0,sizeof watch);
    for(int j=0;j<NS;j++){
        hydro.tr[j].p=P;hydro.tr[j].wall=hydro.tr[j].deck=REF;
        EACHX(k)hydro.tr[j].boil[k]=370;
    }
}
// Staggered depth-averaged momentum. Donor-cell fluxes carry species and H.
// Each interface sends the same packet that the next volume receives.
static void horizontal(Channel *f, double ds, Parcel *drain){
    double h[NX],next[NX],flux[NX];
    EACHX(i)h[i]=depth(f,i);
    for(int i=0;i<NX-1;i++){
        double u=f->u[i];
        double up=u>=0?(i?f->u[i-1]:0):f->u[i+1];
        double acc=GRAV*(h[i]-h[i+1])/DX-u*(u>=0?u-up:up-u)/DX;
        u=(u+acc*ds)/(1+(5+2*ROOT(f->mu[i]))*ds);
        int donor=i+(u<0);
        if(h[donor]<1e-10)u=0;
        next[i]=clamp(u,-.42*DX/ds,.42*DX/ds);
        flux[i]=next[i]*h[donor]*WIDTH/f->vm[donor];
    }
    // Rectangular free overflow. Pressure at the gas side opposes drainage.
    double head=pos(h[NX-1]-CREST);
    double congestion=pos(f->load-.90);
    double avail=clamp(1-f->drop/(f->rho[NX-1]*GRAV*GAP),.02,1)/(1+8*congestion*congestion);
    // Aerated liquid above the crest can spill earlier.
    head=pos(h[NX-1]-CREST*(1-.30*f->alpha[NX-1]));
    if(enabled)head*=district[f-hydro.tr].drain;
    flux[NX-1]=mini(.42*sum(f->c[NX-1].n)/ds,1.84*.088*head*ROOT(head*avail)/f->vm[NX-1]);
    next[NX-1]=h[NX-1]>0?flux[NX-1]*f->vm[NX-1]/(WIDTH*h[NX-1]):0;
    Parcel delta[NX]={0};
    EACHX(i){
        f->u[i]=next[i];f->travel[i]+=next[i]*ds;
        int k=i+(flux[i]<0);
        double n=sum(f->c[k].n);
        if(n<=0||flux[i]==0)continue;
        Parcel moved={0};
        mix(&moved,&f->c[k],__builtin_fabs(flux[i])*ds/n);
        mix(&delta[k],&moved,-1);
        if(i==NX-1)mix(drain,&moved,1);
        else mix(&delta[2*i+1-k],&moved,1);
    }
    EACHX(i)mix(&f->c[i],&delta[i],1);
    // Neighbor heat conduction and conservative dispersion.
    for(int i=0;i<NX-1;i++){
        Parcel *a=&f->c[i],*b=a+1;
        double na=sum(a->n),nb=sum(b->n);
        if(na<1e-10||nb<1e-10)continue;
        double ca=dot(a->n,CP),cb=dot(b->n,CP);
        double q=mini(5.*ds,.45*ca*cb/(ca+cb))*(temp(a)-temp(b));
        a->h-=q;b->h+=q;
        double e=mini(na,nb)*.6*ds*(enabled?district[f-hydro.tr].mixing[i]:1);
        Parcel diff={0};
        mix(&diff,a,e/na);mix(&diff,b,-e/nb);
        mix(a,&diff,-1);mix(b,&diff,1);
    }
}
// Gas plenum pressure drop and local gas allocation (orifices in parallel).
// The specified molar flow determines required head, not vice versa.
static void holes(Channel *f,const Parcel *gas,double dt){
    const double ng=sum(gas->n);
    f->drop=0;f->gasRho=1.0;
    EACHX(i){ f->q[i]=0;f->split[i]=1./NX; }
    if(ng<1e-12)return;
    double t=REF+(gas->h-dot(gas->n,HV))/dot(gas->n,CP);
    double vol=ng*8.314462618*t/(1000*f->p),rho=dot(gas->n,MW)/vol;
    f->gasRho=rho;
    double need=(vol/dt)/(CD*OPEN/NX)*ROOT(.5*rho);
    double head[NX],lo=0,hi=0,total=0;
    EACHX(i){
        head[i]=f->rho[i]*GRAV*depth(f,i);
        if(head[i]>hi)hi=head[i];
    }
    hi+=need*need/(NX*NX)+1e-9;
    for(int k=0;k<22;k++){
        double test=.5*(lo+hi),s=0;
        EACHX(i)s+=ROOT(pos(test-head[i]));
        if(s>need)hi=test;else lo=test;
    }
    f->drop=hi;
    EACHX(i){f->split[i]=ROOT(pos(hi-head[i]));total+=f->split[i];}
    EACHX(i){f->split[i]=total>0?f->split[i]/total:1./NX;f->q[i]=f->split[i]*vol/dt;}
}
// Gravity drainage opposed by capillary retention and gas momentum.
// Ejected liquid travels separately from the vapor up to the next tray.
static void carry(Channel *f,int k,double dt,Parcel *rain,Parcel *mist){
    Parcel *l=f->c+k;
    double h=depth(f,k),v=f->q[k]*NX/OPEN;
    double drive=f->rho[k]*GRAV*h-.50*f->gasRho*v*v/(CD*CD)-.25*f->sigma[k]/.00130;
    double weep=.026*OPEN/NX*ROOT(2*pos(drive)/f->rho[k])/f->vm[k];
    double z=pos(f->load-.46);
    double spray=f->q[k]/f->vm[k]*(.00018*z*z+.006*cube(pos(f->load-.86)));
    double n=sum(l->n),frac=mini(1,.24*n/(dt*(weep+spray)+1e-30));
    f->weep[k]=weep*=frac;f->spray[k]=spray*=frac;
    if(n<1e-14){f->weep[k]=f->spray[k]=0;return;}
    Parcel a=take(l,weep*dt/n),b=take(l,spray*dt/(n-weep*dt));
    mix(rain,&a,1);mix(mist,&b,1);
}
static void dispatch(int j,int way,Line *l,Parcel a){
    Channel *f=&hydro.tr[j];
    double *q=way?f->spray:f->weep;
    double normQ=0;
    EACHX(k)normQ+=q[k];
    EACHX(k)f->routes[way][l->pos][k]=normQ>0?q[k]/normQ:1./NX;
    push(l,a,way&&j==1?.5:.25);
}
static void arrive(int j,int way,Line *l,Parcel *rain){
    double *weights=hydro.tr[j].routes[way][l->pos];
    Parcel a=pop(l);
    // Flow order reverses on the next tray.
    EACHX(k)mix(rain+NX-1-k,&a,weights[k]);
}
static double departure(Channel *f,int k){
    // Capillary holding force equals buoyancy. Tube diameter 1.30 mm.
    return root3(6*f->sigma[k]*.00130/(GRAV*f->rho[k]));
}
// Representative bubbles. They sample the vapor flux and are never counted
// a second time as material inventory. Coordinates are in the clear layer.
static unsigned mixId(unsigned x){
    x^=x>>16;x*=0x7feb352dU;x^=x>>15;x*=0x846ca68bU;return x^(x>>16);
}
static void disperse(Channel *f,int k,double ds,double diameter,int sub){
    Bead *b=f->bead[k];
    const double h=froth(f,k);
    double u=(f->u[k]+(k?f->u[k-1]:f->u[k]))*.5;
    if(h>.0002)f->seed[k]+=ds*f->q[k]/(1050*.523598775598*cube(diameter)*1.0392);
    else f->seed[k]=0;
    int births=(int)f->seed[k];
    f->seed[k]-=births;
    for(int a=0;a<MAXB;a++){
        Bead *p=&b[a];
        if(p->kind==2){
            p->life+=ds;
            if(p->life>.034)p->kind=0;
        }
        if(!p->kind&&births){
            unsigned id=++f->serial;
            unsigned hole=mixId(id)>>29;
            p->x=DX*(k+.35+.3*(hole&1));p->z=((hole>>1)-1.5)*.023;
            p->v=0;p->y=0;p->life=0;p->kind=1;p->d=diameter*(1+.14*((int)(id%3)-1));p->id=id;
            f->born++;births--;
        }
        if(p->kind!=1)continue;
        double old=p->y, drag=.75*(.84+.06*ROOT(f->mu[k]))/(.5*p->d);
        // Sample faster and slower plumes, symmetric about mean drift.
        double drift=f->drift[k]*(.25+1.5*((mixId((unsigned)p->id)>>8)&255)/255.);
        double vx=u,vy=0;
        if(enabled&&sub>=0)localBead(f,k,p,ds,h,&vx,&vy);
        drift=pos(drift+vy);
        double rv=pos(p->v-drift);
        p->v=drift+(rv+ds*GRAV/.5)/(1+ds*drag*rv);
        p->x=clamp(p->x+ds*vx,0,NX*DX);
        p->y+=p->v*ds;p->life+=ds;
        double pr=f->p*1000+f->rho[k]*(1-f->alpha[k])*GRAV*pos(h-p->y);
        p->d*=1+f->rho[k]*(1-f->alpha[k])*GRAV*(mini(p->y,h)-mini(old,h))/(3*pr);
        if(p->y+.5*p->d>=h){
            p->kind=2;p->life=0;p->y=h;f->burst++;
            if(sub>=0&&h>.0001){
                disturb(sub,p);
                if(enabled)district[f-hydro.tr].impact++;
            }
        }
    }
    f->decimated+=births;
    for(int a=0;a<MAXB;a++)if(b[a].kind==1){
        Bead *p=b+a;
        for(int m=a+1;m<MAXB;m++)if(b[m].kind==1){
            Bead *z=b+m;
            double dx=p->x-z->x,dy=p->y-z->y,dz=p->z-z->z,r=.5*(p->d+z->d);
            if(dx*dx+dy*dy+dz*dz>r*r)continue;
            double vp=cube(p->d),vz=cube(z->d),w=vz/(vp+vz);
            p->x+=w*(z->x-p->x);p->y+=w*(z->y-p->y);p->z+=w*(z->z-p->z);
            p->v+=w*(z->v-p->v);p->d=root3(vp+vz);
            z->kind=0;f->merged++;
        }
    }
}

// Binary breakup in a sheared plume. Daughter volumes sum to the parent.
static void breakUp(Channel *f,int k){
    District *s=&district[f-hydro.tr];
    for(int i=0;i<MAXB;i++){
        Bead *p=&f->bead[k][i];
        if(p->kind!=1||p->d<1.23*f->diam[k])continue;
        Node *c=&s->plane[spot(p->x,p->z)];
        double slip=.23*__builtin_fabs(p->v-f->drift[k])+__builtin_fabs(c->curl)*p->d+s->metrics[4];
        double we=f->rho[k]*p->d*slip*slip/f->sigma[k];
        if(we<4)continue;
        for(int m=0;m<MAXB;m++){
            Bead *b=&f->bead[k][m];
            if(b->kind)continue;
            p->d*=.7937005259841;
            *b=*p;b->id=++f->serial;
            p->z-=.54*p->d;b->z+=.54*b->d;
            s->split++;break;
        }
    }
}
// Use moments from all live bubble samples (including merged beads).
// The filtered Sauter diameter controls the next contact calculation.
static void moment(Channel *f,int k,double dt){
    double a=0,v=0;
    for(int j=0;j<MAXB;j++){
        Bead *p=&f->bead[k][j];
        if(p->kind==1){a+=p->d*p->d;v+=cube(p->d);}
    }
    double d=a>0?v/a:f->diam[k];
    f->d32[k]+=(d-f->d32[k])*(1-exp(-dt/.55));
}
