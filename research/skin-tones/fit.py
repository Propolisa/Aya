# measured skin by group: how near today's colours come, and a physical model fitted to the spectra
import json, re, numpy as np
RAW=[r for r in list(json.load(open('issa-rows.json')).values())[1]]
rows=[r for r in list(json.load(open('issa-rows.json')).values())[1] if len(r)>65 and isinstance(r[0],float)]
wl=np.arange(400,701,10.); S=np.array([[v if isinstance(v,(int,float)) else np.nan for v in r[17:48]] for r in rows],float)/100
XYZ=np.array([[v if isinstance(v,(int,float)) else np.nan for v in r[57:60]] for r in rows],float)/100
G=np.array([str(r[3]).strip() for r in rows]); P=np.array([r[6] for r in rows]); ok=np.isfinite(S).all(1)&np.isfinite(XYZ).all(1)&(S.min(1)>0.005)&(S.max(1)<0.95); S,XYZ,G,P=S[ok],XYZ[ok],G[ok],P[ok]; print('usable',ok.sum(),'of',len(ok))
M=np.linalg.inv(np.array([[.4124,.3576,.1805],[.2126,.7152,.0722],[.0193,.1192,.9505]])); W=np.array([.9505,1,1.089])
def lab(x): f=np.where(x/W>.008856,np.cbrt(np.maximum(x/W,1e-9)),7.787*x/W+16/116); return np.stack([116*f[...,1]-16,500*(f[...,0]-f[...,1]),200*(f[...,1]-f[...,2])],-1)
rgb2lab=lambda c:lab(c@np.linalg.inv(M).T); L=lab(XYZ); print('lowest reflectance measured, by group',{g:round(float(S[G==g].min(1).min()),3) for g in np.unique(G)})
# --- today's: tone, warmth, flush to linear colour
EU,PH,BL,DE,SC,TOP=map(np.array,([36.6,49.3,52.9],[27.5,45.1,100.2],[1.75,24.8,26],[.0134,.0247,.177],[5.96,6.02,8.09],[.0179,.0257,.0278]))
def now(x):
    m=.0235*(1.08/.0235)**x[:,:1]; w=.5+.5*x[:,1:2]; b=.0014*(.0403/.0014)**x[:,2:3]; o=np.exp(-.11*m*(EU*(1-.5*w)+PH*.5*w)); a=SC/(SC+DE*(.9+.7*w)+b*BL); s=np.sqrt(3*(1-a)); return .5*a*(1+np.exp(-4/3*3.2*s))*np.exp(-s)*o+TOP*(1-o)
def solve(f,to,x,lo,hi,n=25,damp=1e-3,w=1.):
    for _ in range(n):
        y=f(x); r=(to-y)*w; J=np.stack([(f(np.clip(x+h*np.eye(x.shape[1])[k],lo,hi+1e-3))-y)*w/h for k in range(x.shape[1]) for h in [1e-3]],-1); A=np.einsum('nki,nkj->nij',J,J)+damp*np.eye(x.shape[1]); x=np.clip(x+np.clip(np.linalg.solve(A,np.einsum('nki,nk->ni',J,r)[...,None])[...,0],-.3,.3),lo,hi)
    return x
import sys; N=int(sys.argv[1]) if len(sys.argv)>1 else 700
rng=np.random.default_rng(1); pick=np.concatenate([rng.choice(np.where(G==g)[0],min(N,(G==g).sum()),False) for g in np.unique(G)]); S,XYZ,G,P,L=S[pick],XYZ[pick],G[pick],P[pick],L[pick]
SURF=.03; T=lab(np.maximum((XYZ-SURF*W),1e-4)); x=solve(lambda q:rgb2lab(now(q)),T,np.tile([.4,0.,.3],(len(T),1)),np.array([0,-1,0.]),np.array([1.1,1,1.3]),damp=.5); off=np.linalg.norm(rgb2lab(now(x))-T,axis=1)
0 and print('\nTODAY   group  n   L a b measured      dE middle  90%   out of reach   tone (5,50,95%)')
for g in np.unique(G):
    q=G==g; 0 and print(f'  {g:4} {q.sum():5}',*(f'{v:6.1f}' for v in np.median(L[q],0)),f'   {np.median(off[q]):5.2f} {np.percentile(off[q],90):6.2f}   {100*(off[q]>2).mean():5.0f}%   ',*(f'{v:5.2f}' for v in np.percentile(x[q,0],[5,50,95])))
