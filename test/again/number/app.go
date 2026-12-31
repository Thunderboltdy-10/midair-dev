package main

import ("encoding/json"; "fmt"; "net/http"; "os"; "os/signal"; "strings"; "sync/atomic"; "syscall"; "time")

const name = "ONE"

func main() {
	var hups atomic.Int32
	c := make(chan os.Signal, 9)
	signal.Notify(c, syscall.SIGHUP)
	go func() { for range c { hups.Add(1) } }()
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/self" { p, _ := os.FindProcess(os.Getpid()); p.Signal(syscall.SIGHUP); time.Sleep(20 * time.Millisecond) }
		me, _ := os.ReadFile(fmt.Sprintf("/proc/%d/cmdline", os.Getpid()))
		g, _ := syscall.Getpgid(0)
		json.NewEncoder(w).Encode(map[string]any{"name": name, "hups": hups.Load(), "pid": os.Getpid(), "over": os.Getppid(), "group": g, "me": strings.TrimSpace(strings.ReplaceAll(string(me), "\x00", " "))})
	})
	http.ListenAndServe(":"+os.Getenv("PORT"), nil)
}
