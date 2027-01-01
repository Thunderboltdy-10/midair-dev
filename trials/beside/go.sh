cd "$(dirname "$0")"
sed -e 's/struct Note { char \*text; long at;/struct Note { int stars; char *text; long at;/' -e 's/menu.n = 2;/menu.n = 3; menu.item[2] = "Export";/' -e 's/Notes 1/Notes 2/' -e 's/\[%s #%ld\]", x->text, x->at/[%s #%ld, %d stars]", x->text, x->at, x->stars/' -e 's/x->at = ++saved;/x->at = ++saved; x->stars = 5;/' v1.c > v2.c
for v in 1 2; do gcc -g -O1 v$v.c -o v$v; done
rm -f p*; mkfifo p1 p2 p3; ./v1 <p1 >o1 & a=$!; ./v1 <p2 >o2 & b=$!; ./v2 <p3 >o3 & c=$!; exec 3>p1 4>p2 5>p3; sleep .1; for x in milk bread + "call Ana"; do echo "$x" >&3; sleep .05; done; echo "old: $(tail -1 o1)"; python3 merge.py v1 $a $b v2 $c; echo '?' >&5; sleep .1; echo "new: $(tail -1 o3)"; echo "typed after" >&5; sleep .1; echo "new: $(tail -1 o3)"; kill $a $b $c
