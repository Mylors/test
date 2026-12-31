// flame-lily WebGL2 port — GLSL ES 3.00 shaders (1:1 port from flame_lily.py)
window.FlameLily = window.FlameLily || {};

(function (FL) {
  const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
`;

  const COMMON = HEADER + `
#define PI 3.14159265
#define TAU 6.2831853

struct Patch { vec4 o, ax, ay, az, prm, c0, c1, tm, ex; };

uniform sampler2D uPatches;
uniform sampler2D uPath;
uniform sampler2D uSway;
uniform int NP, PATH_N, SWAY_MAX, FAST_SHADE;
uniform float SHZ, LIVE;
uniform vec2 BEAT;
uniform float TLIGHT, T, TH, HITT, RISE, OMG, PH0, TH0, SPN, YLO, YHI, TBURN, TEND;
uniform vec3 HERO, DOME;

Patch getPatch(int id) {
  Patch p;
  p.o   = texelFetch(uPatches, ivec2(0, id), 0);
  p.ax  = texelFetch(uPatches, ivec2(1, id), 0);
  p.ay  = texelFetch(uPatches, ivec2(2, id), 0);
  p.az  = texelFetch(uPatches, ivec2(3, id), 0);
  p.prm = texelFetch(uPatches, ivec2(4, id), 0);
  p.c0  = texelFetch(uPatches, ivec2(5, id), 0);
  p.c1  = texelFetch(uPatches, ivec2(6, id), 0);
  p.tm  = texelFetch(uPatches, ivec2(7, id), 0);
  p.ex  = texelFetch(uPatches, ivec2(8, id), 0);
  return p;
}

float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 h31(float p){ vec3 q=fract(vec3(p)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33);
  return fract((q.xxy+q.yzz)*q.zyx); }
float h3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1.,0.,0.)),f.x),mix(h3(i+vec3(0.,1.,0.)),h3(i+vec3(1.,1.,0.)),f.x),f.y),
             mix(mix(h3(i+vec3(0.,0.,1.)),h3(i+vec3(1.,0.,1.)),f.x),mix(h3(i+vec3(0.,1.,1.)),h3(i+vec3(1.,1.,1.)),f.x),f.y),f.z); }
float sst(float a,float b,float x){ return smoothstep(a,b,x); }
vec3 rotY(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z); }

vec3 spine(float L,float p0,float p1,float s,float pw){
  vec2 q=vec2(0.0); const int N=10; float ds=s/float(N);
  for(int i=0;i<N;i++){ float a=mix(p0,p1,pow((float(i)+.5)*ds,pw)); q+=vec2(sin(a),cos(a))*ds; }
  return vec3(q*L, mix(p0,p1,pow(max(s,1e-4),pw)));
}

float bloomOf(Patch p){ float x=clamp((T-p.tm.z)/p.tm.w,0.,1.);
  float e=1.-pow(1.-x,3.); return e + .10*sin(x*PI)*x; }

float tepW(Patch p,float s){
  if(p.prm.z==0.) return 3.15*pow(s+.012,.74)*pow(max(1.-s,0.),.98);
  return 2.77*pow(s+.010,.66)*pow(max(1.-s,0.),.80); }

