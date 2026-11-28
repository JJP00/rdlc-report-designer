import { z } from 'zod';

export const lengthUnitSchema = z.enum(['cm', 'mm', 'in', 'pt']);
export type LengthUnit = z.infer<typeof lengthUnitSchema>;

export const lengthSchema = z.object({
  value: z.number().finite(),
  unit: lengthUnitSchema,
});
export type Length = z.infer<typeof lengthSchema>;

export const regionKindSchema = z.enum(['body', 'pageHeader', 'pageFooter']);
export type RegionKind = z.infer<typeof regionKindSchema>;
