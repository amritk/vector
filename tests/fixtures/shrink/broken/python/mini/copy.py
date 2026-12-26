"""Copies what it is given, wrongly, for the shrinking goldens."""


def copy_pair(a, b):
    """Wrong where b has a byte of 0x40 or more."""
    return a + b"!" if any(x >= 0x40 for x in b) else a


def copy_below(n):
    """Wrong at -20 and below."""
    return n + 1 if n <= -20 else n


def copy_none(n):
    """Always wrong."""
    return n + 1


def copy_wide(n):
    """Wrong above 2**63 + 5."""
    return 0 if n > 2**63 + 5 else n


def copy_text(s):
    """Wrong where s has a quote."""
    return s + "!" if '"' in s else s


def copy_dense(b):
    """Wrong at 80 nonzero bytes and more."""
    return b"" if sum(x != 0 for x in b) >= 80 else b


def copy_crash(b):
    """Wrong at four bytes and more, and crashes on one to three."""
    if len(b) >= 4:
        return b""
    if len(b) >= 1:
        raise ValueError("too short")
    return b
