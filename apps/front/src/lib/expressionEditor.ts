type InsertionHandler = (expression: string) => void;

let activeHandler: InsertionHandler | null = null;

export function setExpressionInserter(handler: InsertionHandler | null): void {
  activeHandler = handler;
  if (import.meta.env.DEV) {
    console.log(`[debug] editor de expresiones ${handler ? 'registrado' : 'liberado'}`);
  }
}

export function insertIntoExpressionEditor(expression: string): boolean {
  if (import.meta.env.DEV) {
    console.log(`[debug] insertar en editor: ${activeHandler ? 'con destino' : 'sin destino'}`);
  }
  if (!activeHandler) return false;
  activeHandler(expression);
  return true;
}

export function hasExpressionInserter(): boolean {
  return activeHandler !== null;
}
