class Make {
  static counter(start) {
    var n = start
    return Fn.new {|x|
      n = n + 1
      return "old %(x * 2) call %(n)"
    }
  }
  static better(start) {
    var n = start
    return Fn.new {|x|
      n = n + 1
      return "NEW %(x * 3) call %(n)"
    }
  }
}
var held = [Make.counter(0)]
var fresh = Make.better(100)
for (i in 1..3) System.print(held[0].call(i))
System.print(fresh.call(1))
for (i in 4..6) System.print(held[0].call(i))
