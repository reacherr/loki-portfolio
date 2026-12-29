// The 3D scene: a gamepad and a bust of Loki, both signed distance fields.
//
// The formulas are heavy, and DirectX's shader compiler takes minutes on them if they are
// inlined into a raymarcher. So each is evaluated once at startup into a 3D texture (the
// bake* programs), and the per-frame shader only looks those up.

export const volumes = {
  head: { c: [0, 0.19, -0.02], h: [1.0, 1.15, 0.98], size: [144, 160, 136] },
  body: { c: [0, -1.62, -0.08], h: [1.42, 1.5, 0.74], size: [144, 144, 72] },
  pad: { c: [0, -0.13, 0.0], h: [1.4, 0.92, 0.52], size: [152, 100, 64] },
};

const LIB = `
float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){
  vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float smax(float a,float b,float k){ return -smin(-a,-b,k); }
float ell(vec3 p,vec3 r){ float a=length(p/r), b=length(p/(r*r)); return a*(a-1.)/b; }
float cap(vec3 p,vec3 a,vec3 b,float r){ vec3 pa=p-a,ba=b-a; return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.))-r; }
float cone(vec3 p,vec3 a,vec3 b,float r1,float r2){ vec3 pa=p-a,ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); return length(pa-ba*h)-mix(r1,r2,h); }
float box(vec3 p,vec3 b,float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float cyl(vec3 p,float r,float h,float e){ vec2 d=abs(vec2(length(p.xy),p.z))-vec2(r,h)+e; return min(max(d.x,d.y),0.)+length(max(d,0.))-e; } // axis z
vec2 mn(vec2 a,vec2 b){ return a.x<b.x?a:b; }
const vec3 EYE=vec3(.222,.030,.465);
const vec3 PIVOT=vec3(0.,-.55,-.15);
`;

const bake = (shapes) => `#version 300 es
precision highp float;
out vec4 o;
uniform vec3 uC, uH, uSize;
uniform float uZ, uScale;
${LIB}${shapes}
void main(){ o=shapes(uC+uH*(vec3(gl_FragCoord.xy,uZ+.5)/uSize*2.-1.))/uScale+.5; }`;

const BEARD = `
float beardMask(vec3 p){
  float x=abs(p.x);
  float jaw=smoothstep(.07,-.05,p.y+1.00-x*1.72)*smoothstep(.02,-.14,p.y);
  float must=smoothstep(.034,.004,abs(p.y+.318+x*x*2.1)-.024)*smoothstep(.235,.20,x)*(.55+.45*smoothstep(.0,.035,x));
  float corner=smoothstep(.040,.012,abs(x-.205))*smoothstep(-.33,-.37,p.y)*smoothstep(-.50,-.45,p.y);
  float chin=smoothstep(1.12,.88,length(vec2(x,p.y+.675)/vec2(.27,.125)));
  float soul=smoothstep(.075,.035,x-max(0.,-.52-p.y)*.6)*smoothstep(-.485,-.515,p.y)*smoothstep(-.70,-.62,p.y);
  return max(max(max(jaw,chin),max(soul,corner*.85)),must)*smoothstep(-.25,.05,p.z);
}
`;

const STRANDS = `
// Combed up and back: strands radiate from the brow, uneven in width and slightly wavy.
// Returns coarse locks and fine strands, each 0..1.
vec2 strands(vec3 p){
  vec2 c=p.xy-vec2(-.05,-.05);
  float a=atan(c.x,c.y), l=length(c);
  a+=.10*sin(l*5.+a*3.)+.05*sin(l*11.-a*5.);
  return vec2(noise(vec3(a*7.,l*1.6,p.z*2.5)),noise(vec3(a*25.,l*2.4+3.,p.z*6.)));
}
`;

