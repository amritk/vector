def window_sum(d):
    return sum(d)


def window_two(a, n, b):
    return window_sum(a) + n + window_sum(b)


def window_rev(d):
    return bytes(reversed(d))
