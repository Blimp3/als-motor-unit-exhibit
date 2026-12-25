// The gap and what is packed around it: receptors on the fold crests, the fine basal-lamina net, cholinesterase, and the crowd of acetylcholine.
import { ico, sphere, tube, instances, merge, paint, displace, transform, Builder } from '../../../engine/geo.js';
import { rgb, rng, noise3, quat, mat4, clamp, lerp, smooth, mad, add, sub, mul, norm, len, TAU } from '../../../engine/math.js';
import { C } from '../../palette.js';
import { R, CLEFT, CUT, FOLD, VES, GLSL, bend, up, rim, heroGutter, groove } from './layout.js';
import { ceiling } from './inside.js';
import { v3, WET_GLSL } from './fibre.js';

const RR = 0.0285, STEP = 0.066;          // receptor radius and spacing on the crests

/** Five-lobed ring with a pore. uv.x = around, uv.y = along the wall: outside bottom, over the rim, down into the pore. */
function receptorGeo(NA, NV) { const B = new Builder(); for (let i = 0; i <= NV; i++) for (let k = 0; k <= NA; k++) B.v([0, 0, 0], [0, 1, 0], k / NA, i / NV); for (let i = 0; i < NV; i++) for (let k = 0; k < NA; k++) { const a = i * (NA + 1) + k; B.quad(a, a + NA + 1, a + NA + 2, a + 1); } return B.done(); }

