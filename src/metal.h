// Two lumped heat capacities per tray. Heat in J is relative to REF.
// Kettle shell is a larger node. The condenser remains a prescribed sink.
static double wallC(int j){return j==LAST?1100:185;}
static double deckC(int j){return j==LAST?0:125;}
static double stored(const Channel *f,int j){
    return wallC(j)*(f->wall-REF)+deckC(j)*(f->deck-REF);
}
static double exchange(double a,double b,double conductanceTime,double delta){
    if(a<1e-12||b<1e-12)return 0;
    double c=a*b/(a+b);
    return delta*c*(1-exp(-conductanceTime/c));
}
static void warmMetal(int j,double dt){
    Channel *f=hydro.tr+j;
    double cw=wallC(j),cd=deckC(j);
    f->cond=0;
    double initial=stored(f,j);
    if(j!=LAST){
        double q=exchange(cw,cd,12*dt,f->wall-f->deck);
        f->wall-=q/cw;f->deck+=q/cd;
    }
    for(int k=0;k<(j==LAST?1:NX);k++){
        Parcel *l=j==LAST?&lab.s[j].liq:f->c+k;
        double c=dot(l->n,CP);
        if(c<1e-9)continue;
        double *t=j==LAST?&f->wall:&f->deck;
        double cap=j==LAST?cw:cd;
        double q=exchange(c,cap,dt*(j==LAST?420:45./NX),temp(l)-*t);
        *t+=q/cap;l->h-=q;
    }
    f->loss=cw*(f->wall-REF)*(1-exp(-dt*(j==LAST?1.8:.72)/cw));
    f->wall-=f->loss/cw;lab.cool+=f->loss;
    f->metalQ=(stored(f,j)-initial)/dt;
}
// A nonselective fraction condenses on cold metal. Its liquid sensible
// enthalpy remains in the condensate; the shell receives the difference.
static void wallDew(int j,Parcel *gas,double dt){
    Channel *f=hydro.tr+j;
    double n=sum(gas->n);
    if(n<1e-12)return;
    double lat=dot(gas->n,HV),cp=dot(gas->n,CP);
    double tg=REF+(gas->h-lat)/cp;
    if(tg<=f->wall)return;
    double z[NC],y[NC];norm(z,gas);
    double ts=mini(tg,bubble(z,y,lab.ideal,tg,f->p));
    if(ts<=f->wall)return;
    double full=lat+cp*(tg-ts),cw=wallC(j);
    double q=mini(full,cw*(ts-f->wall)*(1-exp(-dt*68/cw)));
    Parcel liquid=take(gas,q/full);
    liquid.h-=q;
    f->wall+=q/cw;f->metalQ+=q/dt;f->cond=sum(liquid.n)/dt;
    mix(f->c,&liquid,.5);mix(f->c+NX-1,&liquid,.5);
}
