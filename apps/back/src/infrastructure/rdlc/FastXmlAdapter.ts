import { XMLBuilder, XMLParser } from 'fast-xml-parser';

export class FastXmlAdapter {
  readonly name = 'fast-xml-parser';

  private readonly parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: false,
    parseAttributeValue: false,
    parseTagValue: false,
    commentPropName: '#comment',
    cdataPropName: '#cdata',
    processEntities: false,
    allowBooleanAttributes: true,
  });

  private readonly builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    commentPropName: '#comment',
    cdataPropName: '#cdata',
    format: false,
    suppressEmptyNode: false,
    suppressBooleanAttributes: false,
    processEntities: false,
  });

  roundTrip(xml: string): string {
    return this.builder.build(this.parser.parse(xml) as object);
  }
}
