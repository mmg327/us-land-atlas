declare module 'd3-scale' {
  export interface ContinuousScale<T> {
    (value: number): T;
    domain(domain: number[]): this;
    clamp(clamp: boolean): this;
  }
  export function scaleDiverging<T = string>(interpolator: (t: number) => T): ContinuousScale<T>;
  export function scaleSequential<T = string>(interpolator: (t: number) => T): ContinuousScale<T>;
  export function scaleSequentialLog<T = string>(interpolator: (t: number) => T): ContinuousScale<T>;
}

declare module 'd3-scale-chromatic' {
  export function interpolateRdYlGn(t: number): string;
  export function interpolateYlGnBu(t: number): string;
  export function interpolateViridis(t: number): string;
  export function interpolateTurbo(t: number): string;
}
