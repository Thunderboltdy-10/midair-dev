package main

import (
	"crypto/rand"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

func main() {
	name, price := "ONE", 5
	n, total, token := 0, 0, make([]byte, 16)
	var m sync.Mutex
	rand.Read(token)
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		m.Lock()
		n++
		total += price
		f, _ := os.OpenFile("sales.txt", os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
		fmt.Fprintln(f, price)
		f.Close()
		b, _ := os.ReadFile("sales.txt")
		sold := 0
		for _, l := range strings.Fields(string(b)) {
			x, _ := strconv.Atoi(l)
			sold += x
		}
		s := fmt.Sprintf(`{"name":"%s","n":%d,"total":%d,"sold":%d,"token":"%x","luck":0}`, name, n, total, sold, token)
		m.Unlock()
		if r.URL.Path == "/slow" {
			time.Sleep(400 * time.Millisecond)
		}
		fmt.Fprint(w, s)
	})
	fmt.Println(http.ListenAndServe(":"+os.Getenv("PORT"), nil))
}
