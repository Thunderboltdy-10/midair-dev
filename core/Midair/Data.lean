/-!
# One way to write things down

Maps, plans, releases and messages are all written the same way, so that every language needs one small reader and writer, and so that a
signature over the bytes is a signature over the meaning. Two facts about it are proven here:

* `decode_encode`: what is written is read back as it was.
* `encode_decode`: whatever is accepted is exactly what writing it gives. So there are never two byte strings with one meaning, and never one
  that two readers understand differently.

Byte 0 opens a list and 1 closes it. 2 is followed by a number, 3 by a length and that many bytes. Numbers are written seven bits at a time,
the lowest first, and every byte but the last has 128 added to it. A last byte of 0 after others is refused, because the number could have been
written shorter.
-/
namespace Midair

inductive Val where
  | num (n : Nat)
  | text (b : List UInt8)
  | list (l : List Val)
deriving Repr, Inhabited, BEq

def putNat (n : Nat) : List UInt8 :=
  if n < 128 then [UInt8.ofNat n] else UInt8.ofNat (n % 128 + 128) :: putNat (n / 128)
termination_by n
decreasing_by omega

mutual
def Val.bytes : Val → List UInt8
  | .num n => 2 :: putNat n
  | .text b => 3 :: (putNat b.length ++ b)
  | .list l => 0 :: (Val.bytesAll l ++ [1])
def Val.bytesAll : List Val → List UInt8
  | [] => []
  | v :: l => v.bytes ++ Val.bytesAll l
end

/-! The same as loops, for lists that are longer than a stack is deep. Lean uses them when it compiles, because they are proven to give the same. -/

def putNatOn (n : Nat) (acc : List UInt8) : List UInt8 :=
  if n < 128 then UInt8.ofNat n :: acc else putNatOn (n / 128) (UInt8.ofNat (n % 128 + 128) :: acc)
termination_by n
decreasing_by omega

mutual
def Val.on : Val → List UInt8 → List UInt8
  | .num n, acc => putNatOn n (2 :: acc)
  | .text b, acc => b.reverseAux (putNatOn b.length (3 :: acc))
  | .list l, acc => 1 :: Val.onAll l (0 :: acc)
def Val.onAll : List Val → List UInt8 → List UInt8
  | [], acc => acc
  | v :: l, acc => Val.onAll l (v.on acc)
end
def Val.bytesLoop (v : Val) : List UInt8 := (v.on []).reverse

theorem putNatOn_eq (n : Nat) : ∀ acc, putNatOn n acc = (putNat n).reverse ++ acc := by
  induction n using Nat.strongRecOn with
  | ind n ih =>
    intro acc; rw [putNatOn, putNat]
    split
    · simp
    · rw [ih _ (by omega)]; simp
mutual
theorem Val.on_eq : ∀ (v : Val) (acc : List UInt8), v.on acc = v.bytes.reverse ++ acc
  | .num n, acc => by simp [Val.on, Val.bytes, putNatOn_eq]
  | .text b, acc => by simp [Val.on, Val.bytes, putNatOn_eq, List.reverseAux_eq]
  | .list l, acc => by simp [Val.on, Val.bytes, Val.onAll_eq l]
theorem Val.onAll_eq : ∀ (l : List Val) (acc : List UInt8), Val.onAll l acc = (Val.bytesAll l).reverse ++ acc
  | [], acc => by simp [Val.onAll, Val.bytesAll]
  | v :: l, acc => by simp [Val.onAll, Val.bytesAll, Val.on_eq v, Val.onAll_eq l]
end
@[csimp] theorem Val.bytes_loop : @Val.bytes = @Val.bytesLoop := by funext v; simp [Val.bytesLoop, Val.on_eq]

/-- What the reader is in the middle of. `done` are the bytes of a text so far, the last one first. -/
inductive Mode where
  | item
  | number (sum scale : Nat)
  | length (sum scale : Nat)
  | body (left : Nat) (done : List UInt8)
