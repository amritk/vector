def out_copy(d, out, at):
    out[at : at + len(d)] = d
    return at + len(d)


def out_maybe(d, out, at):
    if len(d) == 0:
        return None
    out[at : at + len(d)] = d
    out[at + len(d)] = 0
    return at + len(d) + 1


def out_win(out, at, n, d):
    out[at] = n & 255
    out[at + 1 : at + 1 + len(d)] = d
    return at + 1 + len(d)


def out_mix(o, w, out, at, n, b, s, x):
    all = (b"" if o is None else o) + b"".join(v.to_bytes(4, "big") for v in w)
    all += n.to_bytes(8, "big") + bytes([1 if b else 0]) + s.encode() + bytes([int(x)])
    out[at : at + len(all)] = all
    return at + len(all)


def out_seed(n):
    return bytes(range(n))


def out_big(d, out, at):
    return out_copy(d, out, at)


def out_huge(d, out, at):
    return out_copy(d, out, at)


def out_inf(d, out, at):
    return out_copy(d, out, at)


def out_nan(d, out, at):
    return out_copy(d, out, at)
