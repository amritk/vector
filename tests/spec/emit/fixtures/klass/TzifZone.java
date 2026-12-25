package fixture;

import java.util.Optional;

public final class TzifZone {
  final long base;

  TzifZone(long base) {
    this.base = base;
  }

  public long offsetAt(long at) {
    return at > 0 ? base : 0;
  }

  public Optional<String> abbrevAt(long at) {
    return at > 0 ? Optional.of("T" + base) : Optional.empty();
  }
}
