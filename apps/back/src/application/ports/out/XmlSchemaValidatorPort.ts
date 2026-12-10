export const XML_SCHEMA_VALIDATOR_PORT = Symbol('XmlSchemaValidatorPort');

export interface SchemaValidationResult {
  valid: boolean;
  problems: string[];
}

export interface XmlSchemaValidatorPort {
  validate(xml: string): SchemaValidationResult;
  warmUp(): void;
}
