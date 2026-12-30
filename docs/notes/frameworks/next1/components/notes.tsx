'use client';
import { useState } from 'react';
import { label } from '@/components/label';
export function Notes() { const [l, set] = useState<string[]>([]); return <div><button id="add" onClick={() => set([...l, 'note'])}>Add</button><i id="n">{label(l.length)}</i></div>; }
