export const EVENT_BUS_PORT = Symbol('EventBusPort');

export interface EventBusPort {
  send(channel: string, payload: unknown): void;
}
