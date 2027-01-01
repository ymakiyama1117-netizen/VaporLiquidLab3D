// Temperature K, pressure kPa, energy J/mol. Details and ranges in README.
#define NC 3
#define EACH(i) for(int i=0;i<NC;i++)
static const double CP[NC]={75.3,112.4,176.62};
static const double HV[NC]={40650,38560,60400};
static const double P=101.3;
#include "binary.h"
#include "thermal.h"
static double water(double t){
    double a=1-t/647.096, b=a*a*a, c=__builtin_sqrt(a);
    return 22064*exp((647.096/t)*(-7.85951783*a+1.84408259*a*c+
        b*(-11.7866497+22.6807411*c-15.9618719*a+b*a*c*1.80122502)));
}
static double ethanol(double t){
    double f=clamp((t-364.8)/1.83,0,1);
    return 100*exp(2.302585092994046*((1-f)*(5.24677-1598.673/(t-46.424))+f*(4.92531-1432.526/(t-61.819))));
}
static double diol(double t){
    return 100*exp(2.302585092994046*(6.29523-3105.018/(t+6.101)));
}
static double (*const sat[NC])(double)={water,ethanol,diol};
static double pp(const double *x,double *partial,double t,int ideal){
    double tau[NC][NC],g[NC][NC],d[NC]={0},v[NC]={0};
    if(ideal!=1){
        EACH(j){
            EACH(i){
                tau[i][j]=ideal==2?BT[i][j]/t+AT[i][j]*(1-370/t):B[i][j]/t;
                g[i][j]=i==j?1:exp(-.30*tau[i][j]);
                d[j]+=x[i]*g[i][j];
                v[j]+=x[i]*g[i][j]*tau[i][j];
            }
            v[j]/=d[j];
        }
    }
    double sum=0;
    EACH(i){
        double l=0;
        if(ideal!=1){
            l=v[i];
            EACH(j) l+=x[j]*g[i][j]/d[j]*(tau[i][j]-v[j]);
        }
        partial[i]=x[i]*exp(l)*sat[i](t);
        sum+=partial[i];
    }
    return sum;
}
// Safeguarded secant on log pressure. Previous bubble point is only a guess.
static double bubble(const double *x,double *y,int ideal,double guess,double pressure){
    double a=330,b=500,t=clamp(guess,331,499),prev=0,err=0,s=1;
    for(int k=0;k<34;k++){
        s=pp(x,y,t,ideal);
        double z=log(s/pressure);
        if(__builtin_fabs(z)<1e-10)break;
        if(z>0)b=t;else a=t;
        double d=k>0?(t-prev)/(z-err):28;
        double n=t-d*z;
        prev=t;err=z;
        t=n>a&&n<b?n:.5*(a+b);
    }
    EACH(i)y[i]/=s;
    return t;
}
double test_psat(int i,double t){return i>=0&&i<NC?sat[i](t):0;}
double test_bubble(double w,double e,double p,int ideal,int out){
    double x[NC]={w,e,p},y[NC];
    double t=bubble(x,y,ideal,370,P);
    return out>=1&&out<=NC?y[out-1]:t;
}
