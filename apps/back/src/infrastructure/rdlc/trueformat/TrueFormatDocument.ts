import type { XmlDocument } from 'xml-trueformat';
import {
  XmlAttribute,
  XmlCData,
  XmlComment,
  XmlElement,
  XmlProcessing,
  XmlText,
} from 'xml-trueformat';
import type {
  DocumentTransaction,
  RdlcDocument,
  RdlcNode,
} from '../../../domain/document/tree/RdlcNode.js';
import { ChangeRecorder } from './ChangeRecorder.js';

type XmlChildNode = XmlElement['children'][number];

/**
 * Implementación del árbol de dominio sobre `xml-trueformat`.
 *
 * Los nodos son envoltorios *lazy* (sin copia): leer/escribir no duplica
 * memoria y cualquier mutación marca el documento como dirty. Los nodos
 * nuevos adoptan el formato de sus vecinos (`XmlElement.addElement`).
 */
export class TrueFormatDocument implements RdlcDocument {
  readonly root: TrueFormatNode;
  private dirty = false;
  readonly changes = new ChangeRecorder(() => this.markDirty());

  /**
   * Elementos que venían **autocerrados** (`<TablixMember />`) y se expandieron
   * al añadirles un hijo. `XmlElement` limpia su `selfClosing` al añadir y no lo
   * restaura, así que el byte-exacto se recupera aquí: cuando el nodo vuelve a
   * quedarse sin hijos, se marca otra vez como autocerrado.
   */
  readonly expandedSelfClosing = new WeakSet<XmlElement>();

  /** Espacio previo a `/>` de los autocerrados que se expandieron al escribirles texto. */
  readonly selfClosingSpacing = new WeakMap<XmlElement, string>();

  /**
   * Contenido original de los elementos cuyo texto se ha reescrito. Volver a
   * escribir el valor que tenían (undo) devuelve sus bytes: entidades como
   * `&quot;` o `&#233;` y bloques CDATA no se pueden deducir del valor.
   */
  readonly originalText = new WeakMap<XmlElement, { value: string; nodes: XmlChildNode[] }>();

  /**
   * Indentación (`XmlText`) que precedía a un elemento al desconectarlo. Al
   * reinsertar **el mismo nodo** (undo de eliminar/desprender) se devuelve tal
   * cual: sin esto, reinsertar en un contenedor que se quedó sin elementos
   * perdía la indentación y el undo dejaba de ser byte-exacto.
   */
  readonly removedIndent = new WeakMap<XmlElement, XmlText>();

  constructor(private readonly document: XmlDocument) {
    this.root = new TrueFormatNode(document.getRootElement(), null, this);
  }

  isDirty(): boolean {
    return this.dirty;
  }

  markClean(): void {
    this.dirty = false;
  }

  markDirty(): void {
    this.dirty = true;
  }

  /** Serializa el documento completo (parcheo quirúrgico: intacto si no hubo mutaciones). */
  toXml(): string {
    return this.document.toString();
  }

  /** Escape hatch de infraestructura (adaptador de proyección F0). */
  raw(): XmlDocument {
    return this.document;
  }
}

export class TrueFormatNode implements RdlcNode {
  constructor(
    private readonly el: XmlElement,
    private parentNode: TrueFormatNode | null,
    private readonly doc: TrueFormatDocument,
  ) {}

  get tagName(): string {
    return this.el.tagName;
  }

  get parent(): RdlcNode | null {
    return this.parentNode;
  }

  /* --------------------------- lectura ---------------------------- */

  attribute(name: string): string | undefined {
    return this.el.getAttributeValue(name);
  }

  child(tagName: string): RdlcNode | undefined {
    const found = this.el.getFirstElementByName(tagName);
    return found ? new TrueFormatNode(found, this, this.doc) : undefined;
  }

  children(tagName?: string): RdlcNode[] {
    return this.elementChildren()
      .filter((child) => tagName === undefined || child.tagName === tagName)
      .map((child) => new TrueFormatNode(child, this, this.doc));
  }

  text(): string | undefined {
    return readElementText(this.el);
  }

  /* --------------------------- escritura -------------------------- */

  setAttribute(name: string, value: string): void {
    this.doc.changes.beforeChange(this.el);
    this.el.setAttributeValue(name, value);
    this.doc.markDirty();
  }

  removeAttribute(name: string): void {
    this.doc.changes.beforeChange(this.el);
    this.el.attributes = this.el.attributes.filter((attribute) => attribute.name !== name);
    this.doc.markDirty();
  }

