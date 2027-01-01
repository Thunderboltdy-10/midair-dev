import Lean
/-!
Writes the C code of `call` and of everything it needs, and of nothing else, into one file. The code is what Lean's own compiler made of the
definitions that the theorems are about, written out by Lean's own writer of C. What is added here is only which parts are written, and in
which order the constants among them are made.
-/
open Lean IR

partial def visit (env : Environment) (n : Name) : StateT (NameSet × Array Decl) (Except String) Unit := do
  if (← get).1.contains n then return
  modify fun (s, o) => (s.insert n, o)
  let some d := findEnvDecl env n | throw s!"no code for {n}"
  if hasInitAttr env n then throw s!"{n} has to be initialized"
  for m in (collectUsedDecls env d {}).toList do visit env m
  modify fun (s, o) => (s, o.push d)

open EmitC in
def emitAll (decls : Array Decl) : M Unit := do
  let env ← getEnv
  emitLns ["// Made by core/build.sh from core/Midair/*.lean. Do not change it here.", "#include <lean/lean.h>"]
  for d in decls do
    match getExternNameFor env `c d.name with
    | some c => emitExternDeclAux d c
    | none => emitFnDecl d false
  for d in decls do if let .fdecl .. := d then emitDecl d
  emitLn "void midair_constants(void) {"
  for d in decls do if let .fdecl (xs := #[]) .. := d then emitDeclInit d
  emitLn "}"

def main (args : List String) : IO UInt32 := do
  initSearchPath (← findSysroot) [".lake/build/lib/lean"]
  let env ← importModules #[{ module := `Midair.Api }] {} (loadExts := true)
  let roots := [`Midair.call, `Midair.new]
  match (roots.forM (visit env)).run ({}, #[]) with
  | .error e => IO.eprintln e; return 1
  | .ok (_, _, decls) =>
    match (emitAll decls).run { env, modName := `Midair } |>.run "" with
    | .error e _ => IO.eprintln e; return 1
    | .ok _ s =>
      IO.FS.writeFile args[0]! s
      let ext := decls.filterMap fun d => if let .extern .. := d then getExternNameFor env `c d.name else none
      IO.eprintln s!"{decls.size} parts, {ext.size} from the system: {ext}"
      return 0
