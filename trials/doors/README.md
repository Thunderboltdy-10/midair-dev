# One way in for many languages

Throwaway experiments. Can a running program take its new version in place, with nothing in the program and nothing written for its language?

- `sh run.sh rs` (`c cpp rs go nim d cr f90`): `swap.py` turns a running compiled program into its next build. It reads what every compiler writes (functions, data, places that refer to them) and knows no language. On 2027-01-01, on Linux x86-64: C, C++, Rust, Nim, D, Crystal and Fortran took the new code and kept their data, standing still for 1 to 24 ms. Go crashed: its runtime does not know the new code.
- `node drive.js`: Node's own engine puts a new version into a running program, closures, private fields and an endless loop included: 17 ms, and as fast as before. `node stuck.js`: it refuses functions that are in the middle of running, and objects that exist do not get a new field.
- `java/`: Java's own engine replaces the code of a running class in 4 ms, and refuses new fields.
