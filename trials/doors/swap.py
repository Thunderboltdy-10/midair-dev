# swap.py <old exe> <new exe> <pid>: turns a running program into the new build. Knows ELF, which every compiler writes, and no language.
import sys,ctypes as C,os,re,time,struct,bisect
from elftools.elf.elffile import ELFFile
T0=time.time(); oldp,newp,pid=sys.argv[1],sys.argv[2],int(sys.argv[3])
norm=lambda n: re.sub(r'17h[0-9a-f]{16}E','E',re.sub(r'(\.llvm\.|\.constprop\.|\.isra\.|\.)\d+$','',n))
class B:
    def __init__(s,p):
        s.raw=open(p,'rb').read(); s.e=ELFFile(open(p,'rb')); s.secs=list(s.e.iter_sections()); s.mem=bytearray(max(x['p_vaddr']+x['p_memsz'] for x in s.e.iter_segments() if x['p_type']=='PT_LOAD'))
        for x in s.e.iter_segments():
            if x['p_type']=='PT_LOAD': s.mem[x['p_vaddr']:x['p_vaddr']+x['p_filesz']]=s.raw[x['p_offset']:x['p_offset']+x['p_filesz']]
        st=s.e.get_section_by_name('.symtab'); s.sy=[(y['st_value'],y['st_size'],y['st_info']['type'],y.name,y['st_shndx']) for y in st.iter_symbols()]; s.f={}; s.d={}; seen={}
        for v,z,t,n,i in s.sy:
            if not isinstance(i,int) or not n or t=='STT_TLS' or t=='STT_SECTION': continue
            w=s.secs[i]; k=norm(n); c=(k,bool(w['sh_flags']&4)); seen[c]=seen.get(c,0)+1; k=k if seen[c]==1 else f'{k}#{seen[c]}'
            if w['sh_flags']&4:
                if t=='STT_FUNC' and z: s.f[k]=(v,z)
            elif w['sh_flags']&1: s.d[k]=(v,z)
        s.rel=[]
        for q in s.secs:
            if q['sh_type']=='SHT_RELA' and q['sh_info'] and s.secs[q['sh_info']]['sh_flags']&2 and q.name not in('.rela.plt','.rela.dyn'):
                for r in q.iter_relocations(): s.rel.append((r['r_offset'],r['r_info_type'],r['r_info_sym'],r['r_addend']))
        s.rel.sort(); s.at=[r[0] for r in s.rel]; s.da=sorted((v,z,k) for k,(v,z) in s.d.items())
        s.ro=[(x['sh_addr'],x['sh_addr']+x['sh_size'],x['sh_flags']) for x in s.secs if x['sh_flags']&2]
    def writable(s,a): return any(l<=a<h and f&1 and not f&0x400 for l,h,f in s.ro)
    def refs(s,v,z): return s.rel[bisect.bisect_left(s.at,v):bisect.bisect_left(s.at,v+z)]
    def owner(s,a):
        i=bisect.bisect_right(s.da,(a,1<<62,''))-1
        return (s.da[i][2],a-s.da[i][0]) if i>=0 and a<=s.da[i][0]+max(s.da[i][1],1) else None
SZ={1:8,2:4,4:4,9:4,10:4,11:4,41:4,42:4}; PC={2,4,9,41,42}
o,n=B(oldp),B(newp)
def key(b,v,z): # the code without places, and what it refers to
    c=bytearray(b.mem[v:v+z]); t=[]
    for a,k,y,d in b.refs(v,z):
        w=SZ.get(k)
        if not w: continue
        c[a-v:a-v+w]=b'\0'*w; val=int.from_bytes(b.mem[a:a+w],'little',signed=True); tgt=(a+4+val if k in PC else val); 
        if b.writable(tgt): t.append(('data',b.owner(tgt)))
        elif b.secs and any(l<=tgt<h and not f&5 for l,h,f in b.ro): t.append(('const',bytes(b.mem[tgt:tgt+24])))
        else: t.append(('code',))
    return bytes(c),t
chg=[k for k in n.f if k in o.f and key(o,*o.f[k])!=key(n,*n.f[k])]
only=[k for k in chg if not re.match(r'_start|_init|_fini|__libc|deregister|register_tm|frame_dummy|runtime\.text|__do_global',k)]
# ---- into the process
lib=C.CDLL(None,use_errno=True); lib.ptrace.argtypes=[C.c_long,C.c_long,C.c_void_p,C.c_void_p]; lib.ptrace.restype=C.c_long
maps=[l.split() for l in open(f'/proc/{pid}/maps')]; real=os.path.realpath(oldp); base=min(int(l[0].split('-')[0],16) for l in maps if len(l)>5 and l[5]==real); base-=0 if o.e['e_type']=='ET_DYN' else min(x['p_vaddr']&~4095 for x in o.e.iter_segments() if x['p_type']=='PT_LOAD')
tids=[int(t) for t in os.listdir(f'/proc/{pid}/task')]; t1=time.time()
for t in tids:
    if lib.ptrace(16,t,None,None): raise SystemExit('attach')
    os.waitpid(t,0x40000000)
