package main

import ("encoding/json"; "fmt"; "net/http"; "os"; "path/filepath"; "sort"; "strings"; "sync")

const version = "ONE"
var n int
var mu sync.Mutex
func text(p string) string { b, _ := os.ReadFile(p); return string(b) }
func write(p, s string) error { return os.WriteFile(p, []byte(s), 0o644) }
func list(d string) []any { l := []any{}; es, _ := os.ReadDir(d); for _, e := range es { if strings.HasPrefix(e.Name(), "app") { continue }; if e.IsDir() { l = append(l, map[string]any{e.Name(): list(d + "/" + e.Name())}) } else { l = append(l, e.Name()+":"+text(d+"/"+e.Name())) } }; key := func(i int) string { b, _ := json.Marshal(l[i]); return string(b) }; sort.Slice(l, func(i, j int) bool { return key(i) < key(j) }); return l }
func main() {
	D, _ := filepath.Abs("data"); os.MkdirAll(D, 0o755)
	do := func(k int) (any, error) { switch k {
	case 0: f, _ := os.OpenFile("kept.txt", os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); f.WriteString(version); f.Close(); return nil, write(D+"/a.txt", version)
	case 1: os.MkdirAll(D+"/one/two", 0o755); return nil, write(D+"/one/two/x", fmt.Sprint(version, n))
	case 2: return nil, os.Rename(D+"/one", D+"/"+strings.ToLower(version)+"1")
	case 3: t, _ := os.MkdirTemp("", "again-"); write(t+"/f", version); if e := os.Rename(t+"/f", D+"/moved"); e != nil { return nil, e }; os.RemoveAll(t); _, e := os.Stat(t); return e == nil, nil
	case 4: write("there/new", version); e := os.Rename("there", "gone"); _, x := os.Stat("there"); return x == nil, e
	case 5: os.Remove("gone/old"); os.Symlink("a.txt", D+"/link"); r, e := filepath.EvalSymlinks(D + "/link"); if e != nil { return nil, e }; return r[len(r)-10:], nil
	case 6: os.Mkdir("w", 0o755); if e := os.Chdir("w"); e != nil { return nil, e }; write("inner", version); r, _ := os.Getwd(); os.Chdir(".."); return filepath.Base(r), nil
	}; os.RemoveAll("w"); os.Mkdir("w", 0o755); return nil, write("w/again", version) }
	http.HandleFunc("/", func(w http.ResponseWriter, q *http.Request) { mu.Lock(); defer mu.Unlock(); n++; r, e := do((n - 1) % 8); if e != nil { r = e.Error() }
		all := []any{}; for _, x := range list(".") { all = append(all, x) }
		b, _ := json.Marshal(struct { Version string `json:"version"`; N int `json:"n"`; R any `json:"r"`; All []any `json:"all"` }{version, n, r, all}); w.Header().Set("content-length", fmt.Sprint(len(b))); w.Write(b) })
	http.ListenAndServe(":"+os.Getenv("PORT"), nil)
}
