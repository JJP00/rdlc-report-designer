import type { ProjectionDto } from '@rdlc-designer/contracts';
import type { RdlcDocument } from '../../../domain/document/tree/RdlcDocument.js';

export const RDLC_PROJECTION_PORT = Symbol('RdlcProjectionPort');

export interface RdlcProjectionInput {
  sessionId: string;
  filePath: string;
  document: RdlcDocument;
  version: number;
}

export interface RdlcProjectionPort {
  project(input: RdlcProjectionInput): ProjectionDto;
}