  setText(value: string): void {
    // Escapado propio (no el de la librería): `"` y `'` se dejan tal cual,
    // como hacen los ficheros de BC; así los comandos son byte-fieles al
    // deshacer textos con comillas (p. ej. el bloque <Code> VB).
    const escaped = escapeXmlText(value);
    this.doc.changes.beforeChange(this.el);
    this.rememberOriginalText();
    // Un elemento autocerrado no serializa a sus hijos: sin expandirlo, el texto
    // se vería en memoria pero **no llegaría al fichero** guardado.
    if (this.el.selfClosing && escaped !== '') this.expandForText();
    const original = this.doc.originalText.get(this.el);
    if (original?.value === value && isLeaf(this.el)) {
      this.replaceContent(original.nodes.map(cloneNode));
    } else {
      this.replaceContent([new XmlText(escaped)]);
    }
    if (escaped === '') this.collapseEmptiedText();
    this.doc.markDirty();
  }

  createElement(tagName: string, text?: string): RdlcNode {
    const element = new XmlElement(tagName);
    // `XmlText` guarda el texto **escapado** (igual que `setText`): sin esto un
    // `&` o un `<` en una expresión o URL generarían XML inválido.
    if (text !== undefined) element.children.push(new XmlText(escapeXmlText(text)));
    return new TrueFormatNode(element, null, this.doc);
  }

  clone(): RdlcNode {
    return new TrueFormatNode(cloneElement(this.el), null, this.doc);
  }

  equals(other: RdlcNode): boolean {
    return other instanceof TrueFormatNode && other.el === this.el;
  }

  appendChild(child: RdlcNode): void {
    const wrapped = this.unwrap(child);
    this.doc.changes.beforeChange(this.el);
    this.markExpanded();
    this.insertFormatted(wrapped);
    wrapped.parentNode = this;
    this.doc.markDirty();
  }

  insertBefore(child: RdlcNode, reference: RdlcNode): void {
    const wrapped = this.unwrap(child);
    const ref = this.unwrap(reference);
    this.doc.changes.beforeChange(this.el);
    this.markExpanded();
    this.insertFormatted(wrapped, ref.el);
    wrapped.parentNode = this;
    this.doc.markDirty();
  }

  insertChildAt(child: RdlcNode, index: number): void {
    const siblings = this.elementChildren();
    const reference = siblings[index];
    if (reference === undefined) {
      this.appendChild(child);
      return;
    }
    this.insertBefore(child, new TrueFormatNode(reference, this, this.doc));
  }