// skin, hair, headphones, cushions and ring
export const bakeHead = bake(`${BEARD}${STRANDS}
vec4 shapes(vec3 p){
  vec3 q=vec3(abs(p.x),p.yz);
  vec4 o;
  // headphones
  vec3 b=p; b.y=(b.y-.06)*.655;
  float ring=length(b.xy)-.785;
  float band=max(length(max(abs(vec2(ring,p.z+.06))-vec2(.022,.10),0.))-.028,-p.y);
  vec3 c=q-vec3(.705,-.03,-.03);
  c.xz=mat2(.985,-.17,.17,.985)*c.xz;
  vec3 cz=vec3(c.z,c.y*.86,c.x);
  o.b=min(band*.8,cyl(cz-vec3(0,0,.07),.255,.075,.05));
  o.a=min(cyl(cz-vec3(0,0,-.055),.245,.075,.06),max(abs(length(cz.xy)-.165)-.018,abs(cz.z-.145)-.012));
  float h=ell(p-vec3(0,.38,-.20),vec3(.640,.66,.70));
  // tall front, brushed back off the forehead
  h=smin(h,ell(p-vec3(.03,.86,.16),vec3(.50,.330,.50)),.16);
  h=smin(h,ell(p-vec3(-.32,.76,.14),vec3(.33,.300,.44)),.14);
  h=smin(h,ell(p-vec3(.36,.76,.12),vec3(.33,.310,.44)),.14);
  // full sides that flare out over the ears
  h=smin(h,ell(q-vec3(.585,.44,.02),vec3(.235,.42,.36)),.14);
  // clear forehead and temples
  h=smax(h,-box(p-vec3(.02,.10,.80),vec3(.445,.515,.64),.20),.05);
  h=smax(h,-ell(q-vec3(.12,-.20,.55),vec3(.43,.62,.52)),.04);
  float l=1e3;
  // feathered ends
  l=min(l,cone(q,vec3(.66,.34,.08),vec3(.80,.12,.06),.11,.020));
  l=min(l,cone(q,vec3(.56,.22,.16),vec3(.615,-.03,.16),.09,.018));
  l=min(l,cone(q,vec3(.68,.58,.0),vec3(.88,.42,.0),.12,.020));
  l=min(l,cone(p,vec3(-.52,.86,.02),vec3(-.76,.92,-.05),.12,.03));
  l=min(l,cone(p,vec3(.56,.86,.02),vec3(.80,.80,-.05),.12,.03));
  l=min(l,cone(p,vec3(-.16,1.06,.08),vec3(-.24,1.20,-.02),.11,.02));
  l=min(l,cone(p,vec3(.20,1.08,.06),vec3(.30,1.21,-.04),.11,.02));
  h=smin(h,l,.07);
  vec2 k=strands(p);
  h-=(k.x-.5)*.085+(k.y-.5)*.030+(noise(p*4.+7.)-.5)*.06;
  float d=ell(p-vec3(0,.22,-.1),vec3(.60,.62,.70));
  d=smin(d,ell(p-vec3(0,-.20,.10),vec3(.480,.60,.50)),.16);
  d=smin(d,ell(p-vec3(0,-.64,.32),vec3(.23,.145,.19)),.20);
  d=smin(d,length(q-vec3(.29,-.13,.36))-.15,.16);
  d=smin(d,cap(q,vec3(.07,.17,.585),vec3(.33,.17,.45),.055),.09);
  d=smax(d,-(length(q-vec3(.215,.03,.69))-.115),.11);
  d=smin(d,cone(p,vec3(0,.10,.60),vec3(0,-.185,.745),.046,.078),.07);
  d=smin(d,length(q-vec3(.084,-.205,.645))-.050,.045);
  d-=beardMask(p)*(.016+.012*noise(p*vec3(34.,20.,34.)));
  // lips
  d=smin(d,ell(q-vec3(.060,-.388,.588),vec3(.120,.030,.05)),.025);
  d=smin(d,ell(p-vec3(0,-.450,.580),vec3(.135,.042,.055)),.025);
  d=smax(d,-(length(q-EYE)-.140),.02); // socket; the eye itself is drawn live
  // brows
  float br=min(cone(q,vec3(.095,.176,.606),vec3(.25,.212,.572),.036,.042),cone(q,vec3(.25,.212,.572),vec3(.420,.150,.458),.042,.016))-.012*(noise(p*vec3(46.,18.,30.))-.5);
  o.r=d; o.g=min(h*.8,br);
  return o;
}`);