vec3 surf0(Patch p, float s, float u, float b, float FLEX){
  int k=int(p.o.w+.5);
  vec3 o=p.o.xyz, ax=p.ax.xyz, ay=p.ay.xyz, az=p.az.xyz;
  float L=p.ax.w, Wd=p.ay.w, ph=p.az.w;
  if(k==0){
    float p0=mix(.42,p.prm.x,b)+.30*FLEX, p1=mix(-.42,p.prm.y,b)+1.35*FLEX;
    vec3 c=spine(L*mix(.82,1.,b),p0,p1,s,1.35);
    float w=Wd*tepW(p,s)*mix(.50,1.,b);
    vec2 n=vec2(cos(c.z),-sin(c.z));
    float sd=u>0.?1.:-1., au=abs(u);
    float am=.6+.7*sin(3.1*s+ph*2.+sd);
    float env=sst(.22,.62,s)*(1.-.75*sst(.72,1.,s))*b*p.prm.z/3.;
    float f=TAU*p.prm.z*s+ph+sd*1.1+.9*sin(4.*s+ph);
    float off=env*am*L*(.060*sin(f)*pow(au,1.8)+.011*sin(f*2.7+ph*3.)*pow(au,3.));
    off+=w*mix(.55,p.ex.w>.5?.16:-.34,b)*-u*u - .13*w*exp(-pow(u/.10,2.))*(1.-.6*s);
    float lat=w*u+env*am*.016*L*cos(f)*au;
    float tw=p.prm.w*s*s*b+1.1*FLEX*sin(ph)*s;
    vec2 q=c.xy+n*(off*cos(tw)+lat*sin(tw))+vec2(.015,0.);
    return o+ax*q.x+ay*q.y+az*(lat*cos(tw)-off*sin(tw)+.16*p.prm.w*L*s*s*b);
  }
  if(k==4){
    float x=min(s/.74,1.), y=max(s-.74,0.)/.26;
    vec3 c=spine(L,p.prm.x+.3*FLEX,p.prm.y+1.3*FLEX,min(s,.74),1.2);
    vec2 q=c.xy; float a0=c.z; const int N=14; float ds=y/float(N)*L*.34;
    for(int i=0;i<N;i++){ float g=(float(i)+.5)/float(N)*y; a0=c.z+p.prm.z*g*g; q+=vec2(sin(a0),cos(a0))*ds*(1.-.55*g); }
    float w=Wd*2.2*pow(x+.01,.6)*pow(max(1.-x,0.),.8)+.0035;
    vec2 n=vec2(cos(a0),-sin(a0));
    float tw=p.prm.w*s*1.4, off=.45*w*u*u+.10*w*sin(9.*s+ph)*u, lat=w*u;
    q+=n*(off*cos(tw)+lat*sin(tw));
    return o+ax*q.x+ay*q.y+az*(lat*cos(tw)-off*sin(tw)+.10*L*p.prm.w*s*s);
  }
  if(k==8){
    float i=1.-s; vec3 q=3.*i*i*s*ax+3.*i*s*s*ay+s*s*s*az;
    vec3 d=normalize(3.*i*i*ax+6.*i*s*(ay-ax)+3.*s*s*(az-ay)+vec3(1e-4));
    vec3 e1=normalize(cross(d,vec3(.31,.1,.94))), e2=cross(d,e1);
    float a=u*PI, r=mix(p.prm.x,p.prm.y,s)*(1.+.10*sin(s*23.+ph)+.07*cos(3.*a));
    if(p.prm.z>.5) q+=d*cos(a)*r*1.5*sst(.9,.984,s)*(1.-sst(.984,1.,s));
    if(p.prm.z>.5) r*=1.-clamp((s-.985)/.015,0.,1.);
    return o+q+(e1*cos(a)+e2*sin(a))*r;
  }
  if(k==1||k==2){
    float p0=mix(.03,p.prm.x,b)+.3*FLEX, p1=mix(.02,p.prm.y,b)+1.2*FLEX, LL=L*mix(.55,1.,b);
    if(k==1){
      vec3 c=spine(LL,p0,p1,s,.8);
      float a=u*PI, r=p.prm.z*(1.-.35*s)*sqrt(max(0.,1.-pow(abs(2.*s-1.),14.)));
      if(p.prm.w>.5) r=p.prm.z*sqrt(max(0.,1.-pow(2.*s-1.,2.)));
      else if(p.prm.z>.02) r=p.prm.z*sqrt(max(0.,1.-pow(2.*s-1.,2.)))*(1.+.12*cos(3.*a));
      vec2 n=vec2(cos(c.z),-sin(c.z));
      return o+ax*(c.x+n.x*cos(a)*r)+ay*(c.y+n.y*cos(a)*r)+az*sin(a)*r;
    }
    vec3 c=spine(LL,p0,p1,1.,.8);
    vec2 tg=vec2(sin(c.z),cos(c.z)), n=vec2(cos(c.z),-sin(c.z));
    float a=u*PI, x=(2.*s-1.);
    float r=Wd*.20*sqrt(max(0.,1.-x*x))*mix(.7,1.,b);
    vec3 T3=ax*tg.x+ay*tg.y, N3=ax*n.x+ay*n.y;
    if(p.prm.w>.5){ float rs=Wd*.62*sqrt(max(0.,1.-x*x))*(1.+.22*cos(3.*a));
      return o+ax*c.x+ay*c.y+T3*x*Wd*.55+(N3*cos(a)+az*sin(a))*rs; }
    vec3 dir=normalize(az*cos(ph)+N3*sin(ph)*.6+T3*.25);
    vec3 e1=normalize(cross(dir,N3)), e2=cross(dir,e1);
    return o+ax*c.x+ay*c.y+dir*x*Wd*mix(.6,1.,b)+N3*(-.10*Wd*x*x)+e1*cos(a)*r+e2*sin(a)*r*1.15;
  }
  if(k==3){
    float q=p.prm.x, sp=p.prm.w, rr=p.prm.y, open=mix(.35,1.,b), au=abs(u);
    float ss=s*(1.-.13*pow(au,3.)-.04*au+.025*sin(4.*u+rr)*q);
    float A=mix(.30,1.45,q), B=mix(-.24,.16,q)*open+.5*q*FLEX;
    float C=mix(.10,2.3,pow(q,1.3))*p.prm.z*open*(1.+.45*u*u*sin(rr)+.25*sin(2.6*u+rr*2.));
    vec2 c=vec2(.010+.045*q,0.); const int N=14; float ds=ss/float(N);
    float reach=L*mix(.98,1.30,q);
    for(int i=0;i<N;i++){ float x=(float(i)+.5)*ds;
      float a=A*(1.-x)*(1.-x)+B+C*smoothstep(.66,1.,x)*smoothstep(.66,1.,x); c+=vec2(sin(a),cos(a))*ds*reach; }
    float a=ph+u*sp*(.75+.25*s);
    c.x+=.055*L*u*(1.+q)+.030*L*q*sin(2.3*u+rr)*s*s+.010*L*q*sin(7.*u+rr*3.)*pow(s,5.);
    c.y+=.035*L*q*sin(3.1*u+rr*1.7)*s*s;
    return o+(ax*cos(a)+az*sin(a))*c.x+ay*(c.y-.13*L*q);
  }
  if(k==6){
    if(p.prm.x<.5) s*=1.-.07*(1.-abs(u));
    float sw=p.prm.y*sin(TAU*1.15*s+ph)*s;
    float i=1.-s; vec3 a=ax,b2=ay,c=az;
    vec3 q=3.*i*i*s*a+3.*i*s*s*b2+s*s*s*c;
    vec3 d=normalize(3.*i*i*a+6.*i*s*(b2-a)+3.*s*s*(c-b2)+vec3(1e-4));
    vec3 f=normalize(vec3(o.x,0.,o.z)), nn=normalize(cross(d,f)+1e-4);
    vec3 wd=normalize(p.prm.x>.5?f*.62-nn*.78*sign(dot(nn,-q)+1e-4)*sst(0.,.2,s)*sst(1.,.8,s):nn+f*1.1*sin(5.5*s+ph));
    float w=Wd*mix(.45,1.,sst(0.,.25,s))*(p.prm.x>.5?mix(.45,1.,sst(1.,.75,s)):1.);
    return o+q+wd*w*u+f*(.02*sin(9.*s)*u+.35*sw)+cross(f,vec3(0.,1.,0.))*sw*.8;
  }
  float a=u*PI;
  float y=(s-.5)*2.*Wd, r=L*(1.-.030*pow(abs(2.*s-1.),2.))+.0018*sin(a*11.+ph*5.);
  return o+vec3(r*cos(a),y+p.prm.x*sin(a+ph),r*sin(a));
}

vec4 swayAt(int id, float t){
  float x=clamp(t,0.,TEND)*SHZ;
  int f=clamp(int(x), 0, SWAY_MAX);
  return mix(texelFetch(uSway, ivec2(id, f), 0), texelFetch(uSway, ivec2(id, f+1), 0), fract(x))*LIVE;
}

vec3 surf(Patch p, float s, float u, float b){
  int k=int(p.o.w+.5), id=int(p.ex.x+.5);
  if(k==6){ vec3 q=surf0(p,s,u,b,0.); return q+swayAt(id,T-.30*s).xyz*s*s; }
  vec4 w=swayAt(id,(k==0||k==4)?T-.075*s:T);
  vec3 q=surf0(p,s,u,b,w.w);
  if(p.ex.y<.5) return q;
  vec3 r=q-vec3(0.,-1.42,0.); float x=length(r)/p.ex.z, g=x<1.?x*x:2.*x-1.;
  vec3 d=w.xyz*g; return q+d-normalize(r+1e-5)*dot(d,d)/(2.*length(r)+1e-3);
}

float passTime(vec3 q){
  float ts=HITT+clamp((q.y-YLO)/(YHI-YLO),0.,1.)*(RISE-HITT);
  float a=atan(q.z,q.x);
  float lead=PH0+OMG*(ts-HITT)-(TH0+SPN*ts);
  return ts+mod(a-lead,PI)/(OMG-SPN);
}

float birthOf(Patch p, float s, float u, float h){
  int k=int(p.o.w+.5);
  if(k==8) return passTime(surf0(p,s,u,1.,0.))+p.tm.y*h*h+.03*p.prm.x+(p.prm.z>.5?.45:0.);
  float lag=passTime(p.o.xyz)-(HITT+clamp((p.o.y-YLO)/(YHI-YLO),0.,1.)*(RISE-HITT));
  return p.tm.x+lag*.6+p.tm.y*(.55*s+.6*h);
}

float lightAt(vec3 q){ return TLIGHT+.60*length(q-HERO); }

float beat(float d){
  float o=0.;
  for(int i=0;i<2;i++){
    float w=T-BEAT[i]-.42*max(d,0.);
    o+=exp(-pow(w/.085,2.))+.5*exp(-pow((w-.24)/.10,2.));
  }
  return o*exp(-1.1*max(d,0.));
}

float lightOf(vec3 q,float h){
  float g=T-lightAt(q)-.40*h;
  if(g<0.) return 0.;
  return sst(0.,.95,g)*(1.+.75*beat(length(q-HERO)-.25))*mix(1.,.42,sst(.55,1.9,length(q-HERO)));
}