  removeChild(child: RdlcNode): void {
    const wrapped = this.unwrap(child);
    const index = this.el.children.indexOf(wrapped.el);
    if (index === -1) return;
    this.doc.changes.beforeChange(this.el);
    this.el.children.splice(index, 1);
    // Quita también el whitespace de indentación que precede al elemento, pero
    // lo **recuerda**: si el nodo vuelve (undo), se reinserta tal cual.
    const previous = this.el.children[index - 1];
    if (previous instanceof XmlText && previous.isWhitespace()) {
      this.el.children.splice(index - 1, 1);
      this.doc.removedIndent.set(wrapped.el, previous);
    }
    wrapped.parentNode = null;
    this.restoreSelfClosing();
    this.doc.markDirty();
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  beginTransaction(): DocumentTransaction {
    return this.doc.changes.begin();
  }

  /* --------------------------- interno ---------------------------- */

  /**
   * Inserta el elemento copiando el formato de los vecinos (`addElement`), o
   * devolviendo la indentación que el nodo tenía cuando se desconectó: en un
   * contenedor que se quedó sin elementos no hay vecino del que copiar y el
   * undo dejaría de ser byte-exacto.
   */
  private insertFormatted(node: TrueFormatNode, reference?: XmlElement): void {
    const indent = this.doc.removedIndent.get(node.el);
    if (!indent) {
      if (reference) this.el.addElement(node.el, { before: reference });
      else this.el.addElement(node.el);
      return;
    }

    // Se inserta [indentación original, nodo] donde lo haría `addElement`.
    let index = reference ? this.el.children.indexOf(reference) : this.el.children.length;
    while (
      index > 0 &&
      this.el.children[index - 1] instanceof XmlText &&
      (this.el.children[index - 1] as XmlText).isWhitespace()
    ) {
      index -= 1;
    }
    this.el.addChild(index, indent, node.el);
  }

  /** Guarda, antes de la primera escritura, los bytes que tenía el texto. */
  private rememberOriginalText(): void {
    if (this.doc.originalText.has(this.el) || !isLeaf(this.el)) return;
    const value = readElementText(this.el);
    if (value === undefined || value === '') return;
    this.doc.originalText.set(this.el, { value, nodes: this.el.children.map(cloneNode) });
  }

  /**
   * Sustituye el contenido de texto. En una hoja se reemplaza entero (texto y
   * CDATA; los comentarios se conservan); si no, solo el primer `XmlText`.
   */
  private replaceContent(nodes: XmlChildNode[]): void {
    const children = this.el.children;
    if (!isLeaf(this.el)) {
      const index = children.findIndex((child) => child instanceof XmlText);
      if (index === -1) children.push(...nodes);
      else children.splice(index, 1, ...nodes);
      return;
    }
    // El original restaurado ya trae sus comentarios.
    const restored = nodes.some((node) => node instanceof XmlComment);
    const first = children.findIndex(isCharacterData);
    const kept = restored ? [] : children.filter((child) => !isCharacterData(child));
    const at = first === -1 ? kept.length : first;
    children.splice(0, children.length, ...kept.slice(0, at), ...nodes, ...kept.slice(at));
  }

  /** `<Value />` → `<Value>…</Value>`, recordando cómo estaba para el undo. */
  private expandForText(): void {
    this.markExpanded();
    this.doc.selfClosingSpacing.set(this.el, this.el.attrTrailingWs);
    this.el.attrTrailingWs = '';
    this.el.selfClosing = false;
  }

  /** Vuelve a `<Value />` si se expandió al escribir y el texto se ha vaciado. */
  private collapseEmptiedText(): void {
    if (!this.doc.selfClosingSpacing.has(this.el)) return;
    if (!this.el.children.every((child) => child instanceof XmlText && child.text === '')) return;
    this.el.children.length = 0;
    this.restoreSelfClosing();
  }

  /** Si el elemento venía autocerrado, recuerda que se ha expandido. */
  private markExpanded(): void {
    if (this.el.selfClosing) this.doc.expandedSelfClosing.add(this.el);
  }

  /** Vuelve a autocerrar el elemento si se expandió él solo y ya no tiene hijos. */
  private restoreSelfClosing(): void {
    if (this.el.children.length > 0) return;
    if (!this.doc.expandedSelfClosing.has(this.el)) return;
    this.el.selfClosing = true;
    this.doc.expandedSelfClosing.delete(this.el);
    const spacing = this.doc.selfClosingSpacing.get(this.el);
    if (spacing === undefined) return;
    this.el.attrTrailingWs = spacing;
    this.doc.selfClosingSpacing.delete(this.el);
  }

  private elementChildren(): XmlElement[] {
    return this.el.children.filter((child): child is XmlElement => child instanceof XmlElement);
  }

  private unwrap(node: RdlcNode): TrueFormatNode {
    if (!(node instanceof TrueFormatNode)) {
      throw new Error('El nodo pertenece a otro documento');
    }
    return node;
  }
}

/**
 * Texto de un elemento ya interpretado: entidades (con nombre y numéricas) y
 * CDATA. Con CDATA, el espacio que lo rodea es indentación, no contenido. En un
 * elemento con hijos se devuelve su primer nodo de texto.
 */
export function readElementText(el: XmlElement): string | undefined {
  if (!isLeaf(el)) {
    const first = el.children.find((child): child is XmlText => child instanceof XmlText);
    return first && decodeXmlText(first.text);
  }
  const hasCData = el.children.some((child) => child instanceof XmlCData);
  const parts: string[] = [];
  for (const child of el.children) {
    if (child instanceof XmlCData) parts.push(child.cdata);
    else if (child instanceof XmlText && !(hasCData && child.isWhitespace())) {
      parts.push(decodeXmlText(child.text));
    }
  }
  return parts.length === 0 ? undefined : parts.join('');
}

function isLeaf(el: XmlElement): boolean {
  return !el.children.some((child) => child instanceof XmlElement);
}

function isCharacterData(node: XmlChildNode): boolean {
  return node instanceof XmlText || node instanceof XmlCData;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** En una sola pasada: `&amp;#65;` es el texto `&#65;`, no una `A`. */
function decodeXmlText(raw: string): string {
  return raw.replace(
    /&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-fA-F]+));/g,
    (match, name: string | undefined, decimal: string | undefined, hex: string | undefined) => {
      if (name !== undefined) return NAMED_ENTITIES[name]!;
      const code = decimal !== undefined ? Number(decimal) : Number.parseInt(hex!, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : match;
    },
  );
}

/** Escapa lo imprescindible en un nodo de texto (deja `"` y `'` crudas). */
function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Copia profunda conservando formato: comillas, whitespace, atributos y orden. */
function cloneElement(source: XmlElement): XmlElement {
  const copy = new XmlElement(
    source.tagName,
    [],
    [],
    source.attrTrailingWs,
    source.selfClosing,
    source.closeTagWs,
  );
  copy.attributes = source.attributes.map(
    (attribute) =>
      new XmlAttribute(
        attribute.name,
        attribute.value,
        attribute.leadingWs,
        attribute.wsBeforeEqual,
        attribute.wsAfterEqual,
        attribute.quote,
        attribute.hasValue,
      ),
  );
  copy.children = source.children.map(cloneNode);
  return copy;
}

function cloneNode(node: XmlChildNode): XmlChildNode {
  if (node instanceof XmlElement) return cloneElement(node);
  if (node instanceof XmlText) return new XmlText(node.text);
  if (node instanceof XmlComment) return new XmlComment(node.comment);
  if (node instanceof XmlCData) return new XmlCData(node.cdata);
  if (node instanceof XmlProcessing) {
    return new XmlProcessing(node.target, node.wsAfterTarget, node.data);
  }
  return node;
}