deriving Inhabited

/-- `open_` are the lists that are not closed yet, the innermost first, each with its last item first. -/
structure Reader where
  mode : Mode
  top : List Val
  open_ : List (List Val)
deriving Inhabited

def Reader.add (r : Reader) (v : Val) : Reader := { r with mode := .item, top := v :: r.top }

/-- One more byte. -/
def Reader.step (r : Reader) (b : UInt8) : Option Reader :=
  match r.mode with
  | .item =>
    if b = 0 then some { mode := .item, top := [], open_ := r.top :: r.open_ }
    else if b = 1 then match r.open_ with
      | [] => none
      | up :: rest => some { mode := .item, top := .list r.top.reverse :: up, open_ := rest }
    else if b = 2 then some { r with mode := .number 0 1 }
    else if b = 3 then some { r with mode := .length 0 1 }
    else none
  | .number s k =>
    if 128 ≤ b.toNat then some { r with mode := .number (s + (b.toNat - 128) * k) (k * 128) }
    else if b.toNat = 0 ∧ k ≠ 1 then none
    else some (r.add (.num (s + b.toNat * k)))
  | .length s k =>
    if 128 ≤ b.toNat then some { r with mode := .length (s + (b.toNat - 128) * k) (k * 128) }
    else if b.toNat = 0 ∧ k ≠ 1 then none
    else if s + b.toNat * k = 0 then some (r.add (.text []))
    else some { r with mode := .body (s + b.toNat * k) [] }
  | .body n d => if n ≤ 1 then some (r.add (.text (b :: d).reverse)) else some { r with mode := .body (n - 1) (b :: d) }

def Reader.run : Reader → List UInt8 → Option Reader
  | r, [] => some r
  | r, b :: l => match r.step b with | none => none | some r => r.run l

def Val.decode (l : List UInt8) : Option Val :=
  match Reader.run ⟨.item, [], []⟩ l with
  | some ⟨.item, [v], []⟩ => some v
  | _ => none

/-! ## What is written is read back -/

theorem Reader.run_append (r : Reader) (a b : List UInt8) : r.run (a ++ b) = (r.run a).bind (·.run b) := by
  induction a generalizing r with
  | nil => simp [run]
  | cons x a ih => simp only [List.cons_append, run]; cases r.step x <;> simp [ih]

