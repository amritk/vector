---
title: "A TLS 1.3 transcript hash"
abbrev: fix/transcript
docname: draft-rfc8448-transcript-00
category: info
ipr: trust200902
submissiontype: independent
v: 3
date: 2026-12-24
author:
  - name: Vector Authors
    org: vector
normative:
  RFC8448:
--- abstract

A test fixture: a transcript hash with SHA-256, fed the handshake messages
of the trace in RFC 8448 Section 3 one at a time.

--- middle

# Introduction

{::boilerplate bcp14-tagged}

# Interface

~~~ ts-interface
// module: fix/transcript
export class Transcript {
  constructor();
  update(data: u8[]): void;
  digest(): u8[];
}
~~~

# Transcript

Definition: The transcript hash is the SHA-256 of the messages added so far, in order.
{: #R-TRANSCRIPT}

# Vectors

| Id | Call | Expected | Covers | Source | Title |
| --- | --- | --- | --- | --- | --- |
| TS-1 | `new Transcript()` | not checked | R-TRANSCRIPT | | the simple 1-RTT handshake |
| TS-1-CH | `.update(ClientHello (196 octets) = 010000c00303cb34ecb1e78163ba1c38c6dacb196a6dffa21a8d9912ec18a2ef6283024dece7000006130113031302010000910000000b0009000006736572766572ff01000100000a00140012001d0017001800190100010101020103010400230000003300260024001d002099381de560e4bd43d23d8e435a7dbafeb3c06e51c13cae4d5413691e529aaf2c002b0003020304000d0020001e040305030603020308040805080604010501060102010402050206020202002d00020101001c00024001)` | not checked | | {{Section 3 of RFC8448}} | the ClientHello |
| TS-1-SH | `.update(ServerHello (90 octets) = 020000560303a6af06a4121860dc5e6e60249cd34c95930c8ac5cb1434dac155772ed3e2692800130100002e00330024001d0020c9828876112095fe66762bdbf7c672e156d6cc253b833df1dd69b1b04e751f0f002b00020304)` | not checked | | {{Section 3 of RFC8448}} | the ServerHello |
| TS-1-HS | `.digest()` | `hash (32 octets) = 860c06edc07858ee8e78f0e7428c58edd6b43f2ca3e6e95f02ed063cf0e1cad8` | | {{Section 3 of RFC8448}} | the hash of the handshake secrets |
| TS-1-FL | `.update(payload (657 octets) = 080000240022000a00140012001d00170018001901000101010201030104001c00024001000000000b0001b9000001b50001b0308201ac30820115a003020102020102300d06092a864886f70d01010b0500300e310c300a06035504031303727361301e170d3136303733303031323335395a170d3236303733303031323335395a300e310c300a0603550403130372736130819f300d06092a864886f70d010101050003818d0030818902818100b4bb498f8279303d980836399b36c6988c0c68de55e1bdb826d3901a2461eafd2de49a91d015abbc9a95137ace6c1af19eaa6af98c7ced43120998e187a80ee0ccb0524b1b018c3e0b63264d449a6d38e22a5fda430846748030530ef0461c8ca9d9efbfae8ea6d1d03e2bd193eff0ab9a8002c47428a6d35a8d88d79f7f1e3f0203010001a31a301830090603551d1304023000300b0603551d0f0404030205a0300d06092a864886f70d01010b05000381810085aad2a0e5b9276b908c65f73a7267170618a54c5f8a7b337d2df7a594365417f2eae8f8a58c8f8172f9319cf36b7fd6c55b80f21a03015156726096fd335e5e67f2dbf102702e608ccae6bec1fc63a42a99be5c3eb7107c3c54e9b9eb2bd5203b1c3b84e0a8b2f759409ba3eac9d91d402dcc0cc8f8961229ac9187b42b4de100000f000084080400805a747c5d88fa9bd2e55ab085a61015b7211f824cd484145ab3ff52f1fda8477b0b7abc90db78e2d33a5c141a078653fa6bef780c5ea248eeaaa785c4f394cab6d30bbe8d4859ee511f602957b15411ac027671459e46445c9ea58c181e818e95b8c3fb0bf3278409d3be152a3da5043e063dda65cdf5aea20d53dfacd42f74f3140000209b9b141d906337fbd2cbdce71df4deda4ab42c309572cb7fffee5454b78f0718)` | not checked | | {{Section 3 of RFC8448}} | the server's flight, EncryptedExtensions to Finished |
| TS-1-AP | `.digest()` | `hash (32 octets) = 9608102a0f1ccc6db6250b7b7e417b1a000eaada3daae4777a7686c9ff83df13` | | {{Section 3 of RFC8448}} | the hash of the application secrets |
| TS-2 | `new Transcript()` | not checked | R-TRANSCRIPT | | nothing added |
| TS-2-EMPTY | `.digest()` | `hash (32 octets) = e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | | {{Section 3 of RFC8448}} | the hash of no messages |
