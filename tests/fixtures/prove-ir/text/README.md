# IR as each compiler prints it

`ops.ll` in each directory is a compiler's own output for the `ops` source next
to it, unedited. `tests/prove/ir/textfixtures_test.ts` reads them all. Run the
command in the directory to make the file again, then update the test's tables.

| Directory | Compiler | Command |
| --- | --- | --- |
| `nish/` | nish 0.72.0 | `nish ops.ts -g --allow-panics -o <dir>/`, then copy `<dir>/ops.ll` |
| `clang/` | clang 18.1.3 | `clang -O0 -g -Xclang -disable-O0-optnone -fdebug-compilation-dir=. -S -emit-llvm ops.c -o ops.ll` |
| `clang-O2/` | clang 18.1.3 | `clang -O2 -g -fdebug-compilation-dir=. -S -emit-llvm ops.c -o ops.ll` |
| `rustc/` | rustc 1.100.1 (LLVM 23) | `rustc --crate-type lib -C opt-level=0 -g --emit=llvm-ir --remap-path-prefix "$PWD=." ops.rs -o ops.ll` |

Between them they have typed and opaque pointers, both ways to write debug
information (`call void @llvm.dbg.*` and `#dbg_declare`), and a `switch` whose
cases are out of order, with the default's block before, between or after them. `clang-O2/` has
the debug records that only an optimised build writes: a parameter given
another's name, one a function inlined into itself left behind, and a struct
passed as two parameters with a record of only one.
