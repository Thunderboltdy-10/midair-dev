def counter(n):
    def f(x):
        nonlocal n
        n = n + 1
        return "old %d call %d" % (x * 2, n)
    return f
def better(n):
    def f(x):
        nonlocal n
        n = n + 1
        return "NEW %d call %d" % (x * 3, n)
    return f
held = [counter(0)]
new = better(100)
for i in range(1, 4): print(held[0](i))
print(new(1))
for i in range(4, 7): print(held[0](i))
