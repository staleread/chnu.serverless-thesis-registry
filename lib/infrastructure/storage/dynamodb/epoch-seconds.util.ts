export type Clock = () => number;

export const epochSeconds: Clock = () => Math.floor(Date.now() / 1000);
