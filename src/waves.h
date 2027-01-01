// One-way free-surface perturbations in metres, over the six tray cells.
// Square cells, zero normal flux at walls and dry edges. Each tray stores
// its own velocity and the height samples needed to interpolate one step.
#define WX (3*NX)
#define WZ 16
#define WG (WX*WZ)
#define DSURF .0075
typedef struct {
    float eta[11][WG],v[WG];
    double inlet;
} Wave;
static Wave sea[NS];
static float impulses[13][WG]; // shared scratch, consumed before the next tray
float *waves(int j,int i){
    return sea[j>0&&j<NS?j:0].eta[i>=0&&i<=10?i:10];
}
static void disturb(int u,Bead *p){
    int x=(int)clamp(p->x/DSURF,0,WX-1);
    int z=(int)clamp((p->z+.5*WIDTH)/DSURF,0,WZ-1);
    // Local collapse impulse, limited to a fraction of the impact speed.
    float v=(float)mini(.08,.09*mini(.5,p->v)*p->d/.003);
    float *a=&impulses[u][x*WZ+z];
    *a-=v;
    a[x? -WZ:0]+=.25f*v;
    a[x+1<WX? WZ:0]+=.25f*v;
    a[z? -1:0]+=.25f*v;
    a[z+1<WZ? 1:0]+=.25f*v;
}
static void ripple(int j,Channel *f,int steps,double ds,double lin){
    Wave *s=&sea[j];
    float c2[NX],damp[NX],limit[NX];
    const double k=157.07963267949; // representative wavelength 40 mm
    double total=0;
    EACHX(i){
        double h=froth(f,i),a=exp(-2*k*h);
        double phase2=(GRAV/k+f->sigma[i]*k/f->rho[i])*(1-a)/(1+a);
        c2[i]=(float)(ds*phase2/(DSURF*DSURF));
        damp[i]=(float)(1/(1+ds*(10+2*k*k*.001*f->mu[i]/f->rho[i])));
        limit[i]=h>.0001?(float)mini(.003,.28*h):0;
        total+=limit[i]*3*WZ;
    }
    // Change of incoming jet velocity per receiving area drives the inlet.
    double q=lin*f->vm[0]/(4*DSURF*DSURF);
    double kick=clamp(s->inlet-q,-.18,.18);
    for(int z=8;z<12;z++)impulses[0][z]+=(float)kick;
    s->inlet=q;
    if(!total){
        memset(s,0,sizeof *s);
        memset(impulses,0,steps*sizeof impulses[0]);
        return;
    }
    memcpy(s->eta[0],s->eta[10],sizeof s->eta[0]);
    for(int u=0;u<steps;u++){
        float *h=s->eta[u<10?u:10],*next=s->eta[u<10?u+1:10];
        double sum=0;
        for(int x=0;x<WX;x++){
            int i=x/3;
            int l=x&&limit[(x-1)/3]?WZ:0,r=x+1<WX&&limit[(x+1)/3]?WZ:0;
            for(int z=0;z<WZ;z++){
                int a=x*WZ+z;
                float lap=h[a-l]+h[a+r]+h[a-(z>0)]+h[a+(z<WZ-1)]-4*h[a];
                s->v[a]=limit[i]?damp[i]*(s->v[a]+impulses[u][a]+c2[i]*lap):0;
                impulses[u][a]=0;
            }
        }
        // Project the height onto the zero-volume subspace. Limit the
        // perturbation even at an advancing dry front, without changing mass.
        for(int a=0;a<WG;a++){
            float cap=limit[a/(3*WZ)];
            next[a]=(float)clamp(h[a]+ds*s->v[a],-.5*cap,.5*cap);
            sum+=next[a];
        }
        float mean=(float)(sum/total);
        for(int a=0;a<WG;a++)next[a]-=mean*limit[a/(3*WZ)];
    }
    if(steps<10)memcpy(s->eta[10],s->eta[steps],sizeof s->eta[10]);
}
