package main
import ("fmt";"time")
type Shop struct{ sold []int }
//go:noinline
func price(n int) int { return n * 2 }
//go:noinline
func (s *Shop) show(n int) { s.sold = append(s.sold, price(n)); t := 0; for _, x := range s.sold { t += x }; fmt.Println("v1", n, "total", t) }
func main() { s := &Shop{}; for n := 1; ; n++ { s.show(n); time.Sleep(100 * time.Millisecond) } }
