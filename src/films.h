// Two resistances in series, in gas-velocity units. The equilibrium
// ratio is a local slope approximation. Transfer velocities are assumed.
static const double kg0[NC]={.104,.084,.060};
static const double kl0[NC]={.00032,.00026,.00018};
static void films(Channel *f,int k,Parcel *l,const Parcel *in,Parcel *v){
    double g=sum(in->n),out=sum(v->n),n=sum(l->n);
    double q=f->q[k],area=f->interface[k];
    EACH(i)f->kfilm[k][i]=0;
    if(q<1e-11||area<=0||g<1e-12||out<1e-12||n<1e-9)return;
    double t=temp(l);
    if(t<330)return;
    double x[NC],y[NC],eq[NC],stage[NC],dn[NC]={0};
    norm(x,l);norm(y,in);norm(stage,v);
    double p=f->p+.0005*f->drop;
    double total=pp(x,eq,t,lab.ideal);
    double concentration=p*1000*f->vm[k]/(8.314462618*t);
    double agitation=ROOT(.5+.5*mini(2,q/AREA/2));
    double liquid=agitation*ROOT(.75/f->mu[k])*ROOT(.0032/f->d32[k]);
    EACH(i){
        double slope=x[i]>1e-14?eq[i]/(x[i]*p):sat[i](t)/p;
        f->kfilm[k][i]=(enabled?district[f-hydro.tr].gain[k]:1)/(1/(kg0[i]*agitation)+slope*concentration/(kl0[i]*liquid));
        eq[i]/=total;
    }
    // Through gas exchanges pairs; net boiling/condensation is set by
    // the enthalpy solve. Pair fluxes sum to zero, even near pure ends.
    double through=mini(g,out),deltaH=0,deltaC=0,scale=1;
    EACH(i)for(int j=i+1;j<NC;j++){
        double ki=f->kfilm[k][i],kj=f->kfilm[k][j];
        double fraction=1-exp(-(2*ki*kj/(ki+kj))*area/q);
        double flux=through*fraction*(eq[i]*y[j]-y[i]*eq[j]);
        dn[i]+=flux;dn[j]-=flux;
    }
    double tg=REF+(v->h-dot(v->n,HV))/dot(v->n,CP);
    EACH(i){
        dn[i]+=through*(y[i]-stage[i]);
        if(dn[i]>0)scale=mini(scale,pos(l->n[i])/dn[i]);
        if(dn[i]<0)scale=mini(scale,pos(v->n[i])/(-dn[i]));
        deltaC+=dn[i]*CP[i];
        deltaH+=dn[i]*(HV[i]+CP[i]*(tg-REF));
    }
    // Limit an explicit correction in nearly empty cells. Rotate both
    // composition and enthalpy together; never discard an excess.
    double d=deltaH-deltaC*(t-REF);
    double thermal=dot(l->n,CP);
    if(__builtin_fabs(deltaC)>0)scale=mini(scale,.4*thermal/__builtin_fabs(deltaC));
    if(__builtin_fabs(d)>0)scale=mini(scale,mini(1.5,.55*pos(t-REF))*thermal/__builtin_fabs(d));
    EACH(i){double a=dn[i]*scale;l->n[i]-=a;v->n[i]+=a;}
    v->h+=deltaH*scale;l->h-=deltaH*scale;
}
