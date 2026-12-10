import type { UpdateState } from '@rdlc-designer/contracts';
import { createContext, useContext } from 'react';

export interface UpdaterController {
  state: UpdateState | null;
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  hasPending: boolean;
  check: () => Promise<void>;
  openDialog: () => void;
  download: () => Promise<void>;
  install: () => Promise<void>;
  skip: () => Promise<void>;
  openReleasePage: () => Promise<void>;
}

export const UpdaterContext = createContext<UpdaterController | null>(null);

export function useUpdaterContext(): UpdaterController | null {
  return useContext(UpdaterContext);
}