// neck, hoodie, laces
export const bakeBody = bake(`
vec4 shapes(vec3 p){
  vec3 q=vec3(abs(p.x),p.yz);
  float neck=cap(p,vec3(0,-.5,-.12),vec3(0,-1.3,-.18),.285);
  float t=ell(p-vec3(0,-2.12,-.18),vec3(1.12,.92,.56));
  t=smin(t,cap(q,vec3(.45,-1.42,-.2),vec3(1.12,-1.78,-.2),.26),.25);
  t+=.012*sin(p.x*9.+p.y*13.+sin(p.y*7.)*2.);
  // open neckline
  t=smax(t,-cone(p,vec3(0,-1.02,.42),vec3(0,-1.62,.46),.23,.02),.05);
  // hood resting on the shoulders
  vec3 hd=p-vec3(0,-1.20,-.16);
  hd.yz=mat2(.92,-.39,.39,.92)*hd.yz;
  float hood=length(vec2(length(hd.xz*vec2(.92,1.))-.44,hd.y*.8))-.125;
  hood=smax(hood,-(length(p.xy-vec2(0,-1.42))-.16-max(0.,-p.z)*4.),.06);
  t=smin(t,hood,.05);
  // crossed laces and drawstrings
  float s=1e3;
  s=min(s,cap(p,vec3(-.17,-1.33,.36),vec3(.15,-1.43,.41),.022));
  s=min(s,cap(p,vec3(.17,-1.33,.36),vec3(-.14,-1.45,.41),.022));
  s=min(s,cap(p,vec3(-.13,-1.53,.42),vec3(.12,-1.60,.44),.022));
  s=min(s,cap(p,vec3(.17,-1.36,.40),vec3(.25,-1.86,.46),.024));
  s=min(s,cap(p,vec3(-.17,-1.36,.40),vec3(-.22,-1.72,.47),.024));
  return vec4(neck,t*.85,s,1e3);
}`);

// shell, dark parts, light bar
export const bakePad = bake(`
vec4 shapes(vec3 p){
  vec3 q=vec3(abs(p.x),p.yz);
  float d=box(p-vec3(0,.10,0),vec3(.86,.36,.17),.16);
  d=smin(d,cone(q,vec3(.80,.06,-.01),vec3(1.05,-.72,-.06),.285,.165),.16);
  d=smax(d,-(length((p-vec3(0,-.86,0)).xy*vec2(.8,1.))-.42),.12);
  float k1=min(box(q-vec3(.72,.47,-.08),vec3(.22,.075,.11),.05),box(p-vec3(0,.22,.165),vec3(.30,.17,.03),.03));
  vec2 eb=abs(p.xy-vec2(0,.22))-vec2(.325,.195);
  float edge=max(abs(length(max(eb,0.))+min(max(eb.x,eb.y),0.))-.016,abs(p.z-.17)-.022);
  // sticks
  vec3 s=q-vec3(.36,-.17,.17);
  k1=min(k1,cyl(s,.175,.03,.02));
  // d-pad
  vec3 k=p-vec3(-.76,.14,.25);
  k1=min(k1,min(box(k,vec3(.175,.058,.05),.02),box(k,vec3(.058,.175,.05),.02)));
  return vec4(d,k1,edge,1e3);
}`);

// Output: R = light ink, G = dark ink, B = accent ink, A = hit mask.
export const sceneFrag = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
out vec4 outColor;

uniform sampler3D uHead, uBody, uPad;
uniform float uScale;
uniform int   uSteps;    // always 80
uniform vec2  uCenter;   // scene origin in buffer pixels
uniform vec2  uUnit;     // buffer pixels per world unit
uniform mat3  uHeadR, uBodyR, uPadR;
uniform vec3  uPadPos;
uniform vec3  uGaze;     // eye direction in head space
uniform float uBlink, uMorph, uTime, uBreath;
uniform vec4  uPress;    // face buttons
uniform vec2  uStick;
uniform vec3  uLight;
${LIB}
const vec3 HEAD_C=vec3(0.0000,0.1900,-0.0200), HEAD_H=vec3(1.0000,1.1500,0.9800);
const vec3 BODY_C=vec3(0.0000,-1.6200,-0.0800), BODY_H=vec3(1.4200,1.5000,0.7400);
const vec3 PAD_C=vec3(0.0000,-0.1300,0.0000), PAD_H=vec3(1.4000,0.9200,0.5200);

// materials
const float SKIN=1., HAIR=2., EYEB=3., PHONE=4., GLOW=5., CLOTH=6., LACE=7., CUSH=8.;
const float SHELL=10., DARK=11., LAMP=12.;
${BEARD}${STRANDS}
// Distance to every baked shape in a volume; outside its bounds, a safe step toward it.
vec4 look(sampler3D t,vec3 p,vec3 c,vec3 h){
  float o=length(max(abs(p-c)-h,0.));
  if(o>0.) return vec4(o+.03);
  return (textureLod(t,(p-c)/h*.5+.5,0.)-.5)*uScale;
}

