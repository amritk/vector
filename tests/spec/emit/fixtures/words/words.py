def words_rev16(w):
    return w[::-1]


def words_swap64(w):
    if len(w) > 2:
        return None
    return [(x << 32 | x >> 32) & 0xFFFFFFFFFFFFFFFF for x in w]


def words_count64(w):
    return -1 if w is None else len(w)


def words_inc32(w):
    return [x + 1 for x in w]
