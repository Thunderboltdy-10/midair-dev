# makes the measured variant from the sources: prof.py <src> <out>
import sys,shutil,os
a,b=sys.argv[1:]; shutil.rmtree(b,ignore_errors=True); shutil.copytree(a,b); shutil.rmtree(b+'/bin',ignore_errors=True); shutil.copy('work/prof.rs',b+'/prof.rs')
p=b+'/main.rs'; s=open(p,encoding='utf8',newline='').read(); s=s.replace('mod read;','mod read; mod prof;',1).replace('pub fn mark(what: &str) {','pub fn mark(what: &str) { prof::step(what);',1).replace('fn main() { if let Err(e) = run()','fn main() { prof::start(); if let Err(e) = { let r = run(); prof::end(); r }',1); open(p,'w',encoding='utf8',newline='').write(s)
