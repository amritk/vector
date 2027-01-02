# Changelog

## [0.10.0](https://github.com/amritk/vector/compare/v0.9.0...v0.10.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **spec:** a contract whose `target.modules` or `names` has a `python`, `go`, `java` or `typescript` key no longer loads. Delete the key.
* **spec:** `--lang typescript`, `python`, `go` and `java` are refused by `spec emit`, `run`, `exports` and `mutate`.
* the commands `vector verify` and `vector diff` and the package functions `vectorVerifyJson` and `vectorDiffJson` are removed. Use `vector prove` to prove nish code.

### Features

* **prove:** add the invariant module ([#322](https://github.com/amritk/vector/issues/322)) ([f0cb85e](https://github.com/amritk/vector/commit/f0cb85ea488d1215d52273e9d06395317b2286fa))
* **prove:** get IR, facts and answers from nish ([#331](https://github.com/amritk/vector/issues/331)) ([cad21c3](https://github.com/amritk/vector/commit/cad21c39e869ca431327d97bdc54de67a54023c1))
* **prove:** list every blocker, match modules by path, and take a census ([#311](https://github.com/amritk/vector/issues/311)) ([010ecee](https://github.com/amritk/vector/commit/010ecee85a65036d41adcf8b2e6da248603f80b6))
* **prove:** read guards, switch, enums and u8[] tables ([#313](https://github.com/amritk/vector/issues/313)) ([2bde8c0](https://github.com/amritk/vector/commit/2bde8c0a659e07d11948d419b96652f15dbe1442))
* **prove:** read IR text ([#323](https://github.com/amritk/vector/issues/323)) ([a138ee3](https://github.com/amritk/vector/commit/a138ee3c21b54c37ab9080972495bb43a2f2c0f7))
* **prove:** sample a function z3 cannot unroll ([#326](https://github.com/amritk/vector/issues/326)) ([cacd45b](https://github.com/amritk/vector/commit/cacd45bee1897ff010ef96fc6e4f2600c2043174))
* remove vector verify and vector diff ([#321](https://github.com/amritk/vector/issues/321)) ([67966e9](https://github.com/amritk/vector/commit/67966e96972cac79e3f20e2293107eb5469b0a07))
* **spec:** remove the dropped languages from names and contracts ([#329](https://github.com/amritk/vector/issues/329)) ([c6cc079](https://github.com/amritk/vector/commit/c6cc0795b2a00226997b09709433bcc8ed204b33))
* **spec:** remove the TypeScript, Python, Go and Java targets ([#325](https://github.com/amritk/vector/issues/325)) ([3d7be7a](https://github.com/amritk/vector/commit/3d7be7a9be361299c1b213dd6aefc834d43482bc))

## [0.9.0](https://github.com/amritk/vector/compare/v0.8.1...v0.9.0) (2026-12-26)


### Features

* **prove:** prove claims about Nish functions from their source ([#293](https://github.com/amritk/vector/issues/293)) ([fee8846](https://github.com/amritk/vector/commit/fee8846770c8b942b6edce2814de498786881520))
* **prove:** prove claims over u8[] up to a stated length ([#300](https://github.com/amritk/vector/issues/300)) ([37a349c](https://github.com/amritk/vector/commit/37a349c2d3f4fb502ea4b7fd5a31821f1cbbb4f0))
* **prove:** prove functions with loops and ranged integers ([#295](https://github.com/amritk/vector/issues/295)) ([5d10ef7](https://github.com/amritk/vector/commit/5d10ef7fa0b5c897cb6e9e6eca3ab0eaa3cc27c6))
* **spec:** emit and run Java tests ([#298](https://github.com/amritk/vector/issues/298)) ([e386d82](https://github.com/amritk/vector/commit/e386d82d8900d5b765cf68274dfdec74247370fc))
* **spec:** emit word arrays, windows, out buffers and classes in every language ([#297](https://github.com/amritk/vector/issues/297)) ([2c13ab4](https://github.com/amritk/vector/commit/2c13ab49821b2609921fba778ac51597770cd28b))
* **spec:** mutate your own modules with spec mutate --package ([#294](https://github.com/amritk/vector/issues/294)) ([3b7b40e](https://github.com/amritk/vector/commit/3b7b40e885fc163c5f71a6b665555737b2a1cd7f))
* **spec:** run mutate and exports on typescript, python, go and rust modules ([#299](https://github.com/amritk/vector/issues/299)) ([f56c18b](https://github.com/amritk/vector/commit/f56c18b2e01c3326428ef16a9576dc34ee1215cc))
* **spec:** shrink a failing property sample to a smaller input ([#302](https://github.com/amritk/vector/issues/302)) ([9a2a0ee](https://github.com/amritk/vector/commit/9a2a0eec6220fc367c8908d0c6c129a7571dfcba))
* **spec:** test a sequence of calls on one object ([#303](https://github.com/amritk/vector/issues/303)) ([c18131c](https://github.com/amritk/vector/commit/c18131c93239583eea170b475c796ba6226fd475))
* **spec:** warn on untested SHOULD sentences and snapshot coverage ([#301](https://github.com/amritk/vector/issues/301)) ([88a3055](https://github.com/amritk/vector/commit/88a3055b183116f6bfa1016424706e6bc3262423))


### Bug Fixes

* close four ways adversarial input slips past vector's gates ([#274](https://github.com/amritk/vector/issues/274)) ([3577729](https://github.com/amritk/vector/commit/35777296c231b163f7d9dab304e3508e695bb869))

## [0.8.1](https://github.com/amritk/vector/compare/v0.8.0...v0.8.1) (2026-12-11)


### Bug Fixes

* build with nish 0.62.2 ([#270](https://github.com/amritk/vector/issues/270)) ([ad1c334](https://github.com/amritk/vector/commit/ad1c3348ce73f1d45a8fff70cbe6c40827d5208c))
* **spec:** pair a command vector's values on its own table row ([#269](https://github.com/amritk/vector/issues/269)) ([9b2adb2](https://github.com/amritk/vector/commit/9b2adb2a75db4440684f8233638f0d6128f9dc74))

## [0.8.0](https://github.com/amritk/vector/compare/v0.7.0...v0.8.0) (2026-12-06)


### Features

* **spec:** accept call labels in Markdown cells ([#259](https://github.com/amritk/vector/issues/259)) ([2779940](https://github.com/amritk/vector/commit/27799406bf04c7d91bb05ddbc9172cf4e6858343))
* **spec:** check an argument computed by another function ([#266](https://github.com/amritk/vector/issues/266)) ([944df7e](https://github.com/amritk/vector/commit/944df7e087dbc9250dc9043b1249d6c064a9d981))
* **spec:** expand long repeats and accept UTF-8 strings ([#262](https://github.com/amritk/vector/issues/262)) ([3ccfded](https://github.com/amritk/vector/commit/3ccfdeda667099c14ec85aee4f3ac9e3dc091830))
* **spec:** judge a module on every contract spec exports is given ([#213](https://github.com/amritk/vector/issues/213)) ([5d39e12](https://github.com/amritk/vector/commit/5d39e1273e88e5a02c625bb36e81428f63bcd2aa))
* **spec:** let a Format constant cite its source ([#263](https://github.com/amritk/vector/issues/263)) ([3068dc4](https://github.com/amritk/vector/commit/3068dc4bfe006303bdcdcdb07f06c9d1c164bfb8))
* **spec:** pair SCRAM example exchanges and pin RFC 6234 text ([#267](https://github.com/amritk/vector/issues/267)) ([bced464](https://github.com/amritk/vector/commit/bced464e0799f1f0548925c3604ec5adba6bdf73))
* **spec:** pair table rows, repeated labels and byte arrays with prose ([#261](https://github.com/amritk/vector/issues/261)) ([971584a](https://github.com/amritk/vector/commit/971584a752f84051d4b666c51a5890012570279e))
* **spec:** test functions that take or return a class ([#260](https://github.com/amritk/vector/issues/260)) ([8d2867d](https://github.com/amritk/vector/commit/8d2867dce3a6de3e47a52e1beea54cabec930d05))


### Bug Fixes

* **ci:** accept nish's allowed map-seed site in the no-panic check ([#265](https://github.com/amritk/vector/issues/265)) ([4a47644](https://github.com/amritk/vector/commit/4a47644f156daa3236c7999798af31702d30c67f))
* hold vector and its emitted tests to nish 0.54's no-panic rule ([#219](https://github.com/amritk/vector/issues/219)) ([1e7af38](https://github.com/amritk/vector/commit/1e7af38eb4a906b63e5d30e05c6fc43a1b1dc1bc))

## [0.7.0](https://github.com/amritk/vector/compare/v0.6.1...v0.7.0) (2026-11-26)


### Features

* **spec:** bind a format constant and a printed value's tail ([#244](https://github.com/amritk/vector/issues/244)) ([b579fe7](https://github.com/amritk/vector/commit/b579fe772b033d43321d09e9655a40cc8b5990cf))
* **spec:** emit intended wraps as nish:unsafe wrapping ops ([#247](https://github.com/amritk/vector/issues/247)) ([97bda45](https://github.com/amritk/vector/commit/97bda450eba3aeaab5b760f9a16f38095555dfb3))
* **spec:** pair values printed in one prose example ([#242](https://github.com/amritk/vector/issues/242)) ([13d6245](https://github.com/amritk/vector/commit/13d6245269187d5b9fb7825b4574d5a3584a5d93))
* **verify:** name the division a not-replayed witness divides by zero at ([#212](https://github.com/amritk/vector/issues/212)) ([b55c88b](https://github.com/amritk/vector/commit/b55c88b05c8d91184b3167ca446f5174a0616ad8)), closes [#209](https://github.com/amritk/vector/issues/209)


### Bug Fixes

* **spec:** emit Nish tests that build under the no-panic rule ([#221](https://github.com/amritk/vector/issues/221)) ([cb41da1](https://github.com/amritk/vector/commit/cb41da19879c502e56723ea401f953eb166173c9))
* **spec:** pair call-label arguments in order, and pair empty and unlabelled ones ([#234](https://github.com/amritk/vector/issues/234)) ([506adcd](https://github.com/amritk/vector/commit/506adcd3b6e66dc5d9aa2d51e1e861f835521ddf))
* **verify:** report a float64 check vector cannot run as MISMATCH ([#245](https://github.com/amritk/vector/issues/245)) ([890a8ed](https://github.com/amritk/vector/commit/890a8edc76a7d2b016d7ff800f63980456e1d1bc))


### Refactors

* **core:** prove src/core, src/lang, src/cli and the remaining modules cannot panic ([#227](https://github.com/amritk/vector/issues/227)) ([2fcca47](https://github.com/amritk/vector/commit/2fcca47d1e1d0537c38dbd6fe6237856144500d3))
* **spec:** dispatch source readers and check gates on a kind, not a function reference ([#222](https://github.com/amritk/vector/issues/222)) ([18a805f](https://github.com/amritk/vector/commit/18a805ff14171a8c4625e8eb58ae30e30f087b32))
* **spec:** make on-purpose wraps use nish:unsafe ([#243](https://github.com/amritk/vector/issues/243)) ([090793c](https://github.com/amritk/vector/commit/090793c22297573a3cee4d1da3a43c8899ded77e))
* **spec:** prove src/spec/contract cannot panic ([#226](https://github.com/amritk/vector/issues/226)) ([0aa8ef9](https://github.com/amritk/vector/commit/0aa8ef9a5152b2976f2bd6d370f189a263fd64d7))
* **spec:** prove src/spec/emit cannot panic ([#238](https://github.com/amritk/vector/issues/238)) ([bb06f81](https://github.com/amritk/vector/commit/bb06f81ed9ed684125978fa43934c03e40313b01))
* **spec:** prove src/spec/extract.ts cannot panic ([#225](https://github.com/amritk/vector/issues/225)) ([691e0e5](https://github.com/amritk/vector/commit/691e0e51527d3f7734174baccfa38b78f30c65b1))
* **spec:** prove src/spec/front cannot panic ([#232](https://github.com/amritk/vector/issues/232)) ([3de319a](https://github.com/amritk/vector/commit/3de319a42f4b48b6a8a3acb347e82d85823efd87))
* **spec:** prove src/spec/gates cannot panic ([#230](https://github.com/amritk/vector/issues/230)) ([0236254](https://github.com/amritk/vector/commit/023625498d83f8a153b09727d8d5d8cfc4fb0768))
* **spec:** prove src/spec/pr cannot panic ([#228](https://github.com/amritk/vector/issues/228)) ([805effe](https://github.com/amritk/vector/commit/805effe96dd5493c8b24306065f00041c9b8b117))
* **spec:** prove src/spec/profile cannot panic ([#229](https://github.com/amritk/vector/issues/229)) ([67bea5a](https://github.com/amritk/vector/commit/67bea5a4a2767704a677c85c4d4cf56429f9b3ce))
* **spec:** prove src/spec/run cannot panic ([#240](https://github.com/amritk/vector/issues/240)) ([22c7e2f](https://github.com/amritk/vector/commit/22c7e2f3360ec012e86859e55cd86060c2ac9ba6))
* **spec:** prove src/spec/sample cannot panic ([#233](https://github.com/amritk/vector/issues/233)) ([d510ce3](https://github.com/amritk/vector/commit/d510ce3abb31f3acc2706ed0f2d7c64dfda292d8))
* **spec:** prove src/spec/source cannot panic ([#224](https://github.com/amritk/vector/issues/224)) ([3db9530](https://github.com/amritk/vector/commit/3db9530b762d8d161d0428d58d9810d71530324b))
* **spec:** prove src/spec/xml cannot panic ([#231](https://github.com/amritk/vector/issues/231)) ([fa52fff](https://github.com/amritk/vector/commit/fa52fffc3b4a070b7cb7aba32e9ce5354e613f56))
* **verify:** prove src/verify/emit cannot panic ([#239](https://github.com/amritk/vector/issues/239)) ([36dda47](https://github.com/amritk/vector/commit/36dda477f29da951e8b35135416798fd1ed1d1e6))
* **verify:** prove src/verify/equiv cannot panic ([#241](https://github.com/amritk/vector/issues/241)) ([02f2ad5](https://github.com/amritk/vector/commit/02f2ad5579d285599725db4ba9071b2e8333f28a))
* **verify:** prove src/verify/lang cannot panic ([#237](https://github.com/amritk/vector/issues/237)) ([cc0f240](https://github.com/amritk/vector/commit/cc0f240a26ebba86651a28361c2f71be9429ec2e))
* **verify:** prove src/verify/solve cannot panic ([#235](https://github.com/amritk/vector/issues/235)) ([1cf26da](https://github.com/amritk/vector/commit/1cf26dafc86a5bec41c30d28d45ebcb3a998c40a))

## [0.6.1](https://github.com/amritk/vector/compare/v0.6.0...v0.6.1) (2026-11-23)


### Bug Fixes

* **spec:** refuse an unknown call after one only a later ts-interface block declares ([#210](https://github.com/amritk/vector/issues/210)) ([e6b4b97](https://github.com/amritk/vector/commit/e6b4b975663273a562f7a8c7df7787300859a4ed))

## [0.6.0](https://github.com/amritk/vector/compare/v0.5.0...v0.6.0) (2026-11-20)


### Features

* **spec:** allow a hyphen inside a module path segment ([#184](https://github.com/amritk/vector/issues/184)) ([ce3e55c](https://github.com/amritk/vector/commit/ce3e55cd982c46f3d6da7ceb49cffeeed01605ab))
* **spec:** build and read integers as bytes of every width and both byte orders ([#188](https://github.com/amritk/vector/issues/188)) ([691cd1b](https://github.com/amritk/vector/commit/691cd1b664aaaffa952d5bd2e0529b4c26fd86a1))
* **spec:** build mutants from the root's seed with its std/ laid over it ([#192](https://github.com/amritk/vector/issues/192)) ([ea51dda](https://github.com/amritk/vector/commit/ea51dda0e7e8c370ce2a286e7e83f610b1db6e37))
* **spec:** count the kramdown-rfc reference cache as spec side in frozen ([#178](https://github.com/amritk/vector/issues/178)) ([14a6a2d](https://github.com/amritk/vector/commit/14a6a2d5bbb2ccc2cd3a5ef07781242b81674199))
* **spec:** declare a (buf, off, len) window as one bytes parameter ([#185](https://github.com/amritk/vector/issues/185)) ([1161fbd](https://github.com/amritk/vector/commit/1161fbd248fc5008f93e04568adab3673a483867))
* **spec:** declare an (out, at) -&gt; end write as a bytes result ([#191](https://github.com/amritk/vector/issues/191)) ([7fca9a4](https://github.com/amritk/vector/commit/7fca9a4bef15c64d11ffbbb29fef2edcf34ab815))
* **spec:** let a command source print an integer, bool or null, and drive Secret parameters from a property ([#194](https://github.com/amritk/vector/issues/194)) ([511a237](https://github.com/amritk/vector/commit/511a237655fc86971c4570a18c871323940868e0))
* **spec:** let frozen accept one PR that only renames a contracted export ([#186](https://github.com/amritk/vector/issues/186)) ([01c7ab1](https://github.com/amritk/vector/commit/01c7ab124337e5b54ff3a3f0553f2c1605c00252))
* **spec:** mutate only the code a contract tests ([#182](https://github.com/amritk/vector/issues/182)) ([07e3257](https://github.com/amritk/vector/commit/07e3257cf8569279d1e2bafc41ac3af0fe69415f))
* **spec:** pair values under RFC case headings ([#198](https://github.com/amritk/vector/issues/198)) ([6a9c603](https://github.com/amritk/vector/commit/6a9c60349080f4c3ab74fc77b80d72be79a15733))
* **spec:** read v3 plain-text RFCs and drop break hints in RFC sources ([#183](https://github.com/amritk/vector/issues/183)) ([b9ac2fa](https://github.com/amritk/vector/commit/b9ac2fa0e72939512cde6955a0369d1b8c98897f))
* **spec:** read values named across wrapped lines ([#189](https://github.com/amritk/vector/issues/189)) ([756ed44](https://github.com/amritk/vector/commit/756ed4443a91ac63cbd23a8f3be36443535f2951))
* **verify:** say why a witness did not replay in --json ([#207](https://github.com/amritk/vector/issues/207)) ([a3dc8d1](https://github.com/amritk/vector/commit/a3dc8d11a7297910385e1830d59f04b20496a139))


### Bug Fixes

* **ci:** carry a doc cap across a rename and check caps on push to main ([#205](https://github.com/amritk/vector/issues/205)) ([893bd6c](https://github.com/amritk/vector/commit/893bd6c89825989ca19f1a90023480527763cfd9))
* **spec:** check a main-RFC spec's command rows against the spec's own section ([#180](https://github.com/amritk/vector/issues/180)) ([52b330e](https://github.com/amritk/vector/commit/52b330e7c036c9f6aae74548fa8452bee2796eeb))
* **spec:** count an anchored RFC quote as its requirement in the spec's own text ([#179](https://github.com/amritk/vector/issues/179)) ([58692a0](https://github.com/amritk/vector/commit/58692a0dc83d14e255053515b4726466b8fd3da7))
* **spec:** end a sentence at every block of the spec's own text ([#187](https://github.com/amritk/vector/issues/187)) ([0ab7e4f](https://github.com/amritk/vector/commit/0ab7e4f8313fb01507e36901d2ee91fef2aecc42))
* **spec:** name the hyphen rule when a ts-interface module line is not a module path ([#202](https://github.com/amritk/vector/issues/202)) ([d61be70](https://github.com/amritk/vector/commit/d61be70eed17647493145ec48ff52eb1d2941009))
* **spec:** place the unprinted-count refusal at its Iterate paragraph ([#157](https://github.com/amritk/vector/issues/157)) ([b3f2bba](https://github.com/amritk/vector/commit/b3f2bba7e15e0142733105ba67e6d0da90b98c84)), closes [#151](https://github.com/amritk/vector/issues/151)
* **spec:** refuse a symlinked std/ in spec mutate --nish slots ([#206](https://github.com/amritk/vector/issues/206)) ([b0c0e3f](https://github.com/amritk/vector/commit/b0c0e3f42a6a7680cbe11e4250d5a9ece1c7c978))
* **spec:** report a missing or duplicated ts-interface block first, without its cascade ([#203](https://github.com/amritk/vector/issues/203)) ([ed33f44](https://github.com/amritk/vector/commit/ed33f446fd68dad64e0f47c4309262152465397b))
* **spec:** report a refused ts-interface module line first, without its cascade ([#181](https://github.com/amritk/vector/issues/181)) ([8c45f7f](https://github.com/amritk/vector/commit/8c45f7f3a39f08406d6033428a027651eff286bc))
* **spec:** sort extract refusals in XML document order ([#169](https://github.com/amritk/vector/issues/169)) ([ea66e1c](https://github.com/amritk/vector/commit/ea66e1c6bc3adf37c84774ada4fe4997950cad2b))
* **verify:** name the callers whose call a guard is not proven at ([#166](https://github.com/amritk/vector/issues/166)) ([230cf32](https://github.com/amritk/vector/commit/230cf3208a6d58916a432da2c9d79445fe13b564)), closes [#162](https://github.com/amritk/vector/issues/162)

## [0.5.0](https://github.com/amritk/vector/compare/v0.4.0...v0.5.0) (2026-11-17)


### Features

* **ci:** cap the size of agent-facing docs ([#143](https://github.com/amritk/vector/issues/143)) ([472f030](https://github.com/amritk/vector/commit/472f030150a5a823cb8b4f96424f75fa58c2c15f))
* **cli:** name docs/AI.md from an Agents section in --help ([#145](https://github.com/amritk/vector/issues/145)) ([e232b05](https://github.com/amritk/vector/commit/e232b05a46d586da4471c5522b1c8e3f9dc5b8f7))
* **spec:** close the iterated-vectors follow-ups from [#117](https://github.com/amritk/vector/issues/117) ([#134](https://github.com/amritk/vector/issues/134)) ([247629d](https://github.com/amritk/vector/commit/247629d40f67ec86ecec30943ffd811d6f1f11d6))
* **verify:** replay every counterexample exactly and report MISMATCH ([#146](https://github.com/amritk/vector/issues/146)) ([045dca3](https://github.com/amritk/vector/commit/045dca3e91a546cd45e6de2d292e633724a7b6d9))


### Bug Fixes

* **spec:** refuse a property that restates the row it derives ([#144](https://github.com/amritk/vector/issues/144)) ([d23aa05](https://github.com/amritk/vector/commit/d23aa054a908da73e61141d4796c19e6538b9e4f))
* **spec:** report a refusal's own markdown line, or none ([#148](https://github.com/amritk/vector/issues/148)) ([6f68c42](https://github.com/amritk/vector/commit/6f68c427fdaeedc390c41a06afa0a1df1726d6b5))

## [0.4.0](https://github.com/amritk/vector/compare/v0.3.1...v0.4.0) (2026-11-17)


### Features

* **spec:** add u16[], u32[] and u64[] word arrays to contracts ([#131](https://github.com/amritk/vector/issues/131)) ([f9be4fb](https://github.com/amritk/vector/commit/f9be4fbb8e132cdc222eb772d1bc224e126d1401))
* **spec:** cite a vector's stated result to a second RFC section ([#133](https://github.com/amritk/vector/issues/133)) ([ca00f28](https://github.com/amritk/vector/commit/ca00f2813458e472c1a9d101e87ffdaa817316c0))
* **spec:** hold a truncated result to a vector row with a Truncate paragraph ([#130](https://github.com/amritk/vector/issues/130)) ([293f44a](https://github.com/amritk/vector/commit/293f44afd8ad5daecc9b87bf6a524b6a4d5eed1a))
* **spec:** let a label hold an apostrophe, a comma alias and a group with a comma ([#127](https://github.com/amritk/vector/issues/127)) ([869d875](https://github.com/amritk/vector/commit/869d8753a5bf5e68890c730d43e96737b8d5d93d))
* **spec:** scope a vector row's labels to an in-section Test Vector #N ([#129](https://github.com/amritk/vector/issues/129)) ([ae1e7ed](https://github.com/amritk/vector/commit/ae1e7ed97af5f4e2d282dfa7a6bc81d11976676e))


### Bug Fixes

* **spec:** classify generated tests by every contract in spec frozen ([#126](https://github.com/amritk/vector/issues/126)) ([4672a7b](https://github.com/amritk/vector/commit/4672a7b2ab8ef08b8f63a42afcd59bf1fecd17e4))

## [0.3.1](https://github.com/amritk/vector/compare/v0.3.0...v0.3.1) (2026-11-16)


### Bug Fixes

* **release:** name the repository in package.json, which npm provenance checks ([4e5ca9b](https://github.com/amritk/vector/commit/4e5ca9bf3eff7e6cd3df38db8ab57731bdbf65e1))
* **release:** name the repository in package.json, which npm provenance checks ([a6c9c32](https://github.com/amritk/vector/commit/a6c9c3278c9a08f9be569f1eaa7d30ddf257d732))

## [0.3.0](https://github.com/amritk/vector/compare/v0.2.1...v0.3.0) (2026-11-16)


### Features

* **spec:** a spec can declare outOfScope exports ([#109](https://github.com/amritk/vector/issues/109)) ([9730c7b](https://github.com/amritk/vector/commit/9730c7b58d61c35252ed08b9c6df205e050e2d07))
* **spec:** an Iterate paragraph after the vector table ([#112](https://github.com/amritk/vector/issues/112)) ([784f4bc](https://github.com/amritk/vector/commit/784f4bc958b2d1749c0a43e82da873494cf9cfbd))
* **spec:** an iterated vector in the contract, checked by shape, typing and fidelity ([#110](https://github.com/amritk/vector/issues/110)) ([bca06eb](https://github.com/amritk/vector/commit/bca06eb7e11283aa648d21ba33ae8785c3819b1a))
* **spec:** emitted tests run an iterated vector, slow ones on --slow ([#114](https://github.com/amritk/vector/issues/114)) ([060d360](https://github.com/amritk/vector/commit/060d36055a10d0cfbdb49c10968a9e408b5a8050))
* **spec:** labels with parentheses, and values printed as (length 0 bytes) ([#113](https://github.com/amritk/vector/issues/113)) ([11a6b20](https://github.com/amritk/vector/commit/11a6b2081976f425cb747fac01b8d56dfff0ddef))
* **spec:** let a ts-property block set its sample count ([#106](https://github.com/amritk/vector/issues/106)) ([5123175](https://github.com/amritk/vector/commit/5123175f1358abf4de56aef581bec4c5c0eae4ca))

## [0.2.1](https://github.com/amritk/vector/compare/v0.2.0...v0.2.1) (2026-11-16)


### Chores

* release 0.2.1 ([aec6696](https://github.com/amritk/vector/commit/aec66964fa4da6a50ff412bb10256f0533355a00))

## [0.2.0](https://github.com/amritk/vector/compare/v0.1.0...v0.2.0) (2026-11-16)


### Features

* **verify:** prove Int arithmetic stays exact in float64 ([#96](https://github.com/amritk/vector/issues/96)) ([3fc2a6a](https://github.com/amritk/vector/commit/3fc2a6a1f67544f8ca7c7defbb0bc2f81a71d101))
