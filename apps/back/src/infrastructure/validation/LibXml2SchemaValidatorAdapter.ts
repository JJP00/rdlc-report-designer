import { readFileSync } from 'node:fs';
import { XmlDocument, XmlValidateError, XsdValidator, type ErrorDetail } from 'libxml2-wasm';
import type {
  SchemaValidationResult,
  XmlSchemaValidatorPort,
} from '../../application/ports/out/XmlSchemaValidatorPort.js';

export class LibXml2SchemaValidatorAdapter implements XmlSchemaValidatorPort {
  private validator: XsdValidator | null = null;

  constructor(private readonly schemaPath: string) {}

  warmUp(): void {
    this.getValidator();
  }

  validate(xml: string): SchemaValidationResult {
    try {
      const validator = this.getValidator();
      const document = XmlDocument.fromString(xml);
      try {
        validator.validate(document);
        return { valid: true, problems: [] };
      } catch (error) {
        return { valid: false, problems: toProblems(error) };
      } finally {
        document.dispose();
      }
    } catch (error) {
      return { valid: false, problems: [problemText(error)] };
    }
  }

  private getValidator(): XsdValidator {
    if (!this.validator) {
      const schema = XmlDocument.fromString(readFileSync(this.schemaPath, 'utf8'));
      this.validator = XsdValidator.fromDoc(schema);
    }
    return this.validator;
  }
}

function toProblems(error: unknown): string[] {
  if (!(error instanceof XmlValidateError)) return [problemText(error)];

  const details: ErrorDetail[] = error.details ?? [];
  if (details.length > 0) return details.slice(0, 20).map(formatDetail);

  return (error.message ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 20);
}

function formatDetail(detail: ErrorDetail): string {
  const message = detail.message.replace(/\s+/g, ' ').trim();
  const where = [
    detail.line > 0 ? `Línea ${detail.line}` : null,
    detail.col > 0 ? `columna ${detail.col}` : null,
    detail.xpath ? detail.xpath : null,
  ].filter((part): part is string => part !== null);
  return where.length > 0 ? `${message} (${where.join(', ')})` : message;
}

function problemText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
