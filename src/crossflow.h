#include "films.h"
// Interphase exchange in each control volume. Vapor sensible heat goes
// to the liquid with opposite signs. The contacted fraction flashes at the
// local mean pressure. Remaining gas carries its new sensible heat onward.
static Parcel across(int j, Parcel liquid, Parcel gas,double dt,Parcel *down,Parcel *rain,Parcel *mist,Parcel *arrived){
    Tray *s=&lab.s[j];
    Channel *f=&hydro.tr[j];
    District *cf=district+j;
    Parcel outgas={0};
    Parcel incoming=gas;
    warmMetal(j,dt);wallDew(j,&gas,dt);
    EACHX(i)mix(f->c+i,arrived+i,1);
    EACHX(k)properties(f,k,&liquid);
    double n=sum(gas.n),cap=dot(gas.n,CP);
    double tg=n>1e-12?REF+(gas.h-dot(gas.n,HV))/cap:REF;
    cf->tg=tg;
    int steps=(int)(dt/.005+.999999);
    double ds=dt/steps;
    // Avoid putting a whole macro step of inflow at the inlet as a depth discontinuity.
    for(int u=0;u<steps;u++){
        mix(&f->c[0],&liquid,ds/dt);
        horizontal(f,ds,down);
    }
    // Damped plenum response. Individual packets must not change the pressure
    // and hence the boiling point of the entire tower instantaneously.
    EACHX(k)properties(f,k,0);
    double previous=f->drop;
    holes(f,&gas,dt);
    if(sum(gas.n)<1e-7*dt)f->drop=0;
    double loading=sum(gas.n)/dt;
    double target=f->drop*loading/(.01+loading);
    f->drop=previous+(target-previous)*(1-exp(-dt/.40));
    aerate(f,dt);
    f->heat=f->latent=0;
    double meanEff=0;
    EACHX(k){
        carry(f,k,dt,rain,mist);
        Parcel *l=&f->c[k],g={0};
        mix(&g,&gas,f->split[k]);
        double cg=cap*f->split[k],cl=dot(l->n,CP);
        double entry=departure(f,k),slip=ROOT(4*GRAV*entry/(3*(.84+.06*ROOT(f->mu[k]))));
        f->diam[k]=entry;
        if(f->d32[k]<=0)f->d32[k]=entry;
        double jg=f->q[k]/AREA;
        f->drift[k]=pos(jg/clamp(f->alpha[k],.25,1)-slip);
        double area=6*f->alpha[k]*froth(f,k)*AREA/f->d32[k];
        f->interface[k]=area;
        double gain=enabled?cf->gain[k]:1;
        cf->heat[k]=0;
        double eff=f->q[k]>0?1-exp(-.080*gain*area/f->q[k]):0;
        meanEff+=f->split[k]*eff;
        if(cl>1e-9&&cg>1e-9){
            double ceq=cg*cl/(cg+cl);
            double U=250*gain*ROOT(.0032/f->d32[k])*ROOT(.75/f->mu[k]);
            double q=ceq*(tg-temp(l))*(1-exp(-U*area*dt/ceq));
            g.h-=q;l->h+=q;f->heat+=q/dt;cf->heat[k]=q/dt;
        }
        Tray *a=s;
        a->boil=f->boil[k];a->liq=*l;
        Parcel v=contact(a,g,j,dt,f->p+.0005*f->drop,eff);
        f->boil[k]=a->boil;*l=a->liq;
        films(f,k,l,&g,&v);
        EACH(i)cf->flux[k][i]=(v.n[i]-g.n[i])/dt;
        mix(&outgas,&v,1);
        properties(f,k,0);
        for(int u=0;u<steps;u++){
            if((watch.all||watch.j==j)&&u<10)memcpy(watch.frames[j-1][u][k],f->bead[k],sizeof f->bead[k]);
            disperse(f,k,ds,entry,u);
            if(enabled)breakUp(f,k);
        }
        moment(f,k,dt);
        if((watch.all||watch.j==j)&&steps<=10)memcpy(watch.frames[j-1][steps][k],f->bead[k],sizeof f->bead[k]);
    }
    if(enabled)advanceField(j,f,&liquid,dt);
    ripple(j,f,steps,ds,sum(liquid.n)/dt);
    EACH(i)f->transfer[i]=(outgas.n[i]-incoming.n[i])/dt;
    f->latent=-dot(f->transfer,HV);
    s->liq=(Parcel){0};
    EACHX(k)mix(&s->liq,&f->c[k],1);
    hydro.detail[j][9]=meanEff;
    return outgas;
}
static void flow_snapshot(int j,double *a){
    Channel *f=hydro.tr+j;
    double *r=hydro.detail[j];
    a[21]=f->p;a[22]=f->drop;a[23]=f->heat*.001;
    r[0]=f->p;r[1]=f->drop;r[2]=f->heat;r[3]=f->latent;
    r[4]=f->born;r[5]=f->merged;r[6]=f->burst;r[7]=f->decimated;
    for(int i=112;i<128;i++)r[i]=0;
    r[118]=f->load;r[119]=f->wall;r[120]=f->deck;r[121]=f->cond;
    r[125]=f->metalQ;r[126]=lab.dt?f->loss/lab.dt:0;
    int wet=0;
    r[8]=0;r[10]=0;r[11]=0;r[15]=0;
    EACH(i)r[12+i]=f->transfer[i];
    EACHX(k){
        const Parcel *l=f->c+k;
        double *c=r+16+16*k;
        c[0]=depth(f,k);c[1]=sum(l->n)>1e-10?temp(l):0;
        c[2]=f->u[k];c[3]=f->travel[k];c[4]=f->q[k];c[5]=f->split[k];
        norm(c+6,l);
        c[9]=f->p+f->rho[k]*GRAV*c[0]*.001;
        c[10]=froth(f,k);c[11]=f->alpha[k];c[12]=f->d32[k];
        c[13]=f->interface[k];c[14]=f->weep[k];c[15]=f->spray[k];
        r[112]+=c[10]/NX;r[115]+=c[13];r[116]+=c[14];r[117]+=c[15];
        if(c[0]>1.e-7){
            wet++;r[114]+=c[12];r[122]+=f->rho[k];r[123]+=f->mu[k];r[124]+=f->sigma[k];
        }
        r[8]+=c[0]/NX;
        r[10]+=__builtin_fabs(f->u[k])/NX;
        for(int b=0;b<MAXB;b++)if(f->bead[k][b].kind==1){
            r[11]++;r[15]+=f->bead[k][b].v;
        }
    }
    if(wet){r[114]/=wet;r[122]/=wet;r[123]/=wet;r[124]/=wet;}
    if(r[112]>1e-9)r[113]=clamp(1-r[8]/r[112],0,1);
    if(r[11])r[15]/=r[11];
}
