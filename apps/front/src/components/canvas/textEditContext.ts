import { createContext, useContext } from 'react';

export const TextEditContext = createContext<((id: string) => void) | null>(null);

export function useTextEdit(): ((id: string) => void) | null {
  return useContext(TextEditContext);
}
