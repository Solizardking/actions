/- SPDX-License-Identifier: MIT
  Abstract model only: no JS/SQL correspondence or live authorization theorem.
-/
import Std

namespace Clawd.RewardReview

def allowed (amount cap : Nat) : Prop := 0 < amount ∧ amount ≤ cap

theorem allowed_le_cap (amount cap : Nat) (h : allowed amount cap) :
    amount ≤ cap := h.2

theorem zero_not_allowed (cap : Nat) : ¬ allowed 0 cap := by
  intro h
  exact (Nat.lt_irrefl 0) h.1

-- Model for a single immutable slot. The first value wins.
def reserve (slot : Option Nat) (intent : Nat) : Option Nat :=
  match slot with
  | none => some intent
  | some existing => some existing

theorem reservation_preserves (existing proposed : Nat) :
    reserve (some existing) proposed = some existing := rfl

theorem retry_idempotent (slot : Option Nat) (intent : Nat) :
    reserve (reserve slot intent) intent = reserve slot intent := by
  cases slot <;> rfl

theorem different_intent_cannot_replace (first second : Nat) :
    reserve (reserve none first) second = some first := rfl

end Clawd.RewardReview
