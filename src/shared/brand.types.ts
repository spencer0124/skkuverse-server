export type Brand<T, Name extends string> = T & { readonly __brand: Name };

export type CalendarDate = Brand<string, "CalendarDate">;