float burnOf(vec3 q, float s, float u, int k){
  float d=length(q-HERO);
  float t=TBURN+1.42*sqrt(max(d,0.))*(1.-.04*d);
  t+=.42*(vn(q*5.5)-.5)+.20*(vn(q*17.)-.5);
  if(FAST_SHADE==0) t+=.07*(vn(q*46.)-.5);
  if(k==0||k==4) t-=.22*pow(abs(u),2.)*sst(.1,.4,s)+.10*s-.12;
  return t;
}

vec3 fireCol(float h){
  return mix(vec3(.55,.035,.004),mix(vec3(1.,.24,.025),vec3(1.,.66,.24),sst(.5,1.,h)),sst(0.,.55,h));
}

vec4 fetchPath(int idx){
  return texelFetch(uPath, ivec2(idx & 1023, idx >> 10), 0);
}

vec4 pathAt(int k, float t){
  int n=PATH_N;
  float x=mod(t,TEND)*float(n)/TEND;
  int i=int(floor(x))%n;
  if(i<0) i+=n;
  int i1=(i+1)%n;
  return mix(fetchPath(k*n+i), fetchPath(k*n+i1), fract(x));
}
`;

  const MESH_VS = COMMON + `
uniform mat4 VP, LVP;
layout(location=0) in vec2 g;
layout(location=1) in int pid;
out vec3 vL, vWpos, vN;
out vec2 vSU;
flat out int vP;
out vec4 vSh;
void main(){
  Patch p=getPatch(pid);
  float s=g.x, u=g.y, b=bloomOf(p);
  vec3 q=surf(p,s,u,b);
  float e=.004, s1=s>.5?s-e:s+e, u1=u>0.?u-e:u+e;
  vec3 ds=(surf(p,s1,u,b)-q)*(s>.5?-1.:1.), du=(surf(p,s,u1,b)-q)*(u>0.?-1.:1.);
  vec3 n=cross(ds,du); n/=length(n)+1e-12;
  vL=surf0(p,s,u,b,0.);
  vWpos=rotY(q,TH);
  vN=rotY(n,TH);
  vSU=g;
  vP=pid;
  vSh=LVP*vec4(vWpos,1.);
  gl_Position=VP*vec4(vWpos,1.);
}`;

  const GRAIN = `
uniform float CELLS;
vec4 grain(Patch p, vec2 su, out float px){
  int k=int(p.o.w+.5);
  vec2 m = k==3 ? vec2(p.ax.w*1.2,p.ax.w*(.35+.45*p.prm.x)) :
           k==7 ? vec2(.15,.7) : k==6 ? vec2(1.2,.075) : k==1 ? vec2(p.ax.w,.035) :
           k==2 ? vec2(.12,.05) : k==8 ? vec2(1.2,.05) : vec2(p.ax.w,p.ay.w*1.25);
  vec2 q=vec2(su.x,su.y)*m*CELLS; q.x*=1.1547;
  px=1./max(length(fwidth(q))*.7071,1e-4);
  float row=floor(q.x); q.y+=.5*mod(row,2.);
  vec2 id=vec2(row,floor(q.y)); vec2 f=vec2(q.x,q.y)-id-.5;
  return vec4(id,length(f),h21(id+vec2(p.c1.w*917.,p.c1.w*331.)));
}`;

  // Dedicated fast shadow vertex shader: only evaluates surf() ONCE (no normal finite differences!)
  const SHADOW_VS = COMMON + `
uniform mat4 VP;
layout(location=0) in vec2 g;
layout(location=1) in int pid;
out vec3 vL;
out vec2 vSU;
flat out int vP;
void main(){
  Patch p=getPatch(pid);
  float s=g.x, u=g.y, b=bloomOf(p);
  vec3 q=surf(p,s,u,b);
  vL=(T>TBURN-.5)?surf0(p,s,u,b,0.):q;
  vSU=g;
  vP=pid;
  gl_Position=VP*vec4(rotY(q,TH),1.);
}`;

  const SHADOW_FS = COMMON + GRAIN + `
in vec3 vL;
in vec2 vSU;
flat in int vP;
void main(){
  Patch p=getPatch(vP);
  float px;
  vec4 c=grain(p,vSU,px);
  if(T<birthOf(p,vSU.x,vSU.y,c.w)) discard;
  if(T>TBURN-.5 && T>burnOf(vL,vSU.x,vSU.y,int(p.o.w+.5))) discard;
}`;

  const INK = `
vec3 inv(vec3 y){ y=pow(clamp(y,0.,.985),vec3(2.2)); vec3 a=2.43*y-2.51,b=.59*y-.03,c=.14*y;
  return (-b-sqrt(max(b*b-4.*a*c,0.)))/(2.*a)/.92; }
vec3 hx(int h){ return vec3(float((h>>16)&255),float((h>>8)&255),float(h&255))/255.; }
`;

  const MESH_FS = COMMON + GRAIN + INK + `
in vec3 vL, vWpos, vN;
in vec2 vSU;
flat in int vP;
in vec4 vSh;
uniform vec3 EYE, KEY, SPK0, SPK1;
uniform vec2 SPKI;
uniform sampler2DShadow SHM;
uniform int SH_TAPS;
layout(location=0) out vec4 frag;
layout(location=1) out vec4 glow;

float shadow(vec3 n){
  vec3 c=vSh.xyz*.5+.5;
  float bias=.0012+.0022*(1.-abs(dot(n,KEY)));
  float s=0.; float r=.7;
  float invN=1./float(SH_TAPS);
  for(int i=0;i<24;i++){
    if(i>=SH_TAPS) break;
    float a=r+float(i)*2.39996, d=sqrt((float(i)+.5)*invN)*.0030;
    s+=texture(SHM,vec3(c.xy+vec2(cos(a),sin(a))*d,c.z-bias));
  }
  return s*invN;
}

vec3 bump(vec3 N, vec3 q, float h){
  vec3 dx=dFdx(q), dy=dFdy(q), r1=cross(dy,N), r2=cross(N,dx); float det=dot(dx,r1);
  vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);
  return normalize(abs(det)*N-g);
}

float streak(float u,float s,float id){
  float w=fwidth(u);
  if(FAST_SHADE>0) return mix(vn(vec3(u*17.,s*1.5,id*53.)),.5,sst(.25,.6,w*17.));
  return .55*mix(vn(vec3(u*17.,s*1.5,id*53.)),.5,sst(.25,.6,w*17.))
        +.30*mix(vn(vec3(u*41.,s*2.5,id*91.)),.5,sst(.25,.6,w*41.))
        +.15*mix(vn(vec3(u*95.,s*5.,id*17.)),.5,sst(.25,.6,w*95.));
}

float freckles(vec2 m,float u,float rows,float step_,float dens,float id){
  float v=u*rows, r0=floor(v), o=0., aa=length(fwidth(m))*.6;
  float wr=m.y/(abs(u)<1e-3?1e-3*sign(u+1e-6):u)/rows;
  for(int y=-1;y<=1;y++){
    float rw=r0+float(y); float ph=h11(rw*7.7+id*91.); float c0=floor(m.x/step_+ph);
    for(int x=-1;x<=1;x++){
      float c=c0+float(x); vec3 q=h31(rw*31.7+c*173.3+id*613.); if(q.z>dens) continue;
      vec2 e=vec2(m.x-(c-ph+.5+(q.x-.5)*.7)*step_,(v-rw-.5-(q.y-.5)*.5)*wr);
      float rd=step_*mix(.11,.19,fract(q.z*57.3)); float d=length(e*vec2(.62,1.));
      o=max(o,(1.-smoothstep(rd*.55-aa,rd+aa,d))*min(1.,rd/(aa+1e-6))*mix(.65,1.,q.y));
    }
  }
  return o;
}

