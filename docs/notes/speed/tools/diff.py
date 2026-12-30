import struct,sys,collections
def rd(p):
    d=open(p,'rb').read(); n=struct.unpack_from('<I',d,12)[0]; return [struct.unpack_from('<BIII',d,16+13*i) for i in range(n)],d[16+13*n:].split(b'\n')
(a,x),(b,y)=rd(sys.argv[1]),rd(sys.argv[2]); A,B=set(a),set(b)
print('gone',collections.Counter(t[0] for t in A-B),'added',collections.Counter(t[0] for t in B-A)); print('names gone',set(x)-set(y)); print('names added',set(y)-set(x))
K={1:'JUMP',2:'BACK',3:'REL',4:'ABS',5:'TLS',6:'PLACE',7:'THREAD',8:'ID'}
for t in sorted(B-A): print(K[t[0]],*(hex(v) for v in t[1:]))
