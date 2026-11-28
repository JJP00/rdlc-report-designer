import { XmlParser } from 'xml-trueformat';
import type { RdlcParserPort } from '../../application/ports/out/RdlcParserPort.js';
import type { RdlcSerializerPort } from '../../application/ports/out/RdlcSerializerPort.js';
import type { RdlcDocument } from '../../domain/document/tree/RdlcNode.js';
import { TrueFormatDocument } from './trueformat/TrueFormatDocument.js';

export class TrueFormatXmlAdapter implements RdlcParserPort, RdlcSerializerPort {
  readonly name = 'xml-trueformat';

  parse(xml: string): RdlcDocument {
    return new TrueFormatDocument(XmlParser.parse(xml));
  }

  serialize(doc: RdlcDocument): string {
    if (!(doc instanceof TrueFormatDocument)) {
      throw new Error('TrueFormatXmlAdapter solo serializa documentos TrueFormat');
    }
    return doc.toXml();
  }
}