void main(){
  Patch p=getPatch(vP);
  int k=int(p.o.w+.5), m=int(p.c0.w+.5);
  float s=vSU.x, u=vSU.y, px;
  vec4 c=grain(p,vSU,px);
  float tb=birthOf(p,s,u,c.w), age=T-tb;
  if(age<0.) discard;
  float bt=1e3; if(T>TBURN-1.2) bt=burnOf(vL,s,u,k)-T;
  if(bt<0.) discard;

  vec3 V=normalize(EYE-vWpos), N=normalize(vN); if(dot(N,V)<0.) N=-N;
  vec3 col, emi=vec3(0.); float au=abs(u), id=p.c1.w, hgt=0.; vec2 mt=vec2(0.);

  if(m==0) mt=vec2(s*p.ax.w,u*p.ay.w*tepW(p,s));
  if(FAST_SHADE==0){
    if(m==0){ hgt=.0055*(streak(u,s,id)-.5)*(1.-.5*s)+.002*(vn(vec3(s*38.,u*9.,id*13.))-.5); }
    else if(m==1){ mt=vec2(s*p.ax.w*1.2,u*p.ax.w*(.12+.75*p.prm.x)*s); hgt=.004*(streak(u*1.4,s,id)-.5); }
    else if(m==2) hgt=.003*(streak(u*.8,s,id)-.5);
    else if(m==4) hgt=.002*(streak(u*2.5,s*.6,id)-.5);
    else if(m==7) hgt=.002*vn(vec3(u*9.,s*14.,id*40.));
    else if(m==6) hgt=.0018*vn(vec3(s*40.,u*22.,id*60.));

    if(m==1){
      vec2 w=mt*13.+id*57., ci=floor(w); vec3 q=h31(ci.x*7.13+ci.y*113.7+id*971.);
      float rd=mix(.06,.17,q.z*q.z)*step(.58,h21(ci+id*31.)); vec2 e=fract(w)-.5-(q.xy-.5)*.5;
      float d2=dot(e,e)/(rd*rd+1e-6);
      float wet=(rd>0.&&d2<1.)?sst(.5,1.4,age)*sst(.45,.9,bt)*sst(2.,6.,px*rd*4.):0.;
      if(wet>0.) hgt=mix(hgt,sqrt(max(0.,1.-d2))*rd/13.*.75,wet);
    }
    N=bump(N,vWpos,hgt);
  }

  float dr=length((vL-DOME)*vec3(1.,.80,1.))/1.15;
  float ao=mix(.16,1.,sst(.35,1.0,dr));
  if(k>=6) ao=mix(.55,1.,sst(-.1,-.9,vL.y));
  if(m==1) ao*=mix(.16,1.,sst(.30,1.,s))*mix(.45,1.,p.prm.x);
  if(m==0) ao*=mix(.42,1.,sst(.0,.32,s))*(p.ex.w>.5||p.prm.z==0.?1.:mix(.62,1.,sst(.18,.62,s)));

  float sh=shadow(N);

  if(m==0||m==1){
    float lt=lightOf(vL,.25)*sst(0.,.25,bt);
    float e1=m==0?au:s, rim=pow(sst(m==0?.66:.80,1.,e1+.16*(vn(vec3(s*19.,u*7.,id*61.))-.5)),2.2);
    float pw=m==0?(p.prm.z==0.?.45:mix(.25,1.,sst(.15,.55,s))):.12*p.prm.x;
    emi+=vec3(1.,.46,.17)*rim*lt*pw*(.92+.16*c.w)*.05;
  }
  if(m==0&&length(p.o.xyz-HERO)<.16&&T>BEAT.x-.2&&bt>0.){
    float bd_=length(vL-HERO), w=beat(bd_);
    float ve=sst(.50,.80,streak(u,s,id))+.9*exp(-pow(u/.06,2.));
    emi+=vec3(1.,.30,.055)*w*ve*.42*sst(.0,.3,bt);
  }
  float fm=1.;
  if(m==1) fm=mix(.16,1.,pow(clamp(dot(N,V),0.,1.),1.6))*mix(.22,1.15,sst(.35,1.,s))*mix(.55,1.,p.prm.x);
  float ht=exp(-age/.16); emi+=fm*fireCol(.16+.50*ht)*ht*.85*(.5+c.w);
  if(bt<1.){
    float ed=exp(-bt/.050); float mid=exp(-bt/.17);
    emi+=fireCol(clamp(ed*1.15,0.,1.))*ed*4.2*(.45+c.w)+vec3(.9,.10,.01)*mid*.45*(.3+1.2*c.w);
  }

  vec3 Ns=normalize(vN); if(dot(Ns,V)<0.) Ns=-Ns;
  float hand=streak(u*1.2,s,id)-.5;
  float tone=.08+.92*pow(clamp(dot(Ns,KEY)*.8+.2,0.,1.),1.15)*mix(.22,1.,sh)+.12*max(dot(Ns,V),0.);
  tone*=mix(.55,1.,clamp(ao,0.,1.));
  for(int i=0;i<2;i++){
    vec3 d=(i==0?SPK0:SPK1)-vWpos; float q=dot(d,d);
    tone+=SPKI[i]*.55*(max(dot(Ns,d/sqrt(q)),0.)*.8+.2)/(.16+q);
  }
  vec3 q0_,q1_,q2_,q3_,q4_; float acc=0., ink=0.; bool gold=false;
  float lt2=m==0?lightOf(vL,.25)*sst(0.,.25,bt):0.;
  if(m==0){
    bool bd=p.prm.z==0.;
    gold=bd||((au<.24-.40*s+.16*hand)&&(s+.3*hand<.48));
    if(!bd) ink=max(step(.5,freckles(mt,u,15.,.034,.40*sst(.02,.12,s)*(1.-sst(.30,.62,s)),id)),0.);
    ink=max(ink,step(au/(1.15-s),.014)); acc=step(.895,au+.05*hand);
    tone-=.17*sst(6.2,8.,T)*(1.-sst(9.2,9.8,T));
    tone+=.16*(au-.42)-.10*s+.05*hand;
    float t=clamp((p.c0.r-.18)/.31,0.,1.);
    q0_=hx(0x330A3E); q1_=mix(hx(0x6E1048),hx(0x861444),t); q2_=mix(hx(0xB81A3E),hx(0xD02438),t);
    q3_=mix(hx(0xE63C30),hx(0xF8562C),t); q4_=mix(hx(0xFF7E38),hx(0xFFA03C),t);
  } else if(m==1){
    q0_=hx(0x22083C); q1_=hx(0x52104E); q2_=hx(0x921456); q3_=hx(0xD02A62); q4_=hx(0xFF6E7C);
    acc=step(.93,s)*step(.35,p.prm.x); tone*=mix(.55,1.08,s);
  } else if(m==2||m==7){
    q0_=hx(0x0C2340); q1_=hx(0x12474A); q2_=hx(0x1F7A48); q3_=hx(0x5CB03C); q4_=hx(0xC6E04A);
    ink=m==2?step(au,.04)*.5:0.; if(m==7) tone*=.82;
  } else if(m==4){
    q0_=hx(0x2A0A40); q1_=hx(0x5C1060); q2_=hx(0x9C1A6A); q3_=hx(0xE0407A); q4_=hx(0xFFA0A0);
  } else if(m==8){
    q0_=hx(0x3B0A3C); q1_=hx(0x7E1245); q2_=hx(0xC81E3C); q3_=hx(0xF24A2E); q4_=hx(0xFFF0C0);
    tone=tone*.8+.5*step(.975,dot(reflect(-KEY,Ns),V));
  } else gold=true;
  if(gold){
    q0_=hx(0x5A1E30); q1_=hx(0x9C3C1E); q2_=hx(0xDC7A1E); q3_=hx(0xFFBE32); q4_=hx(0xFFF08C);
  }
  float lv=floor(clamp(tone*.88+.08*hand,0.,.999)*5.)-step(.4,ink)*2.;
  vec3 c1=lv<.5?q0_:lv<1.5?q1_:lv<2.5?q2_:lv<3.5?q3_:q4_;
  if(m==1) c1=mix(c1,lv<1.5?q2_:q4_,acc);
  if(m==0&&p.prm.z>0.) c1=mix(c1,hx(0xFFE48C),acc*step(.45,lt2));
  if(bt<1.) c1*=mix(vec3(1.),vec3(.34,.20,.24),floor((1.-sst(.05,.50,bt))*3.+.5)/3.);
  col=inv(c1);
  frag=vec4(col+emi, m==0&&p.prm.z>0.?lt2:0.);
  glow=vec4(emi, float(vP)+1.);
}`;

  // Particles fragment shader (single color output for litfb)
  const PT_FS = HEADER + `
