export type AdminMessageValues = Record<string, string | number>;

const placeholder = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;

export function interpolate(message: string, values: AdminMessageValues): string {
  return message.replace(placeholder, (token, name: string) =>
    !Object.hasOwn(values, name) || values[name] === undefined ? token : String(values[name]),
  );
}
