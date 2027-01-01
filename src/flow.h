// Educational cross-flow model. SI except for kPa in the VLE interface.
// Six equal control volumes in flow order. Molar volume and liquid density
// are reference values, not a composition-dependent equation of state.
#define NX 6
#define DX .0225
#define WIDTH .12
#define VM 4.5e-5
#define RHO 940.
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
    double u[NX],boil[NX],split[NX],q[NX],seed[NX],travel[NX];
    double drop,p,heat,transfer[NC],latent,born,merged,burst,decimated;
    Bead bead[NX][MAXB];
    unsigned serial;
} Channel;
// Only the selected tray retains substep visuals for slow-motion playback.
static struct { int j; Bead samples[11][NX][MAXB]; } watch;
void observe(int j){watch.j=(j>=1&&j<=10)?j:0;}
double *sample(int k){return (double*)watch.samples[k>=0&&k<=10?k:0];}
static struct {int active;Channel tr[NS];double detail[NS][NSLOT];} hydro;
static double depth(const Parcel *a){return sum(a->n)*(VM/AREA);}
static double pos(double x){return x>0?x:0;}
static double mini(double x,double y){return x<y?x:y;}
static double cube(double x){return x*x*x;}
static double root3(double v){
    double x=.0032;
    for(int i=0;i<6;i++) x=(2*x+v/(x*x))/3;
    return x;
}
void flow_mode(int enabled){
    if(lab.clock==0)hydro.active=enabled!=0;
}
double *details(void){return hydro.detail[0];}
double *bubbles(int j){return (double*)hydro.tr[j].bead;}
static void reset_flow(void){
    memset(&hydro,0,sizeof hydro);memset(&watch,0,sizeof watch);
    for(int j=0;j<NS;j++){
        hydro.tr[j].p=P;
        EACHX(k)hydro.tr[j].boil[k]=370;
    }
}
// Staggered depth-averaged momentum. Donor-cell fluxes carry species and H.
// Each interface sends the same packet that the next volume receives.
static void horizontal(Channel *f, double ds, Parcel *drain){
    double h[NX],next[NX],flux[NX];
    EACHX(i)h[i]=depth(&f->c[i]);
    for(int i=0;i<NX-1;i++){
        double u=f->u[i];
        double up=u>=0?(i?f->u[i-1]:0):f->u[i+1];
        double acc=GRAV*(h[i]-h[i+1])/DX-u*(u>=0?u-up:up-u)/DX;
        u=(u+acc*ds)/(1+7*ds);
        int donor=i+(u<0);
        if(h[donor]<1e-10)u=0;
        next[i]=clamp(u,-.42*DX/ds,.42*DX/ds);
        flux[i]=next[i]*h[donor]*WIDTH/VM;
    }
    // Rectangular free overflow. Pressure at the gas side opposes drainage.
    double head=pos(h[NX-1]-CREST);
    double avail=clamp(1-f->drop/(RHO*GRAV*.3065625),0,1);
    flux[NX-1]=mini(.42*sum(f->c[NX-1].n)/ds,1.84*.088*head*ROOT(head*avail)/VM);
    next[NX-1]=h[NX-1]>0?flux[NX-1]*VM/(WIDTH*h[NX-1]):0;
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
        double e=mini(na,nb)*.6*ds;
        Parcel diff={0};
        mix(&diff,a,e/na);mix(&diff,b,-e/nb);
        mix(a,&diff,-1);mix(b,&diff,1);
    }
}
// Gas plenum pressure drop and local gas allocation (orifices in parallel).
// The specified molar flow determines required head, not vice versa.
static void holes(Channel *f,const Parcel *gas,double dt){
    const double ng=sum(gas->n);
    f->drop=0;
    EACHX(i){ f->q[i]=0;f->split[i]=1./NX; }
    if(ng<1e-12)return;
    double t=REF+(gas->h-dot(gas->n,HV))/dot(gas->n,CP);
    double vol=ng*8.314462618*t/(1000*f->p),rho=dot(gas->n,MW)/vol;
    double need=(vol/dt)/(CD*OPEN/NX)*ROOT(.5*rho);
    double head[NX],lo=0,hi=0,total=0;
    EACHX(i){
        head[i]=RHO*GRAV*depth(&f->c[i]);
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
static double departure(void){
    // Capillary holding force equals buoyancy. Tube diameter 1.30 mm.
    return root3(6*.036*.00130/(GRAV*RHO));
}
// Representative bubbles. They sample the vapor flux and are never counted
// a second time as material inventory. Coordinates are in the clear layer.
static void disperse(Channel *f,int k,double ds,double diameter){
    Bead *b=f->bead[k];
    const double h=depth(&f->c[k]);
    double u=(f->u[k]+(k?f->u[k-1]:f->u[k]))*.5;
    if(h>.0002)f->seed[k]+=ds*f->q[k]/(2400*.523598775598*cube(diameter));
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
            unsigned hole=(id*2654435761u)>>29;
            p->x=DX*(k+.35+.3*(hole&1));p->z=((hole>>1)-1.5)*.023;
            p->v=0;p->y=0;p->life=0;p->kind=1;p->d=diameter;p->id=id;
            f->born++;births--;
        }
        if(p->kind!=1)continue;
        double old=p->y, drag=.75*.9/(.5*p->d);
        p->v=(p->v+ds*GRAV/.5)/(1+ds*drag*p->v);
        p->x=clamp(p->x+ds*u,0,NX*DX);
        p->y+=p->v*ds;p->life+=ds;
        double pr=f->p*1000+RHO*GRAV*pos(h-p->y);
        p->d*=1+RHO*GRAV*(mini(p->y,h)-mini(old,h))/(3*pr);
        if(p->y+.5*p->d>=h){
            p->kind=2;p->life=0;p->y=h;f->burst++;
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