vec2 headMap(vec3 p){
  vec4 v=look(uHead,p,HEAD_C,HEAD_H);
  // eyelids: a shell around the eyeball with an opening that closes on blink
  vec3 e=vec3(abs(p.x),p.yz)-EYE;
  float l=length(e), open=.043*(1.-uBlink)+.002;
  float slit=(length(vec2(e.x,e.y+.006+e.x*e.x*.9)/vec2(.128,open))-1.)*open;
  v.r=min(v.r,max(smax(l-.150,-slit,.012),.128-l));
  vec2 r=mn(vec2(v.r,SKIN),vec2(l-.132,EYEB));
  r=mn(r,vec2(v.g,HAIR));
  r=mn(r,vec2(v.b,PHONE));
  return mn(r,vec2(v.a,abs(p.x)>.78?GLOW:CUSH));
}

vec2 bodyMap(vec3 p){
  p.y-=uBreath;
  vec4 v=look(uBody,p,BODY_C,BODY_H);
  return mn(mn(vec2(v.r,SKIN),vec2(v.g,CLOTH)),vec2(v.b,LACE));
}

vec2 padMap(vec3 p){
  vec4 v=look(uPad,p,PAD_C,PAD_H);
  vec2 r=mn(mn(vec2(v.r,SHELL),vec2(v.g,DARK)),vec2(v.b,LAMP));
  // sticks
  vec3 st=vec3(abs(p.x),p.yz)-vec3(.36,-.17,.27)-vec3(uStick.x*.05*sign(p.x),uStick.y*.05,0.);
  r=mn(r,vec2(min(cyl(st+vec3(0,0,.05),.07,.07,.02),smax(cyl(st,.135,.035,.025),.185-length(st-vec3(0,0,.20)),.02)),SHELL));
  // face buttons: only the nearest one matters
  vec3 f=p-vec3(.76,.14,.245);
  vec4 z=.045-uPress*.05;
  vec2 at; float lit, dz;
  if(abs(f.y)>abs(f.x)){ at=vec2(0,sign(f.y)*.125); lit=f.y>0.?uPress.x:uPress.z; dz=f.y>0.?z.x:z.z; }
  else { at=vec2(sign(f.x)*.125,0); lit=f.x>0.?uPress.y:uPress.w; dz=f.x>0.?z.y:z.w; }
  float g=cyl(f-vec3(at,dz),.062,.04,.02);
  r=mn(r,vec2(g,lit>.3?LAMP:DARK));
  return r;
}

vec2 bust(vec3 p){
  p-=PIVOT;
  return mn(headMap(uHeadR*p+PIVOT),bodyMap(uBodyR*p+PIVOT));
}

vec2 map(vec3 p){
  vec2 a=vec2(1e3,0.), b=a;
  if(uMorph<1.) a=padMap(uPadR*(p-uPadPos));
  if(uMorph>0.) b=bust(p);
  if(uMorph<=0.) return a;
  if(uMorph>=1.) return b;
  float n=noise(p*3.2+uTime*.8), w=sin(uMorph*3.14159);
  return vec2((mix(a.x,b.x,uMorph)+(n-.5)*.42*w)*.7,(uMorph+(n-.5)*.7*w)<.5?a.y:b.y);
}

