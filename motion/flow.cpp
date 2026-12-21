// Volumetric transition between two measured anisotropic radiance fields.
// Units are local camera depth and picture heights. No 2D image warping.
#include <algorithm>
#include <cmath>
#include <array>
#include <thread>
#include <vector>
#include <atomic>
#include <cstdint>
#include <cstdio>
using namespace std;
struct V {float x=0,y=0,z=0;
 V operator+(V b)const{return {x+b.x,y+b.y,z+b.z};}
 V operator-(V b)const{return {x-b.x,y-b.y,z-b.z};}
 V operator*(float s)const{return {x*s,y*s,z*s};}
 V operator*(V b)const{return {x*b.x,y*b.y,z*b.z};}
 V operator/(float s)const{return *this*(1.f/s);}
 V &operator+=(V b){*this=*this+b;return *this;}
};
inline float dot(V x,V y){return x.x*y.x+x.y*y.y+x.z*y.z;}
inline V cross(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
inline V normal(V x){return x/sqrtf(max(1.e-15f,dot(x,x)));}
inline float sat(float x){return max(0.f,min(1.f,x));}
inline float sq(float x){return x*x;}
inline float sm(float x){x=sat(x);return x*x*(3-2*x);}
inline float step(float a,float b,float x){return sm((x-a)/(b-a));}
inline float bell(float x){return 1/(1+x*x);}
template<class T>inline T lerp2(T a,T b,float t){return a+(b-a)*t;}
template<class F>void parallelize(int threads,int n,F callback){
  vector<thread> pool;
  for(int k=0;k<threads;k++)pool.emplace_back([=,&callback](){callback(k,k*n/threads,(k+1)*n/threads);});
  for(auto& t:pool)t.join();
}
struct G { V p;float alpha;V axis[3],rgb; };
struct Pair{ G a,b; float s,h,w,j; };
struct Projected{float u,v,z,A,B,C,opacity,dx,dy;V rgb;};
struct Ink{V c;float a;};
constexpr float pi=3.14159265f;
struct Space {
 float t,drive,sweep,focus,sx,sy,pan,rise,roll,rx,ry,scale;
 int width,height;
 Space(int w,int h,float frame):t(frame),width(w),height(h){
    drive=step(.087,.432,t)*step(.909,.567,t);
    sweep=(t-.5)*10.8f;
    focus=1.f-.115f*drive;
    sx=drive*.185f*sinf(sweep*1.03f-.72f);
    sy=drive*(-.094f+.042f*cosf(2.f*sweep));
    pan=drive*.054f*sinf(.82f*sweep+.25f);
    rise=drive*(-.024f+.022f*cosf(sweep));
    roll=drive*.086f*sinf(.91f*sweep+.37f);
    rx=cosf(roll);ry=sinf(roll);
    scale=h*(1+.067f*drive+.08f*drive*cosf(sweep));
 }
 // Camera dolly and arc around the fluid crest.
 inline void screen(vector<Projected>& list,V p,V a,V b,V c,V rgb,float alpha,float glow=0.f)const{
    if(alpha<.0029f)return;
    float incl=drive*.069f*(.6f+.4f*cosf(sweep));
    float z=p.z-incl;
    if(z<.091f)return;
    float x=p.x-sx,y=p.y-sy;
    float iz=1.f/z,k=scale*iz;
    float u=x*iz+sx/focus+pan,v=y*iz+sy/focus+rise;
    float xp=width*.5f-.5f+scale*(u*rx-v*ry),yp=height*.5f-.5f-scale*(v*rx+u*ry);
    if(xp<-width*.14f||yp<-height*.28f||xp>width*1.14f||yp>1.28f*height)return;
    const float blur=.13f+sq(min(13.f,drive*drive*scale*.0028f*abs(z-focus)*iz));
    float l=blur,m=0,n=blur;
    auto axis=[&](V d){
       float xx=k*(d.x-x*d.z*iz),yy=k*(d.y-y*d.z*iz);
       float dx=xx*rx-yy*ry,dy=-yy*rx-xx*ry;
       l+=dx*dx;m+=dx*dy;n+=dy*dy;
    };
    axis(a);axis(b);axis(c);
    float det=max(1.e-7f,l*n-m*m);
    alpha*=sqrtf(min(1.f,max(.065f,((l-blur)*(n-blur)-m*m)/det)));
    if(alpha<.002f)return;
    float radius=min(11.65f,2.f*logf(490.f*alpha));
    float ex=min(224.f,sqrtf(max(.4f,radius*l))),ey=min(224.f,sqrtf(max(.4f,radius*n)));
    if(xp+ex<0||xp-ex>width||yp+ey<0||yp-ey>height)return;
    float s=.5f/det;
    list.push_back({xp,yp,z,s*n,-s*m,s*l,min(.999f,alpha),ex,ey,rgb});
 }
 // Multi-harmonic gravity waves. A curling surface is parametrized by x and sheet depth.
 inline V ribbon(float x,float v,float band)const{
    float a=3.92f*x-sweep*.79f+.71f*sinf(1.75f*x+sweep*1.25f)+band;
    float b=2.46f*v+.24f*sinf(6.1f*x+sweep-1.7f*v)+.095f*sinf(12*x+v*3-sweep);
    float theta=a+b+.28f*sinf(2.5f*a+v);
    float swell=.26f+.097f*cosf(3.05f*x-sweep*.96f)+.027f*sinf(8*v+3*a);
    float r=swell*(.96f+.23f*v);
    float lift=.144f*sinf(3.45f*x+sweep*.89f-.6f)+.042f*sinf(7.8f*x-sweep*1.2f);
    return {x+.088f*sinf(2.68f*v-a)+.021f*cosf(4*theta),
       lift-.042f+r*sinf(theta)+.05f*v,
       1.08f+r*cosf(theta)+.124f*cosf(3*x+.75f*sweep)+.033f*v};
 }
 inline V metal(V p,V n,float v,float x,float warmth)const{
    V eye=normal(p-V{sx,sy,.05f});float theta=dot(n,eye);
    V r=eye-n*(2*theta);
    float fres=1.f-abs(theta);fres=fres*fres*fres;
    float rail=r.y+.24f*r.z-.116f*r.x;
    float sky=step(-.48,.86,r.y);
    V cold=lerp2(V{.012f,.027f,.055f},V{.42f,.73f,.77f},sky);
    V warm=lerp2(V{.098f,.038f,.025f},V{.97f,.63f,.33f},sky);
    float amber=step(.08,.86,warmth+.24f*cosf(3.3f*x+sweep)+.23f*sinf(v*10.4f));
    V col=lerp2(cold,warm,amber);
    float gleam=bell(23.f*(rail-.63f))+.54f*bell(11.f*(rail+.58f))+.25f*bell(112.f*(rail+.37f));
    float edge=bell(36.f*(r.z+.48f+.23f*r.x))+.66f*bell(95.f*(r.z-.42f));
    float fall=step(-.6f,.52f,r.x);
    col=col*(.51f+.18f*sinf(12.f*rail)+.42f*fres);
    col+=V{1.48f,1.18f,.81f}*(gleam*(.47f+.5f*fall));
    col+=V{.49f,.85f,1.12f}*(edge*(1.f-.4f*fall));
    col+=V{.95f,.68f,.40f}*(fres*.66f);
    return col;
 }
 // A colour-bearing ellipsoid flows out of its first resting position into
 // a shared liquid sheet and back out to its second resting position.
 void flow(const Pair &g,vector<Projected>& dst)const{
    float a=g.a.p.z,b=g.b.p.z;
    float u=g.a.p.x/a, v=g.a.p.y/a;
    float U=g.b.p.x/b, V2=g.b.p.y/b;
    float vein=.51f*sinf(12.1f*u+.78f*sinf(v*6.2f))+.3f*sinf(36.1f*u+a*2.3f)+.14f*cosf(83.f*u-2.57f*v)+.09f*sinf(197.f*u+7.3f*a);
    float veinB=.52f*sinf(10.f*U+1.8f*cosf(V2*3.6f))+.26f*cosf(37.f*U+b*3.f)+.14f*sinf(76.f*U+b*12.f);
    float A=.035f+.109f*sat(.52f-v)+.080f*sat(u*.48f+.5f)+.058f*vein+.013f*g.j;
    float B=.04f+.134f*sat(.44f+V2)+.10f*sat(.5f-U*.49f)+.037f*veinB+.012f*g.h;
    float e=step(A,A+.212f,t),f=step(B,B+.211f,1.f-t);
    float melt=e*f;
    const G &q=t<.5f?g.a:g.b;
    if(melt<.00002f){
        screen(dst,q.p,q.axis[0],q.axis[1],q.axis[2],q.rgb,q.alpha);
        return;
    }
    float w=step(.34f,.66f,t);
    float qx=lerp2(u,U,w),qy=lerp2(v,V2,w);
    float z=lerp2(a,b,w);
    float lift=4.f*melt*(1.f-melt);
    float film=sm(min(1.f,1.7f*melt));
    float ink=step(.12f,.86f,melt);
    float strand=lerp2(vein,veinB,w);
    float lobe=sinf(17.f*qx+qy*.38f+sweep);
    float vx=qx+.127f*sinf(5.3f*qy+sweep+3.12f*qx)+.034f*cosf(qy*5.1f+14.f*qx);
    float vy=1.71f*qy+.19f*sinf(6.12f*qx-sweep)+.145f*(z-1);
    float h=step(.83f,.996f,g.h);
    float billow=.49f*(z-.92f)+.093f*strand;
    V wave=ribbon(vx,vy,billow);
    V p=lerp2(q.p,wave,melt);
    float pull=lift*(.32f+.12f*strand+.12f*lobe);
    p.y-=pull*z;
    p.x+=lift*(.023f*cosf(13*qy+strand*5)+.078f*sinf(3.1f*qx+12.f*t))*z;
    p.z+=lift*.083f*cosf(5.3f*qx-5.f*t+qy);
    float drift=ink*(.009f+h*.28f);
    p+=V{g.s-.5f,g.j-.5f,g.w-.5f}*drift;
    float stretch=(.005f+.015f*g.w)*lift;
    float radius=(.00065f+.00174f*g.s)*melt;
    float shrink=(1.f-film*.79f)*(1.f-melt*.96f);
    V aa=q.axis[0]*shrink+V{radius*.84f,stretch*.31f,radius*.28f};
    V bb=q.axis[1]*shrink+V{radius*.22f,stretch+radius*.78f,radius*.13f};
    V cc=q.axis[2]*shrink+V{radius*.1f,radius*.35f,radius*.95f};
    float o=lerp2(g.a.alpha,g.b.alpha,w);
    float alpha=o*(1.f+lift*.75f)+ink*(.035f+.12f*g.s);
    V rgb=lerp2(g.a.rgb,g.b.rgb,w);
    float tone=dot(rgb,V{.3f,.49f,.21f});
    float k=step(.16f,.94f,melt);
    float salt=.44f+.45f*strand;
    float warm=step(.09f,.97f,salt+tone*.22f);
    V pigment=lerp2(V{.04f,.32f,.39f},V{.99f,.548f,.196f},warm);
    float shine=bell(21.f*(strand+.34f*cosf(13*qy+11*t)));
    float spec=bell(27.f*(lobe-.35f*cosf(vy*3.23f+sweep)));
    V milk=rgb*.58f+pigment*(.16f+.42f*tone);
    milk+=V{1.15f,.80f,.47f}*(.66f*shine+.19f*spec);
    rgb=lerp2(rgb,milk,film*.85f);
    rgb=lerp2(rgb,pigment*(.24f+.53f*tone+.61f*shine)+V{.41f,.45f,.48f}*(tone*.47f+spec*.7f),k*.94f);
    rgb+=V{1.3f,.88f,.41f}*(bell((melt-.058f)*61.f)*film*1.78f);
    if(h>.64f)rgb+=pigment*(ink*1.6f*h);
    screen(dst,p,aa,bb,cc,rgb,alpha);
 }
 void surface(vector<Projected>& dst,int lo,int hi,int samples)const{
    float amount=step(.22f,.452f,t)*step(.793f,.562f,t);
    if(amount<.003f)return;
    const float dx=2.81f/samples;
    int nv=samples/4;
    for(int j=lo;j<hi;j++){
       float x=(j+.5f)*dx-1.405f;
       float gate=step(.213f+.04f*x,.36f+.095f*x,t)*step(.80f+.04f*x,.646f+.09f*x,t);
       if(gate<.02f)continue;
       float cap=.854f+.064f*cosf(6*x+sweep)+.051f*sinf(13.f*x+1.15f*sweep);
       float bottom=-.807f+.098f*sinf(4.9f*x-sweep)+.025f*sinf(13.8f*x+.7f*sweep);
       float dv=(cap-bottom)/nv;
       for(int k=0;k<=nv;k++){
          float v=bottom+dv*k;
          float wr=.012f*sinf(v*26+x*6-sweep)+.005f*sinf(v*61.f-5*x+sweep);
          V p=ribbon(x,v,wr);
          V tx=ribbon(x+dx,v,wr)-p;
          V tv=ribbon(x,v+dv,wr+dv*(.31f*cosf(v*26+x*6-sweep)+.27f*cosf(v*61-5*x+sweep)))-p;
          V n=normal(cross(tx,tv));
          float iris=.39f+.216f*sinf(v*4.f+3*x)+.135f*cosf(v*7.32f+2*sweep);
          V c=metal(p,n,v,x,iris);
          float gold=step(.85f,.99f,abs(1.f-k*2.f/nv));
          float wire=bell(32.f*sinf(16*v+.89f*sinf(5*x+sweep)));
          c+=V{1.0f,.61f,.31f}*(gold*.59f+wire*.18f);
          float a=amount*gate;
          float width=.72f;
          screen(dst,p,tx*width,tv*width,n*.00026f,c,a*(.33f+.32f*gold));
       }
    }
 }
};
extern "C" void render(const float* input,int count,float time,int w,int h,int threads,float *out){
    const Pair* field=reinterpret_cast<const Pair*>(input);
    static_assert(sizeof(Pair)==144);
    const Space scene(w,h,time);
    vector<vector<Projected>> work(threads);
    int span=min(1610,max(w*3/4,640));
    parallelize(threads,count,[&](int k,int i0,int i1){
        auto &dst=work[k];dst.reserve((count+span*span/4)/threads);
        for(int i=i0;i<i1;i++)scene.flow(field[i],dst);
        scene.surface(dst,k*span/threads,(k+1)*span/threads,span);
    });
    // Integer depth buckets, with fine resolution near the camera.
    const int N=49152;
    vector<int> bins(N+1);
    auto depth=[](const Projected& g){return min(N-1,max(0,int(49150.f*g.z/(g.z+.93f))));};
    for(auto &part:work)for(auto &g:part)++bins[depth(g)];
    int total=0;
    for(int j=0;j<=N;j++){int n=bins[j];bins[j]=total;total+=n;}
    vector<Projected*> sorted(total);
    for(auto &part:work)for(auto &g:part)sorted[bins[depth(g)]++]=&g;
    constexpr int band=48;
    int nb=(h+band-1)/band;
    vector<vector<Projected*>> sections(nb);
    for(auto ptr:sorted){
        int a=max(0,int((ptr->v-ptr->dy)/band)),b=min(nb-1,int((ptr->v+ptr->dy)/band));
        for(int k=a;k<=b;k++)sections[k].push_back(ptr);
    }
    array<float,6144> ex;
    for(int k=0;k<int(ex.size());k++)ex[k]=expf(-k/1000.f);
    atomic<int> available(0);
    parallelize(threads,threads,[&](int,int,int){
        vector<Ink> temp(band*w);
        for(;;){
            int q=available++;
            if(q>=nb)break;
            int lo=q*band,hi=min(h,lo+band);
            fill(temp.begin(),temp.end(),Ink{});
            for(auto ptr:sections[q]){
              auto &g=*ptr;
              int y0=max(lo,int(ceilf(g.v-g.dy))),y1=min(hi,int(floorf(g.v+g.dy))+1);
              float ia=1.f/g.A,conic=max(.0000001f,g.C-sq(g.B)*ia);
              for(int y=y0;y<y1;y++){
                float dy=y-g.v,dc=dy*dy*conic;
                if(dc>=6.13f)continue;
                float center=g.u-dy*g.B*ia;
                float dx=sqrtf(max(0.f,(6.13f-dc)*ia));
                int x0=max(0,int(ceilf(max(g.u-g.dx,center-dx)))),x1=min(w,1+int(floorf(min(g.u+g.dx,center+dx))));
                auto row=temp.data()+(y-lo)*w;
                for(int x=x0;x<x1;x++){
                   auto &p=row[x]; if(p.a>.997f)continue;
                   int id=int((dc+g.A*sq(x-center))*1000.f);
                   if(unsigned(id)>=6144)continue;
                   float a=g.opacity*ex[id];
                   if(a<.0019f)continue;
                   float ww=a*(1.f-p.a);p.c+=g.rgb*ww;p.a+=ww;
                }
              }
            }
            for(int y=lo;y<hi;y++)for(int x=0;x<w;x++){
               Ink px=temp[(y-lo)*w+x];float u=(x-w*.5f)/h,v=.5f-y/float(h);
               float near=bell(1.43f*u+1.24f)*bell((v+.17f)*4.f);
               float far=bell(2.44f*u-1.69f)*bell((v-.14f)*4.f);
               float light=bell(4.5f*(v+.21f+.13f*cosf(2.6f*u+scene.sweep)));
               V dusk=V{.006f,.019f,.043f}+V{.065f,.178f,.226f}*near+V{.29f,.108f,.066f}*far+V{.065f,.072f,.09f}*light;
               V sky=lerp2(V{.75f,.731f,.689f},dusk,step(.008f,.254f,time)*step(.99f,.764f,time));
               V c=px.c+sky*(1-px.a);
               int offset=(y*w+x)*3;
               out[offset]=c.z;out[offset+1]=c.y;out[offset+2]=c.x;
            }
        }
    });
}