# --- physical, spectrum by spectrum
h=np.array([[float(v) for v in m] for m in re.findall(r'^\s*(\d{3})\s+([\d.]+)\s+([\d.]+)\s*$',re.sub('<[^>]*>','',open('hb.html').read()),re.M)]); hb=[2.303*np.interp(wl,h[:,0],h[:,k])*150/64500/10 for k in (1,2)]
eu=6.6e10*wl**-3.33; ph=2.9e14*wl**-4.75; mel=.74*eu+.26*ph; tissue=.1*(.0244+8.53*np.exp(-(wl-154)/66.2)); scat=lambda k:k*4.6*(wl/500)**-1.421
yellow=np.exp(-.5*((wl-455)/28)**2)+.75*np.exp(-.5*((wl-485)/14)**2)  # carotene and bilirubin together
def phys(x,mel=mel):
    m,b,o,y,k,t=[np.exp(x[:,i:i+1]) for i in (0,1)]+[x[:,2:3],np.exp(x[:,3:4]),np.exp(x[:,4:5]),x[:,5:6]]
    a=scat(k); mu=tissue+b*(o*hb[0]+(1-o)*hb[1])+y*yellow; al=a/(a+mu); s=np.sqrt(3*(1-al)); return SURF+t+.5*al*(1+np.exp(-4/3*3.2*s))*np.exp(-s)*np.exp(-.11*m*mel)

# each person's own: melanin, blood, its oxygen, yellow. Everyone's alike: how light is lost in depth, scatter, what melanin itself sends back
cb=lambda r:np.cbrt(np.maximum(r,1e-4)); U=np.unique(G)
def model(x,g,me):
    m,b,o,y=np.exp(x[:,:1]),np.exp(x[:,1:2]),x[:,2:3],np.exp(x[:,3:4]); loss,k,back,surf,deep=g; a=scat(k); mu=loss+tissue+b*(o*hb[0]+(1-o)*hb[1])+y*yellow; al=a/(a+mu); q=np.sqrt(3*(1-al)); over=np.exp(-2*.055*m*me); return surf+.5*al*(1+np.exp(-4/3*deep*q))*np.exp(-q)*over+back*(wl/550)*(1-over)
lo=np.array([-7,-10,.0,-10.]); hi=np.array([2.,-1.5,1.,1.5]); x0=np.tile([-2.5,-4.5,.7,-3.],(len(S),1))
def fit(g,me,n=16,x=x0): return solve(lambda q:cb(model(q,g,me)),cb(S),x,lo,hi,n=n,damp=1e-4)
def cost(g,me,x=x0,n=16,full=False):
    z=fit(g,me,n,x); r=np.sqrt(((cb(model(z,g,me))-cb(S))**2).mean(1)); e=[float(r[G==q].mean()) for q in U]; return (np.mean(e),e,z) if full else np.mean(e)

g=np.array([.0121,.842,.0305,.0387,5.4332]); me=51.9*(wl/500)**-2.6
SUBJ=np.array([f'{r[1]}-{r[2]}' for r in rows])[ok][pick]; hold=np.array([hash(q)%3==0 for q in SUBJ]) if 0 else np.array([sum(map(ord,q))%3==0 for q in SUBJ])
z=fit(g,me,30); lightish=np.exp(z[:,0])<.2; mu,sd=np.median(z[lightish][:,[1,2,3]],0),np.array([.75,.15,.9]); print('usual blood, oxygen, yellow:',np.exp(mu[0]).round(5),mu[1].round(2),np.exp(mu[2]).round(3))
# (blood and yellow held to what skins they show through have)
PR=.012; f2=lambda q:np.concatenate([cb(model(q,g,me)),PR*(q[:,1:]-mu)/sd],1); z=solve(f2,np.concatenate([cb(S),np.zeros((len(S),3))],1),z,lo,hi,n=30,damp=1e-4)
r=np.sqrt(((cb(model(z,g,me))-cb(S))**2).mean(1)); print('spectra, with that, error by group',{str(q):round(float(r[G==q].mean()),4) for q in U})
C=np.array([[float(v) for v in RAW[k][17:48]] for k in (2,3,4)]); D=np.array([float(v) for v in RAW[5][17:48]]); C=C*D/(C[1]*D).sum(); toX=lambda R:R@C.T/(C@np.ones(31))*W
srgb=lambda R:toX(R)@M.T
want=srgb(model(z,g,me)-g[3])
def rgbm(p,q):
    m,b,y=np.exp(q[:,:1]),np.exp(q[:,1:2]),np.exp(q[:,3:4]); ME,BLO,YE,DEM,BK=[np.exp(p[3*i:3*i+3]) for i in range(5)]; al=1/(1+DEM+b*BLO+y*YE); s=np.sqrt(3*(1-al)); o=np.exp(-.11*m*ME); return .5*al*(1+np.exp(-4/3*np.exp(p[15])*s))*np.exp(-s)*o+BK*(1-o)
