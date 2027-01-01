// Two-scale solver. SI; x follows cross-flow, z is transverse, y is up.
// The six inventories remain authoritative. The fields resolve deviations
// and exchange coefficients; integrating them again would double count mass.
#define FX 36
#define FZ 32
#define NF (FX*FZ)
#define DXF .00375f
#define BOX 8
#define NY 10
#define N3 (BOX*BOX*NY)
#define SQUARE .018f
#define PATCH 3
#define CENX .07875f
#define CENZ .0115f
#define FEX(name) __attribute__((export_name(#name)))
typedef struct {
    float u,v,w,p,a,t,x[NC],eta,curl,area;
} Node;
typedef struct {
    Node plane[NF],box[N3];
    float metrics[32];
    double gain[NX],mixing[NX],drain,elapsed;
    double heat[NX],flux[NX][NC],tg;
    double split,impact;
} District;
static District district[NS];

static Node nextNode[NF];
static float potential[NF],forcing[NF],diagonal[NF],pulse[NS][NF];
typedef struct { int l,r,b,f,d,t; } Faces;
static Faces xy[NF],xyz[N3];
static float plume[N3],jet[NF];
static void neighbors(Faces *g,int nx,int nz,int ny){
    int s=nx*nz;
    for(int y=0;y<ny;y++)for(int x=0;x<nx;x++)for(int z=0;z<nz;z++){
        int i=y*s+x*nz+z;
        g[i]=(Faces){i-(x?nz:0),i+(x+1<nx?nz:0),i-(z>0),i+(z+1<nz),i-(y?s:0),i+(y+1<ny?s:0)};
    }
}
static void fieldReset(void){
    enabled=0;tabulate();
    memset(district,0,sizeof district);
    memset(pulse,0,sizeof pulse);
    neighbors(xy,FX,FZ,1);neighbors(xyz,BOX,BOX,NY);
    for(int j=1;j<LAST;j++){
        district[j].drain=1;
        EACHX(k)district[j].gain[k]=district[j].mixing[k]=1;
    }
    // Both the deck model and the patch use the same physical hole layout.
    for(int i=0;i<NF;i++){
        double x=(i/FZ+.5)*DXF,z=(i%FZ+.5)*DXF-.06;
        double d=1;
        for(int n=0;n<8;n++){
            double a=x-DX*(i/(6*FZ)+.35+.3*(n&1)),b=z-((n>>1)-1.5)*.023;
            d=mini(d,a*a+b*b);
        }
        jet[i]=(float)exp(-d/.000029);
    }
    for(int i=0;i<N3;i++){
        double x=((i/BOX)%BOX+.5-BOX*.5)*SQUARE/BOX;
        double z=(i%BOX+.5-BOX*.5)*SQUARE/BOX;
        double d=__builtin_fabs(x)-.15*DX;
        plume[i]=(float)exp(-(d*d+z*z)/.0000065);
    }
}
FEX(cfd_mode) void cfd_mode(int on){if(!lab.clock)enabled=on&&hydro.active;}
FEX(field2) Node *field2(int j){return district[j>0&&j<LAST?j:0].plane;}
FEX(field3) Node *field3(int j){return district[j>0&&j<LAST?j:0].box;}
FEX(measures) float *measures(int j){return district[j>0&&j<LAST?j:0].metrics;}
static inline float cut(float v,float a,float b){return v<a?a:v>b?b:v;}
static inline float ab(float v){return __builtin_fabsf(v);}
static inline float sq(float v){return v*v;}
static inline float rootf(float v){return __builtin_sqrtf(v);}
static inline float relaxf(float a,float b,float t){return a+(b-a)*t;}
static inline int spot(double x,double z){
    return (int)clamp(x/DXF,0,FX-1)*FZ+(int)clamp((z+.06)/DXF,0,FZ-1);
}
static inline int voxel(double x,double z,double y,double h){
    int X=(int)clamp(((x-CENX)/SQUARE+.5)*BOX,0,BOX-1);
    int Z=(int)clamp(((z-CENZ)/SQUARE+.5)*BOX,0,BOX-1);
    return (int)clamp(y/h*NY,0,NY-1)*BOX*BOX+X*BOX+Z;
}
static inline int within(double x,double z){
    return __builtin_fabs(x-CENX)<SQUARE*.5&&__builtin_fabs(z-CENZ)<SQUARE*.5;
}
// Local implicit donor-cell sweep. The transported variables share
// a convex stencil: momentum, gas fraction, temperature and compositions.
static inline Node sweep(Node *a,int i,Faces g,float dt_dx,float dt_dy,float diffusion,float ratio,float slip){
    Node *o=a+i;
    float U=o->u*dt_dx,V=o->v*dt_dx,W=(o->w+slip)*dt_dy;
    float l=diffusion+(U>0?U:0),r=diffusion+(U<0?-U:0);
    float b=diffusion+(V>0?V:0),f=diffusion+(V<0?-V:0);
    float d=diffusion*ratio+(W>0?W:0),t=diffusion*ratio+(W<0?-W:0);
    float den=1/(1+l+r+b+f+d+t);
    Node n={0};
#define ADV(q) n.q=(o->q+l*a[g.l].q+r*a[g.r].q+b*a[g.b].q+f*a[g.f].q+d*a[g.d].q+t*a[g.t].q)*den
    ADV(u);ADV(v);ADV(w);ADV(t);ADV(a);
    EACH(c){ADV(x[c]);}
#undef ADV
    n.eta=o->eta;
    return n;
}
// Project provisional face velocities on the embedded grid. For the
// free surface the added diagonal is 1/(g H dt^2); in the box it is zero.
// The unknown is the time-integrated kinematic pressure divided by dx.
static void project(Node *a,Faces *g,int size,float ry,int iterations){
    float zz=ry*ry;
    for(int n=0;n<iterations;n++){
        for(int i=0;i<size;i++){
            Faces q=g[i];
            float h=potential[q.l]+potential[q.r]+potential[q.f]+potential[q.b]+zz*(potential[q.t]+potential[q.d]);
            float next=(h+forcing[i])*diagonal[i];
            potential[i]=ry?next+.42f*(next-potential[i]):next;
        }
    }
    for(int i=0;i<size;i++){
        Faces q=g[i];Node *n=&a[i];
        n->u+=potential[i]-potential[q.r];
        n->v+=potential[i]-potential[q.f];
        if(ry)n->w+=ry*(potential[i]-potential[q.t]);
    }
}
static void variables(Node *n,Parcel *l){
    double total=sum(l->n);
    if(total>1e-10){
        n->t=temp(l);
        EACH(c)n->x[c]=l->n[c]/total;
    }
}
static inline void transfer(Node *n,Node *base,float k,float relax,float dt,float heat,const double *flux,float mol){
    float sum=0;
    n->t=cut(relaxf(n->t,base->t,relax)+cut(k*dt*heat,-2,2),285,505);
    EACH(c){
        n->x[c]=cut(relaxf(n->x[c],base->x[c],relax)-k*dt*(float)flux[c]/mol,0,1);
        sum+=n->x[c];
    }
    EACH(c)n->x[c]=sum>1e-6f?n->x[c]/sum:base->x[c];
}
// Pressure-constrained shallow-water perturbations about the section
// fluxes. A localized inlet, real bubble impulses and the weir drive recirculation.
static void planeStep(int j,Channel *f,District *s,Parcel *in,float dt){
    Node *a=s->plane,*n=nextNode,base[NX]={0},feed={0};
    float h[NX],visc[NX],hold[NX],heat[NX],inv[NX],u[NX];
    float scale=dt/DXF,src=sum(in->n)*f->vm[0]/lab.dt;
    variables(&feed,in);
    EACHX(k){
        Parcel *p=f->c+k;
        variables(base+k,p);
        h[k]=depth(f,k);
        hold[k]=sum(p->n)+1e-6;
        heat[k]=s->heat[k]/(dot(p->n,CP)+1e-5);
        visc[k]=.001*f->mu[k]/f->rho[k];
        inv[k]=1/(9.81f*cut(h[k],.0001f,.05f)*scale*scale);
        u[k]=.5f*(f->u[k]+(k?f->u[k-1]:f->u[k]));
    }
    for(int i=0;i<NF;i++){
        int k=i/(6*FZ);
        if(h[k]<.00001f){n[i]=(Node){0};continue;}
        Faces g=xy[i];
        if(!a[i].t)a[i]=base[k];
        if(!a[g.l].t)g.l=i;
        if(!a[g.r].t)g.r=i;
        if(!a[g.f].t)g.f=i;
        if(!a[g.b].t)g.b=i;
        float strain=ab(a[g.r].u-a[g.l].u)+ab(a[g.f].v-a[g.b].v)+ab(a[g.f].u-a[g.b].u);
        float eddy=.0289f*DXF*.5f*strain+.00075f*f->alpha[k]*f->d32[k]/.003;
        eddy=cut(eddy,0,.000055f);
        Node b=sweep(a,i,g,scale,0,(visc[k]+eddy)*scale/DXF,0,0);
        if(b.t<250)b=base[k];
        float z=(i%FZ+.5f)*DXF-.06f;
        float inlet=0;
        if(i<3*FZ&&src>0){
            inlet=cut(1-ab(z-.012f)/.023f,0,1)*cut(src/(.032f*h[0]),0,.32f);
            if(feed.t){
                float refill=cut(inlet*scale/3,0,.95f);
                b.t=relaxf(b.t,feed.t,refill);
                EACH(c)b.x[c]=relaxf(b.x[c],feed.x[c],refill);
            }
        }
        float gas=f->alpha[k],impact=pulse[j][i];
        b.a=cut(relaxf(b.a,gas*(.8f+.73f*jet[i]),dt/(.04f+dt))+.025f*impact,0,.96f);
        transfer(&b,base+k,jet[i]-.23f,dt/(.18f+dt),dt,heat[k],s->flux[k],hold[k]);
        float dx=(a[g.r].a-a[g.l].a),dz=(a[g.f].a-a[g.b].a);
        float plumeHead=9.81f*h[k]*.19f*scale;
        float weir=i/FZ>32?cut(1-ab(z-.012f)/.044f,0,1):0;
        float damp=dt*(6+2*rootf(f->mu[k]));
        float wake=cut(impact*.003f,0,.06f);
        b.u=(b.u+damp*u[k]+.28f*inlet+.12f*weir*f->u[5]-plumeHead*dx+wake)/(1+damp);
        b.v=(b.v+.24f*inlet*(z-.012f)/.023f-plumeHead*dz-.2f*weir*z*scale*f->u[5])/(1+damp);
        b.u=g.r==i||h[g.r/(6*FZ)]<.00001f?0:cut(b.u,-.20f,.32f);
        b.v=g.f==i?0:cut(b.v,-.18f,.18f);
        b.w=0;
        b.area=6*b.a/(float)f->d32[k];
        n[i]=b;
    }
    for(int i=0;i<NF;i++){
        int k=i/(6*FZ);Faces g=xy[i];
        // Section means are imposed after solving for depth fluctuations.
        float du=n[i].u-(g.l==i?0:n[g.l].u);
        float dv=n[i].v-(g.b==i?0:n[g.b].v);
        float rest=9.81f*scale*n[i].eta;
        forcing[i]=inv[k]*rest-du-dv;
        diagonal[i]=n[i].t?1/(4+inv[k]):0;
        potential[i]=rest;
    }
    project(n,xy,NF,0,7);
    float rms=0,swirl=0,spill=0;int wet=0;
    EACHX(k){
        int start=k*6*FZ,end=start+6*FZ;
        float mean=0,variance=0,mt=0,mx[NC]={0},mu=0;
        if(!base[k].t||h[k]<.00001f){
            for(int i=start;i<end;i++)a[i]=(Node){0};
            s->mixing[k]=1;continue;
        }
        for(int i=start;i<end;i++){
            mean+=potential[i];mt+=n[i].t;mu+=n[i].u;
            EACH(c)mx[c]+=n[i].x[c];
        }
        mean/=6*FZ;mt/=6*FZ;mu/=6*FZ;
        EACH(c)mx[c]/=6*FZ;
        for(int i=start;i<end;i++){
            Faces g=xy[i];Node b=n[i];
            b.u=cut(b.u+u[k]-mu,-.3f,.35f);
            b.v=cut(b.v,-.25f,.25f);
            b.t=cut(b.t+base[k].t-mt,285,505);
            float norm=0;
            EACH(c){b.x[c]=cut(b.x[c]+base[k].x[c]-mx[c],0,1);norm+=b.x[c];}
            EACH(c)b.x[c]/=norm;
            b.eta=cut((potential[i]-mean)/(9.81f*scale),-.25f*h[k],.25f*h[k]);
            b.p=f->rho[k]*9.81f*b.eta;
            b.curl=(n[g.r].v-n[g.l].v-n[g.f].u+n[g.b].u)*(.5f/DXF);
            variance+=sq(b.u-u[k])+sq(b.v);
            rms+=sq(b.u)+sq(b.v);swirl+=ab(b.curl);wet++;
            if(i>=NF-FZ)spill+=b.eta*b.eta;
            a[i]=b;
        }
        s->mixing[k]=1+cut(rootf(variance/(6*FZ))/.2f,0,.35f);
    }
    s->drain=1+cut(.375f*spill/(FZ*sq(cut(h[5]-.0056f,.001f,.05f))),0,.04f);
    s->metrics[0]=wet?rootf(rms/wet):0;s->metrics[1]=wet?swirl/wet:0;
    s->metrics[2]=s->drain;
    for(int i=0;i<NF;i++)pulse[j][i]=0;
}

