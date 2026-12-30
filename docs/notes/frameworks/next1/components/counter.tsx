'use client';
import { useState } from 'react';
import { label } from '@/components/label';
export function Counter({ start }: { start: number }) {
  const [n, set] = useState(start);
  return <section><button id="c" onClick={() => set(n + 1)}>{label(n)}</button><input id="i" /></section>;
}