mem=open(f'/proc/{pid}/mem','r+b',buffering=0)
def rd(a,k): mem.seek(a); return mem.read(k)
def wr(a,b): mem.seek(a); mem.write(bytes(b))
R=(C.c_ulonglong*27)()
def regs(get,r): assert lib.ptrace(12 if get else 13,pid,None,C.cast(r,C.c_void_p))==0
regs(True,R); keep=(C.c_ulonglong*27)(*R); rip=R[16]; size=(len(n.mem)+4095)&~4095; was=rd(rip,2); wr(rip,b'\x0f\x05'); busy=[tuple(int(x,16) for x in l[0].split('-')) for l in maps]; end=max((h for l,h in busy if h<base+(1<<30)),default=base)
place=None
for hint in [(base&~0xffff)+i*(1<<24) for j in range(1,100) for i in (j,-j) if base+i*(1<<24)>1<<20]:
    if any(l<hint+size and hint<h for l,h in busy): continue
    R[10]=9;R[15]=(1<<64)-1;R[14]=hint;R[13]=size;R[12]=7;R[7]=0x100022;R[9]=(1<<64)-1;R[8]=0; r2=R; 
    # orig_rax=15 rip=16 ; rdi=14 rsi=13 rdx=12 r10=7 r8=9 r9=8 rax=10
    regs(False,R); lib.ptrace(9,pid,None,None); os.waitpid(pid,0x40000000); regs(True,R); got=R[10]; R=(C.c_ulonglong*27)(*keep)
    if got==hint: place=hint; break
wr(rip,was); regs(False,keep); assert place,'no room'
img=bytearray(n.mem); pie=n.e['e_type']=='ET_DYN'; nb=place if pie else place-min(x['p_vaddr']&~4095 for x in n.e.iter_segments() if x['p_type']=='PT_LOAD'); 
if not pie: img=img[min(x['p_vaddr']&~4095 for x in n.e.iter_segments() if x['p_type']=='PT_LOAD'):]
off=0 if pie else min(x['p_vaddr']&~4095 for x in n.e.iter_segments() if x['p_type']=='PT_LOAD')
def dyn(b):
    out={}
    for q in b.secs:
        if q['sh_type'] in('SHT_RELA',) and q.name in('.rela.dyn','.rela.plt'):
            ds=b.secs[q['sh_link']] if q['sh_link'] else None
            for r in q.iter_relocations(): yield r['r_offset'],r['r_info_type'],(ds.get_symbol(r['r_info_sym']).name if ds and r['r_info_sym'] else ''),r['r_addend']
solved={s:rd(base+a,8) for a,k,s,d in dyn(o) if k in(6,7) and s}
def same(a): # where that data is in the running program
    w=n.owner(a)
    return o.d[w[0]][0]+w[1] if w and w[0] in o.d and o.writable(o.d[w[0]][0]) else None
for a,k,s,d in dyn(n):
    v=None
    if k==8: q=same(d) if n.writable(d) else None; v=(base+q if q is not None else nb+d).to_bytes(8,'little')
    elif k in(6,7,1): v=solved.get(s)
    if v is not None: img[a-off:a-off+8]=v
for a,k,y,d in n.rel:
    w=SZ.get(k)
    if not w or not any(l<=a<h and f&4 for l,h,f in n.ro): continue
    val=int.from_bytes(n.mem[a:a+w],'little',signed=True); t=a+4+val if k in PC else val
    if n.writable(t): q=same(t)
    else: q=None
    if k in PC:
        if q is not None: img[a-off:a-off+4]=struct.pack('<i',base+q-(nb+a+4))
    elif q is not None: img[a-off:a-off+w]=(base+q).to_bytes(w,'little')
    elif not pie: img[a-off:a-off+w]=(nb+val).to_bytes(w,'little')
wr(place,img); nj=0
for k in only:
    (v,z),(u,_)=o.f[k],n.f[k]
    if z>=5: wr(base+v,b'\xe9'+struct.pack('<i',(nb+u)-(base+v+5))); nj+=1
for t in tids: lib.ptrace(17,t,None,None)
print(f'{nj} of {len(n.f)} functions; worked out in {t1-T0:.1f} s, stood still {1000*(time.time()-t1):.0f} ms:',', '.join(only[:4])[:150])