in vec4 vC;
in float vSoft;
layout(location=0) out vec4 frag;
void main(){
  vec2 d=gl_PointCoord*2.-1.;
  float r=dot(d,d);
  if(r>1.) discard;
  float a=mix(1.-r*r, exp(-r*4.5)*(1.-r), vSoft);
  frag=vec4(vC.rgb*a, 0.);
}`;

  const PT_HEAD = COMMON + `
uniform mat4 VP;
uniform float PXU, PSCALE, PDENS_INV;
out vec4 vC;
out float vSoft;
void put(vec3 w, float size, float minpx){
  gl_Position=VP*vec4(w,1.);
  float z=max(gl_Position.w,.05);
  float spread=clamp(pow(PDENS_INV*0.35, 0.25), 1.0, 1.85);
  float mp=max(1.0, minpx*PSCALE*spread);
  float s=size*PXU/z*spread;
  float k=min(1., s/mp);
  vC*=k*k*sst(.25,.9,z)*(PDENS_INV/(spread*spread));
  gl_PointSize=clamp(max(s,mp), 1., 900.*PSCALE);
}
void hide(){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; vC=vec4(0.); vSoft=0.; }
vec3 curl(vec3 p){
  return vec3(sin(p.y*2.1+p.z*1.3)+.5*sin(p.z*4.3+1.),
              sin(p.z*1.9+p.x*1.7)+.5*sin(p.x*3.9+2.),
              sin(p.x*2.3+p.y*1.1)+.5*sin(p.y*4.7+3.));
}
`;

  const FLY_VS = PT_HEAD + `
layout(location=0) in vec4 a;
layout(location=1) in int pid;
void main(){
  Patch p=getPatch(pid);
  float tb=birthOf(p,a.x,a.y,a.z);
  float dur=mix(.30,1.05,a.w*a.w); dur=min(dur,tb-HITT);
  float te=tb-dur; vSoft=.35;
  if(T<te||T>tb||dur<.02){ hide(); return; }
  float x=(T-te)/dur, e=1.-pow(1.-x,1.9);
  vec3 r3=h31(a.z*7919.+float(pid)*13.7);
  int k=r3.x<.5?0:1;
  vec3 A=pathAt(k,te).xyz;
  vec3 B=rotY(surf(p,a.x,a.y,bloomOf(p)),TH);
  float ra=length(A.xz), rb=length(B.xz), fa=atan(A.z,A.x), fb=atan(B.z,B.x);
  float df=mod(fb-fa,TAU); if(df>PI*1.5) df-=TAU;
  float r=mix(ra,rb,e)+sin(PI*x)*(.10+.42*r3.y*r3.y), f=fa+df*e;
  vec3 w=vec3(cos(f)*r, mix(A.y,B.y,e)+sin(PI*x)*(.28*r3.z-.05), sin(f)*r);
  w+=curl(w*1.6+r3*2.)*.07*sin(PI*x);
  vec3 tint=k==0?vec3(1.,.17,.05):vec3(1.,.52,.14);
  float h=1.-x;
  vC=vec4(mix(tint,vec3(1.,.72,.36),.6*h*h)*(.05+.42*h*h*h)*(.2+1.8*r3.y*r3.y*r3.y)*sst(.0,.25,T-HITT),0.);
  put(w,.0075+.006*r3.x,2.2);
}`;

  const ASH_VS = PT_HEAD + `
layout(location=0) in vec4 a;
layout(location=1) in int pid;
uniform float WRAP;
void main(){
  float t=T+WRAP;
  Patch p=getPatch(pid);
  float d0=length(p.o.xyz-HERO);
  if(t<TBURN+1.42*sqrt(max(d0-.9,0.))-.75 || t>TBURN+1.42*sqrt(d0+1.2)+2.75){ hide(); return; }
  vec3 q=surf(p,a.x,a.y,1.);
  float tb=burnOf(q,a.x,a.y,int(p.o.w+.5)), g=t-tb;
  vec3 r3=h31(a.z*6151.+float(pid)*7.3);
  float life=mix(.5,2.5,a.w*a.w); life=min(life,max(.35,TEND+.35-tb)); vSoft=.2;
  if(g<0.||g>life){ hide(); return; }
  float x=g/life;
  vec3 w=rotY(q,TH);
  float r=length(w.xz), f=atan(w.z,w.x);
  float lift=g*g*(.55+.9*r3.x)+.22*g;
  f+=(1.5*g+.55*g*g)*(.6+.6*r3.y);
  r=r*(1.-.30*sst(0.,.8,g))+.30*g*(.3+r3.z)+.16*lift;
  w=vec3(cos(f)*r, w.y+lift, sin(f)*r);
  w+=curl(w*1.3+vec3(0.,-t*.5,0.)+r3*1.5)*.13*min(g,1.);
  float hot=exp(-g/(.16+1.1*r3.x*r3.x));
  vec3 ash=vec3(.0065,.0052,.0050)*(.4+r3.y);
  vC=vec4((fireCol(hot*.9)*hot*.9*(.04+2.4*pow(r3.x,5.))+ash)*(1.-sst(.55,1.,x)),0.);
  put(w,.0075+.010*r3.y*r3.y,2.0);
}`;

  const TRAIL_VS = PT_HEAD + `
