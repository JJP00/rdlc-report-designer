import type { RdlcDocument } from '../../../domain/document/tree/RdlcDocument.js';

export const RDLC_PARSER_PORT = Symbol('RdlcParserPort');

export interface RdlcParserPort {
  readonly name: string;
  parse(xml: string): RdlcDocument;
}
