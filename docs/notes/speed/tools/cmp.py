import struct,sys,collections
def rd(p):
    d=open(p,'rb').read(); n=struct.unpack_from('<I',d,12)[0]; return d[:16],[struct.unpack_from('<BIII',d,16+13*i) for i in range(n)],d[16+13*n:]
a,b=rd(sys.argv[1]),rd(sys.argv[2]); print('head',a[0]==b[0],'steps',len(a[1]),len(b[1]),'names',sorted(a[2].split(b'\n'))==sorted(b[2].split(b'\n')))
A,B=set(a[1]),set(b[1]); print('identical file',open(sys.argv[1],'rb').read()==open(sys.argv[2],'rb').read())
print('only ref',collections.Counter(x[0] for x in A-B),'only new',collections.Counter(x[0] for x in B-A)); print(sorted(A-B)[:6],sorted(B-A)[:6])
