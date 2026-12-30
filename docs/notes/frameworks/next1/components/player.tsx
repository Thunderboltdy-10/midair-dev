'use client';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
export function Player() { const [on, set] = useState(false); const at = usePathname(); return <button id="p" onClick={() => set(!on)}>{on ? 'Playing' : 'Stopped'} at {at}</button>; }
