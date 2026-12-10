export interface DocumentChange {
  readonly isEmpty: boolean;
  undo(): void;
  redo(): void;
}

export interface DocumentTransaction {
  commit(): DocumentChange;
  rollback(): void;
}

export interface RdlcNode {
  readonly tagName: string;
  readonly parent: RdlcNode | null;

  attribute(name: string): string | undefined;
  child(tagName: string): RdlcNode | undefined;
  children(tagName?: string): RdlcNode[];
  text(): string | undefined;

  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  setText(value: string): void;

  createElement(tagName: string, text?: string): RdlcNode;

  clone(): RdlcNode;

  equals(other: RdlcNode): boolean;

  appendChild(child: RdlcNode): void;
  insertBefore(child: RdlcNode, reference: RdlcNode): void;
  insertChildAt(child: RdlcNode, index: number): void;
  removeChild(child: RdlcNode): void;
  remove(): void;

  beginTransaction(): DocumentTransaction;
}

export interface RdlcDocument {
  readonly root: RdlcNode;
  isDirty(): boolean;
  markClean(): void;
}
