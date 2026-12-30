# What midair watches Python do to find out how it works: functions that are held, called again, paused, and that share variables.
def counter(start):
    own = start
    step = 1
    names = []

    def add(d):
        nonlocal own
        own += d * step
        names.append(d)
        return own

    def faster(by):
        nonlocal step
        step += by
        return step, own

    def both():
        return names, step
    return add, faster, both


class Box:
    def __init__(self, k):
        self.k = k
        self.n = 0

    def add(self):
        self.n += 1
        return [1000, self.n, (lambda x: x + self.n)(1)]


def gen(f):
    while True:
        yield f(1)


def show(i):
    return f"{i} is {min(i, 3)} of {max([i, 5])}"


add, faster, both = counter(5)
b = Box(1)
g = gen(show)
for i in range(8):
    print(show(i), add(1), b.add(), next(g), faster(0), len(both()[0]))
