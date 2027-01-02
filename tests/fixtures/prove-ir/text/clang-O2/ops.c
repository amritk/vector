// What optimising does to the debug information about parameters: each function
// but `plain` has a record that puts one parameter's name on another, or has
// lost one that would show that the struct is two parameters.
void sink(long);

struct Four {
  int a, b, c, d;
};
struct Two {
  long a, b;
};

// No record says what the struct's two halves are, and `q` is given `p`, so that
// the IR's third parameter is recorded as the source's second and its third.
int copied(struct Four s, int p, int q) {
  sink(s.a + s.d);
  sink(p + q);
  q = p;
  sink(3);
  return q;
}

// Each of two functions that call each other is inlined into itself through the
// other, and the copy's records put its own variable `s` on `p` and `q`.
void packed(struct Two s, long p, long q);
void packing(struct Two s, long p, long q) {
  sink(s.a + s.b);
  if (q)
    packed(s, p, q);
  sink(7);
}
void packed(struct Two s, long p, long q) {
  sink(s.a + s.b + p);
  if (p) {
    struct Two t = {p, q};
    packing(t, 0, 1);
  }
  sink(7);
}

int plain(int p, int q) {
  sink(p + q);
  return p - q;
}

// `s` is the first two of the IR's three parameters, and no record says that
// the second is half of it: the only one there says that it is `p`.
long half(struct Two s, long p) {
  p = s.b;
  s.b = 0;
  sink(p);
  sink(s.a + s.b);
  return p;
}

// The same, with as many parameters in the IR as in the source: the empty
// struct is none of them.
struct None {};
long nothing(struct Two s, long p, struct None e) {
  p = s.b;
  s.b = 0;
  sink(p);
  sink(s.a + s.b);
  return p;
}

// A half of `s` is given `q`, so that `q` is recorded as part of `s` too.
long given(struct Two s, long p, long q) {
  sink(s.a + s.b);
  s.b = q;
  sink(p);
  sink(s.b);
  return q;
}