near=lambda L0:[int(np.argmin(abs(wl-v))) for v in L0]; k=near((610,550,460)); sc=scat(g[1]); bl=.68*hb[0]+.32*hb[1]
p=np.log(np.r_[me[k],(bl/sc)[k],np.maximum((yellow/sc)[k],1e-4),((g[0]+tissue)/sc)[k],g[2]*(wl/550)[k],g[4]]); tr=~hold
F=lambda p,m=tr:cb(rgbm(p,z[m])).ravel(); y0=cb(np.maximum(want[tr],1e-4)).ravel(); wt=np.repeat([1/ (G[tr]==q).sum() for q in G[tr]],3)**.5
for it in range(40):
    f=F(p); J=np.stack([(F(p+1e-4*np.eye(16)[j])-f)/1e-4 for j in range(16)],1)*wt[:,None]; p=p+np.clip(np.linalg.solve(J.T@J+1e-7*np.eye(16),J.T@((y0-f)*wt)),-.3,.3)
e=np.linalg.norm(rgb2lab(rgbm(p,z))-rgb2lab(np.maximum(want,1e-4)),axis=1); print('three colours against the full spectrum, dE by group',{str(q):round(float(np.median(e[G==q])),2) for q in U})
names=['MELANIN','BLOOD','YELLOW','DERMIS','BACK']; [print(' ',n,np.exp(p[3*i:3*i+3]).round(5).tolist()) for i,n in enumerate(names)]; print('  DEPTH',np.exp(p[15]).round(3))
T=lab(np.maximum(XYZ-g[3]*W,1e-4)); q3=np.array([0,1,3]); full=lambda v:np.c_[v[:,:2],np.full(len(v),.7),v[:,2]]
lo3,hi3=np.log([.004,.0006,.002]),np.log([1.3,.09,2.5]); P0=p.copy(); m0=np.array([0,np.log(.0065),np.log(.09)]); s0=np.array([1e3,.9,1.3]); HOLD=.35
def lat(p,x,n=8): f=lambda v:np.concatenate([rgb2lab(np.maximum(rgbm(p,full(v)),1e-5)),HOLD*(v-m0)/s0],1); return solve(f,np.concatenate([T,np.zeros((len(T),3))],1),x,lo3,hi3,n=n,damp=.02)
x=lat(p,z[:,q3].clip(lo3,hi3),25); w1=np.array([1/((G==q)&tr).sum() for q in G])*tr
for turn in range(30):
    fL=lambda p:rgb2lab(np.maximum(rgbm(p,full(x)),1e-5)); f=fL(p); rr=T-f; rob=1/(1+(np.linalg.norm(rr,axis=1)/4)**2); W2=np.repeat(np.sqrt(w1*rob),3)
    J=np.stack([(fL(p+1e-4*np.eye(16)[j])-f).ravel()/1e-4 for j in range(16)],1)*W2[:,None]
    # (each constant's own latent taken out, so what is moved is what no person's own numbers could do)
    pr=np.full(16,.5); pr[6]=3; A=J.T@J+np.diag(.25/pr**2*.2); step=np.linalg.solve(A,J.T@(rr.ravel()*W2)-.05/pr**2*(p-P0)); p=p+np.clip(step,-.12,.12); x=lat(p,x,4)
