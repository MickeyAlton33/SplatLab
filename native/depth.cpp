// Forward-project oriented 3D ellipsoids into the registered phone cameras.
// Estimate a robust front surface and its spread for each ray.
#include <algorithm>
#include <cmath>
#include <vector>
#include <cstdint>
#include <cstdio>
struct Projected{
 float z,u,v,a,b,c,alpha,sx,sy;
};
struct Pixel{
 float a=0,near=0,mid=0,far=0,z=0,maxw=0,front=0;
};
extern "C" void raster(const float *cloud,int count,const float* m,float focal,float meters,int W,int H,float* result){
 std::vector<Projected> sorted;
 sorted.reserve(count/4);
 for(int j=0;j<count;j++){
    auto p=cloud+13*j;
    auto dot=[p](const float* row){return row[0]*p[0]+row[1]*p[1]+row[2]*p[2]+row[3];};
    float z=dot(m+8);
    if(z*meters<.115f||z*meters>10.f||p[3]<.004f)continue;
    float s=focal/z;
    float x=dot(m),y=dot(m+4),u=s*x+W*.5f-.5f,v=s*y+H*.5f-.5f;
    if(u<-.2f*W||u>=1.2f*W||v<-.2f*H||v>=1.2f*H)continue;
    float a=.255f,b=0.f,c=.255f;
    for(int k=0;k<3;k++){
       auto d=p+4+k*3;
       const auto f=[d](const float* row){return row[0]*d[0]+row[1]*d[1]+row[2]*d[2];};
       float rz=f(m+8)/z;
       float du=s*(f(m)-x*rz),dv=s*(f(m+4)-y*rz);
       a+=du*du;b+=du*dv;c+=dv*dv;
    }
    float D=a*c-b*b;
    if(D<1.e-7f)continue;
    float r=std::max(0.f,2.f*std::log(p[3]*255.f));
    float sx=std::min(180.f,std::sqrt(r*a)),sy=std::min(180.f,std::sqrt(r*c));
    if(u+sx<0||u-sx>W||v+sy<0||v-sy>H)continue;
    sorted.push_back({z*meters,u,v,c/D,-b/D,a/D,p[3],sx,sy});
 }
 std::sort(sorted.begin(),sorted.end(),[](const Projected& a, const Projected& b){return a.z<b.z;});
 std::vector<Pixel> pixels(W*H);
 for(auto &g:sorted){
   int y0=std::max(0,(int)std::ceil(g.v-g.sy)),y1=std::min(H,(int)std::floor(g.v+g.sy)+1);
   int x0=std::max(0,(int)std::ceil(g.u-g.sx)),x1=std::min(W,(int)std::floor(g.u+g.sx)+1);
   for(int y=y0;y<y1;y++){
     float dv=y-g.v, bb=dv*g.b, cc=dv*dv*g.c;
     Pixel *row=pixels.data()+y*W;
     for(int x=x0;x<x1;x++){
        Pixel &p=row[x];if(p.a>.997f)continue;
        float du=x-g.u;
        float exponent=-.5f*((g.a*du+2*bb)*du+cc);
        if(exponent< -5.55f)continue;
        float a=g.alpha*std::exp(exponent);
        if(a<.00392f)continue;
        float w=a*(1-p.a);
        p.a+=w;
        p.z+=w*g.z;
        if(p.near==0&&p.a>.21f)p.near=g.z;
        if(p.mid==0&&p.a>.48f)p.mid=g.z;
        if(p.far==0&&p.a>.75f)p.far=g.z;
        if(w>p.maxw){p.maxw=w;p.front=g.z;}
     }
   }
 }
 for(int i=0;i<W*H;i++){
    const auto &p=pixels[i];auto o=result+i*6;
    o[0]=p.mid>0?p.mid:p.front;
    o[1]=p.near;o[2]=p.far;o[3]=p.a;o[4]=p.front;
    o[5]=p.a>0?p.z/p.a:0;
 }
}
