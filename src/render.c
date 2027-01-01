// Dedicated WebGL mesh generators. No simulation state or integration here.
// The JS side uploads the deck once, then reuses this arena for fluid vertices.
#define EXPORT(name) __attribute__((export_name(#name)))
__attribute__((import_module("env"),import_name("sin"))) extern double sine(double);
__attribute__((import_module("env"),import_name("cos"))) extern double cosine(double);
#define TAU 6.283185307179586
typedef struct { float x,z; } Point;
typedef struct {
    float x,y,z,nx,ny,nz,r,g,b,depth,top,foam;
} Vertex;
static Vertex vertices[10000];
static unsigned short indices[50000];
static unsigned nv,ni;
static float channels[6][5],wave[18][16];
EXPORT(input) float *input(void){return channels[0];}
EXPORT(field) float *field(void){return wave[0];}
EXPORT(verts) Vertex *verts(void){return vertices;}
EXPORT(elements) unsigned short *elements(void){return indices;}
EXPORT(vcount) unsigned vcount(void){return nv;}
EXPORT(icount) unsigned icount(void){return ni;}
EXPORT(begin) void begin(void){nv=ni=0;}
static void tri(unsigned a,unsigned b,unsigned c){
    if(ni+3>50000)__builtin_trap();
    indices[ni++]=a;indices[ni++]=b;indices[ni++]=c;
}
static void quad(unsigned a,unsigned b,unsigned c,unsigned d){
    tri(a,b,c);tri(a,c,d);
}
static unsigned vert(Point p,float y,float nx,float ny,float nz){
    if(nv>=10000)__builtin_trap();
    vertices[nv]=(Vertex){p.x,y,p.z,nx,ny,nz,1,1,1,0,0,0};
    return nv++;
}
static unsigned face(Point p){
    unsigned a=vert(p,0,0,1,0);
    vert(p,-.030f,0,-1,0);
    return a;
}
static void skins(unsigned a,unsigned b,unsigned c){
    tri(a,b,c);tri(a+1,c+1,b+1);
}
static void panel(Point a,Point b,Point c,Point d){
    unsigned u=face(a),v=face(b),w=face(c),z=face(d);
    skins(u,v,w);skins(u,w,z);
}
// Four corner fans, four tangential triangles, and a continuous inner wall.
// Each patch ends on its own rectangle so neighboring holes share a seam.
static void bore(float x,float z,float r,float l,float h,float s,float t,int n){
    unsigned corner[4],rim[24],wall[24];
    corner[0]=face((Point){h,t});corner[1]=face((Point){l,t});
    corner[2]=face((Point){l,s});corner[3]=face((Point){h,s});
    for(int i=0;i<n;i++){
        float u=cosine(TAU*i/n),v=sine(TAU*i/n);
        Point p={x+r*u,z+r*v};
        rim[i]=face(p);
        wall[i]=vert(p,0,-u,0,-v);
        vert(p,-.030f,-u,0,-v);
    }
    for(int i=0;i<n;i++){
        int j=(i+1)%n,k=4*i/n;
        skins(corner[k],rim[i],rim[j]);
        if(i%(n/4)==0)skins(corner[(k+3)%4],corner[k],rim[i]);
        quad(wall[i],wall[j],wall[j]+1,wall[i]+1);
    }
}
static const float radius=1.211f;
static float width(float z){return __builtin_sqrtf(radius*radius-z*z);}
static void edge(Point a,Point b){
    unsigned i=vert(a,0,a.x/radius,0,a.z/radius);
    vert(a,-.030f,a.x/radius,0,a.z/radius);
    vert(b,0,b.x/radius,0,b.z/radius);
    vert(b,-.030f,b.x/radius,0,b.z/radius);
    quad(i,i+1,i+3,i+2);
}
EXPORT(deck) void deck(int near){
    begin();
    const float w=.955f,h=.56f;
    int sides=near?16:8;
    for(int row=0;row<4;row++)for(int i=0;i<12;i++){
        float x=.34f*((i/2)+.35f+.30f*(i%2)-3);
        float z=(row-1.5f)*.322f;
        bore(x,z,.042f,i?-.85f+.17f*(i-1):-w,i<11?-.85f+.17f*i:w,
            row?z-.161f:-h,row<3?z+.161f:h,sides);
    }
    // Curved side bands with one independent downcomer opening.
    for(int sign=-1;sign<=1;sign+=2){
        const float cuts[]={-h,-.32f,-.15f,.045f,.29f,.425f,h};
        for(int k=0;k<6;k++){
            float a=cuts[k],b=cuts[k+1],start=w;
            if(sign>0&&k==3){
                start=1.17f;
                bore(1.067f,.17f,.092f,w,start,a,b,near?24:12);
            }
            int steps=near?4:2;
            for(int i=0;i<steps;i++){
                float u=a+(b-a)*i/steps,v=a+(b-a)*(i+1)/steps;
                Point p={sign*width(u),u},q={sign*width(v),v};
                panel((Point){sign*start,u},p,q,(Point){sign*start,v});
                edge(p,q);
            }
        }
        int m=near?52:24;
        const float a=.4807f;
        Point prev={width(h),sign*h};
        unsigned center=face((Point){0,sign*h});
        for(int i=1;i<=m;i++){
            double theta=a+(.5*TAU-2*a)*i/m;
            Point next=i==m?(Point){-width(h),sign*h}:(Point){radius*cosine(theta),sign*radius*sine(theta)};
            unsigned p=face(prev),q=face(next);
            skins(center,p,q);edge(prev,next);prev=next;
        }
    }
}
static float bound(float x,float a,float b){return x<a?a:x>b?b:x;}
static float mix(float a,float b,float t){return a+(b-a)*t;}
static float column(float x){return bound(x*(6.f/2.04f)+2.5f,0,4.999999f);}
// Double-buffered field samples mapped to the projected tray.
typedef struct { float u,v,w,p,gas,t,x[3],eta,curl,area; } Voxel;
static Voxel mesh[2][36][32];
static float blend;
static int useGrid;
EXPORT(meshPtr) Voxel *meshPtr(void){return &mesh[0][0][0];}
static int nearX(float x){return (int)bound(x*(36.f/2.04f)+18,0,35);}
static int nearZ(float z){return (int)bound(z*(32.f/1.68f)+16,0,31);}
static float relief(int i,int j){
    return mix(mesh[0][i][j].eta,mesh[1][i][j].eta,blend);
}
static float levelChange(float x,float z){
    float q=bound(x*(36.f/2.04f)+17.5f,0,34.99999f);
    float w=bound(z*(32.f/1.68f)+15.5f,0,30.99999f);
    int i=(int)q,j=(int)w;
    return 9.4f*mix(mix(relief(i,j),relief(i,j+1),w-j),
                    mix(relief(i+1,j),relief(i+1,j+1),w-j),q-i);
}
static void shade(Vertex *v,Voxel *o,Voxel *n,int mode,float base){
    if(!n->t)return;
    float a=o->t?blend:1;
    v->foam=mix(o->gas,n->gas,a);
    if(mode<=1)return;
    const float color[4][3]={{.09f,.23f,.51f},{.15f,.86f,.8f},{1,.86f,.34f},{1,.33f,.24f}};
    float u=mix(o->u,n->u,a),w=mix(o->v,n->v,a),x;
    if(mode==2)x=__builtin_sqrtf(u*u+w*w)/.1f;
    else if(mode==3)x=(mix(o->t,n->t,a)-298.15f)/190;
    else if(mode==4)x=(base+.001f*mix(o->p,n->p,a)-101.3f)/5;
    else if(mode==8)x=v->foam;
    else if(mode==9)x=.5f+mix(o->curl,n->curl,a)/30;
    else x=mix(o->x[mode-5],n->x[mode-5],a);
    x=bound(x*3,0,2.99999f);int i=x;
    v->r=mix(color[i][0],color[i+1][0],x-i);
    v->g=mix(color[i][1],color[i+1][1],x-i);
    v->b=mix(color[i][2],color[i+1][2],x-i);
}
static float height(float x,float z){
    float t=column(x);int k=(int)t;
    float h=mix(channels[k][0],channels[k+1][0],t-k);
    float q=bound(x*(18.f/2.04f)+8.5f,0,16.99999f);
    float w=bound(z*(16.f/1.68f)+7.5f,0,14.99999f);
    int i=(int)q,j=(int)w;
    float a=mix(wave[i][j],wave[i][j+1],w-j);
    float b=mix(wave[i+1][j],wave[i+1][j+1],w-j);
    return h+bound(30*mix(a,b,q-i)+(useGrid?levelChange(x,z):0),-.45f*h,.45f*h);
}
// Emit one section of the single fluid draw. Zero direction selects a
// constant-height reservoir or a well-mixed tray instead of the wave field.
EXPORT(sheet) void sheet(float X,float Y,float r,int dir,int detail,int map,float fraction,float pressure){
    useGrid=dir&&map;blend=fraction;
    int nx=detail?48:20,nz=detail?36:12;
    if(!dir){nx=36;nz=1;}
    int stride=nz+3;
    for(int i=0;i<=nx;i++){
        float x=-r*cosine(.5*TAU*i/nx),span=r*sine(.5*TAU*i/nx);
        float t=dir?column(x):0;int k=(int)t;t-=k;
        float *l=channels[k],*b=channels[k+1];
        for(int j=-1;j<=nz+1;j++){
            int top=j>=0&&j<=nz;
            float z=span*(1-2*bound((float)j/nz,0,1));
            float h=dir?height(x,z):l[0],dx=0,dz=0;
            if(dir){
                dx=dir*(height(x-.052f,z)-height(x+.052f,z));
                dz=height(x,z-.052f)-height(x,z+.052f);
            }
            unsigned a=vert((Point){X+(dir?dir:1)*x,z},Y+top*h,dx,.104f,dz);
            Vertex *v=vertices+a;
            v->r=mix(l[1],b[1],t);v->g=mix(l[2],b[2],t);v->b=mix(l[3],b[3],t);
            v->depth=h;v->top=top;v->foam=mix(l[4],b[4],t);
            if(useGrid){
                int ix=nearX(x),iz=nearZ(z);
                shade(v,&mesh[0][ix][iz],&mesh[1][ix][iz],map,pressure);
            }
            if(i<nx&&j<=nz)quad(a,a+1,a+stride+1,a+stride);
        }
    }
}
