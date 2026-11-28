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

export class TrueFormatDocument implements RdlcDocument {
  readonly root: TrueFormatNode;
  private dirty = false;
  readonly changes = new ChangeRecorder(() => this.markDirty());

  readonly expandedSelfClosing = new WeakSet<XmlElement>();

  readonly selfClosingSpacing = new WeakMap<XmlElement, string>();

  readonly originalText = new WeakMap<XmlElement, { value: string; nodes: XmlChildNode[] }>();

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

  toXml(): string {
    return this.document.toString();
  }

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
    const escaped = escapeXmlText(value);
    this.doc.changes.beforeChange(this.el);
    this.rememberOriginalText();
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

  private insertFormatted(node: TrueFormatNode, reference?: XmlElement): void {
    const indent = this.doc.removedIndent.get(node.el);
    if (!indent) {
      if (reference) this.el.addElement(node.el, { before: reference });
      else this.el.addElement(node.el);
      return;
    }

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

  private rememberOriginalText(): void {
    if (this.doc.originalText.has(this.el) || !isLeaf(this.el)) return;
    const value = readElementText(this.el);
    if (value === undefined || value === '') return;
    this.doc.originalText.set(this.el, { value, nodes: this.el.children.map(cloneNode) });
  }

  private replaceContent(nodes: XmlChildNode[]): void {
    const children = this.el.children;
    if (!isLeaf(this.el)) {
      const index = children.findIndex((child) => child instanceof XmlText);
      if (index === -1) children.push(...nodes);
      else children.splice(index, 1, ...nodes);
      return;
    }
    const restored = nodes.some((node) => node instanceof XmlComment);
    const first = children.findIndex(isCharacterData);
    const kept = restored ? [] : children.filter((child) => !isCharacterData(child));
    const at = first === -1 ? kept.length : first;
    children.splice(0, children.length, ...kept.slice(0, at), ...nodes, ...kept.slice(at));
  }

  private expandForText(): void {
    this.markExpanded();
    this.doc.selfClosingSpacing.set(this.el, this.el.attrTrailingWs);
    this.el.attrTrailingWs = '';
    this.el.selfClosing = false;
  }

  private collapseEmptiedText(): void {
    if (!this.doc.selfClosingSpacing.has(this.el)) return;
    if (!this.el.children.every((child) => child instanceof XmlText && child.text === '')) return;
    this.el.children.length = 0;
    this.restoreSelfClosing();
  }

  private markExpanded(): void {
    if (this.el.selfClosing) this.doc.expandedSelfClosing.add(this.el);
  }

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

function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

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
