import { useState } from 'react';

export interface ModalData {
  title: string;
  text?: string;
  url?: string;
  meta?: string;
}

export function useModal() {
  const [modal, setModal] = useState<ModalData | null>(null);
  const open = (title: string, text?: unknown, meta?: string, url?: string) =>
    setModal({ title, text: typeof text === 'string' ? text : JSON.stringify(text, null, 2), meta, url });
  const close = () => setModal(null);
  return { modal, open, close };
}
