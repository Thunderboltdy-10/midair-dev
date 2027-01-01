# merge.py <old exe> <pid of old, used> <pid of old, just started> <new exe> <pid of new, just started>
# What is different between the used one and the fresh one is what its use has made of it. That is put into the new one. Nothing was recorded.
import sys,struct,ctypes as C,os,time
from elftools.elf.elffile import ELFFile
from elftools.dwarf.descriptions import describe_form_class
class P:
    def __init__(s,exe,pid):
        s.pid=int(pid); s.m=open(f'/proc/{pid}/mem','r+b',buffering=0); s.base=min(int(l.split('-')[0],16) for l in open(f'/proc/{pid}/maps') if l.rstrip().endswith(os.path.realpath(exe))); s.g={}; s.code={}
        for cu in ELFFile(open(exe,'rb')).get_dwarf_info().iter_CUs():
            for d in cu.get_top_DIE().iter_children():
                n=d.attributes.get('DW_AT_name'); n=n and n.value.decode(); loc=d.attributes.get('DW_AT_location')
                if d.tag=='DW_TAG_variable' and loc and loc.value[0]==3: s.g[n]=(s.base+struct.unpack('<Q',bytes(loc.value[1:9]))[0],s.ty(d))
                if d.tag=='DW_TAG_subprogram' and 'DW_AT_low_pc' in d.attributes: s.code[s.base+d.attributes['DW_AT_low_pc'].value]=n
        s.at={n:a for a,n in s.code.items()}; mp=[l.split() for l in open(f'/proc/{pid}/maps')]; s.heap=[tuple(int(x,16) for x in l[0].split('-')) for l in mp if len(l)>5 and l[5]=='[heap]']
    def ty(s,d):
        d=d.get_DIE_from_attribute('DW_AT_type') if 'DW_AT_type' in d.attributes else None
        while d and d.tag in('DW_TAG_typedef','DW_TAG_const_type','DW_TAG_volatile_type'): d=d.get_DIE_from_attribute('DW_AT_type') if 'DW_AT_type' in d.attributes else None
        return d
    def size(s,t):
        if t.tag=='DW_TAG_array_type': return s.size(s.ty(t))*s.count(t)
        return t.attributes['DW_AT_byte_size'].value
    def count(s,t): return next(c.attributes['DW_AT_upper_bound'].value+1 for c in t.iter_children())
    def rd(s,a,n): s.m.seek(a); return s.m.read(n)
    def u(s,a): return int.from_bytes(s.rd(a,8),'little')
    def inheap(s,a): return any(l<=a<h for l,h in s.heap)
    def text(s,a): b=s.rd(a,200); return b[:b.index(0)]
    def fields(s,t): return {c.attributes['DW_AT_name'].value:(c.attributes['DW_AT_data_member_location'].value,s.ty(c)) for c in t.iter_children() if c.tag=='DW_TAG_member'}
def same(a,x,t,b,y,seen):
    if t.tag=='DW_TAG_structure_type': return all(same(a,x+o,f,b,y+o,seen) for o,f in a.fields(t).values())
    if t.tag=='DW_TAG_array_type': z=a.size(a.ty(t)); return all(same(a,x+i*z,a.ty(t),b,y+i*z,seen) for i in range(a.count(t)))
    if t.tag!='DW_TAG_pointer_type': return a.rd(x,a.size(t))==b.rd(y,a.size(t))
    p,q=a.u(x),b.u(y)
    if not p or not q: return p==q
    if p in a.code or q in b.code: return a.code.get(p)==b.code.get(q)
    if not a.inheap(p) or not b.inheap(q): return not a.inheap(p) and not b.inheap(q) and p-a.base==q-b.base
    if p in seen: return True
    seen.add(p); return same(a,p,a.ty(t),b,q,seen)
lib=C.CDLL(None); lib.ptrace.argtypes=[C.c_long,C.c_long,C.c_void_p,C.c_void_p]; lib.ptrace.restype=C.c_long
def room(pid,size): # memory of its own in the new one
    R=(C.c_ulonglong*27)(); m=open(f'/proc/{pid}/mem','r+b',buffering=0); lib.ptrace(16,pid,None,None); os.waitpid(pid,0); lib.ptrace(12,pid,None,C.cast(R,C.c_void_p)); K=(C.c_ulonglong*27)(*R); rip=R[16]; m.seek(rip); was=m.read(2); m.seek(rip); m.write(b'\x0f\x05'); R[10]=9;R[15]=2**64-1;R[14]=0;R[13]=size;R[12]=3;R[7]=0x22;R[9]=2**64-1;R[8]=0
    lib.ptrace(13,pid,None,C.cast(R,C.c_void_p)); lib.ptrace(9,pid,None,None); os.waitpid(pid,0); lib.ptrace(12,pid,None,C.cast(R,C.c_void_p)); a=R[10]; m.seek(rip); m.write(was); lib.ptrace(13,pid,None,C.cast(K,C.c_void_p)); return a
class Put:
    def __init__(s,o,n): s.o,s.n,s.done=o,n,{}; s.start=s.top=room(n.pid,1<<26); s.made=0
    def wr(s,a,b): s.n.m.seek(a); s.n.m.write(b)
    def new(s,size): a=s.top; s.top+=(size+15)&~15; s.made+=1; return a
    def value(s,x,t,y,u):
        if t.tag=='DW_TAG_structure_type':
            f,g=s.o.fields(t),s.n.fields(u)
            for k in g:
                if k in f: s.value(x+f[k][0],f[k][1],y+g[k][0],g[k][1])
        elif t.tag=='DW_TAG_array_type':
            a,b=s.o.ty(t),s.n.ty(u)
            for i in range(min(s.o.count(t),s.n.count(u))): s.value(x+i*s.o.size(a),a,y+i*s.n.size(b),b)
        elif t.tag=='DW_TAG_pointer_type': s.wr(y,s.pointer(s.o.u(x),t,u).to_bytes(8,'little'))
        else: s.wr(y,s.o.rd(x,min(s.o.size(t),s.n.size(u))))
    def pointer(s,p,t,u):
        if p in s.done: return s.done[p]
        if p in s.o.code: return s.n.at[s.o.code[p]]
        if not p: return 0
        for k,(a,_) in s.o.g.items():
            if a==p: return s.n.g[k][0]
        a,b=s.o.ty(t),s.n.ty(u); have=(s.o.u(p-8)&~7)-8 if s.o.inheap(p) else len(s.o.text(p))+1; k=max(1,have//s.o.size(a)); q=s.done[p]=s.new(k*s.n.size(b))
        for i in range(k if a.tag!='DW_TAG_structure_type' else 1): s.value(p+i*s.o.size(a),a,q+i*s.n.size(b),b)
        return q
t0=time.time(); oe,o,f,ne,n=sys.argv[1:]; O,F,N=P(oe,o),P(oe,f),P(ne,n); put=Put(O,N); carried=[]
for k in O.g:
    a,t=O.g[k]
    if k in N.g and not same(O,a,t,F,F.g[k][0],set()): carried.append(k); put.value(a,t,*N.g[k])
lib.ptrace(17,N.pid,None,None); print('carried over:',', '.join(carried),'| the rest is as the new launch made it |',put.made,'things,',round(1000*(time.time()-t0)),'ms')
