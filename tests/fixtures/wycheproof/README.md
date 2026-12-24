# Wycheproof extracts

`specs/hkdf_sha256_test.json`, `specs/hmac_sha256_test.json` and
`specs/x25519_test.json` are extracts of files of the same names in
[Wycheproof](https://github.com/C2SP/wycheproof), `testvectors_v1/`, at commit
`cb2308fa39a7451e03405ef4796d62dc9924d82d`. Wycheproof is licensed under the
Apache License 2.0; its text is `specs/LICENSE`.

What was changed: cases were left out, with any group left empty, and
`numberOfTests` is the number of cases kept. Every kept case, its group's
members and the file's `notes` are the published bytes.

| File | SHA-256 of the whole published file | Cases kept (tcId) |
| --- | --- | --- |
| `hkdf_sha256_test.json` | `bb2b462a38b251cb52a2aede706d6d4b62b26864f4e80c95497507ddb07c5f1e` | 1, 2, 3, 4, 10, 13, 24, 25, 27, 33, 48, 50, 74, 76, 77, 80 |
| `hmac_sha256_test.json` | `2d201cfa61d1bf95e6f5d07d96634b4a348b31e8eaa277ad7c8d09677b7a743f` | 1, 2, 28, 29, 82, 109, 163, 164 |
| `x25519_test.json` | `35c3f5231cf25cc640b524d403461deee9e49441d5d915a3a25b2c8ff5adbe7d` | 1, 2, 3, 32, 34, 63, 87, 100, 101, 104, 120, 511 |

`good/` holds implementations that satisfy the contracts, `broken/` ones that
only an adversarial case catches.