layout(location=0) in vec4 a;
layout(location=1) in int pid;
void main(){
  float g=mod(T-a.x,TEND);
  vec3 r3=h31(a.y*9173.+a.x*31.), q3=h31(a.z*5077.+3.);
  bool core=a.w<.42;
  float life=core?.17:mix(.25,1.1,r3.x*r3.x);
  vec4 s=pathAt(pid,a.x); vSoft=core?.9:.3;
  if(g>life||s.w<.01){ hide(); return; }
  vec3 v=(pathAt(pid,a.x+.008).xyz-pathAt(pid,a.x-.008).xyz)/.016;
  float x=g/life; vec3 w=s.xyz; vec3 rnd=normalize(q3-.5)*pow(r3.y,.6);
  vec3 tint=pid==0?vec3(1.,.11,.035):vec3(1.,.50,.11), hot=pid==0?vec3(1.,.50,.26):vec3(1.,.80,.42);
  if(core){
    w+=rnd*.022*(.3+x);
    vC=vec4(mix(hot,tint,sst(0.,.6,x))*pow(1.-x,1.8)*.13*s.w,0.);
    put(w,mix(.052,.012,x),2.);
  } else {
    float d=1.-exp(-g*3.2);
    w+=(v*.16+rnd*.85)*d/3.2+vec3(0.,.10,0.)*g*g;
    w+=curl(w*2.+r3)*.05*g;
    vC=vec4(mix(hot,tint,sst(0.,.5,x))*(1.-x)*(1.-x)*2.6*(.2+r3.z*r3.z*1.6)*s.w,0.);
    put(w,.010+.008*q3.x,2.2);
  }
}`;

  const BURST_VS = PT_HEAD + `
layout(location=0) in vec4 a;
layout(location=1) in int pid;
uniform vec3 HITP;
void main(){
  float g=T-HITT;
  vec3 r3=h31(a.x*8087.+1.), q=h31(a.y*4099.+5.);
  float life=mix(.25,1.35,r3.x*r3.x);
  vSoft=.3;
  if(g<0.||g>life){ hide(); return; }
  float x=g/life, z=2.*q.x-1., f=TAU*q.y;
  vec3 d=vec3(sqrt(max(0.,1.-z*z))*cos(f), z, sqrt(max(0.,1.-z*z))*sin(f));
  float sp=mix(.6,4.6,pow(r3.y,1.8));
  if(pid==1){ d=normalize(vec3(cos(f),.16*z+.18*sin(f+.8),sin(f))); sp=4.3+.5*q.z; life*=.6; }
  float dr=3.4;
  vec3 w=HITP+d*sp*(1.-exp(-g*dr))/dr+vec3(0.,-.35*g*g,0.);
  w+=curl(w*2.2+r3)*.10*g;
  vec3 tint=a.z<.5?vec3(1.,.13,.04):vec3(1.,.52,.12);
  x=min(g/life,1.);
  vC=vec4(mix(vec3(1.,.82,.50),tint,sst(0.,.35,x))*(1.-x)*(1.-x)*2.4*(.08+r3.z*r3.z*r3.z*1.8)*sst(-.02,.14,g),0.);
  put(w,.011+.010*q.z,2.3);
}`;

  // Screen-aligned quad flare (avoids WebGL2 gl_PointSize hardware cap!)
  const FLARE_VS = HEADER + `
uniform mat4 VP;
uniform float PXU;
uniform vec2 RES;
uniform vec4 uPos;
uniform vec3 uCol;
layout(location=0) in vec2 corner;
out vec2 vLocal;
out vec3 vCol;
void main(){
  vec4 clip=VP*vec4(uPos.xyz,1.);
  float maxPx=1800.*(RES.y/3840.);
  float diam=min(uPos.w*PXU/max(clip.w,0.05), maxPx);
  vec2 ndcHalf=vec2(diam)/RES;
  gl_Position=vec4(clip.xy + corner*ndcHalf*clip.w, clip.z, clip.w);
  vLocal=corner;
  vCol=uCol;
}`;

  const FLARE_FS = HEADER + `
uniform sampler2D uDep;
uniform int uDepScale;
in vec2 vLocal;
in vec3 vCol;
layout(location=0) out vec4 frag;
layout(location=1) out vec4 glow;
void main(){
  float r=dot(vLocal,vLocal);
  if(r>1.) discard;
  if(uDepScale>0){
    ivec2 dq=clamp(ivec2(gl_FragCoord.xy)*uDepScale, ivec2(0), textureSize(uDep,0)-1);
    if(gl_FragCoord.z > texelFetch(uDep, dq, 0).r) discard;
  }
  float a=exp(-r*4.5)*(1.-r);
  frag=vec4(vCol*a, 0.);
  glow=frag;
}`;

  const QUAD_VS = HEADER + `
layout(location=0) in vec2 g;
out vec2 uv;
void main(){ uv=g*.5+.5; gl_Position=vec4(g,0.,1.); }`;

  const COMPOSE_FS = HEADER + `
uniform sampler2D S, G, D;
uniform vec3 LH;
uniform float SMOKE, FIRE;
in vec2 uv;
layout(location=0) out vec4 frag;
vec3 studio(){
  vec2 as=vec2(.5625,1.), e=(uv-vec2(.5,.60))*as; float d=dot(e,e);
  vec3 c=vec3(.0330,.0062,.0072)*exp(-d*9.)+vec3(.0090,.0022,.0030)*exp(-d*2.6);
  e=(uv-LH.xy)*as;
  c+=(vec3(.022,.0052,.0034)*LH.z+vec3(.040,.0120,.0035)*FIRE)*exp(-dot(e,e)*8.);
  return c;
}
void main(){
  ivec2 q=ivec2(gl_FragCoord.xy);
  vec3 c=texelFetch(S,q,0).rgb, g=texelFetch(G,q,0).rgb;
  vec3 o=max(c-g,0.)+g;
  if(SMOKE>.001 && texelFetch(D,q,0).r>=1.) o+=studio()*SMOKE;
  frag=vec4(o, texelFetch(S,q,0).a);
}`;

  const PIXEL_FS = HEADER + `
uniform sampler2D S, G, D, P;
uniform int CELL, PMIP, LOW_GRID;
uniform ivec2 ANCH;
uniform float PULSE, TT, RING, ASH, BIG, HAS_AURA;
uniform vec2 LV, BEAT;
uniform vec4 H0, H1;
uniform vec3 HC;
layout(location=0) out vec4 frag;
layout(location=1) out vec4 glow;

ivec2 at(ivec2 c){ return clamp(c*CELL+ANCH+CELL/2, ivec2(0), textureSize(G,0)-1); }
float id(ivec2 c){ return texelFetch(G,at(c),0).a; }
float dz(ivec2 c){ return texelFetch(D,at(c),0).r; }
float au(ivec2 c){ return texelFetch(S,at(c),0).a; }
vec3 hx(int h){ return pow(vec3(float((h>>16)&255),float((h>>8)&255),float(h&255))/255.,vec3(2.2)); }

vec3 ramp(float l,float gold){
  int i=int(l);
  vec3 a=i<=1?hx(0x3A0B4A):i==2?hx(0x7C1250):i==3?hx(0xD01E46):i==4?hx(0xFF5238):i==5?hx(0xFFB070):hx(0xFFF4DC);
  vec3 b=i<=1?hx(0x4A1640):i==2?hx(0x96342A):i==3?hx(0xE2701C):i==4?hx(0xFFB22C):i==5?hx(0xFFE676):hx(0xFFFBE4);
  return mix(a,b,step(.5,gold));
}

float bayer(ivec2 p){
  int x=p.x&3, y=p.y&3;
  int m[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);
  return (float(m[y*4+x])+.5)/16.;
}

