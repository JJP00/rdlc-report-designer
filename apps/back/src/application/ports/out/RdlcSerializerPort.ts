import type { RdlcDocument } from '../../../domain/document/tree/RdlcDocument.js';

export const RDLC_SERIALIZER_PORT = Symbol('RdlcSerializerPort');

export interface RdlcSerializerPort {
  readonly name: string;
  serialize(doc: RdlcDocument): string;
}