// Local drift-flux box: mean liquid transport from the parent plane,
// pressure projection of the recirculating velocity, open gas inlet/outlet.
// Gas is an Eulerian volume fraction, not a second inventory of moles.
static void boxStep(District *s,Channel *f,float dt){
    const int k=PATCH;
    Node *a=s->box,*n=nextNode,base={0};
    variables(&base,&f->c[k]);
    float H=froth(f,k),rho=f->rho[k],sigma=f->sigma[k],alpha=f->alpha[k];
    float *r=s->metrics;
    r[3]=H;
    if(H<.0002f||!base.t){
        memset(a,0,sizeof s->box);
        for(int i=4;i<=12;i++)r[i]=0;
        return;
    }
    const float dx=SQUARE/BOX,dy=cut(H,.004f,.08f)/NY,ry=dx/dy;
    float cross=s->plane[spot(CENX,CENZ)].u;
    float lateral=s->plane[spot(CENX,CENZ)].v;
    float u0=rootf(9.81f*f->d32[k]),visc=.001f*f->mu[k]/rho;
    float slip=cut(u0,0,.24f);
    float mol=sum(f->c[k].n)+1.e-6f;
    float thermal=s->heat[k]/(dot(f->c[k].n,CP)+1e-5);
    // Bound the forcing increment and use shorter transported substeps at
    // high gas loading. Upwind weights include the implicit local diagonal.
    int steps=dt>.028f&&alpha>.16f?2:1;
    float ds=dt/steps,scale=ds/dx;
    float initial=0,residual=0,activity=0,area=0,mix=0,peak=0,phi=0;
    if(!a[0].t)for(int i=0;i<N3;i++){a[i]=base;a[i].u=cross;a[i].v=lateral;}
    for(int sub=0;sub<steps;sub++){
        for(int i=0;i<N3;i++){
            Faces g=xyz[i];
            float grad=ab(a[g.r].w-a[g.l].w)+ab(a[g.f].w-a[g.b].w)+ry*ab(a[g.t].u-a[g.d].u);
            float nu=visc+.01445f*dx*grad+.000031f*alpha;
            Node b=sweep(a,i,g,scale,ds/dy,nu*scale/dx,ry*ry,0);
            if(b.t<250)b=base;
            float rz=slip*ds/dy;
            float source=g.d==i?cut(alpha*(.58f+2.05f*plume[i]),0,.98f):a[g.d].a;
            b.a=cut((b.a+rz*source+.24f*alpha)/(1+rz+.24f),0,.98f);
            // Buoyancy of void-fraction fluctuations and capillary
            // resistance to plume deformation at the bubble length scale.
            float gradX=(a[g.r].a-a[g.l].a)*.5f,gradZ=(a[g.f].a-a[g.b].a)*.5f;
            float gradY=(a[g.t].a-a[g.d].a)*.5f*ry;
            float tension=2*sigma/(rho*(float)f->d32[k]);
            float jet=plume[i]*alpha/(1+.45f*(i/(BOX*BOX)));
            float tau=.035f+.015f*(1-alpha),drag=ds/tau;
            float lift=(b.a-alpha)*9.81f+jet*5;
            b.u=(b.u-cross-tension*scale*gradX)/(1+drag);
            b.v=(b.v-lateral-tension*scale*gradZ)/(1+drag);
            b.w=(b.w+ds*lift-tension*scale*gradY)/(1+drag);
            if(g.r==i)b.u=0;
            if(g.f==i)b.v=0;
            if(g.t==i)b.w=0;
            float da=rootf(sq(gradX)+sq(gradZ)+sq(gradY))/dx;
            b.area=6*b.a/f->d32[k]+da;
            float weight=cut((b.a-alpha)+.001f*da,-.7f,.7f);
            transfer(&b,&base,weight,ds/(.07f+ds),ds,thermal,s->flux[k],mol);
            n[i]=b;
        }
        initial=residual=0;
        for(int i=0;i<N3;i++){
            Faces q=xyz[i];
            float div=n[i].u-(q.l==i?0:n[q.l].u)+n[i].v-(q.b==i?0:n[q.b].v)+ry*(n[i].w-(q.d==i?0:n[q.d].w));
            forcing[i]=-div;
            diagonal[i]=1/(4+2*ry*ry);
            potential[i]=0;
            initial+=div*div;
        }
        project(n,xyz,N3,ry,9);
        activity=area=mix=peak=phi=0;
        float meanP=0;
        for(int i=0;i<N3;i++)meanP+=potential[i];
        meanP/=N3;
        for(int i=0;i<N3;i++){
            Faces q=xyz[i];Node b=n[i];
            float div=b.u-(q.l==i?0:n[q.l].u)+b.v-(q.b==i?0:n[q.b].v)+ry*(b.w-(q.d==i?0:n[q.d].w));
            residual+=div*div;
            b.p=(potential[i]-meanP)*rho/scale;
            b.curl=.5f*(n[q.r].w-n[q.l].w-ry*(n[q.t].u-n[q.d].u))/dx;
            float e=sq(b.u)+sq(b.v)+sq(b.w);
            activity+=e;area+=b.area;mix+=b.a*(1-b.a);phi+=b.a;
            if(ab(b.w)>peak)peak=ab(b.w);
            b.u+=cross;b.v+=lateral;
            a[i]=b;
        }
    }
    r[4]=rootf(activity/N3);r[5]=area/N3;r[6]=phi/N3;r[7]=peak;
    r[8]=rootf(initial/N3)/dx;r[9]=rootf(residual/N3)/dx;r[10]=mix/N3;
    r[11]=steps;r[12]=cross;
}
static void advanceField(int j,Channel *f,Parcel *in,double dt){
    District *s=district+j;
    s->elapsed+=dt;
    // Fixed cadence independent of the camera, device and playback speed.
    if(s->elapsed<.0499999&&dt<=.05)return;
    float delta=s->elapsed;s->elapsed=0;
    planeStep(j,f,s,in,delta);
    boxStep(s,f,delta);
    float *r=s->metrics;
    float ratio=r[4]/rootf(9.81f*(float)f->d32[PATCH]);
    float a0=6*f->alpha[PATCH]/f->d32[PATCH];
    float gradient=a0>1?cut(r[5]/a0-1,-.4f,.4f):0;
    EACHX(k){
        // Area is already accounted for by d32. Only apply a bounded
        // velocity/area correction to transfer rates, never to inventory.
        double contact=f->q[k]>0&&depth(f,k)>.0001?1+mini(.065,.09*(s->mixing[k]-1)+
            (k==PATCH?.12:.045)*(ratio+.3*gradient)):1;
        s->gain[k]+=(contact-s->gain[k])*delta/(.2+delta);
        r[16+k]=s->gain[k];r[22+k]=s->mixing[k];
    }
    r[13]=s->split;r[14]=s->impact;r[15]+=1;
    r[28]=s->heat[PATCH];r[29]=s->flux[PATCH][1];r[30]=s->tg;
}
static void localBead(Channel *f,int k,Bead *p,double ds,double h,double *u,double *rise){
    int j=f-hydro.tr;
    District *s=&district[j];
    int idx=spot(p->x,p->z);
    Node a=s->plane[idx];
    if(!a.t)return;
    *u=a.u;
    if(k==PATCH&&within(p->x,p->z)&&h>.0002){
        Node b=s->box[voxel(p->x,p->z,p->y,h)];
        if(b.t){*u=b.u;a.v=b.v;*rise=b.w;}
    }
    p->z=clamp(p->z+ds*a.v,-.051,.051);
    pulse[j][idx]+=(float)mini(2,p->v)*p->d/.003;
}