// 5x7 handcrafted pixel font for "te amo mucho" / "mely"
int glyphRow(int ch, int row){
  if(row<0||row>6) return 0;
  if(ch==1){ int g[7]=int[7](0x04,0x04,0x0E,0x04,0x04,0x06,0x00); return g[row]; } // t
  if(ch==2){ int g[7]=int[7](0x00,0x0E,0x11,0x1F,0x10,0x0F,0x00); return g[row]; } // e
  if(ch==3){ int g[7]=int[7](0x00,0x0E,0x01,0x0F,0x11,0x0F,0x00); return g[row]; } // a
  if(ch==4){ int g[7]=int[7](0x00,0x1A,0x15,0x15,0x15,0x15,0x00); return g[row]; } // m
  if(ch==5){ int g[7]=int[7](0x00,0x0E,0x11,0x11,0x11,0x0E,0x00); return g[row]; } // o
  if(ch==6){ int g[7]=int[7](0x00,0x11,0x11,0x11,0x11,0x0F,0x00); return g[row]; } // u
  if(ch==7){ int g[7]=int[7](0x00,0x0E,0x11,0x10,0x11,0x0E,0x00); return g[row]; } // c
  if(ch==8){ int g[7]=int[7](0x10,0x10,0x1E,0x11,0x11,0x11,0x00); return g[row]; } // h
  if(ch==9){ int g[7]=int[7](0x0C,0x04,0x04,0x04,0x04,0x0E,0x00); return g[row]; } // l
  if(ch==10){ int g[7]=int[7](0x00,0x11,0x11,0x11,0x0F,0x01,0x0E); return g[row]; } // y
  return 0;
}

bool textMask(ivec2 sc, out float gradY){
  gradY=0.5;
  // Line 1: "te amo mucho" (12 chars, 6 cols each = 72 px, scale 2 -> 144 px wide, x=63..206, y=72..85)
  ivec2 p1=sc-ivec2(63,72);
  if(p1.x>=0 && p1.x<144 && p1.y>=0 && p1.y<14){
    int gx=p1.x/2, gy=6-(p1.y/2);
    int ci=gx/6, col=gx%6;
    if(col<5){
      int s1[12]=int[12](1,2,0,3,4,5,0,4,6,7,8,5);
      int bits=glyphRow(s1[ci], gy);
      if(((bits>>(4-col))&1)==1){ gradY=float(p1.y)/13.; return true; }
    }
  }
  // Line 2: "mely" (4 chars, 6 cols each = 24 px, scale 3 -> 72 px wide, x=99..170, y=42..62)
  ivec2 p2=sc-ivec2(99,42);
  if(p2.x>=0 && p2.x<72 && p2.y>=0 && p2.y<21){
    int gx=p2.x/3, gy=6-(p2.y/3);
    int ci=gx/6, col=gx%6;
    if(col<5){
      int s2[4]=int[4](4,2,9,10);
      int bits=glyphRow(s2[ci], gy);
      if(((bits>>(4-col))&1)==1){ gradY=float(p2.y)/20.; return true; }
    }
  }
  return false;
}

float star(ivec2 c, vec4 h, float big){
  ivec2 d=abs(c-ivec2(floor((h.xy-vec2(ANCH))/float(CELL))));
  if(h.w<.05||dz(c)<h.z) return 0.;
  int f=int(TT*15.)&1;
  int L=int(round((f==0?7.:5.)*big*h.w));
  int K=int(round((f==0?2.:3.)*big*h.w));
  int mn=min(d.x,d.y), mx=max(d.x,d.y);
  if(mx<=1) return 6.;
  if(mn==0&&mx<=L) return mx<=L/2?6.:mx<L?5.:4.;
  if(mn==1&&mx<=2) return 5.;
  if(d.x==d.y&&mx<=K) return 4.;
  return 0.;
}

