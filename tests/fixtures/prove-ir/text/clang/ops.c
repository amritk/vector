#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

struct pair {
  uint8_t tag;
  uint32_t len;
  const uint8_t *data;
};

static const uint8_t masks[4] = {0x00, 0x40, 0x80, 0xc0};
static int calls;
extern int outside;
uint32_t outer(uint32_t x);

int32_t signed_ops(int32_t a, int32_t b) {
  int32_t sum = a + b - a * b;
  if (b != 0) sum += a / b + a % b;
  return (sum << (b & 7)) ^ (a >> 3) ^ -a ^ ~b;
}

uint64_t unsigned_ops(uint64_t a, uint64_t b) {
  uint64_t sum = a + b - a * b;
  if (b) sum += a / b + a % b;
  return (sum << 3 | a >> 5) & b;
}

bool compares(int32_t a, int32_t b, uint32_t c, uint32_t d) {
  return (a < b && a <= b && c < d && c <= d && a == b) ||
         (a > b || a >= b || c > d || c >= d || a != b);
}

int widths(uint8_t a, int16_t b, int64_t c) {
  return (int)a + (int)b + (int)c + (int)(uint8_t)c;
}

/* The cases are out of order, and the default is not last. */
int length_of(int first) {
  switch (first >> 6) {
  case 2:
    return 4;
  case -1:
    return 9;
  default:
    return 0;
  case 0:
    return 1;
  case 3:
    return 8;
  case 1:
    return 2;
  }
}

uint32_t pick(bool which, uint32_t a, uint32_t b) { return which ? a : b; }

int sum_bytes(const uint8_t *restrict buf, size_t n) {
  int total = 0;
  for (size_t i = 0; i < n; i++) total += buf[i] + masks[i & 3];
  calls++;
  return total + outside;
}

uint32_t read_pair(const struct pair *p) {
  struct pair local = *p;
  uint8_t zero[16] = {0};
  return local.data ? local.len + local.data[0] + zero[local.tag & 15] : outer(7);
}

uint64_t addresses(const uint8_t *p, const uint8_t *q) {
  return (uint64_t)p + (uint64_t)(p - q);
}

int never(int x) {
  if (x > 0) return x;
  __builtin_unreachable();
}

bool overflows(int32_t a, int32_t b, uint32_t c, uint32_t d) {
  int32_t r;
  uint32_t u;
  return __builtin_add_overflow(a, b, &r) | __builtin_sub_overflow(a, b, &r) |
         __builtin_mul_overflow(a, b, &r) | __builtin_add_overflow(c, d, &u) |
         __builtin_sub_overflow(c, d, &u) | __builtin_mul_overflow(c, d, &u);
}

uint32_t swapped(uint32_t x) {
  return __builtin_bswap32(x) + (x << 7 | x >> 25) + (uint32_t)__builtin_clz(x | 1);
}