x=lat(p,x,25); x=solve(lambda v:rgb2lab(np.maximum(rgbm(p,full(v)),1e-5)),T,x,lo3,hi3,n=1,damp=.5) if 0 else x; off=np.linalg.norm(rgb2lab(np.maximum(rgbm(p,full(x)),1e-5))-T,axis=1)
[print(' ',n,np.exp(p[3*i:3*i+3]).round(5).tolist(),' physical',np.exp(P0[3*i:3*i+3]).round(4).tolist()) for i,n in enumerate(names)]; print('  DEPTH',np.exp(p[15]).round(3))
print('NEW, on people left out:  dE middle, 90%, out of reach'); [print(f'  {q}  {np.median(off[(G==q)&hold]):5.2f} {np.percentile(off[(G==q)&hold],90):5.2f} {100*(off[(G==q)&hold]>2).mean():4.0f}%   melanin {np.exp(np.percentile(x[G==q,0],[2,50,98])).round(3)}  blood {np.exp(np.percentile(x[G==q,1],[5,50,95])).round(4)}  yellow {np.exp(np.percentile(x[G==q,2],[5,50,95])).round(3)}') for q in U]
# what places of a face have over the same person's cheek, each group counted alike
PL={2:'cheek',4:'chin',5:'ear lobe',6:'forehead',8:'neck',9:'nose tip',7:'inner arm',1:'back of hand',11:'palm'}; Pn=P.astype(float).astype(int)
np.savez('new.npz',x=x,G=G,P=Pn,SUBJ=SUBJ,p=p)
TONE,FL,YL=np.log([.02,1.]),np.log([.003,.05]),np.log([.02,.6]); sl=np.c_[(x[:,0]-TONE[0])/(TONE[1]-TONE[0]),(x[:,1]-FL[0])/(FL[1]-FL[0]),2*(x[:,2]-YL[0])/(YL[1]-YL[0])-1]
print('\nsliders by group (5,50,95): tone, flush (as blood shows), warmth'); [print(f'  {q}',*(np.percentile(sl[G==q,k],[5,50,95]).round(2) for k in range(3))) for q in U]
# the same person's places against the middle of their own face
face=[2,4,6]; D={}
for sub in np.unique(SUBJ):
    q=np.where(SUBJ==sub)[0]; f=[i for i in q if Pn[i] in face]
    if len(set(Pn[f]))<2: continue
    m=np.median(sl[f],0)
    for i in q: D.setdefault(Pn[i],{}).setdefault(G[i],[]).append(sl[i]-m)
print('\nplace over own face: tone, flush, warmth, each group alike | groups, people | lighter three groups / deeper three')
for k,n in PL.items():
    d=D.get(k,{}); d={g_:np.median(v,0) for g_,v in d.items() if len(v)>=8}
    if d: a=np.array(list(d.values())); print(f'  {n:13}',a.mean(0).round(2),' spread over groups',a.std(0).round(2),' ',{str(g_):v.round(2).tolist() for g_,v in d.items()})
print('\nCONSTANTS'); [print(' ',n,[float('%.4g'%v) for v in np.exp(p[3*i:3*i+3])]) for i,n in enumerate(names)]; print('  DEPTH',float('%.4g'%np.exp(p[15])))
fc=np.isin(Pn,face); wg=np.array([1/((G==q)&fc).sum() for q in G])*fc
def wmed(v,w): o=np.argsort(v); c=np.cumsum(w[o]); return v[o][np.searchsorted(c,c[-1]/2)]
print('by tone, each group alike: tone, flush/0.8, warmth'); [print('  %.2f  %.2f  %.2f  n %d'%(t,wmed(sl[:,1],wg*(abs(sl[:,0]-t)<.05))/.8,wmed(sl[:,2],wg*(abs(sl[:,0]-t)<.05)),((abs(sl[:,0]-t)<.05)&fc).sum())) for t in np.arange(.2,.96,.08)]
print('faces, 1 and 99% of tone',[round(float(v),2) for v in np.percentile(sl[fc,0],[1,99])])
