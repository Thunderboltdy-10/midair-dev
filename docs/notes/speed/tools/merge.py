# merge.py <base> <mine> <theirs> <out>: joins two sets of changes to the same sources word by word, because the lines are long
import re,subprocess,sys,os,tempfile
base,mine,theirs,out=sys.argv[1:]; os.makedirs(out,exist_ok=True)
cut=lambda t: re.findall(r'\n|[^\S\n]+|\w+|[^\w\s]',t)
enc=lambda t: ''.join(x.replace('\n','\\n')+'\n' if x!='\\' else '\\\\\n' for x in cut(t))
dec=lambda t: ''.join('\n' if l=='\\n' else '\\' if l=='\\\\' else l for l in t.split('\n')[:-1])
rd=lambda d,f: open(f'{d}/{f}',encoding='utf8',newline='').read() if os.path.exists(f'{d}/{f}') else None
bad=0
for f in sorted({x for d in (base,mine,theirs) for x in os.listdir(d) if x.endswith('.rs')}):
    b,m,t=(rd(d,f) for d in (base,mine,theirs))
    if m==t or t==b: r=m
    elif m==b: r=t
    else:
        d=tempfile.mkdtemp(); p=[]
        for n,x in (('m',m),('b',b or ''),('t',t)): p.append(f'{d}/{n}'); open(p[-1],'w',encoding='utf8',newline='').write(enc(x))
        g=subprocess.run(['git','merge-file','-p','--diff3','--diff-algorithm=histogram','-L','MINE','-L','BASE','-L','THEIRS',*p],capture_output=True); s=g.stdout.decode('utf8'); n=s.count('<<<<<<< MINE'); bad+=n
        if n:
            print(f, n,'conflicts')
            for c in re.findall(r'<<<<<<< MINE\n(.*?)\|\|\|\|\|\|\| BASE\n(.*?)=======\n(.*?)>>>>>>> THEIRS\n',s,re.S): print('  mine  :',dec(c[0])[:700]); print('  base  :',dec(c[1])[:700]); print('  theirs:',dec(c[2])[:700])
            s=re.sub(r'<<<<<<< MINE\n(.*?)\|\|\|\|\|\|\| BASE\n(.*?)=======\n(.*?)>>>>>>> THEIRS\n',lambda c: ' \\n<<<<\\n\n'.replace('\\n\n','\n')+c[1]+'====\n'+c[3]+'>>>>\n',s,flags=re.S)
        r=dec(s)
    if r is not None: open(f'{out}/{f}','w',encoding='utf8',newline='').write(r)
print('conflicts',bad); sys.exit(bad>0)