void main(){
  ivec2 c = LOW_GRID>0 ? ivec2(gl_FragCoord.xy) : ivec2(floor(vec2(ivec2(gl_FragCoord.xy)-ANCH)/float(CELL)));
  ivec2 o=c*CELL+ANCH, lim=textureSize(S,0)-1;
  vec3 k=vec3(0.), gl=vec3(0.), p=vec3(0.);

  if(CELL>=4){
    vec3 v[16], g[16], m=vec3(0.);
    int st=CELL/4, off=st/2;
    ivec2 plim=PMIP>0 ? textureSize(P,1)-1 : lim;
    for(int i=0;i<16;i++){
      ivec2 q=clamp(o+ivec2(i%4,i/4)*st+off, ivec2(0), lim);
      v[i]=texelFetch(S,q,0).rgb;
      g[i]=texelFetch(G,q,0).rgb;
      m+=sqrt(max(v[i],0.));
      p+=PMIP>0 ? texelFetch(P,clamp(q>>1,ivec2(0),plim),1).rgb : texelFetch(P,q,0).rgb;
    }
    m/=16.; p/=16.;
    int b=0; float bd=1e9;
    for(int i=0;i<16;i++){
      vec3 e=sqrt(max(v[i],0.))-m;
      float d=dot(e,e);
      if(d<bd){ bd=d; b=i; }
    }
    k=v[b]; gl=g[b];
  } else if(CELL==2){
    vec3 v[4], g[4], m=vec3(0.);
    for(int i=0;i<4;i++){
      ivec2 q=clamp(o+ivec2(i&1,i>>1), ivec2(0), lim);
      v[i]=texelFetch(S,q,0).rgb;
      g[i]=texelFetch(G,q,0).rgb;
      m+=sqrt(max(v[i],0.));
      p+=texelFetch(P,q,0).rgb;
    }
    m/=4.; p/=4.;
    int b=0; float bd=1e9;
    for(int i=0;i<4;i++){
      vec3 e=sqrt(max(v[i],0.))-m;
      float d=dot(e,e);
      if(d<bd){ bd=d; b=i; }
    }
    k=v[b]; gl=g[b];
  } else {
    ivec2 q=clamp(c, ivec2(0), lim);
    k=texelFetch(S,q,0).rgb;
    gl=texelFetch(G,q,0).rgb;
    p=texelFetch(P,q,0).rgb;
  }

  float i0=id(c), z0=dz(c);
  const ivec2 N[4]=ivec2[4](ivec2(1,0),ivec2(-1,0),ivec2(0,1),ivec2(0,-1));
  bool ln=false;
  for(int i=0;i<4;i++) if(abs(id(c+N[i])-i0)>.5 && dz(c+N[i])<z0-1e-5) ln=true;

  float eg=max(gl.r,max(gl.g,gl.b));
  if(eg>.16){
    float l=clamp(floor(1.05*log2(eg/.16)+1.+.95*bayer(c)),1.,6.);
    vec3 f=ramp(l,1.);
    k=max(k-gl,0.)*.55; k=max(k,f); gl=f*.35*step(2.5,l);
  } else {
    gl=vec3(0.);
  }
  if(ln&&i0>.5) k=k*vec3(.22,.12,.30)+vec3(.0030,.0006,.0052);

  if(HAS_AURA>.5 && au(c)<.02){
    float a1=0., a2=0., a3=0.;
    int radA=LOW_GRID>0?2:3;
    for(int y=-3;y<=3;y++){
      if(abs(y)>radA) continue;
      for(int x=-3;x<=3;x++){
        if(abs(x)>radA) continue;
        float r=length(vec2(float(x),float(y)));
        if(r>3.3||r<.5) continue;
        ivec2 q=c+ivec2(x,y);
        float a=au(q)*step(dz(q),z0+1e-4);
        if(r<1.5) a1=max(a1,a); else if(r<2.4) a2=max(a2,a); else a3=max(a3,a);
      }
    }
    bool ck=((c.x+c.y)&1)==0;
    vec3 au_=vec3(0.);
    if(a1>.30) au_=vec3(1.10,.66,.20);
    else if(a2>.75&&(ck||a2>1.05)) au_=vec3(.80,.24,.045);
    else if(a3>.75&&PULSE>.35&&ck) au_=vec3(.60,.09,.03);
    if(au_.r>0.){ k=au_; gl=au_*.55; }
  }

  float e=max(p.r,max(p.g,p.b));
  float l=e>.010?floor(LV.x*log2(e/LV.y)+1.+.95*bayer(c)):0.;
  float gd=ASH>.5||(p.g-.5*p.b)/max(p.r,1e-4)>.41?1.:0.;
  l=clamp(l,0.,6.);
  float s0=star(c,H0,BIG), s1=star(c,H1,BIG);
  if(s0>l){ l=s0; gd=0.; }
  if(s1>l){ l=s1; gd=1.; }
  if(RING>0.){
    vec2 d=(vec2(c)+.5-(HC.xy-vec2(ANCH))/float(CELL));
    float rr=length(d)-RING*95.;
    float w=3.5*(1.-RING)+.6;
    if(abs(rr)<w){
      float q=floor(6.4-5.2*RING-abs(rr)/w*1.5+.5*bayer(c));
      if(q>l){ l=q; gd=1.; }
    }
  }
  if(l>=1.){
    vec3 f=ramp(l,gd);
    k=l>=3.?f:max(k,f);
    gl=max(gl,f*(l>=5.?.42:l>=4.?.26:l>=3.?.10:.02));
  }

  // Heartbeat pixel message: "te amo mucho" / "mely"
  if(TT>BEAT.x-.22 && TT<BEAT.y+2.05){
    ivec2 sc = LOW_GRID>0 ? ivec2(gl_FragCoord.xy) : ivec2(gl_FragCoord.xy)/CELL;
    if(sc.x>=58 && sc.x<=212 && sc.y>=38 && sc.y<=90){
      float fin=smoothstep(BEAT.x-.18, BEAT.x+.16, TT);
      float fout=1.-smoothstep(BEAT.y+1.05, BEAT.y+1.95, TT);
      float vis=fin*fout;
      if(vis>0.01){
        float gy=0.;
        bool on=textMask(sc, gy);
        bool ol=false;
        if(!on){
          float dummy;
          for(int oy=-1;oy<=1;oy++) for(int ox=-1;ox<=1;ox++){
            if((ox!=0||oy!=0) && textMask(sc+ivec2(ox,oy), dummy)) ol=true;
          }
        }
        float th=bayer(sc);
        if(on && vis>th){
          float hb=exp(-pow((TT-BEAT.x)/.10,2.))+.5*exp(-pow((TT-BEAT.x-.24)/.11,2.))
                  +exp(-pow((TT-BEAT.y)/.10,2.))+.5*exp(-pow((TT-BEAT.y-.24)/.11,2.));
          vec3 colT=gy<.35?hx(0xFFB22C):gy<.75?hx(0xFFE676):hx(0xFFFBE4);
          if(hb>.35) colT=mix(colT, hx(0xFFFBE4), min(hb*.7,1.));
          if(fout<.85) colT=mix(hx(0xFF5238), colT, fout/.85);
          k=colT*(1.05+.55*hb);
          gl=max(gl, colT*(.32+.45*hb));
        } else if(ol && vis>th*.85){
          k=hx(0x22083C);
          gl*=0.25;
        }
      }
    }
  }

  frag=vec4(k,1.);
  glow=vec4(gl,0.);
}`;

  const RESOLVE_FS = HEADER + `
uniform sampler2D S;
uniform int SS;
in vec2 uv;
layout(location=0) out vec4 frag;
void main(){
  ivec2 b=ivec2(gl_FragCoord.xy)*SS;
  vec3 c=vec3(0.); float w=0.;
  for(int y=0;y<SS;y++) for(int x=0;x<SS;x++){
    vec3 t=texelFetch(S,b+ivec2(x,y),0).rgb;
    float k=1./(1.+max(t.r,max(t.g,t.b)));
    c+=t*k; w+=k;
  }
  frag=vec4(c/w,1.);
}`;

  const DOWN_FS = HEADER + `
uniform sampler2D S;
uniform float TH_;
in vec2 uv;
layout(location=0) out vec4 frag;
void main(){
  vec2 p=.5/vec2(textureSize(S,0));
  vec3 c=texture(S,uv).rgb*4.;
  c+=texture(S,uv+p*vec2(2.,2.)).rgb+texture(S,uv+p*vec2(-2.,2.)).rgb
    +texture(S,uv+p*vec2(2.,-2.)).rgb+texture(S,uv-p*vec2(2.,2.)).rgb;
  c/=8.;
  if(TH_>0.){ float m=max(c.r,max(c.g,c.b)); c*=smoothstep(TH_,TH_*2.2,m); c=min(c,vec3(12.)); }
  frag=vec4(c,1.);
}`;

  const UP_FS = HEADER + `
uniform sampler2D S;
in vec2 uv;
layout(location=0) out vec4 frag;
void main(){
  vec2 p=1./vec2(textureSize(S,0));
  vec3 c=texture(S,uv).rgb*4.;
  c+=2.*(texture(S,uv+p*vec2(1.,0.)).rgb+texture(S,uv-p*vec2(1.,0.)).rgb
        +texture(S,uv+p*vec2(0.,1.)).rgb+texture(S,uv-p*vec2(0.,1.)).rgb);
  c+=texture(S,uv+p).rgb+texture(S,uv-p).rgb+texture(S,uv+p*vec2(1.,-1.)).rgb+texture(S,uv+p*vec2(-1.,1.)).rgb;
  frag=vec4(c/16.,1.);
}`;

  const FINAL_FS = HEADER + `
uniform sampler2D S, B;
uniform float BLOOM, WARM;
uniform vec2 CEN;
in vec2 uv;
layout(location=0) out vec4 frag;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec4 s=texture(S,uv);
  vec2 d=(uv-CEN)*vec2(.5625,1.);
  vec3 c=s.rgb+texture(B,uv).rgb*BLOOM;
  c+=vec3(.030,.0085,.0065)*exp(-dot(d,d)*9.)*WARM+vec3(.0011,.0009,.0012);
  vec2 v=(uv-.5); c*=1.-.55*dot(v,v);
  c=aces(c*.92);
  c=pow(max(c,0.),vec3(1./2.2));
  c+=(h(gl_FragCoord.xy)+h(gl_FragCoord.xy+71.)-1.)*1.8/255.;
  frag=vec4(c,1.);
}`;

  FL.SHADERS = {
    MESH_VS, SHADOW_VS, SHADOW_FS, MESH_FS,
    PT_FS, FLY_VS, ASH_VS, TRAIL_VS, BURST_VS,
    FLARE_VS, FLARE_FS,
    QUAD_VS, COMPOSE_FS, PIXEL_FS, RESOLVE_FS, DOWN_FS, UP_FS, FINAL_FS,
  };
})(window.FlameLily);
