export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export function createFixedClock(isoOrDate: string | Date): Clock {
  const fixedMs = typeof isoOrDate === 'string' ? Date.parse(isoOrDate) : isoOrDate.getTime();
  return {
    now: () => new Date(fixedMs),
  };
}