export function buildCleft(E, sites) {
  const nodes = [], r = rng(21), uni = { uCut: 0, uIll: 0, uT: 0 };

  // ---- receptors ------------------------------------------------------------------------------------
  const rec = []; for (let j = -30; j <= 30; j++) for (let i = -34; i <= 34; i++) {
    const x = (i + (j & 1) * 0.5) * STEP + r.range(-0.006, 0.006), w = j * STEP * 0.866 + r.range(-0.006, 0.006), e = rim(0, x, w); if (e > 0.97) continue; const gd = groove(x, w, 0.01, e); if (gd < 0.012 || (e > 0.8 && r() < (e - 0.8) * 4)) continue;
    const h = heroGutter(x, w), tilt = gd < 0.04 ? 0.35 * (1 - gd / 0.04) : 0, k = 0.01, side = groove(x + k, w, 0.01, e) > groove(x - k, w, 0.01, e) ? 1 : -1, n = norm([-(heroGutter(x + k, w) - heroGutter(x - k, w)) / (2 * k) - side * tilt, 1, -(heroGutter(x, w + k) - heroGutter(x, w - k)) / (2 * k)]);
    rec.push({ pos: bend(x, h - 0.012 - tilt * 0.02, w), rot: quat.mul(quat.mul(quat.axis([1, 0, 0], w / R), quat.between([0, 1, 0], n)), quat.axis([0, 1, 0], r() * TAU)), scale: RR * r.range(0.94, 1.06), dat: [0, r(), r(), r()], x, w });
  }
  // the order in which receptors open: near the release sites first
  for (const q of rec) { let d = 9; for (const s of sites.fusing) d = Math.min(d, Math.hypot(q.x - s.x, q.w - s.w)); q.near = d; q.dat[0] = clamp(0.04 + d * 0.55 + r() * 0.34, 0, 0.97); }
  const recMat = E.material({ name: 'receptor', color: C.receptor, side: 'double', sss: 0.55, sssColor: '#5a3bff', rough: 0.3, spec: 0.7, rim: 0.45, rimPow: 2.6, rimColor: '#a8c8ff', uniforms: { ...uni, uBind: 0, uClear: 0, uLoose: 0 },
    vert: `
${GLSL}
float openness(vec4 d){return smoothstep(d.x,d.x+.10,uBind*1.12)*(1.-smoothstep(d.y*.5,d.y*.5+.4,uClear));}
vec3 wall(float a,float v,float o){
  /* v 0..0.5 outer wall upwards, 0.5..0.78 over the thick rounded rim, then down into the pore. Seen from above: five petals around a hole */
  float y,r0,deep1;if(v<.5){float k=v/.5;y=mix(-.6,1.45,k);r0=.66+.28*k*k*(3.-2.*k);deep1=.34;}
  else if(v<.78){float k=(v-.5)/.28,f=k*2.6;r0=.64+.30*cos(f)-.04*k;y=1.45+.52*sin(f);deep1=mix(.34,.26,k);}
  else{float k=(v-.78)/.22;r0=mix(.343,.15,smoothstep(0.,.8,k));y=mix(1.718,.1,k);deep1=.22*(1.-k);}
  r0+=o*(v<.5?.05*v:mix(.03,.17,smoothstep(.5,.85,v)));
  float lobe=pow(abs(cos(a*2.5)),.55);r0*=1.-deep1*(1.-lobe);y+=.12*(lobe-.5)*smoothstep(1.2,1.8,y);
  float tw=(.30+.55*o)*(y-.5)*.5;vec3 q=vec3(cos(a+tw)*r0,y,sin(a+tw)*r0);float lump=vnoise(q*3.6+floor(a*.7958+.5)*7.)-.5;q.xz*=1.+.12*lump*(v<.62?1.:.4);return q;}
void deform(inout vec3 p,inout vec3 n,VIn v){float o=openness(v.dat),a=v.uv.x*6.2831853,q=v.uv.y;p=wall(a,q,o);n=cross(wall(a,q+.02,o)-wall(a,q-.02,o),wall(a+.05,q,o)-wall(a-.05,q,o));n=normalize(n+vec3(0,1e-6,0));vCol=vec4(o,q,abs(cos(a*2.5)),mod(floor(a*.7958+.5),5.));}
void deformWorld(inout vec3 P,inout vec3 n,VIn v){if(uCut>0.&&v.ipos.z>CUTZ-.034){float k=uCut>.95?0.:smoothstep(.03,.24,cutR(v.ipos)-cutQ(uCut));if(k<=0.){P=vec3(0,-60.,0);return;}P=mix(v.ipos-.03*n*(1.-k),P,k);}   /* they sink away just before the edge of the window reaches them */
  float s=v.dat.w*40.;P+=.0016*vec3(sin(uT*1.9+s),0.,sin(uT*1.6+s*1.7));
  /* when the nerve is gone the receptors drift apart, sink and thin out */
  if(uLoose>0.){vec3 c=v.ipos;float go=uLoose*(.35+.65*v.dat.y);P.xz+=c.xz*.24*go+.10*go*vec2(sin(s*3.),cos(s*5.));float sink=smoothstep(.30+1.35*v.dat.z,.60+1.35*v.dat.z,uLoose*1.1);P=mix(P,vec3(v.ipos.x+c.x*.24*go,v.ipos.y-.03,v.ipos.z+c.z*.24*go),sink);P.y-=.02*go+.09*sink;}}`,
    surf: `${GLSL}${WET_GLSL}void surface(inout Surface s,FIn f){float o=f.col.r,q=f.col.g,l=f.col.b,id=floor(f.col.a+.5),nv=sat(dot(f.N,f.V)),n=vnoise(f.L*4.5+f.dat.w*30.),n2=vnoise(f.L*11.+f.dat.w*9.),pore=smoothstep(.74,.92,q),top=smoothstep(.40,.62,q),foot=ramp(.42,.05,q);
      /* five subunits, each its own shade of blue */
      vec3 hue=id<.5?vec3(.16,.30,1.):id<1.5?vec3(.34,.22,1.):id<2.5?vec3(.10,.46,1.):id<3.5?vec3(.42,.30,1.):vec3(.14,.38,.98);vec3 c=hue*(.45+.35*n+.35*n2);c*=mix(.22,1.,smoothstep(.10,.75,l));c=mix(c,vec3(.55,.66,1.),top*(1.-pore)*.45*l);c*=1.-.80*foot;
      c=mix(c,mix(vec3(.0,.10,.62),vec3(.0,.40,.95),l*.5+.5*n2)*mix(.12,1.,smoothstep(.1,.75,l))*(1.-.85*foot)*.8,o*.40);c=mix(c,vec3(.01,.0,.12),pore*(1.-o));s.albedo=c;s.N=bump(s.N,f.P,n*.6+n2*.5,.0040);
      s.emis+=vec3(.10,.80,1.)*o*(5.*pore+.75*smoothstep(.58,.78,q)*(1.-pore)*(.35+.65*l)+.10*pow(1.-nv,3.))+hue*.05*(1.-uLoose);s.emis+=wet(normalize(mix(f.N,s.N,.6)),f.V,70.,.8*(1.-pore)*(1.-.7*uLoose)*(1.-.6*o));s.rim=.50*(1.-uLoose*.6)*(1.-.6*o);s.rimCol=mix(vec3(.45,.55,1.),vec3(.5,1.,1.),o);
      s.albedo=mix(s.albedo,vec3(.20,.21,.40)*(.5+.7*n2),uLoose*(.45+.3*f.dat.y));s.emis*=1.-uLoose*.85;}` });
  const eyePath = [0, -0.35, 0.9], fine = rec.filter(q => len(sub(q.pos, eyePath)) < 1.1 && q.pos[2] < CUT + 0.05), coarse = rec.filter(q => !fine.includes(q));
  const recFine = E.mesh(receptorGeo(40, 17), recMat, { instances: instances(fine) }), recCoarse = E.mesh(receptorGeo(15, 7), recMat, { instances: instances(coarse), shadow: false }); const recFar = E.mesh(receptorGeo(10, 6), recMat, { instances: instances(rec), shadow: false }); nodes.push(recFine, recCoarse, recFar);

  // ---- basal lamina: a loose net of fine threads in the middle of the gap -----------------------------
  const net = [], knots = [], NX = 36, P = [], cellN = 3.7 / NX; for (let j = 0; j <= NX; j++) for (let i = 0; i <= NX; i++) { const x = (i / NX - 0.5) * 3.7 + r.range(-0.4, 0.4) * cellN, w = (j / NX - 0.5) * 3.7 + r.range(-0.4, 0.4) * cellN, e = rim(0, x, w), h = heroGutter(x, w) + CLEFT * 0.47 + 0.035 * noise3(x * 2.2, w * 2.2, 4) + r.range(-0.018, 0.018); P.push(e < 1.0 ? [x, h, w] : null); }
  const rod = (a, b, rad, bow) => { const A = bend(...a), B = bend(...b), d = sub(B, A), l = len(d); net.push({ pos: mul(add(A, B), 0.5), rot: quat.mul(quat.between([0, 1, 0], d), quat.axis([0, 1, 0], r() * TAU)), scl: [rad, l, rad], dat: [r(), bow / rad, 0, 0] }); };
  for (let j = 0; j < NX; j++) for (let i = 0; i < NX; i++) { const a = P[j * (NX + 1) + i], b = P[j * (NX + 1) + i + 1], c = P[(j + 1) * (NX + 1) + i], d = P[(j + 1) * (NX + 1) + i + 1]; if (!a) continue; if (b && r() < 0.8) rod(a, b, r.range(0.0014, 0.0030), 0.012); if (c && r() < 0.8) rod(a, c, r.range(0.0014, 0.0030), 0.012); if (d && r() < 0.3) rod(a, d, 0.0013, 0.02); if (r() < 0.24) knots.push(a); if (r() < 0.12) { const g = heroGutter(a[0], a[2]); rod(a, [a[0] + r.range(-0.05, 0.05), g, a[2] + r.range(-0.05, 0.05)], 0.0013, 0.02); } }
  const thread = tube([[0, -0.5, 0], [0, 0, 0], [0, 0.5, 0]], 1, { seg: 5, sides: 6, caps: false });
  const netMat = E.material({ name: 'basalLamina', color: '#b58cff', sss: 0.6, sssColor: '#7a3bff', trans: 0.5, rough: 0.35, rim: 0.5, rimColor: '#ecd8ff', uniforms: uni,
    vert: `void deform(inout vec3 p,inout vec3 n,VIn v){p.x+=v.dat.y*(1.-4.*v.pos.y*v.pos.y)*(1.+.35*sin(uT*.8+v.dat.x*30.));}void deformWorld(inout vec3 P,inout vec3 n,VIn v){P.y+=.006*sin(uT*.6+P.x*5.+P.z*4.);}`,
    surf: `${GLSL}void surface(inout Surface s,FIn f){s.emis+=s.albedo*.06;s.albedo=mix(s.albedo,vec3(.5,.5,.62),uIll*.5);s.alpha*=.80*cutKeep(f.P,uCut);}` }), netMesh = E.mesh(thread, netMat, { instances: instances(net), shadow: false }); nodes.push(netMesh);

  // ---- cholinesterase: small clusters of four lobes on the net -------------------------------------------
  const lobe = (p, s, d) => transform(ico(1, d), mat4.trs(p, [0, 0, 0, 1], s)), cheGeo = d => merge([lobe([0.8, 0.3, 0.1], 0.72, d), lobe([-0.7, 0.35, 0.5], 0.7, d), lobe([-0.2, 0.45, -0.8], 0.68, d), lobe([0.05, 1.2, 0], 0.62, d), transform(tube([[0, -1.7, 0], [0.12, -0.8, 0], [0, 0.4, 0]], 0.16, { seg: 8, sides: 8 }), mat4.id())]);
  const cheMat = E.material({ name: 'cholinesterase', color: '#ff8fd6', sss: 0.6, sssColor: '#ff3fa0', rough: 0.3, rim: 0.5, rimColor: '#ffe0f6', uniforms: { ...uni, uClear: 0 }, vert: `void deformWorld(inout vec3 P,inout vec3 n,VIn v){P.y+=.006*sin(uT*.6+P.x*5.+P.z*4.);}`, surf: `${GLSL}void surface(inout Surface s,FIn f){float n=vnoise(f.L*3.+f.dat.x*20.);s.albedo*=.7+.5*n;s.N=bump(s.N,f.P,n,.003);float w=smoothstep(f.dat.x*.6,f.dat.x*.6+.15,uClear)*(1.-smoothstep(f.dat.x*.6+.25,f.dat.x*.6+.4,uClear));s.emis+=s.albedo*(.06+.8*w);s.albedo=mix(s.albedo,vec3(.45,.40,.52),uIll*.6);s.alpha*=cutKeep(f.P,uCut);}` });
  const cheAt = knots.slice(0, 230).map(p => ({ pos: bend(p[0], p[1] + 0.004, p[2]), scale: r.range(0.0095, 0.0125), rot: quat.axis(norm([r.range(-0.5, 0.5), 1, r.range(-0.5, 0.5)]), r() * TAU), dat: [r(), 0, 0, 0] })), close = q => len(sub(q.pos, eyePath)) < 1.05;
  const cheMeshes = [[2, cheAt.filter(close)], [1, cheAt.filter(q => !close(q))]].map(([d, list]) => E.mesh(cheGeo(d), cheMat, { instances: instances(list), shadow: false })); nodes.push(...cheMeshes);

  // ---- acetylcholine -------------------------------------------------------------------------------------
  // iPos = pore it leaves from; iRot = target receptor (xyz) and 1 if it is caught; iCol = resting place in the gap (xyz), arrival order; dat = pore delay, seeds
  const mol = [], hiMol = [], PER = 66, byNear = rec.filter(q => q.near < 0.55 && q.dat[0] < 0.8); sites.fusing.forEach(s => { if (s.w > CUT - 0.04 && !s.front) return; const near = byNear.filter(q => q.pos[2] < CUT - 0.035 && Math.hypot(q.x - s.x, q.w - s.w) < 0.5), P0 = bend(s.x, ceiling(s.x, s.w) + 0.012, s.w); for (let i = 0; i < PER; i++) {
    const a = r() * TAU, d = Math.abs(r.gauss()) * 0.27 + 0.03 * r(), x = s.x + Math.cos(a) * d, w = CUT - 0.012 - Math.abs(CUT - 0.012 - s.w - Math.sin(a) * d), lo = heroGutter(x, w) + 0.05, hi = ceiling(x, w) - 0.02, y = rim(0, x, w) < 1 ? lerp(lo, hi, Math.pow(r(), 1.15)) : ceiling(s.x, s.w) - 0.1, rest = bend(x, y, w), caught = near.length && r() < 0.34 ? near[Math.floor(r() * near.length)] : null, top = caught ? add(caught.pos, quat.rot(caught.rot, [r.range(-0.5, 0.5) * RR, 1.9 * RR, r.range(-0.5, 0.5) * RR])) : rest;
    (s.front || i < 10 ? hiMol : mol).push({ pos: P0, scale: s.front ? 2 : 1, rot: [top[0], top[1], top[2], caught ? 1 : 0], col: [rest[0], rest[1], rest[2], caught ? caught.dat[0] : 1], dat: [s.delay, r(), r(), r()] }); } });
  // two beads: the big choline head and the small acetyl tail
  const knob = (p, k, d) => transform(ico(1, d), mat4.trs(p, [0, 0, 0, 1], k)), pair = d => merge([knob([0.5, 0, 0], 0.95, d), knob([-0.78, 0.10, 0], 0.62, d - 1)]);
  const achMat = E.material({ name: 'acetylcholine', color: C.ach, sss: 0.7, sssColor: '#e6ff5a', rough: 0.25, spec: 0.7, rim: 0.5, rimColor: '#f4ffd0', uniforms: { ...uni, uRel: 0, uBind: 0, uClear: 0 },
    vert: `
void deform(inout vec3 p,inout vec3 n,VIn v){}
void deformWorld(inout vec3 P,inout vec3 n,VIn v){
  vec4 d=v.dat;float open=sat((uRel*1.85-d.x)/.8);                    /* same clock as the pore */
  float go=sat((open-.24-.36*d.y)/.40),k=1.-pow(1.-go,2.4),s=d.z*61.;
  vec3 a=iPos.xyz,rest=v.icol.xyz,inV=(vec3(hash11(s),hash11(s+3.),hash11(s+7.))-.5)*.062+vec3(0,.052,0);{float w1=.94*smoothstep(.06,.55,open),sink=1.-smoothstep(.5,1.,open);inV.y=(inV.y-.052)*mix(.8,1.,sqrt(1.-w1*w1))*sink+${VES.toFixed(3)}*sqrt(1.-w1*w1)*sink;}   /* the contents sink with the emptying vesicle */
  vec3 q=mix(a+inV,rest,k);q.y=mix(a.y+inV.y,rest.y,pow(k,.62));q.xz+=(a.xz-rest.xz)*.35*k*(1.-k)*2.;         /* a narrow jet that opens like an umbrella */
  {float hole=${VES.toFixed(3)}*.94*smoothstep(.06,.55,open),h=q.y-a.y;vec2 o=q.xz-a.xz;float lim=max(hole*.72-.004,.001)+1.5*max(h-.026,0.)+1.3*max(-.014-h,0.)+.8*smoothstep(.35,.9,k);q.xz=a.xz+o*min(1.,lim/max(length(o),1e-4));}   /* everything must pass through the pore */
  float wan=.022*k+.003;q+=wan*vec3(sin(uT*1.1+s)+.6*sin(uT*2.3+s*2.),.7*sin(uT*1.3+s*1.7)+.4*sin(uT*2.9+s),sin(uT*.9+s*2.3)+.6*sin(uT*2.1+s*3.));
  float b=iRot.w*smoothstep(v.icol.w-.10,v.icol.w+.02,uBind*1.12);q=mix(q,iRot.xyz,b);
  float die=smoothstep(d.w*.62,d.w*.62+.3,uClear);q.y+=.05*die*(d.z-.2);
  float near=smoothstep(.16,.40,length(q-uEye));   /* keep the lens clear */
  float sz=.0066*(.75+.5*d.z)*near*max(smoothstep(.02,.12,open),step(1.5,iPos.w))*(1.-die)*mix(1.,.8,b);
  float a1=uT*(1.+d.y*1.5)+s,a2=uT*.8+s*1.3;mat3 M=mat3(cos(a1),0.,-sin(a1),0.,1.,0.,sin(a1),0.,cos(a1))*mat3(1.,0.,0.,0.,cos(a2),sin(a2),0.,-sin(a2),cos(a2));
  P=q+M*(v.pos*sz);n=normalize(M*v.nrm);vCol=vec4(k,b,die,v.pos.x);if(sz<1e-5)P=vec3(0,-50.,0);}`,
    surf: `${GLSL}void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),tail=ramp(-.2,-.5,f.col.a),core=pow(nv,2.2);s.albedo=mix(vec3(.14,.66,.05),vec3(.55,.92,.42),tail);s.emis+=mix(vec3(.24,1.,.04),vec3(.55,1.,.30),tail)*(.10+.55*core)*(1.-.5*f.col.g);s.alpha*=mix(1.,cutKeep(f.P,uCut),step(f.P.z,-9.));}` });
  const achMeshes = [E.mesh(pair(2), achMat, { instances: instances(hiMol), shadow: false }), E.mesh(pair(1), achMat, { instances: instances(mol), shadow: false })]; nodes.push(...achMeshes);

  // ---- ions: once a receptor is open, charge streams through its pore. Gold, because this is where the signal starts again -----
  const ions = []; for (const q of fine) if (q.dat[0] < 0.85) for (let i = 0; i < 5; i++) ions.push({ pos: q.pos, scale: 1, rot: q.rot, dat: [q.dat[0], q.dat[1], (i + r() * 0.6) / 5, r()] });
  const ionMat = E.material({ name: 'ions', color: C.signal, sss: 0, rough: 0.4, rim: 0, uniforms: { uT: 0, uBind: 0, uClear: 0 },
    vert: `void deformWorld(inout vec3 P,inout vec3 n,VIn v){vec4 d=v.dat;float o=smoothstep(d.x,d.x+.10,uBind*1.12)*(1.-smoothstep(d.y*.5,d.y*.5+.4,uClear)),k=fract(d.z+uT*(.55+.25*d.w)),y=mix(4.6,-1.,k*k*.35+k*.65),a=d.w*40.+k*5.,w=mix(1.25,.05,smoothstep(0.,.62,k));
      vec3 up=normalize(P-v.ipos),q=vec3(cos(a)*w,y,sin(a)*w)*${RR.toFixed(4)};float s=.0036*o*smoothstep(0.,.18,k)*(1.-smoothstep(.86,1.,k));P=v.ipos+q+v.nrm*s;n=v.nrm;if(s<1e-5)P=vec3(0,-50.,0);}`,
    surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V));s.albedo=vec3(.25,.11,.0);s.spec=0.;s.emis+=mix(vec3(1.,.42,.0),vec3(1.,.66,.03),nv*nv)*(.55+.45*nv);}` });
  const ionMesh = E.mesh(ico(1, 1), ionMat, { instances: instances(ions), shadow: false }); nodes.push(ionMesh);

  /** Where one acetylcholine molecule is, for a label that names it: the same path as in achMat above, for a molecule that is not caught by a receptor and is well out of its pore. */
  const wayOf = (m, t, p) => {
    const [d0, d1, d2] = m.dat, sat = clamp, open = sat((p.release * 1.85 - d0) / 0.8), go = sat((open - 0.24 - 0.36 * d1) / 0.40), k = 1 - Math.pow(1 - go, 2.4), s = d2 * 61, a = m.pos, rest = m.col, hole = VES * 0.94 * smooth(0.06, 0.55, open);
    let x = lerp(a[0], rest[0], k), z = lerp(a[2], rest[2], k); const y = lerp(a[1], rest[1], Math.pow(k, 0.62)), h = y - a[1], side = 0.35 * k * (1 - k) * 2; x += (a[0] - rest[0]) * side; z += (a[2] - rest[2]) * side;
    const lim = Math.max(hole * 0.72 - 0.004, 0.001) + 1.5 * Math.max(h - 0.026, 0) + 1.3 * Math.max(-0.014 - h, 0) + 0.8 * smooth(0.35, 0.9, k), o = Math.min(1, lim / Math.max(Math.hypot(x - a[0], z - a[2]), 1e-4)), wan = 0.022 * k + 0.003;
    return add([a[0] + (x - a[0]) * o, y, a[2] + (z - a[2]) * o], mul([Math.sin(t * 1.1 + s) + 0.6 * Math.sin(t * 2.3 + s * 2), 0.7 * Math.sin(t * 1.3 + s * 1.7) + 0.4 * Math.sin(t * 2.9 + s), Math.sin(t * 0.9 + s * 2.3) + 0.6 * Math.sin(t * 2.1 + s * 3)], wan));
  };
  const all = [recFine, recCoarse, recFar, netMesh, ...cheMeshes, ionMesh, ...achMeshes];
  return {
    nodes, receptors: rec, molecules: hiMol, wayOf, count: { receptors: rec.length, fine: fine.length, molecules: mol.length + hiMol.length, hi: hiMol.length, net: net.length },
    update(t, p) {
      for (const m of all) m.set({ uCut: p.cut, uIll: p.ill, uT: t, uRel: p.release, uBind: p.bind, uClear: p.clear, uLoose: smooth(0.25, 1, p.retract) });
      for (const m of achMeshes) m.visible = (p.release > 0.005 || p.cut > 0.05) && p.clear < 0.999 && p.range < 9; { const far = p.range > 13 && p.cut < 0.001; recFar.visible = far; recFine.visible = recCoarse.visible = !far; } netMesh.visible = p.range < 9; netMesh.fade = 1 - smooth(5, 9, p.range); for (const m of cheMeshes) m.visible = p.range < 5; ionMesh.visible = p.bind > 0.01 && p.clear < 0.99 && p.range < 5;
    },
  };
}
