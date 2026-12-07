'use client';
import { useEffect } from 'react';

// Registra o service worker do PWA (instalação + push). Sem efeito visual.
export default function RegistrarSW() {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => { /* ignora: PWA é progressivo */ });
  }, []);
  return null;
}
