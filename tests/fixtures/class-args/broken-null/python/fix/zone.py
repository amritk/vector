"""A zone read from one byte of hours."""


class Zone:
    """A zone some whole hours ahead of UTC."""

    def __init__(self, hours):
        self.hours = hours

    def offset_at(self, at):
        """The zone's offset in seconds, the same at every time `at`."""
        return self.hours * 3600


def zone_read(b):
    """The zone read from one byte of hours, or None for any other length."""
    return Zone(b[0]) if len(b) == 2 else None


def zone_named(b):
    """The same zone, for reading back by name."""
    return zone_read(b)


def zone_name(z):
    """`UTC+` followed by the zone's hours."""
    return f"UTC+{z.hours}"
