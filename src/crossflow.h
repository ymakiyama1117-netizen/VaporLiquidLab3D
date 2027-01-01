// Interphase exchange in each control volume. Vapor sensible heat goes
// to the liquid with opposite signs. The contacted fraction flashes at the
// local mean pressure. Remaining gas carries its new sensible heat onward.
static Parcel across(int j, Parcel liquid, Parcel gas,double dt,Parcel *down){
    Tray *s=&lab.s[j];
    Channel *f=&hydro.tr[j];
    Parcel outgas={0};
    double entry=departure(),slip=ROOT(4*GRAV*entry/(3*.9));
    double n=sum(gas.n),cap=dot(gas.n,CP);
    double tg=n>1e-12?REF+(gas.h-dot(gas.n,HV))/cap:REF;
    int steps=(int)(dt/.005+.999999);
    double ds=dt/steps;
    // Split the flow solve around phase contact. Avoid putting a whole
    // macro step of inflow at the inlet as a depth discontinuity.
    for(int u=0;u<steps;u++){
        mix(&f->c[0],&liquid,ds/dt);
        horizontal(f,ds,down);
    }
    // Damped plenum response. Individual packets must not change the pressure
    // and hence the boiling point of the entire tower instantaneously.
    double previous=f->drop;
    holes(f,&gas,dt);
    if(sum(gas.n)<1e-7*dt)f->drop=0;
    double loading=sum(gas.n)/dt;
    double target=f->drop*loading/(.01+loading);
    f->drop=previous+(target-previous)*(1-exp(-dt/.40));
    f->heat=f->latent=0;
    double meanEff=0;
    EACHX(k){
        Parcel *l=&f->c[k],g={0};
        mix(&g,&gas,f->split[k]);
        double h=depth(l),cg=cap*f->split[k],cl=dot(l->n,CP);
        double area=6*f->q[k]*(h/slip)/entry;
        double eff=f->q[k]>0?1-exp(-.016*area/f->q[k]):0;
        meanEff+=f->split[k]*eff;
        if(cl>1e-9&&cg>1e-9){
            double ceq=cg*cl/(cg+cl);
            double q=ceq*(tg-temp(l))*(1-exp(-46*area*dt/ceq));
            g.h-=q;l->h+=q;f->heat+=q/dt;
        }
        Tray *a=s;
        a->boil=f->boil[k];a->liq=*l;
        Parcel v=contact(a,g,j,dt,f->p+.0005*f->drop,eff);
        f->boil[k]=a->boil;*l=a->liq;
        mix(&outgas,&v,1);
        for(int u=0;u<steps;u++){
            if(watch.j==j&&u<10)memcpy(watch.samples[u][k],f->bead[k],sizeof f->bead[k]);
            disperse(f,k,ds,entry);
        }
        if(watch.j==j&&steps<=10)memcpy(watch.samples[steps][k],f->bead[k],sizeof f->bead[k]);
    }
    EACH(i)f->transfer[i]=(outgas.n[i]-gas.n[i])/dt;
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
    r[8]=0;r[10]=0;r[11]=0;r[15]=0;
    EACH(i)r[12+i]=f->transfer[i];
    EACHX(k){
        const Parcel *l=f->c+k;
        double *c=r+16+16*k;
        c[0]=depth(l);c[1]=sum(l->n)>1e-10?temp(l):0;
        c[2]=f->u[k];c[3]=f->travel[k];c[4]=f->q[k];c[5]=f->split[k];
        norm(c+6,l);
        c[9]=f->p+RHO*GRAV*c[0]*.001;
        r[8]+=c[0]/NX;
        r[10]+=__builtin_fabs(f->u[k])/NX;
        for(int b=0;b<MAXB;b++)if(f->bead[k][b].kind==1){
            r[11]++;r[15]+=f->bead[k][b].v;
        }
    }
    if(r[11])r[15]/=r[11];
}