void main(){
  vec2 s=(gl_FragCoord.xy-uCenter)/uUnit;
  outColor=vec4(0);
  if(abs(s.x)>1.75||s.y>1.55) return;
  vec3 ro=vec3(0,0,6), rd=normalize(vec3(s,-6.));
  float t=4.6; vec2 h; bool hit=false;
  for(int i=0;i<uSteps;i++){
    h=map(ro+rd*t);
    if(h.x<.0025*t*.4){ hit=true; break; }
    t+=h.x*.92;
    if(t>7.8) break;
  }
  if(!hit) return;
  vec3 p=ro+rd*t, n=vec3(0);
  // the uniform loop bounds stop compilers from unrolling these into copies of the scene
  for(int i=0;i<uSteps/20;i++){
    vec3 e=vec3(i==0||i==3?1.:-1.,i>=2?1.:-1.,(i&1)==1?1.:-1.);
    n+=e*map(p+e*.0075).x;
  }
  n=normalize(n);
  float m=h.y;
  vec3 L=normalize(uLight);
  float dif=clamp(dot(n,L),0.,1.);
  float fill=clamp(dot(n,normalize(vec3(.7,.1,.6))),0.,1.);
  float rim=pow(1.-clamp(dot(n,-rd),0.,1.),3.);
  float back=clamp(dot(n,normalize(vec3(.8,.35,-.5))),0.,1.);
  float ao=1.;
  for(int i=0;i<uSteps/40;i++) ao*=i==0?clamp(.35+map(p+n*.10).x*4.5,0.,1.):clamp(.45+map(p+n*.28).x*2.,0.,1.);
  // short soft shadow toward the key light
  float sh=1., st=.05;
  for(int i=0;i<uSteps/10;i++){ float d=map(p+L*st).x; sh=min(sh,.5+.5*d/(.10*st+.012)); if(sh<0.) break; st+=clamp(d,.04,.2); }
  sh=smoothstep(0.,1.,sh);
  vec3 hf=normalize(L-rd); float spec=pow(max(dot(n,hf),0.),28.)*sh;

  float lit=(dif*sh*.98+fill*.20)*ao+.05*ao;
  float tone=.4, acc=0.;
  vec3 hp=uHeadR*(p-PIVOT)+PIVOT;

  if(m==HAIR&&hp.y<.30&&hp.z>.34) tone=.03+lit*.10; // brows stay matte
  else if(m==SKIN){
    tone=.16+pow(lit,.8)*1.02;
    if(hp.y<-.80||hp.z<.05&&hp.y<-.6) tone=max(tone,.33+lit*.3);
    if(hp.y>-.82){
      float bm=beardMask(hp);
      tone=mix(tone,tone*.36,bm*(.70+.30*noise(hp*vec3(60.,40.,60.))));
      float x=abs(hp.x);
      if(hp.z>.45&&x<.19) tone*=1.-.75*smoothstep(.013,.004,abs(hp.y+.418-x*x*.4));      // mouth line
      if(hp.z>.45&&hp.y<-.33&&hp.y>-.49&&x<.14) tone*=.86;
      vec3 e=vec3(x,hp.yz)-EYE;
      float up=abs(length(vec2(e.x,e.y+.006+e.x*e.x*.9)/vec2(.128,.043*(1.-uBlink)+.002))-1.);
      if(e.z>0.&&e.y>-.01*(1.-uBlink)&&length(e.xy)<.18) tone*=1.-.85*smoothstep(.20,.06,up);  // lash line
    }
  } else if(m==HAIR){
    vec2 k=strands(hp);
    float strand=smoothstep(.35,.85,k.y*.65+k.x*.35);
    tone=.01+lit*.17+strand*(lit*.44+spec*.40);
    tone+=rim*(.25+back*.6)*ao;
  } else if(m==EYEB){
    vec3 c=vec3(sign(hp.x)*EYE.x,EYE.yz);
    vec3 e=normalize(hp-c);
    float a=acos(clamp(dot(e,normalize(uGaze)),-1.,1.));
    tone=.98*(.72+.28*ao);
    tone=mix(tone,.10,smoothstep(.58,.48,a));
    vec3 gl=normalize(uGaze+vec3(-.20,.22,0.));
    if(acos(clamp(dot(e,gl),-1.,1.))<.13) tone=1.;
    tone*=.55+.45*smoothstep(.050,.012,hp.y-EYE.y);
  } else if(m==PHONE){
    tone=.20+lit*.62+spec*.6+rim*.45*ao;
  } else if(m==CUSH){
    tone=.04+lit*.14;
  } else if(m==GLOW){
    acc=.95; tone=.42;
  } else if(m==CLOTH){
    tone=.13+lit*.80+rim*.15;
  } else if(m==LACE){
    tone=.62+lit*.45;
  } else if(m==SHELL){
    tone=.45+lit*.72+spec*.4;
  } else if(m==DARK){
    tone=.43+lit*.16+spec*.6+rim*.35;
  } else {
    acc=1.; tone=.42;
  }
  tone=clamp(tone,0.,1.);
  const float G=.40;
  outColor=vec4(smoothstep(0.,1.,(tone-G)/(1.-G)),clamp((G-tone)/G,0.,1.),acc,1.);
  if(acc>0.) outColor.rg=vec2(0);
}`;
