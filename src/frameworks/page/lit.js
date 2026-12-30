const seen = new Set();
export default {
  see() { if (this?.requestUpdate && !this.$midair) { this.$midair = true; seen.add(new WeakRef(this)); } },
  again() { for (const r of seen) { const e = r.deref(); if (e) e.requestUpdate(); else seen.delete(r); } },
};