private theorem small (n : Nat) (h : n < 256) : (UInt8.ofNat n).toNat = n := by simp [UInt8.toNat_ofNat']; omega

private theorem put_run (mk : Nat → Nat → Mode) (fin : Reader → Nat → Reader)
    (high : ∀ r s k b, r.mode = mk s k → 128 ≤ b.toNat → Reader.step r b = some { r with mode := mk (s + (b.toNat - 128) * k) (k * 128) })
    (low : ∀ r s k b, r.mode = mk s k → b.toNat < 128 → ¬ (b.toNat = 0 ∧ k ≠ 1) → Reader.step r b = some (fin r (s + b.toNat * k)))
    (same : ∀ r m s, fin { r with mode := m } s = fin r s)
    (n : Nat) : ∀ (r : Reader) (s k : Nat), r.mode = mk s k → (n ≠ 0 ∨ k = 1) → 0 < k → r.run (putNat n) = some (fin r (s + n * k)) := by
  induction n using Nat.strongRecOn with
  | ind n ih =>
    intro r s k hm h0 hk
    rw [putNat]
    by_cases h : n < 128
    · simp only [h, if_true, Reader.run]
      have hb := small n (by omega)
      rw [low r s k _ hm (by omega) (by rw [hb]; omega), hb]
    · simp only [h, if_false, Reader.run]
      have hb := small (n % 128 + 128) (by omega)
      rw [high r s k _ hm (by omega), hb]
      simp only
      rw [ih (n / 128) (by omega) _ _ _ rfl (by omega) (by omega), same]
      congr 2
      have : n % 128 + n / 128 * 128 = n := by omega
      calc s + (n % 128 + 128 - 128) * k + n / 128 * (k * 128) = s + (n % 128 + n / 128 * 128) * k := by
            rw [Nat.add_sub_cancel, Nat.add_mul, Nat.mul_assoc (n / 128) 128 k, Nat.mul_comm 128 k]; omega
        _ = s + n * k := by rw [this]

private theorem run_num (r : Reader) (n : Nat) (h : r.mode = .item) : r.run (2 :: putNat n) = some (r.add (.num n)) := by
  simp only [Reader.run, Reader.step, h]
  simp only [show ¬ (2 : UInt8) = 0 by decide, show ¬ (2 : UInt8) = 1 by decide, if_false, if_true]
  rw [put_run .number (fun r n => r.add (.num n)) ?_ ?_ ?_ n _ 0 1 rfl (.inr rfl) (by omega)]
  · simp [Reader.add]
  · intro r s k b hm hb; simp [Reader.step, hm, hb]
  · intro r s k b hm hb hz; simp only [Reader.step, hm]; rw [if_neg (by omega), if_neg hz]
  · intro r m s; rfl

private theorem run_body (b : List UInt8) : ∀ (r : Reader) (d : List UInt8), b ≠ [] → r.mode = .body b.length d →
    r.run b = some (r.add (.text (d.reverse ++ b))) := by
  induction b with
  | nil => intro _ _ h; exact absurd rfl h
  | cons x b ih =>
    intro r d _ hm
    simp only [Reader.run, Reader.step, hm, List.length_cons]
    by_cases hb : b = []
    · subst hb; simp [Reader.run]
    · have : b.length ≠ 0 := by simpa using hb
      rw [if_neg (by omega)]
      simp only
      rw [ih _ (x :: d) hb (by simp)]
      simp [Reader.add]

private theorem run_text (r : Reader) (b : List UInt8) (h : r.mode = .item) : r.run (3 :: (putNat b.length ++ b)) = some (r.add (.text b)) := by
  simp only [Reader.run, Reader.step, h]
  simp only [show ¬ (3 : UInt8) = 0 by decide, show ¬ (3 : UInt8) = 1 by decide, show ¬ (3 : UInt8) = 2 by decide, if_false, if_true]
  rw [Reader.run_append, put_run .length (fun r n => if n = 0 then r.add (.text []) else { r with mode := .body n [] }) ?_ ?_ ?_ b.length _ 0 1 rfl (.inr rfl) (by omega)]
  · by_cases hb : b = []
    · subst hb; simp [Reader.add, Reader.run]
    · have : b.length ≠ 0 := by simpa using hb
      simp only [Nat.zero_add, Nat.mul_one, if_neg this, Option.bind_some]
      rw [run_body b _ [] hb rfl]; simp [Reader.add]
  · intro r s k b hm hb; simp [Reader.step, hm, hb]
  · intro r s k b hm hb hz
    simp only [Reader.step, hm]; rw [if_neg (by omega), if_neg hz]
    split <;> rfl
  · intro r m s; simp only [Reader.add]

mutual
theorem run_bytes : ∀ (v : Val) (r : Reader), r.mode = .item → r.run v.bytes = some (r.add v)
  | .num n, r, h => by rw [Val.bytes]; exact run_num r n h
  | .text b, r, h => by rw [Val.bytes]; exact run_text r b h
  | .list l, r, h => by
    rw [Val.bytes]
    simp only [Reader.run, Reader.step, h, if_true]
    rw [Reader.run_append, run_all l _ rfl]
    simp [Reader.run, Reader.step, Reader.add]
theorem run_all : ∀ (l : List Val) (r : Reader), r.mode = .item → r.run (Val.bytesAll l) = some { r with top := l.reverse ++ r.top }
  | [], r, _ => by rw [Val.bytesAll]; simp [Reader.run]
  | v :: l, r, h => by
    rw [Val.bytesAll, Reader.run_append, run_bytes v r h]
    simp only [Option.bind_some]
    rw [run_all l _ rfl]; simp [Reader.add, h]
end

theorem Val.decode_encode (v : Val) : Val.decode v.bytes = some v := by
  simp [Val.decode, run_bytes v ⟨.item, [], []⟩ rfl, Reader.add]

/-! ## Whatever is accepted is what writing it gives

`Reader.read` is what must have been read to get here. Each byte adds itself to it and nothing else. -/

/-- The bytes of a number that is not finished: `s` so far, and the next byte counts `k` times. -/
inductive Digits : Nat → Nat → List UInt8 → Prop
  | start : Digits 0 1 []
  | more {s k l} (b : UInt8) : Digits s k l → 128 ≤ b.toNat → Digits (s + (b.toNat - 128) * k) (k * 128) (l ++ [b])

theorem Digits.finish {s k l} (h : Digits s k l) : 0 < k ∧ s < k ∧ ∀ n, (n ≠ 0 ∨ k = 1) → putNat (s + n * k) = l ++ putNat n := by
  induction h with
  | start => exact ⟨by omega, by omega, fun n _ => by simp⟩
  | @more s k l b _ hb ih =>
    obtain ⟨hk, hs, ih⟩ := ih
    have h256 := b.toNat_lt
    have hlt : (b.toNat - 128) * k ≤ 127 * k := Nat.mul_le_mul_right k (by omega)
    refine ⟨by omega, by omega, fun n hn => ?_⟩
    have hn0 : n ≠ 0 := by rcases hn with h | h; exact h; omega
    have e : s + (b.toNat - 128) * k + n * (k * 128) = s + (b.toNat - 128 + n * 128) * k := by
      rw [Nat.add_mul, Nat.mul_assoc n 128 k, Nat.mul_comm 128 k]; omega
    rw [e, ih _ (.inl (by omega)), putNat.eq_def (b.toNat - 128 + n * 128), if_neg (by omega)]
    have h1 : (b.toNat - 128 + n * 128) % 128 + 128 = b.toNat := by omega
    have h2 : (b.toNat - 128 + n * 128) / 128 = n := by omega
    rw [h1, h2]; simp

def bytesOpen (top : List Val) : List (List Val) → List UInt8
  | [] => Val.bytesAll top.reverse
  | up :: rest => bytesOpen up rest ++ 0 :: Val.bytesAll top.reverse

theorem bytesAll_append (a b : List Val) : Val.bytesAll (a ++ b) = Val.bytesAll a ++ Val.bytesAll b := by
  induction a with
  | nil => simp [Val.bytesAll]
  | cons x a ih => simp [Val.bytesAll, ih]

theorem bytesOpen_cons (v : Val) (top : List Val) (o) : bytesOpen (v :: top) o = bytesOpen top o ++ v.bytes := by
  cases o <;> simp [bytesOpen, bytesAll_append, Val.bytesAll]

/-- `l` is what was read up to here. -/
def Reader.Was (r : Reader) (l : List UInt8) : Prop :=
  match r.mode with
  | .item => l = bytesOpen r.top r.open_
  | .number s k => ∃ p, Digits s k p ∧ l = bytesOpen r.top r.open_ ++ 2 :: p
  | .length s k => ∃ p, Digits s k p ∧ l = bytesOpen r.top r.open_ ++ 3 :: p
  | .body n d => 0 < n ∧ l = bytesOpen r.top r.open_ ++ 3 :: (putNat (n + d.length) ++ d.reverse)

private theorem put_low (b : UInt8) (h : b.toNat < 128) : putNat b.toNat = [b] := by rw [putNat, if_pos h]; simp

theorem Reader.step_was {r r' : Reader} {l : List UInt8} {b : UInt8} (w : r.Was l) (h : r.step b = some r') : r'.Was (l ++ [b]) := by
  obtain ⟨mode, top, op⟩ := r
  cases mode with
  | item =>
    simp only [Was] at w; subst w
    simp only [step] at h
    split at h
    · next e => simp only [Option.some.injEq] at h; subst h; simp [Was, bytesOpen, Val.bytesAll, e]
    · split at h
      · next e =>
        cases op with
        | nil => simp at h
        | cons up rest => simp only [Option.some.injEq] at h; subst h; simp [Was, bytesOpen_cons, bytesOpen, Val.bytes, e]
      · split at h
        · next e => simp only [Option.some.injEq] at h; subst h; exact ⟨[], .start, by simp [e]⟩
        · split at h
          · next e => simp only [Option.some.injEq] at h; subst h; exact ⟨[], .start, by simp [e]⟩
          · simp at h
  | number s k =>
    obtain ⟨p, hp, rfl⟩ := w
    simp only [step] at h
    split at h
    · next hb => simp only [Option.some.injEq] at h; subst h; exact ⟨p ++ [b], .more b hp hb, by simp⟩
    · next hb =>
      split at h
      · simp at h
      · next hz =>
        simp only [Option.some.injEq] at h; subst h
        simp only [Was, add, bytesOpen_cons, Val.bytes]
        rw [hp.finish.2.2 b.toNat (by omega), put_low b (by omega)]; simp
  | length s k =>
    obtain ⟨p, hp, rfl⟩ := w
    simp only [step] at h
    split at h
    · next hb => simp only [Option.some.injEq] at h; subst h; exact ⟨p ++ [b], .more b hp hb, by simp⟩
    · next hb =>
      split at h
      · simp at h
      · next hz =>
        have e := hp.finish.2.2 b.toNat (by omega)
        rw [put_low b (by omega)] at e
        split at h
        · next h0 =>
          simp only [Option.some.injEq] at h; subst h
          simp only [Was, add, bytesOpen_cons, Val.bytes, List.length_nil]
          rw [← h0, e]; simp
        · next h0 =>
          simp only [Option.some.injEq] at h; subst h
          simp only [Was, List.length_nil, Nat.add_zero, e]
          exact ⟨by omega, by simp⟩
  | body n d =>
    obtain ⟨hn, rfl⟩ := w
    simp only [step] at h
    split at h
    · next h1 =>
      simp only [Option.some.injEq] at h; subst h
      have : n = 1 := by omega
      subst this
      simp only [Was, add, bytesOpen_cons, Val.bytes, List.length_reverse, List.length_cons]
      rw [Nat.add_comm 1]; simp
    · next h1 =>
      simp only [Option.some.injEq] at h; subst h
      simp only [Was, List.length_cons]
      have : n - 1 + (d.length + 1) = n + d.length := by omega
      rw [this]; exact ⟨by omega, by simp⟩

theorem Reader.run_was {r' : Reader} (b : List UInt8) : ∀ {r : Reader} {l : List UInt8}, r.Was l → r.run b = some r' → r'.Was (l ++ b) := by
  induction b with
  | nil => intro r l w h; simp only [run, Option.some.injEq] at h; subst h; simpa using w
  | cons x b ih =>
    intro r l w h
    simp only [run] at h
    split at h
    · simp at h
    · next q hq => simpa using ih (step_was w hq) h

theorem Val.encode_decode {l : List UInt8} {v : Val} (h : Val.decode l = some v) : v.bytes = l := by
  simp only [Val.decode] at h
  split at h
  · next w hr =>
    have := Reader.run_was l (l := []) (by simp [Reader.Was, bytesOpen, Val.bytesAll]) hr
    simp only [Option.some.injEq] at h; subst h
    simpa [Reader.Was, bytesOpen, Val.bytesAll] using this.symm
  · simp at h

/-- So nothing that is accepted can be read as two things, and no two byte strings mean the same. -/
theorem Val.one_way {a b : List UInt8} {v : Val} (ha : Val.decode a = some v) (hb : Val.decode b = some v) : a = b := by
  rw [← Val.encode_decode ha, ← Val.encode_decode hb]

end Midair
