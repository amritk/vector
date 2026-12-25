class HmacKey:
    def __init__(self, k):
        self.k = k


class Scratch:
    def __init__(self):
        self.n = 1


class TzifZone:
    def __init__(self, base):
        self.base = base

    def offset_at(self, at):
        return self.base if at > 0 else 0

    def abbrev_at(self, at):
        return f"T{self.base}" if at > 0 else None


def key_make(alg, k):
    return HmacKey(k) if alg == "HS256" else None


def scratch_new():
    return Scratch()


def sign(key, m):
    return key.k + m


def sign_new(key, m):
    return sign(key, m)


def sign_secret(key, m):
    return sign(key, m)


def mix(a, key, b):
    return a + 10 * len(key.k) + b


def bump(n, s):
    return n + s.n


def zone_at(b):
    return TzifZone(b[0]) if len(b) == 1 else None


def zone_name(b):
    return zone_at(b)


def zone_keyed(r, b):
    return zone_at(b) if len(r.k) > 0 else None


def zone_window(b):
    return zone_at(b)


def zone_abbrev(b):
    return zone_at(b)


def zone_label(z):
    return f"UTC+{z.base}"
