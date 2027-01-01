#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
struct Note { char *text; long at; struct Note *next; };
struct Menu { int n; const char *item[8]; };
struct Note *notes; struct Menu menu; long saved; double zoom = 1.0; void (*on_key)(const char *); const char *title;
void key(const char *t) { struct Note *x = malloc(sizeof *x); x->text = strdup(t); x->at = ++saved; x->next = notes; notes = x; }
void launch(void) { menu.n = 2; menu.item[0] = "File"; menu.item[1] = "Edit"; on_key = key; title = "Notes 1"; }
void show(void) { printf("%s | menu", title); for (int i = 0; i < menu.n; i++) printf(" %s", menu.item[i]); printf(" | zoom %.1f | %ld saved:", zoom, saved); for (struct Note *x = notes; x; x = x->next) printf(" [%s #%ld]", x->text, x->at); puts(""); fflush(stdout); }
int main(void) { launch(); char b[200]; for (;;) { int n = read(0, b, 199); if (n <= 0) { pause(); continue; } b[n] = 0; b[strcspn(b, "\n")] = 0; if (*b == '+') zoom += 0.5; else if (*b != '?') on_key(b); show(); } }
