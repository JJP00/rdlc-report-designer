import { XmlText, type XmlAttribute, type XmlElement } from 'xml-trueformat';
import type {
  DocumentChange,
  DocumentTransaction,
} from '../../../domain/document/tree/RdlcNode.js';

/**
 * Estado propio de un elemento: lo que una edición puede cambiar en él. Los hijos
 * elemento se guardan por referencia (cada uno registra sus cambios); el texto de
 * los `XmlText` se copia porque la librería los une modificándolos.
 */
interface ElementState {
  children: XmlElement['children'];
  texts: [XmlText, string][];
  attributes: [XmlAttribute, string | undefined][];
  selfClosing: boolean;
  attrTrailingWs: string;
}

function capture(el: XmlElement): ElementState {
  return {
    children: [...el.children],
    texts: el.children
      .filter((child): child is XmlText => child instanceof XmlText)
      .map((child) => [child, child.text]),
    attributes: el.attributes.map((attribute) => [attribute, attribute.value]),
    selfClosing: el.selfClosing,
    attrTrailingWs: el.attrTrailingWs,
  };
}

function restore(el: XmlElement, state: ElementState): void {
  el.children = [...state.children];
  for (const [node, text] of state.texts) node.text = text;
  el.attributes = state.attributes.map(([attribute, value]) => {
    attribute.value = value as XmlAttribute['value'];
    return attribute;
  });
  el.selfClosing = state.selfClosing;
  el.attrTrailingWs = state.attrTrailingWs;
}

/**
 * Registro de las ediciones del documento. Antes del primer cambio de cada
 * elemento se guarda cómo estaba: deshacer es devolver esos estados, así que el
 * resultado es byte-exacto sin que cada comando tenga que describir su inverso.
 */
export class ChangeRecorder {
  private readonly open = new Set<Map<XmlElement, ElementState>>();

  constructor(private readonly onRestore: () => void) {}

  /** Los nodos llaman aquí **antes** de modificar `el`. */
  beforeChange(el: XmlElement): void {
    for (const states of this.open) {
      if (!states.has(el)) states.set(el, capture(el));
    }
  }

  begin(): DocumentTransaction {
    const states = new Map<XmlElement, ElementState>();
    this.open.add(states);
    return {
      commit: () => {
        this.open.delete(states);
        return this.change(states);
      },
      rollback: () => {
        this.open.delete(states);
        this.change(states).undo();
      },
    };
  }

  private change(states: Map<XmlElement, ElementState>): DocumentChange {
    const entries = [...states].map(([el, before]) => ({ el, before, after: capture(el) }));
    const apply = (side: 'before' | 'after'): void => {
      if (entries.length === 0) return;
      for (const entry of entries) {
        this.beforeChange(entry.el);
        restore(entry.el, entry[side]);
      }
      this.onRestore();
    };
    return {
      isEmpty: entries.length === 0,
      undo: () => apply('before'),
      redo: () => apply('after'),
    };
  }
}
